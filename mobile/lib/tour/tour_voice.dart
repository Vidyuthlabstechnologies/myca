import 'package:flutter_tts/flutter_tts.dart';

enum TourVoiceState { speaking, unavailable }

abstract class TourVoice {
  Future<TourVoiceState> speak(String text, String language);
  Future<void> stop();
}

const _locales = {
  'hi': 'hi-IN',
  'mr': 'mr-IN',
  'ta': 'ta-IN',
  'te': 'te-IN',
  'kn': 'kn-IN',
  'ml': 'ml-IN',
  'gu': 'gu-IN',
  'bn': 'bn-IN',
  'en': 'en-IN',
};

String tourVoiceLocale(String language) => _locales[language] ?? 'en-IN';

class DeviceTourVoice implements TourVoice {
  FlutterTts? _tts;

  @override
  Future<TourVoiceState> speak(String text, String language) async {
    try {
      final tts = _tts ??= FlutterTts();
      final locale = tourVoiceLocale(language);
      final available = await tts.isLanguageAvailable(locale);
      if (available != true && available != 1) return TourVoiceState.unavailable;
      await tts.stop();
      await tts.setLanguage(locale);
      await tts.setSpeechRate(0.45);
      await tts.setPitch(1.05);
      await tts.speak(text);
      return TourVoiceState.speaking;
    } catch (_) {
      return TourVoiceState.unavailable;
    }
  }

  @override
  Future<void> stop() async {
    try {
      await _tts?.stop();
    } catch (_) {
      return;
    }
  }
}

class SilentTourVoice implements TourVoice {
  @override
  Future<TourVoiceState> speak(String text, String language) async => TourVoiceState.unavailable;

  @override
  Future<void> stop() async {}
}
