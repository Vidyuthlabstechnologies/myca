# Running `terraform plan` on production safely

Scope: the hosted API stack in `infra/cloud` (project `myca-prod-in`, Cloud Run service
`myca-api`). This page is about planning. Nothing here applies anything, and nobody
should apply from a laptop: apply runs from CI after review (see `DEPLOYMENT.md`).

## Why this needs care

The defaults in `infra/cloud/variables.tf` describe a new, empty project. A plan made
with defaults against production wants to destroy the deployer IAM (`gh-deployer`
push, `run.developer`, `actAs`), the alerts and the release-secret access, and it
empties `google_client_ids`, which makes the server refuse Google sign-in. So a plan
only means something when it is made with the real values in
`infra/cloud/production.tfvars` (copy of `production.tfvars.example`, git-ignored).

## Steps

```sh
cd infra/cloud
cp production.tfvars.example production.tfvars   # then replace every REPLACE_ME

terraform init -input=false -lockfile=readonly \
  -backend-config="bucket=myca-prod-in-myca-tfstate"     # prefix "cloud" is set in versions.tf

terraform plan -var-file=production.tfvars -input=false \
  -lock-timeout=5m -out=prod.plan -no-color | tee prod-plan.txt
```

- Backend: GCS bucket `myca-prod-in-myca-tfstate`, prefix `cloud`. The site uses the
  `root/` prefix and bootstrap uses local state; do not point this at either.
- `-lock-timeout=5m` waits for a running apply instead of failing or, worse, using
  `-lock=false`. Use `-lock=false` only for the read-only planner identity
  (`gh-planner`), which cannot take the lock.
- Secrets go in as `TF_VAR_...` environment variables (listed at the bottom of the
  tfvars example), never into the file. A secret left at the default `unset` would be
  planned as a rotation.
- Do not run `terraform apply prod.plan` as part of this procedure.
- Delete `production.tfvars`, `prod.plan` and `prod-plan.txt` when done; they can
  contain sensitive values.

## What a clean plan must not contain

Read the plan top to bottom. It is not clean if any of these appear:

- Any `destroy` or `replace` (`-/+`) of a stateful resource: the Cloud SQL instance,
  the documents bucket, the Secret Manager secrets or their versions, KMS keys.
- Any removal of IAM for `gh-deployer@myca-prod-in.iam.gserviceaccount.com`, the alert
  policies or notification channel, or `secretAccessor` on the release secrets.
- A change to `google_client_ids` (both Web clients must stay), `min_instances` (1) or
  `max_instances` (4).
- A changed or rotated secret value, or `provider_mode`, `deletion_protection`,
  `sql_availability_type` or `db_tier` changing when nobody meant to.
- A change to the container image. It is ignored on purpose (`ignore_changes`); CI
  rolls images out. If the image shows, `image` in your tfvars is wrong, but the
  plan is still not applied.

If the only differences are the known pending changes below, the plan is as expected
for today. Anything else is a stop.

## Known pending changes to review before any apply

With the real values, the plan currently still wants to:

Add:

- the site service account (`myca-site`) and its `actAs` grant for the deployer (if
  it wants to create the account itself, check `site_service_account_exists`: it is
  `true` when the account already exists in the project, as it does in India's)
- the `sandbox_smoke` Cloud Scheduler job
- a regional logging bucket
- an alert policy
- `country_residency` (`terraform_data`, no cloud effect: it only checks the region
  is inside the country)

Update in place:

- the `api` and `site` Cloud Run services
- the logging bucket
- the log sink

Each of these needs a human to read the diff and decide before any apply. In
particular check that the in-place updates to the `api` and `site` services do not
alter scaling, env, secrets or the image, and that the logging bucket and sink changes
do not shorten retention or redirect logs. Update this list whenever the plan changes.
