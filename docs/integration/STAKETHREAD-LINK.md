# Stakethread link (releases 0, 1 and 2)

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

## Release 2: daily books and saved drafts

All of it is off unless `MYCA_LINK_ISSUER` is set. A session token from `/v1/link/session` may call these on its own business.

* `POST /v1/businesses/:id/drafts` takes `name`, `args`, `sources`, `note` and `key`. `GET /v1/businesses/:id/drafts?state=open|posted|dropped|all` answers `{drafts, next}`, newest first, with `limit` and `cursor`.
  `POST /drafts/:draftId/preview` works the entry out again on today's books and answers the usual preview, with `preview.token` for `confirm`. `DELETE /drafts/:draftId` takes a `reason` (`400 REASON_REQUIRED` without one).
  A draft never changes a figure. Only tools that `propose` accepts can be drafted (`400 NOT_PROPOSABLE`). At most 200 are open for a company (`409 DRAFTS_FULL`). The same `key` returns the first draft. A closed month, a deleted customer or a changed bill shows in `blockers`.
  Posting the previewed token with `confirm` marks the draft `posted` in the same save. Making, previewing, posting and dropping a draft are in the books' change history (`draft.created`, `draft.previewed`, `draft.posted`, `draft.dropped`), which also lands in `audit_log`.
* `query` accepts two paged reads. `list_bills` takes `from`, `to`, `state` (`all`, `open`, `paid`, `cancelled`), `cursor` and `limit`. `list_parties` takes `kind` (`all`, `customer`, `supplier`), `search`, `cursor` and `limit`. Both answer `{data: {…, next, total}}`, 50 a page, 200 at most.
* Each person has their own waiting preview, so two people can preview and confirm at the same time. A preview still expires after 10 minutes and works once.
* **Choices where the contract was silent.**
  * Drafts live inside the books, not in a table, so making, posting and dropping are one save with the books and carry their own change history.
  * An agent session is a link pass with the optional claim `kind: "agent"` (`"person"` is the default). It is carried in the session token. `confirm` and `ask` answer `403 PERSON_NEEDED` for it, and `preparedBy.kind` on a draft is `agent`. If Stakethread names this differently, only the claim name changes.
  * Who may drop a draft: the owner or the CA any draft, staff only their own (`403 NOT_YOUR_DRAFT`). Staff cannot draft the tools only the owner or CA may propose (`403 OWNER_OR_CA_ONLY`). A CA with a shared-view copy of the books gets `403 SHARED_VIEW_READ_ONLY`.
  * A linked company stays on the Pro limits after the 14-day trial, because the trial rule would otherwise turn it read-only. Release 10 replaces this with the plan Stakethread sends.
* **Fixes after the first review of release 2.** A preview made from a draft remembers the draft. A confirm answers `409 DRAFT_NOT_OPEN` if that draft was already posted or dropped, so two people who previewed the same draft cannot both post it. Parked previews and open drafts keep their uploaded file. A new `import_bank` draft reads its file when it is made. `attach_document` reads the file named in its arguments. `exception_decide` works out the queue again before it looks for the exception. Drafts for salary and payroll tools are hidden from staff and CAs, in the list and by id (`404`), as `list_employees` is.
* **Access fixes.** A session never gets more than its pass says: a staff pass opens a staff session even for the first owner, and a pass never lowers an owner who owned the books first. A pass for an owner or an accountant needs `amr: ["mfa"]` only when that person turned two-step on in MyCA (`403 PASS_NEEDS_TWO_STEP`, on the session and on both overviews); otherwise it is not asked for. An agent sees no pay, whatever its role. An agent pass (`kind: "agent"`) reads the books (`snapshot`, `query`, the list of drafts) and saves drafts; every other route answers `403 PERSON_NEEDED`, including previewing, dropping, proposing, exporting and the privacy consent. Linking to books with a Google token needs a token issued in the last 10 minutes (`401 OWNER_TOKEN_STALE`), and books already joined to one Stakethread person refuse a second (`409 OWNER_LINKED_TO_ANOTHER_PERSON`). A CA cannot save a pay draft (`403 PAY_DRAFT_NOT_FOR_YOU`). A restored backup comes back with no waiting previews.
* **Added after the joined run.** `record_opening_balance` (`account` bank, cash or one of the company's own accounts, `amount`, `date`) posts once for each account against "Opening balance equity". `record_owner_money` (`kind` in, out or loan, `amount`, `date`, `paidBy` bank or cash) posts capital, owner drawings or "Loan from owner". Both go through `propose` and `confirm`, for the owner or the CA (staff `403 OWNER_OR_CA_ONLY`, an agent `403 PERSON_NEEDED`), refuse a closed month, and mark what they posted as waiting for a CA's check; `query` `list_owner_entries` lists them. `match_bank_line` takes `kind: "owner"` (with `ownerKind`) and the suggestions offer it. A supplier bill with no GSTIN previews no input credit, a repeated supplier bill number is a blocker in the preview, and a statement that reads no rows is refused (`NOT_A_BANK_STATEMENT`). `create_quote`, `convert_quote` and `add_recurring` take `partyState`. `GET /v1/businesses/:id/documents/:sha256` sends back the stored paper as a download for the owner, the CA and staff of that company only (`404` for any other company, `403 PERSON_NEEDED` for an agent). A paper sent through the link must be text, PDF, JPG or PNG by its first bytes (`415 FILE_TYPE_NOT_ALLOWED`) and at most 5 MB (`413 FILE_TOO_BIG`). Replies to a linked session leave out chat words such as `Say "match bank"` and `Reply "yes"`; the preview token is still in `preview.token`.
* **Fixes after the retest.** Chat words (`Say "..."`, `Reply "..."`) are removed only from the sentences MyCA writes (`reply`, `hint`, `summary`, `effects`, `blockers`); names, descriptions, notes, CSV and exports come back exactly as stored. `match_bank_line` with `kind` owner is for the owner or CA only, like `record_owner_money`. Opening balances and owner money refuse a date in the future (`DATE_IN_FUTURE`) or before 2000-01-01 (`DATE_TOO_OLD`). `correct_owner_entry` (`id`, then any of `amount`, `date`, `account`, `paidBy`, `kind`, `note`; owner or CA, by propose and confirm) reverses the old entry and posts the new one; both stay in `list_owner_entries`. `check_owner_entries` (`id` or `all`, optional `note`; CA only) clears "waits for your CA's check". The cash flow statement treats opening balances as opening cash and an owner's loan as owner money. A supplier bill number with no letters or digits counts as no number. A `partyState` that is not a two-digit GST state code (not `99`, not letters) is refused with `INVALID_STATE`.
* `POST /v1/link/overview` and the single overview add `needsYou`: `{drafts, exceptions, remindersDue, oldestAt}`. Counts and the oldest timestamp only, no names or amounts. `drafts` counts the open drafts the person may see.
