# MyCA — GCP Deployment Runbook

Automated deployment for the **marketing site** and **Windows installers**.
Everything after the one-time bootstrap is triggered by `git push`.

## Architecture

```
GitHub (Vidyuthlabstechnologies/myca, moved from varshinicb1/myca on 2026-10-13; the old URL redirects)
  │
  ├─ push to main, deploy/public/** ──► deploy-site ──► GCS site bucket ──► Cloud CDN
  │                                                                       └─► Global HTTPS LB ──► myca.in (+ www)
  ├─ tag vX.Y.Z ──► build-windows
  │                   ├─ build   (windows, contents: read, no cloud identity)
  │                   │    npm ci + electron-builder ──► NSIS + portable .exe + SHA256SUMS (workflow artifact)
  │                   └─ publish (ubuntu, the only job with contents: write + id-token: write)
  │                        verify SHA256SUMS ──► GitHub Release (.exe + SHA256SUMS)
  │                        ──► gs://<artifacts>/releases/vX.Y.Z/
  │                        ──► gs://<downloads>/downloads/{myca-setup.exe, myca-portable.exe, SHA256SUMS}
  │                            (always the highest archived version) ──► CDN purge of /downloads/*
  ├─ PR touching infra/** ─────────► terraform: check (fmt + validate) + read-only plan
  ├─ push to main, infra/** ───────► terraform: check + apply
  └─ every push/PR ────────────────► CI (platform suite + every sprint suite)

Auth: no service-account keys. GitHub OIDC ──► Workload Identity Federation:
  pool "myca-github"      (repository_id + refs/heads/main or refs/tags/v*) ──► gh-deployer SA
  pool "myca-github-plan" (repository_id + pull_request events)             ──► gh-planner SA (read-only)
Region: asia-south1 (Mumbai). Static origin bucket: ASIA multi-region.
```

**Roles:** Akhil = GCP owner (runs the bootstrap once). Everyone else = normal GitHub
contributors (push code, open PRs). Nobody needs GCP console access afterwards.

### What each CI identity can do

| Identity | Used by | Can |
|---|---|---|
| `gh-deployer` | `deploy-cloud`; with `manage_site` also `terraform` apply, `deploy-site`, `build-windows` publish | Always: push to the `myca-api` registry, `run.developer` on the `myca-api` service and actAs on its service account only (granted by `infra/cloud` through `deployer_service_account`). Only with `manage_site = true`: manage compute/LB, DNS, monitoring and Artifact Registry; create buckets; administer only the site, artifacts and downloads buckets (IAM conditions per bucket name). Reads and writes only the `root/` prefix of the state bucket. It holds no project-wide `iam.serviceAccountUser`, `run.admin`, `secretmanager.admin` or `storage.admin`. |
| `gh-planner` | `terraform` plan on pull requests | Read-only roles (`browser`, `compute.viewer`, `dns.reader`, `monitoring.viewer`, `artifactregistry.reader`, `storage.bucketViewer`, `iam.securityReviewer`) and read the `root/` prefix of the state bucket. It gets no basic `roles/viewer`, which would also let it read every object in every bucket. It cannot take the state lock, so PR plans run with `-lock=false` and never block an apply. |

Tokens are accepted only from the repository with the configured numeric ID. The deploy pool
also requires `refs/heads/main` or a `refs/tags/v*` ref; the plan pool requires a
`pull_request` event. Pull requests from forks get no OIDC token at all.

---

## Phase 0 — Akhil runs this once (≈10 minutes, Cloud Shell)

Prereqs Akhil already has as owner: a GCP **project** with **billing enabled**.

Open <https://console.cloud.google.com/cloudshell> (Terraform & gcloud are preinstalled),
then:

```bash
# 1. configure
gcloud config set project YOUR_PROJECT_ID

# 2. get the repo (or upload the infra/ folder) — replace with the real repo URL
git clone https://github.com/Vidyuthlabstechnologies/myca.git
cd myca/infra/bootstrap

# 3. the repository's numeric ID (survives renames; a deleted repo's name cannot hijack it)
gh api repos/Vidyuthlabstechnologies/myca --jq .id     # or ask the repo owner for it

# 4. one-time apply: APIs, state bucket, both WIF pools, deployer + planner SAs
terraform init
terraform apply \
  -var="project_id=YOUR_PROJECT_ID" \
  -var="github_repository_id=REPO_NUMERIC_ID"
```

**Sharing a project with another app.** Every name the bootstrap and `infra/cloud` create starts
with `myca` (pools, service accounts, secrets, the SQL instance, the log bucket), the project's
`_Default` log bucket is left alone, and the API's `cloudsql.client` is limited to the `myca`
instance. The marketing site (root module: load balancer, DNS, site buckets, uptime checks) is
off unless you pass `-var="manage_site=true"` to the bootstrap and set the GitHub variable
`MYCA_MANAGE_SITE=true`; until then the `terraform`, `deploy-site` and Windows publish jobs skip,
and `gh-deployer` holds no project-wide network, DNS, monitoring or registry admin.

If you will override any bucket name in the root module (`site_bucket_name`,
`artifacts_bucket_name`, `downloads_bucket_name`), pass the same names to the bootstrap:
the deployer's storage access is granted per bucket name.

Terraform prints the values you need next:

```
tf_state_bucket                  = "YOUR_PROJECT_ID-myca-tfstate"
workload_identity_provider       = "projects/123456789/locations/global/workloadIdentityPools/myca-github/providers/myca-github"
deploy_service_account           = "gh-deployer@YOUR_PROJECT_ID.iam.gserviceaccount.com"
plan_workload_identity_provider  = "projects/123456789/locations/global/workloadIdentityPools/myca-github-plan/providers/myca-github-plan"
plan_service_account             = "gh-planner@YOUR_PROJECT_ID.iam.gserviceaccount.com"
```

