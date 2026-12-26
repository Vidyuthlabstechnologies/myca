# ---------------------------------------------------------------------------
# WhatsApp gateway (WAHA Core) on a small always-on VM
#
# Cloud Run scales to zero and cannot hold a WhatsApp Web session, so the unofficial
# gateway runs on one Compute Engine VM next to the API. Off unless
# enable_whatsapp_gateway is true. Production only: a staging stack never sends anything real.
#
#  * Caddy in front gets a free certificate for <ip>.sslip.io, so no domain is needed and
#    the API's "https only" rule for the gateway holds.
#  * The scanned session and the certificates live on their own disk (daily snapshots),
#    so replacing the VM does not log the number out.
#  * The VM has no ssh port. Every secret is read from Secret Manager at boot.
#  * After the first apply the owner scans the QR once: see DEPLOYMENT.md, "WhatsApp gateway".
# ---------------------------------------------------------------------------

locals {
  gateway_on   = var.enable_whatsapp_gateway
  gateway_name = "${local.stem}-waha"
  # sslip.io answers any dashed IPv4 address with that address, so the static IP is the name.
  gateway_host = local.gateway_on ? "${replace(google_compute_address.waha[0].address, ".", "-")}.sslip.io" : ""
  # waha_url given by hand wins (a gateway run somewhere else); otherwise the VM's own address.
  waha_base_url = var.waha_url != "" ? var.waha_url : (local.gateway_on ? "https://${local.gateway_host}" : "")
  gateway_hook  = "${google_cloud_run_v2_service.api.uri}/v1/whatsapp/waha"
}

resource "terraform_data" "gateway_checks" {
  count = local.gateway_on ? 1 : 0

  input = var.environment

  lifecycle {
    precondition {
      condition     = local.is_production
      error_message = "The WhatsApp gateway is production only. A ${var.environment} stack must never send anything real."
    }
    precondition {
      condition     = var.waha_url == ""
      error_message = "enable_whatsapp_gateway builds the gateway and sets its address itself. Leave waha_url empty, or turn the gateway off to point at one you run elsewhere."
    }
    precondition {
      condition     = var.waha_session == "default"
      error_message = "WAHA Core runs one session and it is called default."
    }
  }
}

# Sign-in codes over WhatsApp need a gateway to send them.
resource "terraform_data" "whatsapp_codes_need_a_gateway" {
  input = var.sms_provider

  lifecycle {
    precondition {
      condition     = var.sms_provider != "whatsapp" || local.waha_base_url != ""
      error_message = "sms_provider = whatsapp needs enable_whatsapp_gateway or waha_url."
    }
  }
}

resource "google_project_service" "compute" {
  count = local.gateway_on ? 1 : 0

  service            = "compute.googleapis.com"
  disable_on_destroy = false
}

resource "random_password" "waha_api_key" {
  count = local.gateway_on ? 1 : 0

  length  = 48
  special = false
}

resource "random_password" "waha_dashboard" {
  count = local.gateway_on ? 1 : 0

  length  = 24
  special = false
}

# The dashboard password and the gateway's own copies of the shared secrets. The API reads its
# own copies (MYCA_WAHA_API_KEY, MYCA_WAHA_WEBHOOK_SECRET) from the secrets above.
resource "google_secret_manager_secret" "waha_dashboard" {
  count = local.gateway_on ? 1 : 0

  secret_id = "${local.secret_prefix}waha-dashboard-password"
  labels    = local.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "waha_dashboard" {
  count = local.gateway_on ? 1 : 0

  secret      = google_secret_manager_secret.waha_dashboard[0].id
  secret_data = random_password.waha_dashboard[0].result
}

resource "google_service_account" "waha" {
  count = local.gateway_on ? 1 : 0

  account_id   = "${local.stem}-waha"
  display_name = "MyCA WhatsApp gateway VM"
}

resource "google_secret_manager_secret_iam_member" "waha_reads" {
  for_each = local.gateway_on ? toset(["MYCA_WAHA_API_KEY", "MYCA_WAHA_WEBHOOK_SECRET"]) : toset([])

  secret_id = google_secret_manager_secret.api[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.waha[0].email}"
}

resource "google_secret_manager_secret_iam_member" "waha_dashboard" {
  count = local.gateway_on ? 1 : 0

  secret_id = google_secret_manager_secret.waha_dashboard[0].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.waha[0].email}"
}

resource "google_project_iam_member" "waha_logs" {
  for_each = local.gateway_on ? toset(["roles/logging.logWriter", "roles/monitoring.metricWriter"]) : toset([])

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.waha[0].email}"
}

