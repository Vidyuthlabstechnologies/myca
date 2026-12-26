output "api_url" {
  description = "Base URL of the API. Build the app with --dart-define=MYCA_CLOUD_URL=<this>."
  value       = google_cloud_run_v2_service.api.uri
}

output "image_repository" {
  description = "Push API images here."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.api.repository_id}"
}

output "database_connection_name" {
  description = "Cloud SQL connection name, for the Auth Proxy during a restore drill."
  value       = google_sql_database_instance.main.connection_name
}

output "documents_bucket" {
  description = "Cloud Storage bucket holding uploaded documents by sha256 (MYCA_DOCUMENT_BUCKET)."
  value       = google_storage_bucket.documents.name
}

output "inbound_relay_token" {
  description = "Set this as INBOUND_RELAY_TOKEN on the email relay Worker (wrangler secret put)."
  value       = random_password.inbound_relay_token.result
  sensitive   = true
}

output "whatsapp_verify_token" {
  description = "Paste this as the webhook verify token in the Meta app's WhatsApp configuration; the callback URL is <service url>/v1/whatsapp/webhook."
  value       = random_password.whatsapp_verify_token.result
  sensitive   = true
}

output "play_notifications_topic" {
  description = "Paste this in Play Console > Monetize > Monetization setup > Real-time developer notifications."
  value       = google_pubsub_topic.play_notifications.id
}

output "api_service_account" {
  description = "Invite this email in Play Console > Users and permissions with View financial data and Manage orders and subscriptions, so the API can check purchases."
  value       = google_service_account.api.email
}

output "waha_webhook_secret" {
  description = "HMAC key to give the WhatsApp gateway for its webhook to <api_url>/v1/whatsapp/waha (algorithm sha512)."
  value       = local.secrets["MYCA_WAHA_WEBHOOK_SECRET"]
  sensitive   = true
}

output "site_url" {
  description = "Public address of the site, privacy policy (/privacy) and account deletion page (/delete-account)."
  value       = one(google_cloud_run_v2_service.site[*].uri)
}

output "whatsapp_gateway_url" {
  description = "Address of the WhatsApp gateway (empty while it is off). Open <this>/dashboard to scan the QR."
  value       = local.waha_base_url
}

output "whatsapp_gateway_dashboard_user" {
  description = "Dashboard user name of the gateway built by enable_whatsapp_gateway."
  value       = local.gateway_on ? "myca" : ""
}

output "whatsapp_gateway_dashboard_password_secret" {
  description = "Secret Manager id holding the gateway dashboard password. Read it with: gcloud secrets versions access latest --secret=<this>"
  value       = local.gateway_on ? google_secret_manager_secret.waha_dashboard[0].secret_id : ""
}