**Bootstrap state** stays in `infra/bootstrap/terraform.tfstate` on the machine that ran it.
Keep it (Cloud Shell's home directory persists). To move it into the state bucket, follow
the note in `infra/bootstrap/versions.tf`: it uses the `bootstrap` prefix, separate from the
root module's `root` prefix, so CI can never read, overwrite or destroy it.

That's Akhil's entire involvement. Nothing else in the GCP console is required.

---

## Phase 1 — one-time GitHub setup (repo owner)

**Repo → Settings → Secrets and variables → Actions → Variables** (not Secrets — no keys).
Every Terraform input comes from these variables (as `TF_VAR_*`), so CI is the single
source of truth: a value set only on someone's laptop is reverted by the next CI apply.

| Variable | Value | Used as |
|---|---|---|
| `GCP_PROJECT_ID` | `YOUR_PROJECT_ID` | `project_id` (required) |
| `GCP_REGION` | `asia-south1` | `region` (required) |
| `GCP_WIF_PROVIDER` | the `workload_identity_provider` output | deploy auth |
| `GCP_DEPLOY_SA` | the `deploy_service_account` output | deploy auth |
| `GCP_PROJECT_ID_US`, `GCP_API_REGION_US`, `GCP_WIF_PROVIDER_US`, `GCP_DEPLOY_SA_US` | the same four values for the US stack (its own project, `infra/cloud` applied with `-var-file=countries/us.tfvars` and state prefix `cloud-us`); empty until the US stack exists | `deploy-cloud` run by hand with country `US`, in the `production-us` environment |
| `GCP_WIF_PLAN_PROVIDER` | the `plan_workload_identity_provider` output | PR plan auth |
| `GCP_PLAN_SA` | the `plan_service_account` output | PR plan auth |
| `GCP_TF_STATE_BUCKET` | the `tf_state_bucket` output | state backend |
| `GCP_SITE_BUCKET` | `YOUR_PROJECT_ID-myca-site` | `site_bucket_name`, site deploys |
| `GCP_ARTIFACTS_BUCKET` | `YOUR_PROJECT_ID-myca-artifacts` | `artifacts_bucket_name`, release archive |
| `GCP_DOWNLOADS_BUCKET` | `YOUR_PROJECT_ID-myca-downloads` | `downloads_bucket_name`, download aliases |
| `GCP_URL_MAP` | `myca-site-lb-urlmap` | CDN purges |
| `GCP_DOMAIN` | `myca.in` (or empty to serve on the LB IP) | `domain_name` |
| `GCP_MANAGE_DNS` | `true` or `false` | `manage_dns` (required) |
| `MYCA_EARLY_ACCESS_URL` | the form address from Kit (free plan): the form's Publish, HTML embed, `action` value, such as `https://app.kit.com/forms/1234567/subscriptions`; empty hides the form | the MyCA US early-access form on `/us` pages, `deploy-site` |
| `GCP_CREATE_ARTIFACT_REGISTRY` | `true` or `false` | `create_artifact_registry` (required) |
| `GCP_ALERT_EMAIL` | an address, or empty to skip alerting | `alert_email` |
| `GCP_API_REGION` | the region `infra/cloud` was applied in, or empty until it is | hosted API deploys (`deploy-cloud`) |
| `CLOUD_RUN_MIN_INSTANCES`, `CLOUD_RUN_MAX_INSTANCES`, `CLOUD_RUN_CPU`, `CLOUD_RUN_MEMORY`, `CLOUD_RUN_CONCURRENCY` | optional; the rollout passes these to `gcloud run deploy` every time. Defaults match production: 1, 4, `1`, `512Mi`, 40 (staging: 0 and 2). Set one only to change the live service on purpose | hosted API deploys (`deploy-cloud`) |
| `MYCA_MANAGE_SITE` | `true` to run the root module (site, LB, DNS), empty to leave it off | `terraform`, `deploy-site`, Windows publish |
| `MYCA_CLOUD_URL` | the `api_url` output of `infra/cloud`, or empty for a local-mode app; a `v*` tag build refuses anything but an https address | Android release builds (`build-android`) |
| `MYCA_GOOGLE_SERVER_CLIENT_ID` | the web OAuth client id the hosted API accepts for Google sign-in, or empty | Android and iOS release builds (`build-android`, `build-ios`) |
| `MYCA_REQUIRE_LIVE_ON_RELEASE` | `true` to make a `v*` tag build refuse to ship while the deployed server is not in live mode; empty or anything else only prints the server's mode | Android release builds (`build-android`) |
| `MYCA_GOOGLE_IOS_CLIENT_ID`, `MYCA_GOOGLE_IOS_CLIENT_ID_US` | the iOS OAuth client ids for `com.mldynamic.myca` and `com.mldynamic.myca.us` (MyCA US); `build-ios` writes them into `Info.plist` and refuses a signed build without one | iOS builds (`build-ios`) |
| `MYCA_OIDC_CLIENT_ID` | the client id of a firm's own OpenID Connect provider, or empty | Android release builds (`build-android`) |
| `MYCA_CLOUD_URL_STAGING` | the https address of the staging API, or empty; needed only for a `test` Android build and the staging smoke | Android test builds (`build-android`, backend `test`), app smoke (`app-smoke`) |
| `MYCA_CLOUD_URL_US` | the https address of the US API (`production-us` stack, `us-central1`), or empty; used by the MyCA US iOS build (`app: us`) | iOS US builds (`build-ios`) |
| `MYCA_CI_RUNNER` | the runner label for CI and the Android build, `self-hosted` to use your own runner; empty means `ubuntu-latest` | CI (`ci`), Android builds (`build-android`) |

`GCP_MANAGE_DNS` and `GCP_CREATE_ARTIFACT_REGISTRY` must be `true` or `false`: an empty
value fails the plan instead of silently falling back to a default. `GCP_PROJECT_ID` and
`GCP_REGION` are validated as non-empty for the same reason.

The `deploy-site` workflow and the Terraform **apply** job use the **`production`** GitHub
Environment. Create it under Settings → Environments. The PR **plan** job deliberately has
no environment. Required reviewers on an environment are not available for private repos on
the free plan (see Hardening §3).

Then create the infrastructure (first run of the root module) — either push a change under
`infra/` to `main` and let the **Terraform** workflow apply it, or run it locally with the
same values as the GitHub variables:

```bash
cd infra
terraform init -backend-config="bucket=YOUR_PROJECT_ID-myca-tfstate"   # state goes under root/
terraform apply -lock-timeout=10m \
  -var="project_id=YOUR_PROJECT_ID" -var="region=asia-south1" \
  -var="domain_name=myca.in" -var="manage_dns=true" \
  -var="create_artifact_registry=true" -var="alert_email="
```

If you used a domain, copy the `dns_nameservers` output to your registrar's NS records, then
wait for the managed certificate to go `ACTIVE` (up to ~30 min).

---

## Google Cloud production (2026-11-10, replaces AWS)

The hosted API runs on Cloud Run in Mumbai again, in project `myca-prod-in` (billing account with the
Google Cloud credit). AWS ECS keeps serving the v1.0.0 app until a build pointing at Cloud Run is out;
after that, the AWS stack can be torn down. GCP started with an empty database (owner decision): no
data or keys were copied from AWS.

| Piece | Where |
|---|---|
| API | Cloud Run `myca-api`, https://myca-api-tvfsqs2oha-el.a.run.app (health: `/v1/health`) |
| Database | Cloud SQL Postgres 16 `myca` (db-g1-small, zonal, daily backups x14, PITR 7 days) |
| Secrets | Secret Manager, one secret per env var (`myca-books-key`, ...), generated by `infra/cloud` |
| Jobs | Cloud Scheduler `myca-api-daily` (21:00 IST) and `myca-api-weekly` |
| Alerts | Uptime check plus down/5xx/latency alerts to the owner's email |
| Site | Cloud Run `myca-site` (nginx, `deploy/site`), https://myca-site-tvfsqs2oha-el.a.run.app (`/privacy`, `/delete-account`), deployed by `deploy-site` |
| Terraform state | `gs://myca-prod-in-myca-tfstate` (`bootstrap/`, `cloud/`) |

Non-secret settings are in `infra/cloud/production.tfvars`. Optional keys (model, WAHA, SMS, email relay,
Quicko, Play) go in as `TF_VAR_*` or `-var`, never in that file. Apply from `infra/cloud`:

```bash
terraform init -backend-config="bucket=myca-prod-in-myca-tfstate"
terraform plan -out=plan -var-file=production.tfvars -var-file=countries/in.tfvars -var image=<current image> \
  -var alert_email=<owner email> -var deployer_service_account=gh-deployer@myca-prod-in.iam.gserviceaccount.com
terraform apply plan
```

The website runs as its own service account, `myca-site`, which holds no roles, and the deployer may
act as it. Without that, `deploy-site` fails with `iam.serviceaccounts.actAs` denied on the project's
default compute account. In `myca-prod-in` the account was first made by hand, so
`countries/in.tfvars` sets `site_service_account_exists = true` and Terraform adopts it. To make it by
hand in a project where Terraform has not been applied since:

```bash
gcloud iam service-accounts create myca-site --project myca-prod-in --display-name "MyCA website (Cloud Run)"
gcloud iam service-accounts add-iam-policy-binding myca-site@myca-prod-in.iam.gserviceaccount.com --project myca-prod-in \
  --member serviceAccount:gh-deployer@myca-prod-in.iam.gserviceaccount.com --role roles/iam.serviceAccountUser
gcloud run services update myca-site --project myca-prod-in --region asia-south1 \
  --service-account myca-site@myca-prod-in.iam.gserviceaccount.com
```

GitHub repository **variables** for `deploy-cloud` (API on every push to main) and `deploy-site`:

| Variable | Value |
|---|---|
| `GCP_PROJECT_ID` | `myca-prod-in` |
| `GCP_API_REGION` | `asia-south1` |
| `GCP_WIF_PROVIDER` | `projects/541813254937/locations/global/workloadIdentityPools/myca-github/providers/myca-github` |
| `GCP_DEPLOY_SA` | `gh-deployer@myca-prod-in.iam.gserviceaccount.com` |
| `MYCA_CLOUD_URL` | `https://myca-api-tvfsqs2oha-el.a.run.app` (Android builds) |

No GitHub **secrets** are needed for Google Cloud or Android: CI signs in with Workload Identity
Federation. The Android upload key lives in Secret Manager as four secrets that Terraform creates empty
(`myca-android-keystore-base64`, `myca-android-keystore-password`, `myca-android-key-alias`,
`myca-android-key-password`); add each value once in the console (Secret Manager > secret > New version).
Only `gh-deployer` can read them, and only from `main` or `v*` tags. Play uploads use a short-lived token
for `gh-deployer`, so invite `gh-deployer@myca-prod-in.iam.gserviceaccount.com` in Play Console > Users and
permissions with release rights instead of creating a key; `PLAY_SERVICE_ACCOUNT_JSON` is no longer read.

Leave `MYCA_MANAGE_SITE` unset: the root module's load balancer is not used. The AWS deploy workflow
(`deploy-aws`) has been removed; production runs on Cloud Run.

### Staging (test) backend

Testers use a separate stack built from the same `infra/cloud` module with `environment = "staging"`.
Every name gets the `myca-staging` prefix, so it can live in `myca-prod-in` beside production or in a
project of its own, and it shares no database, secret, bucket, job or OAuth client with production:

| Piece | Production | Staging |
|---|---|---|
| API (Cloud Run) | `myca-api` | `myca-staging-api`, address in the `api_url` output after the first apply |
| Database (Cloud SQL) | `myca` | `myca-staging` |
| Secrets | `myca-books-key`, ... | `staging-myca-books-key`, ... (generated separately) |
| Documents bucket | `<project>-myca-documents` | `<project>-myca-staging-documents` |
| Image registry | `myca-api` | `myca-staging-api` |
| Jobs | `myca-api-daily`, `myca-api-weekly` | `myca-staging-api-daily`, `myca-staging-api-weekly` |
| Terraform state | `gs://<bucket>/cloud` | `gs://<bucket>/cloud-staging` |
| Site, Android release secrets | yes | no |

A staging plan fails unless `provider_mode` is `simulated` or `dry-run`, and fails on any setting that
could file, pay or send anything real: channel pulls, WAHA, Meta WhatsApp, SMS, the email relay, the
model key, GSP keys, Play products or a Play service account. The server checks the same list again at
start-up (`cloud/src/environment.mjs`). Production refuses `test_phones`. `infra/cloud/tests` checks all
of this with mocked providers (`terraform -chdir=infra/cloud test`, run by the `terraform` workflow).

Apply from `infra/cloud` with the staging state prefix, starting from `staging.tfvars.example`. Create
a separate Google OAuth web client for staging and put its id in `google_client_ids`. The test sign-in
code goes in as a variable, never in the file:

```bash
cp staging.tfvars.example staging.tfvars
terraform init -reconfigure -backend-config="bucket=myca-prod-in-myca-tfstate" -backend-config="prefix=cloud-staging"
TF_VAR_test_code=<six digits> terraform plan -out=staging.plan -var-file=staging.tfvars \
  -var image=<current image> -var deployer_service_account=gh-deployer@myca-prod-in.iam.gserviceaccount.com
terraform apply staging.plan
```

Run `terraform init -reconfigure` again with only `bucket=...` before you go back to production.

GitHub repository **variables** that turn on the staging rollout:

| Variable | Value |
|---|---|
| `GCP_PROJECT_ID_STAGING` | the staging project (`myca-prod-in` when it lives beside production); empty keeps the staging job off |
| `GCP_API_REGION_STAGING`, `GCP_WIF_PROVIDER_STAGING`, `GCP_DEPLOY_SA_STAGING` | only when staging is in its own project; empty uses the production values |
| `MYCA_CLOUD_URL_STAGING` | the staging `api_url` output, for `test` Android builds and the nightly app smoke |

Sandbox (`myca-sandbox`, all five country apps from `develop`, test data only; set up once with
`scripts/sandbox-cloud-setup.sh` in Cloud Shell, see `docs/release/SANDBOX-APKS.md`). The
**Deploy the sandbox (develop)** workflow has working defaults. Set these optional variables only
to move it:

| Variable | Value |
|---|---|
| `GCP_SANDBOX_PROJECT_ID`, `GCP_SANDBOX_REGION` | where `myca-sandbox` runs; default `myca-prod-in`, `asia-south1` |
| `GCP_SANDBOX_WIF_PROVIDER`, `GCP_SANDBOX_DEPLOY_SA` | the sandbox-only identity pool provider (admits `develop` only) and `myca-sandbox-deployer`; defaults are what the setup script creates |
| `MYCA_SANDBOX_URL` | the sandbox address; default `https://myca-sandbox-tvfsqs2oha-el.a.run.app` |

Create a `staging` GitHub environment. With staging on, a push to `main` runs the hosted API suite,
rolls out to staging, and checks that `/v1/health` reports `environment: staging` and that `/v1/plans`
answers. Production rolls out only after that passes (`cloud-run-rollout.yml` does both). To approve
production by hand, add required reviewers to the `production` environment.

Smoke staging after the first apply: `/v1/health`, `/v1/plans`, Google sign-in with the staging client,
a test phone with its code, create a business, create an invoice.

### Roll back the hosted API

Each deploy is a new Cloud Run revision, and the previous one stays available. Send all traffic back to
the last good one:

```bash
gcloud run revisions list --service myca-api --project myca-prod-in --region asia-south1
gcloud run services update-traffic myca-api --project myca-prod-in --region asia-south1 \
  --to-revisions <last good revision>=100
```

While traffic is pinned to a revision, a new deploy creates its revision but sends it no traffic. Once the
fix is merged and deployed, hand traffic back to the newest revision:

```bash
gcloud run services update-traffic myca-api --project myca-prod-in --region asia-south1 --to-latest
```

Migrations run when a revision starts and are never undone, so a rollback changes the code, not the
schema. Staging is the same with `myca-staging-api`.

### Release the Android app to a Play track

| Step | What to do |
|---|---|
| Once | Create the app in Play Console, upload the first bundle by hand (Play requires it), invite `gh-deployer@myca-prod-in.iam.gserviceaccount.com` with release rights, and add the upload key to Secret Manager (above) |
| Choose the track | Set the repository variable `PLAY_TRACK` to `internal`, `alpha` (closed testing), `beta` (open testing) or `production`. `PLAY_RELEASE_STATUS` is `draft` unless set to `completed` |
| Build and upload | Push a tag `vX.Y.Z` from `main`. **Build Android app** refuses the tag unless `MYCA_CLOUD_URL` is https, `MYCA_GOOGLE_SERVER_CLIENT_ID` is set and the upload key can be read, and reads the deployed server to refuse it if the app's Google client id is not one the server accepts or the app would call a different address. It signs with the upload key, checks the permissions against `mobile/android/permissions.txt`, attaches the APK and bundle to the GitHub Release, and uploads the bundle to the track. The version name is the tag; the version code is the workflow run number, so it always increases |
| Roll out | In Play Console, open the draft release on that track, add release notes and start the rollout. To move a build to the next track, promote it in Play Console instead of building again |
| Test build for staging | Actions, **Build Android app**, *Run workflow* on `main` with backend `test`. It talks to `MYCA_CLOUD_URL_STAGING` and installs beside the live app as MyCA Test. It is never uploaded to Play: download the `myca-android` artifact |

The upload job runs in the `production` GitHub environment, so required reviewers on that environment
also gate every Play upload.

### Play reviewer sign-in

Play Console's App access section needs a way for Google's reviewer to sign in without SMS or a Google
account. Production turns on one reviewer number with a fixed code: it sees only demo businesses and
cannot join a real one (`cloud/src/test-sign-in.mjs`). Pick a number nobody uses and a six-digit code
that is not a pattern, keep both in the vault entry "MyCA Play reviewer", and apply with:

```bash
TF_VAR_reviewer_code=<six digits> terraform plan -out=plan -var-file=production.tfvars -var-file=countries/in.tfvars \
  -var reviewer_phone=<+91 number> -var image=<current image> -var alert_email=<owner email> \
  -var deployer_service_account=gh-deployer@myca-prod-in.iam.gserviceaccount.com
terraform apply plan
```

The plan fails unless both are given, the number is an Indian mobile, and the code is six digits that
are not 000000, 111111, 123456, 654321 or 999999: the server refuses anything else and the new revision
would not start. Then paste the number and code into Play Console > App content > App access, with the
instructions in `docs/release/PLAY-LISTING.md` section 4. Leave it on while the app is on Play, because
Google reviews every update and not only the first. To turn it off, apply again without `reviewer_phone`
and `TF_VAR_reviewer_code`; to change the code, apply with the new one and update App access.

### Rotate a secret

The server reads each secret's `latest` version when an instance starts, so every rotation ends with a
redeploy: re-run **Deploy hosted API**, or `gcloud run deploy myca-api --image <current image>`.

| Secret | How |
|---|---|
| `MYCA_TOKEN_SECRET` | `terraform apply -replace=random_password.token_secret`, then redeploy. Every access token stops at once and the apps fetch a new one with their refresh token, so nobody is signed out; to sign everyone out as well, revoke the devices (`docs/operations/INCIDENT-RESPONSE.md`). The rotation also voids what was hashed with the old secret: sign-in codes already sent, pending invitations, every inbound connection key and unused two-step recovery codes. Tell owners to resend invitations and create their inbound keys again |
| Generated by Terraform (`MYCA_JOB_TOKEN`, `MYCA_INBOUND_RELAY_TOKEN`, `MYCA_WHATSAPP_VERIFY_TOKEN`, `MYCA_WAHA_WEBHOOK_SECRET`) | `terraform apply -replace=random_password.<name>` with the production variables. The same apply updates the scheduler jobs' job token. Then give the new value to the outside caller: the email relay (`inbound_relay_token` output, `wrangler secret put INBOUND_RELAY_TOKEN`), Meta (`whatsapp_verify_token`) or WAHA (`waha_webhook_secret`) |
| Database password | `terraform apply -replace=random_password.db` changes the user's password and `MYCA_DATABASE_URL` together. Redeploy straight away: new connections fail until the new revision is up |
| `MYCA_BOOKS_KEY` | Never replace it on its own: every business's books, each shared copy and every authenticator key are sealed with it. Follow "Change the books key" below |
| `MYCA_CONNECTOR_KEY` | Never replace it on its own: each business's saved logins for connected services (the sales channels, the GST portal and Quicko sessions) are sealed with it and cannot be read afterwards. Replace it only when it has leaked, with `terraform apply -replace=random_password.connector_key`, and tell every business to connect its services again |
| Provider keys (model, WAHA, SMS, email relay, GSP, Play service account) | Revoke the old key at the provider first, then apply with the new value as `TF_VAR_*` |
| Android upload key | Ask Google Play for an upload key reset, then add a new version of each of the four `myca-android-*` secrets in Secret Manager |

What a leaked secret means for users, and who must be told, is in `docs/operations/INCIDENT-RESPONSE.md`.

### Change the books key

`cloud/src/reseal.mjs` (`npm run reseal` in `cloud/`) opens every row of `books` and `shared_books` and
every authenticator key in `user_totp` with the old key and seals it with the new one, in one
transaction: either every row moves or none does. Without `--apply` it only reports. It reads
`MYCA_DATABASE_URL`, the old key from `MYCA_BOOKS_KEY` and the new key from `MYCA_BOOKS_KEY_NEW`,
prints counts and never a key. A row already under the new key is left alone, so it can be run again.

Do this in a maintenance window. Between step 3 and step 5 an instance holds one key while a row is
under the other, and it answers with an error instead of opening the books; nothing is lost.

1. Take a backup: `gcloud sql backups create --instance <instance>`.
2. Note the current version number of `myca-books-key` (`gcloud secrets versions list myca-books-key`),
   then `terraform apply -replace=random_password.books_key` with the production variables. That adds
   the new key as the latest version and leaves the old version enabled.
3. Create a one-off Cloud Run job from the image the API is running, with the API's service account
   and Cloud SQL instance, and run it once to see the report:

   ```
   gcloud run jobs create myca-reseal --region <region> --image <current API image> \
     --service-account myca-api@<project>.iam.gserviceaccount.com \
     --set-cloudsql-instances <instance connection name> \
     --set-secrets MYCA_DATABASE_URL=myca-database-url:latest,MYCA_BOOKS_KEY=myca-books-key:<old version>,MYCA_BOOKS_KEY_NEW=myca-books-key:latest \
     --command node --args src/reseal.mjs
   gcloud run jobs execute myca-reseal --region <region> --wait
   ```

   The log shows one JSON line with `rows`, `resealed`, `sealedForTheFirstTime` and
   `alreadyUnderNewKey` for each table, and "Nothing was changed". If it stops with "could not be
   opened with this key", the old version number is wrong; nothing was written.
4. Write: `gcloud run jobs update myca-reseal --region <region> --args src/reseal.mjs,--apply`, then
   execute it again. The log ends "Every row now opens with the new key."
5. Redeploy the API so that every instance starts with the new key, and check `/v1/health` and one
   business in the app.
6. Execute the job once more. A business created or an authenticator set up by an old instance during
   the window is moved now; a clean run reports `resealed: 0` everywhere.
7. Destroy the old version (`gcloud secrets versions destroy <old version> --secret myca-books-key`)
   and delete the job (`gcloud run jobs delete myca-reseal --region <region>`). Every backup
   taken before step 4, the one from step 1 included, opens only with the old key. If the key leaked,
   destroy it and take a fresh backup now. If it did not, the old version can stay disabled instead of
   destroyed until those backups have aged out.

Staging uses the same steps with the `staging-` secret prefix and the `myca-staging-api` account.

### Who holds which key

Sandbox and live provider keys sit in separate TEST and LIVE slots; going live is changing `provider_mode`. See [docs/release/GO-LIVE.md](docs/release/GO-LIVE.md) for the slots, the startup checks, the nightly sandbox smoke test and the go-live checklist.

Keys never go in chat, in the repository, in GitHub secrets or in plain workflow variables.

| Key | Lives in | Read by |
|---|---|---|
| Server secrets (token secret, books and connector keys, job and relay tokens, database URL) | Secret Manager in `myca-prod-in`, one secret per variable, generated by `infra/cloud`. Staging's have the `staging-` prefix | The `myca-api` (or `myca-staging-api`) service account only |
| Provider keys (model, WAHA, SMS, email relay, GSP, Play service account) | Secret Manager, given to Terraform as `TF_VAR_*` when applying | The API's service account |
| Staging test sign-in code | Secret Manager `staging-myca-test-code`; the value is also in the vault entry "MyCA staging test phones" (`docs/release/TESTER-GUIDE.md`) | `myca-staging-api` |
| Play reviewer sign-in code | Secret Manager `myca-reviewer-code`, from `TF_VAR_reviewer_code`; the value is also in the vault entry "MyCA Play reviewer" and in Play Console App access | `myca-api` |
| Terraform state, which holds every generated secret | `gs://myca-prod-in-myca-tfstate` (`bootstrap/`, `cloud/`, `cloud-staging/`) | People with owner access to the project |
| Android upload key and its passwords | Secret Manager: the four `myca-android-*` secrets. The original keystore stays offline at `D:\keys\myca` | `gh-deployer`, only from `main` or `v*` tags |
| Play publishing | No key: a short-lived token for `gh-deployer`, invited in Play Console | The `play` job of **Build Android app** |
| Google Cloud access from CI | No key: Workload Identity Federation for this repository, from `main` or `v*` tags (pull requests get the read-only planner) | `deploy-cloud`, `deploy-site`, `build-android`, `terraform` |

## AWS hosted API and Play releases (previous production, 2026-11-09)

This was the production host until the move to Google Cloud on 2026-11-10. It stays up only until a build
pointing at Cloud Run is out and the owner decides the teardown; do not build on it. Its keys:

| Key | Lives in | Read by |
|---|---|---|
| Server secrets (token, books and connector keys, database URL, job token) | AWS SSM SecureString under `/myca/api/*`, generated by Terraform | the ECS task |
| Quicko (Sandbox) API key and secret, test pair now and live pair for production | AWS SSM `/myca/api/MYCA_GSP_API_KEY` and `/myca/api/MYCA_GSP_API_SECRET` (Terraform `gsp_api_key`, `gsp_api_secret`, `gsp_environment`) | the ECS task |
| Play service account JSON for the server (subscription checks) | AWS SSM `/myca/api/MYCA_PLAY_SERVICE_ACCOUNT_JSON` | the ECS task |
| Play uploads | no key: a short-lived token for `gh-deployer` (invite it in Play Console) | `build-android` `play` job |
| Android upload keystore and its passwords | Secret Manager in `myca-prod-in`: `myca-android-keystore-base64`, `myca-android-keystore-password`, `myca-android-key-alias`, `myca-android-key-password`; the original file stays offline at `D:\keys\myca` | `build-android` |
| AWS access for deploys | no stored key: GitHub OIDC assumes the role in `AWS_DEPLOY_ROLE_ARN` | `deploy-cloud` |
| Terraform state (holds every generated secret) | `D:\keys\myca\aws-state\terraform.tfstate` on the owner's PC | `deploy-aws.ps1` |

GitHub variables (Settings → Secrets and variables → Actions → Variables) for the AWS deploy
and the Play upload:

| Variable | Value | Used by |
|---|---|---|
| `AWS_DEPLOY_ROLE_ARN` | the IAM role GitHub assumes; empty keeps `deploy-cloud` off | `deploy-cloud` |
| `AWS_REGION` | `ap-south-1` (default) | `deploy-cloud` |
| `AWS_ECR_REPOSITORY` | `myca-api` (default) | `deploy-cloud` |
| `AWS_ECS_CLUSTER` | the ECS cluster of the Express service (`default` if unset) | `deploy-cloud` |
| `AWS_ECS_SERVICE` | the ECS service name; empty keeps `deploy-cloud` off | `deploy-cloud` |
| `MYCA_API_URL` | the public https address, checked at `/v1/health` after a rollout | `deploy-cloud` |
| `PLAY_TRACK` | `internal`, `alpha` (closed testing), `beta` or `production`; empty keeps uploads off | `build-android` `play` job |
| `PLAY_PACKAGE` | `com.mldynamic.myca` (default) | `build-android` `play` job |
| `PLAY_US_TRACK` | Track for the separate MyCA US app; empty keeps its uploads off | `build-android` `play` job |
| `PLAY_US_PACKAGE` | `com.mldynamic.myca.us` (default) | `build-android` `play` job |
| `PLAY_RELEASE_STATUS` | `draft` (default; you press release in Play Console) or `completed` | `build-android` `play` job |

The deploy role trusts `token.actions.githubusercontent.com` for
`repo:Vidyuthlabstechnologies/myca:environment:production` only, and may push to the
`myca-api` ECR repository, call `ecs:DescribeServices`, `ecs:DescribeTaskDefinition`,
`ecs:RegisterTaskDefinition`, `ecs:UpdateService`, and pass the task's execution and task
roles (`iam:PassRole` on those two ARNs only). Both workflows run on GitHub Actions minutes:
`deploy-cloud` on each merge to `main` that touches the server, `play` on each `v*` tag.

### WhatsApp gateway on Google Cloud (production)

`infra/cloud/whatsapp.tf` builds the unofficial WhatsApp gateway (WAHA Core) when
`enable_whatsapp_gateway = true` (production only, leave `waha_url` empty). It creates one
`e2-small` VM in `gateway_zone` with a static IP, a separate session disk with daily snapshots,
Caddy for https on `<ip>.sslip.io` (no domain needed), no ssh port, and gives the API the address,
key and webhook secret itself. Cost is roughly 1,000 rupees a month. Staging refuses it.

1. Use a spare WhatsApp number on a phone you keep, never the main or business number (WhatsApp can
   ban numbers it thinks are automated).
2. `terraform apply` (with the production variables plus `enable_whatsapp_gateway = true`). The VM
   needs about two minutes to boot and get its certificate.
3. Read the dashboard password: `terraform output -raw whatsapp_gateway_dashboard_password_secret`
   gives the secret id, then `gcloud secrets versions access latest --secret=<id>`. The user name is `myca`.
4. Open `<whatsapp_gateway_url>/dashboard`, sign in, open session `default`, and scan its QR from
   WhatsApp on the spare phone: Settings, Linked devices, Link a device.
5. Sign-in codes over WhatsApp are a separate switch: set `sms_provider = "whatsapp"` only after the
   chat works.

If the number is unlinked, open the dashboard and scan again. The session survives a VM replacement
because it is on its own disk.

### Optional services on AWS (2026-11-10)

`infra/aws` takes these as variables; an empty one leaves that service off and creates no
secret for it. Secrets land in SSM under `/myca/api/*`.

| Service | Terraform variables | What it turns on |
|---|---|---|
| WhatsApp through a WAHA gateway | `waha_url`, `waha_api_key`, `waha_session` | Chat on WhatsApp. Point WAHA's webhook at `<api>/v1/whatsapp/waha` with HMAC sha512 and the `waha_webhook_secret` output as its key, events `message` only |
| Sign-in codes | `sms_provider` (`whatsapp`, `twilio` or `msg91`), `sms_twilio_sid`, `sms_twilio_from`, `sms_twilio_token`, `sms_msg91_template_id`, `sms_msg91_authkey` | Phone sign-in beside Google. `whatsapp` needs `waha_url` |
| The AI model | `model_api_key`, `model_name` | The assistant answers in its own words instead of the built-in patterns |
| Email | `email_relay_url`, `email_from`, `email_relay_token` | Invoice and reminder emails through the relay in `email-relay/` |
| Channel pulls | `channel_pulls` (default `true`) | Nightly read-only pulls from Amazon, Shopify and Razorpay for businesses that saved their keys |
| Play subscriptions | `play_product_essentials`, `play_product_pro`, `play_product_assured` (only once a CA team is signed), `play_product_firm`, `play_service_account_json` | Paid plans; there is no free plan, so set these before the trial of the first users ends |

The live ECS Express service was made outside Terraform, so until it is imported these
values also have to be set on the service's task definition by hand.

## Phase 2 — day-to-day (no GCP access, no Akhil)

| I want to… | Do this |
|---|---|
| Update the site, privacy policy or deletion page | Edit `deploy/public/**`, commit, push to `main` → **Deploy site** builds `deploy/site` and rolls out Cloud Run `myca-site` |
| Ship a Windows build | `git tag v0.2.0 && git push origin v0.2.0` → GitHub Release with the installers and `SHA256SUMS`, archived to the artifacts bucket, and `/downloads/*` updated |
| Test a Windows build (no release) | Actions → **Build Windows installer** → *Run workflow* → download the `myca-windows` artifact (the publish job does not run) |
| Change cloud infra | Edit `infra/**`, open a PR (fmt/validate + read-only plan shown), merge to `main` (applied). `infra/cloud` is validated too but applied by hand, because it creates billable Cloud SQL and Cloud Run resources |
| Ship an Android build | The same `v*` tag runs **Build Android app**: APK and app bundle signed with the upload key from Secret Manager, attached to the release, and uploaded to the Play track in `PLAY_TRACK` (see "Release the Android app to a Play track") |
| Ship the hosted API | Merge to `main` touching `cloud/`, `platform/src/` or `sprints/` → **Deploy hosted API**: suite, image, staging roll-out and check (once `GCP_PROJECT_ID_STAGING` is set), then production roll-out and live health check. Skips until `GCP_WIF_PROVIDER` and `GCP_API_REGION` are set |
| Undo a bad API deploy | Send traffic back to the previous revision (see "Roll back the hosted API") |
| Verify code | Every push and PR runs **CI**: all four suites. **Nightly checks** rerun the Node suites against today's clock, run `scripts/rules-watch.mjs`, and open or close the issue "Nightly checks need attention" (`docs/operations/RUNBOOK.md`) |

### How a release is published

1. **build** (Windows, `contents: read`, no cloud identity) runs `npm ci` and
   `electron-builder`, checks Authenticode signatures when signing is configured, writes
   `SHA256SUMS` (`platform/scripts/sha256sums.mjs`) and uploads everything as a workflow artifact.
2. **publish** (Ubuntu, tag pushes only) is the only job holding `contents: write` and
   `id-token: write`, and it runs no package scripts. It:
   - rejects a tag that does not match `^v[0-9.]+$` (the tag reaches scripts only through `env`);
   - checks `sha256sum -c SHA256SUMS` and that the file covers every installer;
   - creates the GitHub Release with the installers and `SHA256SUMS`;
   - archives them to `gs://<artifacts>/releases/vX.Y.Z/`;
   - finds the **highest** archived version (`sort -V`), verifies its `SHA256SUMS`, and copies
     it to `gs://<downloads>/downloads/myca-setup.exe`, `myca-portable.exe` and `SHA256SUMS`
     (`Cache-Control: max-age=300`), so re-running an old tag never rolls the download back;
   - purges `/downloads/*` from Cloud CDN.

Publishes share the `release-publish` concurrency group and run one at a time. GitHub keeps
only the newest *pending* run in a group: if you push several tags within a minute or two,
re-run any publish that shows as cancelled. The download aliases still end at the highest
version.

### Download links (stable)

The site's **Download for Windows** button points at these CDN-backed paths, which always
serve the highest released version:

- `https://<domain>/downloads/myca-setup.exe` — NSIS installer
- `https://<domain>/downloads/myca-portable.exe` — portable executable
- `https://<domain>/downloads/SHA256SUMS` — checksums of the two files above

Check a download with `sha256sum -c SHA256SUMS --ignore-missing` (Linux/macOS) or compare
`Get-FileHash .\myca-setup.exe` (PowerShell) with the matching line. The GitHub Release carries
a `SHA256SUMS` for the versioned file names.

The buckets grant anonymous users `roles/storage.legacyObjectReader` (read an object by name,
no listing). Overwritten or deleted site files are kept as noncurrent versions for 7 days
(rollback window) and release archives for 30 days, then deleted.

---

## Hardening

### 1. Custom domain + managed TLS (activate)

1. Akhil (or the domain owner) points the domain's NS records at the `dns_nameservers`
   output, **or** sets an `A` record to the `load_balancer_ip` output and `GCP_MANAGE_DNS=false`.
2. Set repo variable `GCP_DOMAIN`, then push a trivial change under `infra/` (or run
   `terraform apply` locally with the same values). The managed cert is created automatically.
3. Wait for the certificate to become `ACTIVE` (up to ~30 min), then confirm:

   ```bash
   cd infra
   gcloud compute ssl-certificates describe "$(terraform output -raw ssl_certificate_name)" \
     --global --format="get(managed.status)"
   ```

   Requests to port 80 are 301-redirected to HTTPS; HTTP/3 is enabled.

The certificate name ends in a hash of its domain list. Changing the domains creates the new
certificate before the old one is destroyed, and HTTPS serves the new one once it is `ACTIVE`.
The uptime check probes port 443 with TLS and certificate validation, so it (and the alert, if
`GCP_ALERT_EMAIL` is set) reports failures until the certificate is `ACTIVE`.

### 2. Code signing the installer (optional)

Today the `.exe` is unsigned → users see a SmartScreen prompt. To sign, add two repo
**secrets** (Settings → Secrets and variables → Actions → Secrets) — no workflow change needed:

| Secret | Value |
|---|---|
| `CSC_LINK` | base64 of your `.pfx` (or a `data:` URL / file URL) |
| Quiet updates (no variable) | the installed app installs an update by itself only when the installer's Authenticode signature is valid, its certificate thumbprint is in `TRUSTED_SIGNER.thumbprints` in `platform/desktop/update-install.cjs`, and the subject CN equals `TRUSTED_SIGNER.commonName`. The list is empty until the certificate exists: add the thumbprint (and the exact CN) in that file and ship a signed build; the pin lives in the signed app, not in a setting, so nothing on GitHub or the machine can widen it |
| `CSC_KEY_PASSWORD` | the `.pfx` password |
| `APPLE_CERTIFICATE_BASE64`, `APPLE_CERTIFICATE_PASSWORD` | the Apple Distribution certificate with its key as a base64 `.p12`, and its password; without them the iOS build is unsigned |
| `APPLE_PROVISIONING_PROFILE_BASE64`, `APPLE_PROFILE_NAME`, `APPLE_TEAM_ID` | the App Store provisioning profile for `com.mldynamic.myca` (base64), its name, and the team id |
| `APPLE_PROVISIONING_PROFILE_BASE64_US`, `APPLE_PROFILE_NAME_US` | the App Store provisioning profile for `com.mldynamic.myca.us` (MyCA US, base64) and its name, for `build-ios` run with `app: us` |
| `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_API_KEY_BASE64` | an App Store Connect API key (App Manager) and its `.p8`; with them the signed IPA is uploaded to TestFlight |
| `MYCA_SMOKE_PHONE`, `MYCA_SMOKE_CODE` | one of the staging API's `MYCA_TEST_PHONES` and its `MYCA_TEST_CODE`; with `MYCA_CLOUD_URL_STAGING` they let `app-smoke` sign in to staging nightly. Never a production number: production refuses test phones |
| `MYCA_SMOKE_PHONE_2` | optional: a second staging `MYCA_TEST_PHONES` number (same code), so `app-smoke` also checks that one account cannot read another's business. Without it that check is skipped |

`electron-builder` signs whenever `CSC_LINK` is set (there is no `signExecutable` switch in
`platform/package.json`). When the secret is present the build job also checks every `.exe`
with `Get-AuthenticodeSignature` and fails unless the status is `Valid`.

### 3. Protect `main` and release tags (requires GitHub Pro on a private repo)

Branch protection, tag rulesets and required reviewers on environments are **not available
for private repos on the free plan** (the API returns HTTP 403: *"Upgrade to GitHub Pro or
make this repository public"*). Until then, anyone with write access can push to `main` or
push a `v*` tag, and either one obtains a `gh-deployer` token. Two options:

- **Recommended:** upgrade the org/account to **GitHub Pro** (~$4/user/month), then:

  ```bash
  gh api --method PUT repos/Vidyuthlabstechnologies/myca/branches/main/protection \
    --input .github/branch-protection.json -H "Accept: application/vnd.github+json"
  ```

  and add a tag ruleset limiting who can create `v*` tags, plus required reviewers on the
  `production` environment.

- Or make the repo public (only if you intend to open-source it).

The config in `.github/branch-protection.json` requires PRs, the two CI checks
(`Platform tests`, `Sprint engine tests`), linear history, and blocks force-pushes/deletions.
It deliberately keeps `enforce_admins: false` so the owner has an emergency bypass.

### 4. Supply chain

- Every action in `.github/workflows/` is pinned to a full commit SHA with its release
  noted beside it; `.github/dependabot.yml` proposes updates weekly.
- `infra/.terraform.lock.hcl` and `infra/bootstrap/.terraform.lock.hcl` pin the Google
  provider version and checksums; CI runs `terraform init -lockfile=readonly`. After changing
  a provider version, refresh them with
  `terraform providers lock -platform=linux_amd64 -platform=windows_amd64 -platform=darwin_arm64`
  in each module and commit the result.
- Every `npm ci`, in CI and in the API image, runs with `--ignore-scripts`, so no dependency's
  install script runs on a runner or in a build. Flutter fetches with `pub get --enforce-lockfile`.
- The API and site images start from base images pinned by digest (`cloud/Dockerfile`,
  `deploy/site/Dockerfile`); Dependabot proposes new digests weekly. Cloud Run deploys the pushed
  image by its digest, not by tag, so a re-pushed tag cannot change what runs.
- Each API rollout records a CycloneDX bill of materials (workflow artifact
  `myca-api-<environment>.sbom.cdx.json`) and a GitHub build-provenance attestation for the image
  digest. Each Windows and Android release attaches `myca-windows.sbom.cdx.json` or
  `myca-android.sbom.cdx.json` and attests the installers and app files. Check a download with
  `gh attestation verify <file> --repo Vidyuthlabstechnologies/myca`.
- Both Play listings upload with the short-lived `gh-deployer` token; there is no stored Play key.
  Invite `gh-deployer` to the US app in Play Console as well before setting `PLAY_US_TRACK`.
- `.github/workflows/codeql.yml` runs CodeQL (security-extended) on the JavaScript and on the
  workflows themselves for every push and pull request to `main` and `develop`, and weekly.
- No workflow uses `pull_request_target`; pull requests from forks get no secrets and no
  Google Cloud identity, because the deploy pool trusts only `main` and `v*` tags and the plan pool
  only grants the read-only planner.
- Owner settings that code cannot change: turn on secret scanning push protection (Settings >
  Code security), protect `v*` tags so only maintainers can create them (the deploy pool trusts any
  `v*` tag), and keep the Android upload key only in Secret Manager and the vault with Play App
  Signing on (#143).
- `platform/test/release-pipeline.test.mjs` checks these invariants (tag handling, job
  permissions, SHA pins, checksums, signing, aliases, WIF and IAM scope, state prefixes,
  Terraform inputs, install scripts, image digests, bills of materials, attestations, CodeQL,
  and this document's variable list) on every CI run.

### 5. Email relay (Cloudflare Worker)

`email-relay/` is deployed separately with Wrangler (see `email-relay/README.md`). It refuses
every send until `ALLOWED_FROM_DOMAIN` is set in `email-relay/wrangler.jsonc`, accepts at most
10 recipients per request, and returns `{ ok, id, messageId }`.

The same Worker receives mail for the per-business forwarding addresses: Email Routing on
`inbound_email_domain` sends a catch-all to the Worker, which posts attachments to
`/v1/inbound/email` with the `inbound_relay_token` output of `infra/cloud` (set it with
`wrangler secret put INBOUND_RELAY_TOKEN`, and `vars.MYCA_API_URL` to the API URL).

---

## Costs (asia-south1, low traffic)

| Item | Approx. |
|---|---|
| Global HTTPS LB + forwarding rules | ~$18–20 / month (fixed) |
| GCS site + artifacts | < $1 / month |
| Cloud CDN egress | cents at low traffic |
| Cloud DNS zone | ~$0.20 / month |
| Monitoring uptime check | free tier |

To cut the LB cost while traffic is low, you can serve the site from **Cloud Run** or
**Firebase Hosting** instead; the bucket + CDN + LB is the highest-performance option.

---

## Teardown

```bash
cd infra && terraform destroy -var="project_id=YOUR_PROJECT_ID" -var="region=asia-south1" \
  -var="domain_name=myca.in" -var="manage_dns=true" -var="create_artifact_registry=true" -var="alert_email="
cd bootstrap && terraform destroy -var="project_id=YOUR_PROJECT_ID" -var="github_repository_id=REPO_NUMERIC_ID"
```

(The state bucket has `force_destroy = false`; delete it manually if you truly want it gone.)

---

## Website on Cloudflare Pages (2026-11-23)

The public website (`deploy/public`) also publishes to Cloudflare Pages, at the free
`*.pages.dev` address, from `.github/workflows/deploy-pages.yml` on every push to `main` that
touches the site (or by hand: Actions, Deploy site (Cloudflare Pages), Run workflow). Cloud Run
(`deploy-site.yml`) keeps running alongside it until the owner switches the address people use.

`deploy/pages/build.mjs` turns the site into static files: it writes the real address into
canonical links, the sitemap and robots, puts the invite page under `/r/`, and writes
`_headers` (the same content security policy and security headers as
`deploy/site/default.conf.template`, read from it so the two cannot drift) and `_redirects`.
Pages serves `404.html` for missing pages and drops `.html` from addresses itself.

| Name | Kind | What it is |
|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | secret | The Cloudflare account that owns the Pages project |
| `CLOUDFLARE_API_TOKEN` | secret | An API token with Account, Cloudflare Pages, Edit only |
| `MYCA_PAGES_PROJECT` | variable, optional | Pages project name, default `myca-site`; created on first run |
| `MYCA_SITE_ORIGIN` | variable, optional | The address to put in canonical links once a custom domain is attached, such as `https://www.example.com`; default is the project's `pages.dev` address |
| `MYCA_EARLY_ACCESS_URL` | variable, optional | The US early-access form address, shared with the Cloud Run site |

Without the two secrets the workflow skips with a notice. Try it on a computer:

```bash
cd deploy && npm ci --ignore-scripts
node pages/build.mjs http://127.0.0.1:8788
npx wrangler pages dev --port 8788
node qa/check-site.mjs http://127.0.0.1:8788
```

---

## Out of scope (next milestones)

- **Firm backend** (PRD REQ-CA-001…015): Cloud Run + Cloud SQL + GCS document vault. The
  Artifact Registry repo (`myca`) is already provisioned for its images. The deployer no
  longer holds `run.admin`, `secretmanager.admin` or `iam.serviceAccountUser`; grant narrowly
  scoped roles when that work starts.
- **Local-first secrets vault** (Windows DPAPI) for GSP/NIC credentials.
