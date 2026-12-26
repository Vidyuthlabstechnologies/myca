# Adding test keys to the test-mode production server

The key setup page (a Claude artifact) prints, for each key, a Cloud Shell command that asks for
the value with `read -s`, adds it as a new Secret Manager version, and restarts the Cloud Run
service `myca-api` (project `myca-prod-in`, region `asia-south1`). Nothing is stored or sent
anywhere but Google.

Terraform (`infra/cloud/main.tf`, `external_secret_names`) creates these secrets empty
(value `unset`, which the server reads as not set), wires them into the service as
`secret_key_ref ... latest`, and never rewrites the value. So a later `terraform apply` keeps keys
added by hand. Do not also set the matching `*_api_key` Terraform variable for the same key.

Apply this once before using the page. If apply says a secret "already exists" (it was made by
hand earlier), import it: `terraform import 'google_secret_manager_secret.external["NAME"]' projects/myca-prod-in/secrets/<name-with-dashes>`.

Keys: MYCA_GSP_TEST_API_KEY/SECRET (Quicko test pair), MYCA_SMOKE_IRP_USER/PASSWORD/GSTIN
(NIC e-invoice sandbox login), MYCA_AA_* (Setu sandbox, optional), SARVAM_API_KEY.