resource "google_compute_network" "waha" {
  count = local.gateway_on ? 1 : 0

  name                    = local.gateway_name
  auto_create_subnetworks = false

  depends_on = [google_project_service.compute]
}

resource "google_compute_subnetwork" "waha" {
  count = local.gateway_on ? 1 : 0

  name          = local.gateway_name
  region        = var.region
  network       = google_compute_network.waha[0].id
  ip_cidr_range = "10.20.0.0/28"
}

resource "google_compute_address" "waha" {
  count = local.gateway_on ? 1 : 0

  name         = local.gateway_name
  region       = var.region
  address_type = "EXTERNAL"

  depends_on = [google_project_service.compute]
}

# Web only. There is no ssh rule: use IAP (`gcloud compute ssh --tunnel-through-iap`) after
# adding a rule for 35.235.240.0/20 if a shell is ever needed.
resource "google_compute_firewall" "waha_web" {
  count = local.gateway_on ? 1 : 0

  name          = "${local.gateway_name}-web"
  network       = google_compute_network.waha[0].name
  source_ranges = ["0.0.0.0/0"]
  target_tags   = [local.gateway_name]

  allow {
    protocol = "tcp"
    ports    = ["80", "443"]
  }
}

resource "google_compute_disk" "waha_sessions" {
  count = local.gateway_on ? 1 : 0

  name = "${local.gateway_name}-sessions"
  zone = var.gateway_zone
  type = "pd-balanced"
  size = 10

  depends_on = [google_project_service.compute]
}

resource "google_compute_resource_policy" "waha_snapshots" {
  count = local.gateway_on ? 1 : 0

  name   = "${local.gateway_name}-daily"
  region = var.region

  snapshot_schedule_policy {
    schedule {
      daily_schedule {
        days_in_cycle = 1
        start_time    = "21:00"
      }
    }
    retention_policy {
      max_retention_days = 7
    }
  }
}

resource "google_compute_disk_resource_policy_attachment" "waha_sessions" {
  count = local.gateway_on ? 1 : 0

  name = google_compute_resource_policy.waha_snapshots[0].name
  disk = google_compute_disk.waha_sessions[0].name
  zone = var.gateway_zone
}

resource "google_compute_instance" "waha" {
  count = local.gateway_on ? 1 : 0

  name         = local.gateway_name
  zone         = var.gateway_zone
  machine_type = var.gateway_machine_type
  tags         = [local.gateway_name]
  labels       = merge(local.labels, { component = "whatsapp-gateway" })

  allow_stopping_for_update = true

  boot_disk {
    initialize_params {
      image = "debian-cloud/debian-12"
      size  = 10
      type  = "pd-balanced"
    }
  }

  attached_disk {
    source      = google_compute_disk.waha_sessions[0].id
    device_name = "waha-sessions"
  }

  network_interface {
    subnetwork = google_compute_subnetwork.waha[0].id
    access_config {
      nat_ip = google_compute_address.waha[0].address
    }
  }

  service_account {
    email  = google_service_account.waha[0].email
    scopes = ["cloud-platform"]
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  metadata = {
    block-project-ssh-keys = "true"
    enable-oslogin         = "TRUE"
  }

  # No secret is in this script or the instance metadata: it only names them.
  metadata_startup_script = templatefile("${path.module}/waha-startup.sh.tftpl", {
    project_id     = var.project_id
    host           = local.gateway_host
    hook_url       = local.gateway_hook
    engine         = var.gateway_engine
    waha_image     = var.gateway_waha_image
    caddy_image    = var.gateway_caddy_image
    key_secret     = google_secret_manager_secret.api["MYCA_WAHA_API_KEY"].secret_id
    hmac_secret    = google_secret_manager_secret.api["MYCA_WAHA_WEBHOOK_SECRET"].secret_id
    dash_secret    = google_secret_manager_secret.waha_dashboard[0].secret_id
    session_name   = var.waha_session
    dashboard_user = "myca"
  })

  depends_on = [
    google_secret_manager_secret_version.api,
    google_secret_manager_secret_version.waha_dashboard,
    google_secret_manager_secret_iam_member.waha_reads,
    google_secret_manager_secret_iam_member.waha_dashboard,
  ]
}

# Tell someone when the gateway stops answering, which is when WhatsApp chat and WhatsApp
# sign-in codes stop working.
resource "google_monitoring_uptime_check_config" "waha" {
  count = local.gateway_on ? 1 : 0

  display_name = "${local.gateway_name} reachable"
  timeout      = "10s"
  period       = "300s"

  http_check {
    path           = "/healthz"
    port           = 443
    use_ssl        = true
    validate_ssl   = true
    request_method = "GET"
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = local.gateway_host
    }
  }
}
