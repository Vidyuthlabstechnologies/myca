# Stakethread link (releases 0 and 1)

MyCA is the books, GST and payroll engine behind Stakethread. The plan and the shared contract are in the
"One platform: Stakethread with MyCA inside" Doc (tab "Contract for the builders"). This file records what the
cloud API does and the choices where the contract left a gap. Everything is off unless `MYCA_LINK_ISSUER` is set.

## Environment

| Variable | Meaning |
|---|---|
| `MYCA_LINK_ISSUER` | The only accepted `iss`, for example `https://stakethread.mldynamic.com`. Must be https. Unset turns `/v1/link` off (404). |
| `MYCA_LINK_JWKS_URL` | Where the RS256 public keys are. Default `<issuer>/.well-known/jwks.json`. |
| `MYCA_LINK_GOOGLE_CLIENT_IDS` | Stakethread's Google client ids, accepted for `ownerIdToken` only. |

## Calls (all take `Authorization: Link <jwt>`)

`POST /v1/link/session`, `PUT` and `DELETE /v1/link/companies/:id`, `GET /v1/link/companies/:id/overview`,
`POST /v1/link/overview`, `POST /v1/link/revoke`. Entitlement is not built (release 5).

A pass is checked for: `iss`, `aud` `myca-link`, RS256 with a published `kid`, `exp - iat` at most 60 seconds,
30 seconds of clock difference, a UUID `sub`, one use of each `jti`. Errors are `401 BAD_PASS` with a `reason`.

## Choices where the contract was silent

* **Setup answers** are top-level fields of `PUT`: `entityType` (`proprietor`, `partnership`, `llp`, `company`, `huf`, `trust`, `other`),
  `gstScheme` (`regular`, `qrmp`, `composition`, `none`), `deductsTds` (boolean), `tan` (required when `deductsTds`), `pf`, `esi` (booleans).
  All five must come together or `400 SETUP_INCOMPLETE`. `setupComplete` becomes true when they are saved. Repeat the `PUT` with them to confirm later.
* A repeat `PUT` for a company already linked to the same books answers `200` with the same `businessId`. `409 ALREADY_LINKED` is for a different pairing.
* `attach` makes the Stakethread person the same MyCA user as the Google owner (adds the identity to that user). If that person already has a MyCA user, they are made an owner of the books instead.
* A token from `/v1/link/session` carries one business. It is valid only while the company stays linked, and not after a `revoke` for that person.
  It may call `/v1/businesses/:id/<action>` for its own business and `POST /v1/me/consent`. Member and invitation management and everything else answer 403, another business answers 404.
* The `revoke` with role `none` also removes a CA or staff membership that a link session created. Owners are never removed.
* The overview picks the GST period of the earliest GSTR-3B that is not filed. `deadlines` keeps MyCA's `returnType`, `returnLabel`, `period`, `dueDate`, `daysUntil` and `level`, without `before_start` rows. `toSort` is the number of held invoices in the GST review.
* The overview needs the person to have accepted the privacy notice (`403 CONSENT_REQUIRED`), so the first call for a new person is a session, then the consent call with the session token.
