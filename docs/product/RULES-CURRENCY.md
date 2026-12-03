# Keeping the statutory rules current

| | |
|---|---|
| Version | 1.0, 13 October 2026 |
| Applies to | Every figure under `sprints/statutory-rules/src/rules/` for India and the United States |
| Related | [ADR-0002](../architecture/decisions/0002-statutory-values-are-dated-rules.md), `rules_status` tool, the partner CA firm's validation page (`docs/partner/architecture-review.html`) |

## 1. The rule

MyCA never computes a statutory figure from anything but a dated rule record. A record
has an id, a value, the dates it is in force, the act and section, the source it was read
from, and the attestations it has collected. A change in law is a **new record** with new
dates; nothing is edited and nothing is deleted. A date outside every record's window
fails closed (`RULE_NOT_IN_FORCE`), so a missing update shows up as a refusal, never as
a stale number.

Every figure a user sees that comes from a record with no `verified` attestation carries
the words "your CA has not reviewed yet" (or "a CPA has not reviewed yet" for a US
business). Attestation is the partner firm's job; adding records is engineering's.

## 2. What to watch, and when

| Family | Rule ids | Official source to read | When it changes |
|---|---|---|---|
| GST rates, thresholds, set-off, interest, late fee, ITC blocks, e-way bill | `gst.*` | CBIC notifications (central tax and rate), CGST Rules | After each GST Council meeting; notifications usually within two weeks |
| TDS sections, rates, thresholds, no-PAN rate | `tds.*` | Finance Act, CBDT circulars | Budget on 1 February; Finance Act by 31 March; effective 1 April |
| Income tax slabs, rebate, surcharge, cess | `income-tax.*` | Finance Act First Schedule; Income-tax Act 2025 | Same as TDS |
| Tax audit and presumptive limits | `audit-threshold.*` | Finance Act amendments to the 2025 Act ss.58 and 63 | Same as TDS |
| Return due dates, QRMP day by state, rollover | `due-date.*` | CBIC and CBDT extension notifications | Any month; check after each notification |
| Gazetted holidays | `holiday.*` | DoPT Office Memorandum for the next calendar year | Published each July; **add the next year before December** |
| Provident fund and state insurance | `payroll.epf.*`, `payroll.esi.*` | EPFO and ESIC circulars; Code on Social Security 2020 rules | Rare; check quarterly |
| Professional tax by state | `payroll.pt.<state>` | Each state's commercial tax department | State budgets in February and March; effective 1 April |
| US federal information reporting (1099-NEC threshold) | `us.federal.*` | IRS General Instructions for Certain Information Returns; the annual inflation adjustment revenue procedure | October or November each year |
| US state sales tax due dates | `us.salestax.due.<ST>` | Texas Comptroller; California CDTFA; the department of revenue of any new state | Rare; check when a state is added and each January |

## 2a. The pages are watched every night

`scripts/rules-sources.mjs` reads the official sources listed in `scripts/rules-sources.json`
and compares them with the last accepted reading in `scripts/rules-sources.seen.json`. News
feeds, RSS, notice links and news paragraphs (the GST portal, the income tax e-filing portal,
the EPFO home page) are read item by item, and each item not yet accepted is named. Other
pages are stripped to text and compared by fingerprint. The nightly workflow runs it; anything
changed, and any source nobody has accepted yet, fails the job until a person reads it, drafts
the change if the law changed, and runs the script with `--accept`. The watcher changes no
figure.

A blank page, an unfilled template, a refusal or an empty feed is reported as unreadable,
never as unchanged, and the report names the rule families no readable source covers. Known
limit, checked on 3 December 2026: the CBIC notifications site, the CBDT site and the DoPT
holidays page cannot be read by the script (failed, refused or blank). The other sources still
cover GST and income tax news; `holiday.*` has only the monthly check in section 3.

## 2b. From detection to a deployed figure

1. **Detected.** The nightly job names the new item.
2. **Drafted.** A person reads the official text and writes a file under
   `sprints/statutory-rules/pending/` holding the new records, the documents, the note people
   see, and the questions for the CA. Figures are copied from the official text, never
   generated. The pull request is merged: no figure changes, and every screen that uses the
   old rule from the change date says an update is waiting.
3. **Approved.** The CA reads `node scripts/rules-approve.mjs show <id>`. On their approval,
   `node scripts/rules-approve.mjs approve <id> --by "name" --on date` moves the records into
   `sprints/statutory-rules/data/` with their attestation.
4. **Deployed.** Merging that to main deploys the API. Nothing else is needed.

Engineering support a change needs (such as working out a month in two parts) ships with the
draft, so approval is a data change only.

## 3. The monthly check

1. Run `rules_status` (from chat: "rules status", or `node -e` against
   `platform/src/rules-status.mjs`). It lists, per family, how many records are in force
   today, the latest effective date, what is covered until when, any rule id with nothing
   in force, and any record ending within ninety days with no successor.
2. For each family marked "needs attention", read the official source in the table above
   and add the new dated record. Keep the previous record; set its `effectiveTo` only if
   it was open-ended and the law has replaced it.
3. Write the source line so a reader can find the text: the notification number and
   date, or the section of the Act, and say plainly when the official text was not re-read.
4. Run the statutory-rules suite and the platform suite. A golden case (`BENCHMARK.md`)
   covers each engine; add one for a new figure.
5. Send the partner firm the list of new record ids to attest.

## 4. The annual checks

| By | Do |
|---|---|
| 31 March (India) | Finance Act figures for the year from 1 April: TDS, income tax, audit limits, any GST rate change announced with the budget |
| 30 April (India) | State professional tax slabs after state budgets |
| 31 July (India) | Next year's holiday calendar from the DoPT memorandum |
| 30 November (US) | IRS inflation adjustments and the next year's information return instructions |
| 31 January (US) | State sales tax calendars for every state with a nexus record |

## 5. How a record is attested

The partner firm checks a record against the law and adds an attestation to it:

```js
attestations: [{ by: 'CA R. Sharma', role: 'firm', firmId: 'FIRM-ID', on: '2026-10-20', verdict: 'verified' }]
```

A `disputed` verdict from the same firm, or from an advisor (`role: 'advisor'`,
`firmId: null`), outranks a `verified` one, so a wrong figure can be flagged without
waiting for engineering. `isVerifiedFor(record, firmId)` is the only function that
decides whether a figure is reviewed for a given firm.

## 6. What is not automated

MyCA watches official sources for change, and it does not turn what it finds into a figure
on its own. A person reads the official text and drafts the record (section 2b), and the CA
approves it. The `rules_status` tool makes it visible when either has not happened.
