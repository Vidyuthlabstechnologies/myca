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

* **Setup answers** are top-level fields of `PUT`. Five fields always go together: `entityType` (`proprietor`, `partnership`, `llp`, `company`, `huf`, `trust`, `other`),
  `gstScheme` (`regular`, `qrmp`, `composition`, `none`), `deductsTds`, `pf` and `esi` (booleans). `tan` is a sixth field, sent only when `deductsTds` is true, and then it is required.
  If any of the five is missing the answer is `400 SETUP_INCOMPLETE`. `setupComplete` becomes true when they are saved. Repeat the `PUT` with them to confirm later.
* A repeat `PUT` for a company already linked to the same books answers `200` with the same `businessId`. `409 ALREADY_LINKED` is for a different pairing.
  A new `name`, `state` or `gstin` in the repeat is saved in the books and in the business record, and the answer lists the saved fields in `updated`. A value that does not pass the checks answers `400`.
* `DELETE` keeps the books. A later `PUT` with `mode` `create` for the same company, from a person who still owns those books, links the old books again with their setup answers. Anyone else gets new books, and the old books stay on record so their owner can still reconnect them once the new link is removed. `DELETE` also removes any CA, staff or co-owner membership the link created.
* `attach` makes the Stakethread person the same MyCA user as the Google owner (adds the identity to that user). If that person already has a MyCA user, they are made an owner of the books instead.
* A token from `/v1/link/session` carries one business. It is valid only while the company stays linked, and not after a `revoke` for that person.
  It may call `/v1/businesses/:id/<action>` for its own business and `POST /v1/me/consent`. Member and invitation management and everything else answer 403, another business answers 404.
* The `revoke` with role `none` also removes any membership a link session created, a CA, staff or a co-owner. The person who owned the books before the link, and the last owner, are never removed.
* Books created through a link start tracking returns on the day they are linked. Invoices dated earlier do not make earlier PF or PMT-06 months show as late, and those months are left out of `deadlines`.
* The overview picks the GST period of the earliest GSTR-3B that is not filed. For a quarterly (`qrmp`) company that period is the quarter, for example `Q3 2026-27`, and the figures are for the three months together: output tax, input credit and the amount to pay after set-off. For `composition` and `none` there is no GSTR-3B, so `gst` is null. `asOf` and every `daysUntil` count from the Indian date. `deadlines` keeps MyCA's `returnType`, `returnLabel`, `period`, `dueDate`, `daysUntil` and `level`, without `before_start` rows. `toSort` is the number of held invoices in the GST review.
* The overview needs the person to have accepted the privacy notice (`403 CONSENT_REQUIRED`), so the first call for a new person is a session, then the consent call with the session token.
