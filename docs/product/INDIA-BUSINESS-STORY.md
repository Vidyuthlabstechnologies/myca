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
- **Languages.** English, Hindi and Telugu are written in full. Other app languages see English. **No line is native-reviewed.**
- **No figures.** Nothing is computed and nothing states a number; `test/explainer_test.dart` rejects any digit.
- **Code.** `mobile/lib/mascot/`: `business_kind*.dart` (kinds, picker, local store), `explainer_text.dart` (scenes and words),
  `explainer.dart` (player), `explainer_launch.dart`, plus hooks in `main.dart` and `home_screen.dart`.

## Limits and follow-ups

- The kind and name are kept on the phone only (`SharedPreferences`). They are not sent to the server and do not sync to a new
  device; the memory/sync thread should add a business-type field. The story replays from the stored kind, so on a new device
  the story is simply not offered until the kind is set again.
- Scenes show highlighted labels, not live screen captures. Showing the real screens lit up (the "use the whole screen"
  idea) needs per-scene sample screens; the tour already has them.
- Later scenes could use pre-recorded Sarvam clips with a name slot to start the voice faster.
