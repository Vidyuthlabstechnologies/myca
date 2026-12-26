mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/myca-test/serviceAccounts/mock-account@myca-test.iam.gserviceaccount.com"
      email = "mock-account@myca-test.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_compute_address" {
    defaults = {
      address = "34.93.10.20"
    }
  }
  mock_resource "google_cloud_run_v2_service" {
    defaults = {
      uri = "https://myca-api-test.a.run.app"
    }
  }
}
mock_provider "random" {}

variables {
  project_id  = "myca-test"
  region      = "asia-south1"
  alert_email = ""
  image       = "asia-south1-docker.pkg.dev/myca-test/myca-api/myca-api:test"
}

run "gateway_is_off_by_default" {
  command = plan

  assert {
    condition     = length(google_compute_instance.waha) == 0
    error_message = "No gateway VM unless enable_whatsapp_gateway is true."
  }

  assert {
    condition     = output.whatsapp_gateway_url == ""
    error_message = "With the gateway off the API gets no WhatsApp address."
  }
}

run "gateway_in_production_builds_the_vm_and_points_the_api_at_it" {
  command = apply

  variables {
    enable_whatsapp_gateway = true
  }

  assert {
    condition     = output.whatsapp_gateway_url == "https://34-93-10-20.sslip.io"
    error_message = "The API must reach the gateway over https on its own static address."
  }

  assert {
    condition     = length(google_compute_instance.waha) == 1 && length(google_compute_disk.waha_sessions) == 1
    error_message = "The VM and its session disk must exist."
  }

  assert {
    condition     = anytrue([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name == "MYCA_WHATSAPP_PROVIDER" && e.value == "waha"])
    error_message = "The API must be told to use the WAHA route."
  }

  assert {
    condition     = contains(keys(google_secret_manager_secret.api), "MYCA_WAHA_API_KEY")
    error_message = "The generated gateway key must reach the API as a secret."
  }

  assert {
    condition     = !strcontains(google_compute_instance.waha[0].metadata_startup_script, google_secret_manager_secret_version.waha_dashboard[0].secret_data)
    error_message = "The boot script must not contain the dashboard password."
  }
}

run "gateway_is_refused_on_staging" {
  command = plan

  variables {
    environment             = "staging"
    provider_mode           = "simulated"
    enable_whatsapp_gateway = true
  }

  expect_failures = [terraform_data.gateway_checks, google_cloud_run_v2_service.api]
}

run "gateway_and_a_hand_given_url_cannot_both_be_set" {
  command = plan

  variables {
    enable_whatsapp_gateway = true
    waha_url                = "https://waha.example.in"
  }

  expect_failures = [terraform_data.gateway_checks]
}

run "whatsapp_codes_need_a_gateway" {
  command = plan

  variables {
    sms_provider = "whatsapp"
  }

  expect_failures = [terraform_data.whatsapp_codes_need_a_gateway]
}
