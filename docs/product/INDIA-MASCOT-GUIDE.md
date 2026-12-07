# Bahi, the talking guide in the India app

Bahi is always one tap away. The round Bahi button sits on every India screen, from the welcome screen on. Tap it and Bahi
says what this screen is for and what to do next, in the owner's language, with the mouth moving to the words. The app tour
is Bahi too, and it speaks the same way.

## Languages

English, Hindi, Telugu, Tamil, Kannada, Malayalam, Gujarati and Marathi, for both the tour and the guide. The language
follows the app language, or the phone's, and the owner can change it from the translate button on Bahi's card (kept on
the phone). Regional languages are still hidden in the rest of the app until reviewed (`docs/product/INDIA-LANGUAGES.md`);
Gujarati joined Malayalam as tour-and-guide-only. **No line has been read by a native speaker.** Every guide line is in
`mobile/lib/mascot/guide_lines_*.dart`, one file per language, and `mobile/test/guide_test.dart` checks that all eight have
every line, that each is in its script with no figures, and that the buttons it names are the words the app shows.

## How it works

- **What to say.** `guideScreenAt` reads which screen is on top, `guideFacts` counts invoices, expenses and customers, and
  `guideNextLine` picks the line: on home, the next step the books call for (first sale, first expense, GSTIN, taxes); on
  other screens, what that screen is for. Those lines are written, so Bahi works with no network.
- **AI next steps.** When the phone is online the app asks the hosted API (`POST /v1/businesses/:id/guide`,
  `platform/src/guide.mjs`). The server calls the configured Anthropic model (`MYCA_MODEL_API_KEY`, the same key and daily
  allowance as the assistant), gives it the screen, the counts and a map of the app, and takes back one or two sentences in
  the owner's language. An answer is thrown away, and the written line used, when it has a digit (the model may never state
  a figure), is not in the language's script, or the call fails or takes over six seconds. Nothing is posted or changed.
- **Voice.** On-device Android text to speech (`flutter_tts`), which needs the phone's Google speech voice for that
  language. When a voice is missing, Bahi says so and the card still reads.
- **Lip sync.** The voice reports each word as it speaks (`setProgressHandler`). `viseme_map.dart` turns the letters of the
  word into mouth shapes (the vowel signs and consonant groups of Devanagari, Gujarati, Telugu, Kannada, Malayalam and
  Tamil, and Latin letters), `mouth_driver.dart` plays them across the word, and `Bahi` draws nine mouth shapes
  (`design/flutter/myca_design/lib/src/bahi_mouth.dart`) on a mouth-less copy of the art
  (`assets/mascot/*_quiet.png`, made from the Rive export PNGs by filling the mouth with the face colour). When a phone's
  voice gives no word events, the mouth runs on an estimated pace.
- **Tour.** Three steps were added (reminders, reports, "I stay in the corner of every screen") and Gujarati is offered.
  Starting the tour now fails safe: if the sample books cannot start, the tour closes and Bahi says so.

## What the owner must do

- Nothing for the guide itself: it uses the Anthropic key already on the API. With no key, or past the day's allowance,
  Bahi uses the written lines.
- Phones need the Google speech voices installed for Telugu, Tamil, Kannada, Malayalam, Gujarati and Marathi
  (Settings, System, Languages, Text-to-speech output). Hindi and English usually ship with the phone.
- Best quality voice for all eight languages with word timing is Google Cloud Text-to-Speech (Chirp 3 HD and Neural2 voices
  for hi-IN, te-IN, ta-IN, kn-IN, ml-IN, gu-IN, mr-IN and en-IN; SSML marks give word times). It is **not built**. To switch
  it on later: enable the Cloud Text-to-Speech API in the India Cloud project, let the Cloud Run service account call it, and
  ask for a `POST .../tts` route that returns audio plus word times. The mouth driver already takes word beats, so only the
  audio player and the route are new.
- Native review of every guide line (about 45 lines per language).

## Known limits

- The mouth is drawn in Flutter on a still body while Bahi speaks. The Rive file (`bahi.riv`) still animates blinking and
  arms when Bahi is quiet; adding visemes to it needs the Rive CLI and a login (`rive . --publish`), which this thread could
  not install. The Flutter mouth works with or without it.
- The screen is found by the widget class name (`guideScreenIds`); a new screen is read as "other screen" until added there
  and to `GUIDE_SCREENS` in `platform/src/guide.mjs`.
- Only the India app has the guide.
