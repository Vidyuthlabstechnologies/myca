variable "project_id" {
  description = "GCP project that hosts the MyCA API."
  type        = string

  validation {
    condition     = length(trimspace(var.project_id)) > 0
    error_message = "project_id is required."
  }
}

variable "region" {
  description = "Region for every resource. It must be inside the country this deployment serves (see country.tf)."
  type        = string
  default     = "asia-south1"
}

variable "environment" {
  description = "Which stack this is. production keeps the original resource names; staging prefixes every name with myca-staging, runs simulated providers and refuses every setting that could file, pay or send anything real."
  type        = string
  default     = "production"

  validation {
    condition     = contains(["production", "staging"], var.environment)
    error_message = "environment is production or staging."
  }
}

variable "test_phones" {
  description = "Staging only: phone numbers that sign in with test_code and no SMS (MYCA_TEST_PHONES). The production server refuses them."
  type        = list(string)
  default     = []
}

variable "test_code" {
  description = "Staging only: the fixed six-digit sign-in code for test_phones (MYCA_TEST_CODE)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "reviewer_phone" {
  description = "The Google Play reviewer's Indian mobile number (MYCA_REVIEWER_PHONE). Setting it turns the reviewer sign-in on: one number, a fixed code, demo businesses only. Empty keeps it off."
  type        = string
  default     = ""
}

variable "reviewer_code" {
  description = "The fixed six-digit code the Play reviewer signs in with (MYCA_REVIEWER_CODE). Give it as TF_VAR_reviewer_code and in Play Console > App access, never in a file."
  type        = string
  default     = ""
  sensitive   = true
}

variable "image" {
  description = "Container image for the API, e.g. asia-south1-docker.pkg.dev/<project>/myca-api/api:<tag>."
  type        = string
}

variable "google_client_ids" {
  description = "OAuth client ids whose Google ID tokens the API accepts for sign-in."
  type        = list(string)
  default     = []
}

variable "db_tier" {
  description = "Cloud SQL machine tier. Shared-core tiers are cheapest and fit a pilot."
  type        = string
  default     = "db-g1-small"
}

variable "min_instances" {
  description = "Cloud Run instances kept warm."
  type        = number
  default     = 1
}

variable "max_instances" {
  description = "Cloud Run instance ceiling."
  type        = number
  default     = 4
}

variable "deletion_protection" {
  description = "Protect the database from terraform destroy. Turn off only to tear down a test environment."
  type        = bool
  default     = true
}

variable "daily_job_schedule" {
  description = "Cron for the daily checks, in daily_job_time_zone."
  type        = string
  default     = "30 2 * * *"
}

variable "weekly_job_schedule" {
  description = "Cron for the Monday brief sent on WhatsApp, in daily_job_time_zone."
  type        = string
  default     = "0 7 * * 1"
}

variable "log_retention_days" {
  description = "Days the MyCA log bucket keeps the API, database and job logs. The DPDP Rules 2025 ask for one year of processing logs; CERT-In directions of April 2022 ask for 180 days, in India. The project _Default bucket is left alone."
  type        = number
  default     = 365
}

variable "daily_job_time_zone" {
  description = "Time zone the daily schedule is read in."
  type        = string
  default     = "Asia/Kolkata"
}

variable "sql_availability_type" {
  description = "ZONAL (one zone, cheapest) or REGIONAL (a standby in a second zone, automatic failover, about twice the database cost)."
  type        = string
  default     = "ZONAL"
}

variable "inbound_email_domain" {
  description = "Domain whose mail the email relay forwards to the API as documents (for example inbox.myca.in). Empty hides the addresses."
  type        = string
  default     = ""
}

variable "alert_email" {
  description = "Email for API alerts. Empty disables alerting."
  type        = string
  default     = ""
}

