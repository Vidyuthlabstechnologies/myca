# Bahi asks the business type and plays a story for it (India app)

- **Ask.** In business setup Bahi asks, aloud and in writing, what kind of business this is. Seven choices (shop or kirana,
  clothing, food, freelancer or services, wholesale, manufacturing, something else). The choice is required.
- **Story.** After setup, the first time the home screen is ready, a full-screen story of ten scenes plays: how money moves in
  that kind of business, invoice/GST/return in plain words, a scene for that kind, payroll, what MyCA handles, paper and
  spreadsheets and desktop software against MyCA (no competitor named, no claim beyond `brand/india/BRAND-GUIDELINES.md` section 7),
  and how to start. The business name is slotted in. Parts of each scene light up as Bahi speaks. Skip, back, pause and replay
  work. It can be replayed from More, "Your business story".
- **Speed.** Nothing is rendered or downloaded: scenes are templated text on the existing Bahi (Rive plus Flutter mouth) and
  voiced by the existing speech path (Sarvam via the API, phone voice as fallback). Text shows at once; voice follows.
- **Languages.** All eight guide languages (en, hi, te, ta, kn, ml, gu, mr) are written in full. **No line is native-reviewed.**
- **Server.** `businesses.business_type` (migration 041). Sent on create (`businessType`), listed in `GET /v1/businesses`, changed by the owner with `POST /v1/businesses/:id/business-type`. Allowed: retail, fashion, food, services, wholesale, manufacturing, other. A new device reads it from the server for replay.
- **Screens.** Scenes on terms, GST, what MyCA handles, alternatives and how to start show the app's own tiles (`TintTile` and marks) lit one by one, not plain chips.
- **No figures.** Nothing is computed and nothing states a number; `test/explainer_test.dart` rejects any digit.
- **Code.** `mobile/lib/mascot/`: `business_kind*.dart` (kinds, picker, local store), `explainer_text.dart` (scenes and words),
  `explainer.dart` (player), `explainer_launch.dart`, plus hooks in `main.dart` and `home_screen.dart`.

## Limits and follow-ups

- The AI business brief (PR #484) can read `business_type` from the `businesses` table; it is not wired in here.
- The tiles are the app's real components with sample labels, not live captures of the user's screens.
- Later scenes could use pre-recorded Sarvam clips with a name slot to start the voice faster.
- The generic explainer script from the demo-video thread had not been published when this was written; scene wording follows its terms (Bahi, preview first, nothing posts until you say yes).
