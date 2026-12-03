# Guards the default of variable "google_client_ids" (variables.tf).
#
# Two Google Web client ids are live: 541813254937-... and 645603112925-.... A default
# that lists only an id from the 645603112925 project would make an apply with default
# variables silently drop the other client and sign its users out. The default may be
# empty (the production plan passes production.tfvars) or hold both, but never only a
# 645603112925 id. Runs against the default because no run overrides google_client_ids.

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/myca-test/serviceAccounts/mock-account@myca-test.iam.gserviceaccount.com"
      email = "mock-account@myca-test.iam.gserviceaccount.com"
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

run "google_client_ids_never_defaults_to_only_the_645603112925_client" {
  command = plan

  assert {
    condition = !(
      length(var.google_client_ids) > 0 &&
      alltrue([for id in var.google_client_ids : startswith(id, "645603112925")])
    )
    error_message = "variable google_client_ids must not default to a list holding only a 645603112925 client id: it would drop the other live Web client and sign its users out. Leave the default empty or list both."
  }
}

run "the_guard_catches_a_list_of_only_the_645603112925_client" {
  command = plan

  variables {
    google_client_ids = ["645603112925-c1083jmk9hsiact66t2hott02ff75c3r.apps.googleusercontent.com"]
  }

  assert {
    condition = (
      length(var.google_client_ids) > 0 &&
      alltrue([for id in var.google_client_ids : startswith(id, "645603112925")])
    )
    error_message = "The guard's condition must be true for a list holding only a 645603112925 id; otherwise it can never fail."
  }
}

run "both_live_clients_together_pass_the_guard" {
  command = plan

  variables {
    google_client_ids = [
      "541813254937-c1c2l129lhl3d7924613sur5r0dmkath.apps.googleusercontent.com",
      "645603112925-c1083jmk9hsiact66t2hott02ff75c3r.apps.googleusercontent.com",
    ]
  }

  assert {
    condition = !(
      length(var.google_client_ids) > 0 &&
      alltrue([for id in var.google_client_ids : startswith(id, "645603112925")])
    )
    error_message = "Listing both live clients must be allowed."
  }
}