variable "enable_channel_pulls" {
  description = "Let the hosted API pull marketplace and payment reports (Amazon, Shopify, Razorpay) for businesses that saved their connector credentials. Read-only pulls; government and model calls stay off. Owner decision."
  type        = bool
  default     = false
}

variable "oidc_issuer" {
  description = "OpenID Connect issuer URL whose ID tokens the API accepts beside Google (for example a Keycloak realm or an Azure AD tenant). Leave \"unset\" to keep the route off."
  type        = string
  default     = "unset"
}

variable "apple_client_ids" {
  description = "Audiences (iOS bundle id, optional Services ID) whose Sign in with Apple identity tokens the API accepts."
  type        = list(string)
  default     = []
}

variable "oidc_client_ids" {
  description = "Client ids (audiences) at the OIDC issuer whose ID tokens the API accepts."
  type        = list(string)
  default     = []
}

variable "whatsapp_app_secret" {
  description = "Meta app secret for the WhatsApp Cloud API webhook signature. Leave \"unset\" until the WhatsApp Business account exists."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "whatsapp_access_token" {
  description = "WhatsApp Cloud API system-user access token used to send replies. Leave \"unset\" until the account exists."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "whatsapp_phone_number_id" {
  description = "WhatsApp Cloud API phone number id that receives and sends messages. Leave \"unset\" until the account exists."
  type        = string
  default     = "unset"
}

variable "provider_mode" {
  description = "Highest mode any business may use. \"live\" lets each business switch itself between test and live in the app with its own Quicko and NIC keys (live writes need a second person's approval). \"test\" keeps every business on the sandbox hosts. \"simulated\" answers with labelled results and no network. \"dry-run\" sends nothing."
  type        = string
  default     = "test"

  validation {
    condition     = contains(["live", "test", "simulated", "dry-run"], var.provider_mode)
    error_message = "provider_mode is live, test, simulated or dry-run."
  }
}

variable "gsp_test_api_key" {
  description = "Sandbox by Quicko test-environment API key used in test mode. Leave \"unset\" until you have one."
  type        = string
  default     = "unset"
  sensitive   = true

  validation {
    condition     = contains(["", "unset"], var.gsp_test_api_key) || !startswith(var.gsp_test_api_key, "key_live_")
    error_message = "gsp_test_api_key holds a live key. Put live keys only in gsp_live_api_key."
  }
}

variable "gsp_test_api_secret" {
  description = "Sandbox by Quicko test-environment API secret used in test mode."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "gsp_live_api_key" {
  description = "Sandbox by Quicko LIVE API key (key_live_...). Used only when provider_mode is \"live\"; in test mode it is kept out of the running API. Fill it before go-live, then switching provider_mode is the whole change. Leave \"unset\" until Quicko issues it."
  type        = string
  default     = "unset"
  sensitive   = true

  validation {
    condition     = contains(["", "unset"], var.gsp_live_api_key) || startswith(var.gsp_live_api_key, "key_live_")
    error_message = "gsp_live_api_key must be a live key (key_live_...). Test keys go in gsp_test_api_key."
  }
}

variable "gsp_live_api_secret" {
  description = "Sandbox by Quicko LIVE API secret paired with gsp_live_api_key."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "stripe_test_secret_key" {
  description = "Stripe TEST secret key (sk_test_ or rk_test_), used while provider_mode is \"test\"."
  type        = string
  default     = "unset"
  sensitive   = true

  validation {
    condition     = contains(["", "unset"], var.stripe_test_secret_key) || startswith(var.stripe_test_secret_key, "sk_test_") || startswith(var.stripe_test_secret_key, "rk_test_")
    error_message = "stripe_test_secret_key must start sk_test_ or rk_test_."
  }
}

variable "stripe_test_webhook_secret" {
  description = "Signing secret (whsec_) of the TEST-mode Stripe webhook endpoint."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "stripe_test_price_us_plus" {
  description = "TEST-mode Stripe price id of MyCA Plus."
  type        = string
  default     = ""
}

variable "stripe_live_secret_key" {
  description = "Stripe LIVE secret key (sk_live_ or rk_live_), used only when provider_mode is \"live\"."
  type        = string
  default     = "unset"
  sensitive   = true

  validation {
    condition     = contains(["", "unset"], var.stripe_live_secret_key) || startswith(var.stripe_live_secret_key, "sk_live_") || startswith(var.stripe_live_secret_key, "rk_live_")
    error_message = "stripe_live_secret_key must start sk_live_ or rk_live_."
  }
}

variable "stripe_live_webhook_secret" {
  description = "Signing secret (whsec_) of the LIVE-mode Stripe webhook endpoint."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "stripe_live_price_us_plus" {
  description = "LIVE-mode Stripe price id of MyCA Plus."
  type        = string
  default     = ""
}

variable "public_url" {
  description = "Public https address of the API (a custom domain in front of Cloud Run). Used for OAuth redirect URIs. Empty uses the request host."
  type        = string
  default     = ""
}

variable "sms_provider" {
  description = "Sender for phone sign-in codes: \"whatsapp\" (through the WhatsApp gateway; needs enable_whatsapp_gateway or waha_url), \"twilio\", \"msg91\" or empty for none (then Google or OIDC sign-in must be set)."
  type        = string
  default     = ""

  validation {
    condition     = contains(["", "whatsapp", "twilio", "msg91"], var.sms_provider)
    error_message = "sms_provider is whatsapp, twilio, msg91 or empty."
  }
}

variable "sms_secret" {
  description = "The SMS provider's secret: the Twilio auth token or the MSG91 auth key. Leave \"unset\" until the account exists."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "sms_twilio_sid" {
  description = "Twilio account SID (sms_provider = twilio)."
  type        = string
  default     = ""
}

variable "sms_twilio_from" {
  description = "Twilio sender number or messaging service id (sms_provider = twilio)."
  type        = string
  default     = ""
}

variable "sms_msg91_template_id" {
  description = "MSG91 OTP template id, DLT-approved (sms_provider = msg91)."
  type        = string
  default     = ""
}

variable "model_api_key" {
  description = "API key for the chat model that routes unmatched messages, reads bills and translates Hindi and Telugu (MYCA_MODEL_API_KEY, Anthropic Messages API). It is given to no other provider. Leave \"unset\" to run without a model (English rules only)."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "speech_api_key" {
  description = "Sarvam API key for the guide and tour voice (SARVAM_API_KEY). Empty leaves the phone voice in use."
  type        = string
  default     = ""
  sensitive   = true
}

variable "model_name" {
  description = "Model id sent to the model provider. Empty uses the engine default."
  type        = string
  default     = ""
}

variable "model_base_url" {
  description = "Base URL of the chat model provider, which must speak the Anthropic Messages API. Empty uses the engine default."
  type        = string
  default     = ""
}

variable "play_package_name" {
  description = "Android package name the Google Play subscriptions belong to."
  type        = string
  default     = "com.mldynamic.myca"
}

variable "play_product_pro" {
  description = "Google Play subscription product id for the Pro plan, as created in Play Console (Monetize > Subscriptions). Empty, with play_product_firm empty too, turns billing off: every business keeps its trial plan and nothing is gated."
  type        = string
  default     = ""
}

variable "play_product_assured" {
  description = "Google Play subscription product id for the MyCA Assured plan (a CA files GST and TDS monthly). Set only once a CA team is signed; empty leaves that plan unsold."
  type        = string
  default     = ""
}

variable "play_product_firm" {
  description = "Google Play subscription product id for the CA firm plan."
  type        = string
  default     = ""
}

variable "plan_prices" {
  description = "Monthly prices shown in the app, in rupees, used only until the app reads the Play Store price, for example \"pro=1999,firm=5999\"."
  type        = string
  default     = ""
}

variable "deployer_service_account" {
  description = "The bootstrap deploy_service_account output. It gets push on the myca-api registry, run.developer on the myca-api and myca-site services and actAs on their two service accounts, so CI can roll out the API and the website and nothing else. Empty skips these grants."
  type        = string
  default     = ""
}

variable "site_service_account_exists" {
  description = "True when the myca-site service account was already created by hand in this project, so Terraform adopts it and does not try to create it again. India's production project has it; a new project leaves this false."
  type        = bool
  default     = false
}

variable "carried_secrets" {
  description = "Secrets carried over from an earlier host, by environment variable name (MYCA_BOOKS_KEY, MYCA_CONNECTOR_KEY, MYCA_TOKEN_SECRET, ...). A value given here replaces the generated one, so books sealed elsewhere still open. Empty values are ignored."
  type        = map(string)
  default     = {}
  sensitive   = true
}

variable "waha_url" {
  description = "Base URL of the self-hosted WhatsApp gateway (WAHA). Empty leaves the WAHA route off. Point its webhook at <api_url>/v1/whatsapp/waha with HMAC sha512 and the waha_webhook_secret output."
  type        = string
  default     = ""

  validation {
    condition     = var.waha_url == "" || can(regex("^https://", var.waha_url))
    error_message = "waha_url must be https://: the API refuses a plain-http gateway outside local runs."
  }
}

variable "waha_api_key" {
  description = "The X-Api-Key the WhatsApp gateway was started with (WAHA_API_KEY)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "enable_whatsapp_gateway" {
  description = "Build the WhatsApp gateway (WAHA Core on one small always-on VM with a certificate and a persistent session disk) and point the API at it. Production only. Leave waha_url empty. Costs about 1,000 rupees a month. After the apply, scan the QR once (DEPLOYMENT.md, WhatsApp gateway)."
  type        = bool
  default     = false
}

variable "gateway_zone" {
  description = "Zone of the WhatsApp gateway VM and its session disk. Must be inside region."
  type        = string
  default     = "asia-south1-b"
}

variable "gateway_machine_type" {
  description = "Machine type of the WhatsApp gateway VM. e2-small is enough for one number on the NOWEB engine."
  type        = string
  default     = "e2-small"
}

variable "gateway_engine" {
  description = "WAHA engine. NOWEB talks to WhatsApp directly and needs no browser, so it is light; WEBJS runs Chromium and needs a larger machine."
  type        = string
  default     = "NOWEB"

  validation {
    condition     = contains(["NOWEB", "WEBJS"], var.gateway_engine)
    error_message = "gateway_engine is NOWEB or WEBJS."
  }
}

variable "gateway_waha_image" {
  description = "WAHA Core image. Pin a version tag once the number is linked, so a restart never changes the engine under it."
  type        = string
  default     = "devlikeapro/waha:latest"
}

variable "gateway_caddy_image" {
  description = "Caddy image that terminates https in front of WAHA."
  type        = string
  default     = "caddy:2"
}

variable "waha_session" {
  description = "The gateway session that holds the scanned WhatsApp number."
  type        = string
  default     = "default"
}

variable "gsp_api_key" {
  description = "Sandbox by Quicko API key for the host chosen by gsp_environment. Empty leaves it unset."
  type        = string
  default     = ""
  sensitive   = true
}

variable "gsp_api_secret" {
  description = "Sandbox by Quicko API secret paired with gsp_api_key."
  type        = string
  default     = ""
  sensitive   = true
}

variable "gsp_environment" {
  description = "Only used when provider_mode is simulated or dry-run. In test and live mode MYCA_GSP_ENV follows provider_mode, so the Quicko host always matches the mode."
  type        = string
  default     = "test"

  validation {
    condition     = contains(["test", "live"], var.gsp_environment)
    error_message = "gsp_environment is test or live."
  }
}

variable "play_product_essentials" {
  description = "Play Console product id of the Essentials subscription. Empty leaves that plan unsold."
  type        = string
  default     = ""
}

variable "play_service_account_json" {
  description = "Optional Play Developer API service account key. On Cloud Run the API's own service account is used when this is empty (add it as a user in Play Console)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "email_relay_url" {
  description = "URL of the email relay (email-relay/ in this repo). Empty leaves email sending off."
  type        = string
  default     = ""
}

variable "email_from" {
  description = "From address for emails MyCA sends."
  type        = string
  default     = ""
}

variable "email_relay_token" {
  description = "Bearer token the email relay expects."
  type        = string
  default     = ""
  sensitive   = true
}

variable "site_image" {
  description = "Container image for the site (deploy/site/Dockerfile). Only used when the service is first created; deploy-site rolls out later images."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "admin_user_ids" {
  description = "MyCA user ids that receive the crash digest (MYCA_ADMIN_USER_IDS). Empty turns the digest off."
  type        = list(string)
  default     = []
}

variable "otp_global_per_hour" {
  description = "Cap on sign-in codes sent per hour across all numbers (MYCA_OTP_GLOBAL_PER_HOUR). Null keeps the server default."
  type        = number
  default     = null
}

variable "play_package_us" {
  description = "Package name of the separate MyCA US Android app, whose Play listing sells the US filing fee."
  type        = string
  default     = "com.mldynamic.myca.us"
}

variable "play_product_us_1040" {
  description = "Google Play one-time (consumable) product id for filing a US federal return, priced at USD 129 for the United States, for example \"myca_us_1040\". Empty leaves US filing free."
  type        = string
  default     = ""
}

variable "stripe_secret_key" {
  description = "Stripe secret key of the US company (sk_live_ or sk_test_) for card checkout of US returns and MyCA Plus. Google Play's payments policy exempts tax preparation and filing from Play Billing. Leave \"unset\" to keep the Play product."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "us_filer" {
  description = "Embedded US e-file partner for the 2027 season: column-tax or april. Empty keeps MyCA's own IRS MeF route (needs an EFIN). See docs/integrations/US-EFILE-PARTNER.md."
  type        = string
  default     = ""
  validation {
    condition     = contains(["", "column-tax", "april"], var.us_filer)
    error_message = "us_filer must be empty, column-tax or april."
  }
}

variable "us_filer_base_url" {
  description = "HTTPS base URL of the e-file partner's API (sandbox or production), from the partner's onboarding."
  type        = string
  default     = ""
}

variable "us_filer_session_path" {
  description = "Path of the partner's create-session endpoint, appended to us_filer_base_url."
  type        = string
  default     = "/v1/sessions"
}

variable "us_filer_api_key" {
  description = "API key the e-file partner issued to MyCA. Leave \"unset\" until the partner contract is signed."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "us_filer_webhook_secret" {
  description = "Secret (24+ characters) MyCA and the partner share to sign webhooks sent to /v1/us/filer/webhook."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "stripe_webhook_secret" {
  description = "Signing secret (whsec_) of the Stripe webhook endpoint pointed at /v1/billing/stripe/webhook."
  type        = string
  default     = "unset"
  sensitive   = true
}

variable "stripe_price_us_plus" {
  description = "Stripe price id of the yearly MyCA Plus subscription (USD 249 a year)."
  type        = string
  default     = ""
}

variable "us_checkout_return_url" {
  description = "https address Stripe Checkout returns to after paying, which opens the MyCA US app (an App Link)."
  type        = string
  default     = ""
}

variable "us_expert_review" {
  description = "Offer Expert Review ($299, a US CPA or EA signs). Keep false until a reviewer partner is signed."
  type        = bool
  default     = false
}

variable "play_product_us_plus" {
  description = "Google Play yearly subscription product id for MyCA Plus (USD 249 a year) in the MyCA US app. Inside the Android app Plus is sold through Play billing, because Play may treat it as a software subscription; the website can sell it by card."
  type        = string
  default     = ""
}
