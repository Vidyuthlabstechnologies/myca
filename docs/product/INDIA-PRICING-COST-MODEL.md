# India plan prices from cost (2026-12-07)

Rule: profit is at least 150% of cost, so net revenue is at least 2.5 times cost at each plan's monthly caps.
Net revenue is price / 1.18 (GST) x 0.85 (Play's 15% on subscriptions outside the US, UK, EEA, Japan and Australia). Yearly plans are
ten months' price and must hold the rule too (yearly net / 12 >= 2.5 x cost). If Play prices are set without GST the real margin is 18% higher.

| Plan | Month | Year | Cost at cap | Margin month / year |
|---|---|---|---|---|
| Essentials | 999 | 9,999 | 237 | 204% / 153% |
| Pro | 2,499 | 24,999 | 584 | 208% / 157% |
| MyCA Assured | 9,999 | 99,999 | 2,351 | 206% / 155% |
| CA firm | 7,999 | 79,999 | 1,899 | 203% / 153% |

Caps are in `PLANS[id].caps` in `cloud/src/billing.mjs`. Only `aiRupees` is enforced so far (daily model-token allowance, `cloud/src/model-ledger.mjs`);
document reads, voice characters, e-invoices, e-way bills, GST calls and bank refreshes are published numbers that still need metering.

Unit costs (Rs, 90 per US$): Haiku 5.5 $0.10/$0.50 and Sonnet 5.5 $2/$10 per million tokens (platform.claude.com pricing); Sarvam Bulbul v3 30 per 10,000 characters;
a chat turn about 0.08 (Haiku routing plus Haiku memory recall, Indian-language token tax of 1.3 allowed); a Sonnet document read 2.6; servers per business 80 to 350.
**Assumed, not published:** Quicko/Sandbox e-invoice 1.5, e-way bill 1.5, GST call 3, income-tax call 5 (Sandbox shows no rates; its cost calculator and sales do);
Setu bank fetch 25 (Setu's policy range is 0.01 to 25 a fetch); one CA hour-equivalent of review 1,500 a month (public retail for a GST and TDS package is about 2,100 a month).
Replace these with quotes when Quicko and Setu answer, and rerun the table.

Model routing: tool choice, guidance and translation use `MYCA_MODEL` (default claude-haiku-5-5); bill and statement reads use `MYCA_MODEL_DOCUMENTS` (default claude-sonnet-5-5).
Claude uses about 2.3 times the tokens of English for Hindi (Gemini about 1.2), but Haiku 5.5 is still cheaper per message than Gemini 3.1 Flash-Lite ($0.25/$1.50), and it keeps one provider and one data agreement.
