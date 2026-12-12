import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:myca/mascot/guide_lines.dart';
import 'package:myca/mascot/guide_source.dart';
import 'package:myca/mascot/voice_pack.dart';

class _Remote implements SpeechSource {
  final asked = <String>[];

  @override
  Future<SpokenClip?> speak({required String lang, required String text}) async {
    asked.add(text);
    return const SpokenClip([7], durationMs: 100);
  }
}

void main() {
  test('the line key matches the one the clip maker writes', () {
    expect(voiceLineKey('hi', 'नमस्ते, मैं बही हूँ।'), '849dd79076fafe0d');
    expect(voiceLineKey('en', 'Hello'), 'da16b92cac5e8598');
  });

  test('a stored line plays from the phone and never asks the server', () async {
    final id = voiceLineKey('en', 'Hello');
    final files = <String, List<int>>{
      'assets/voice/manifest.json': utf8.encode(jsonEncode({'en': {id: 1500}})),
      'assets/voice/en/$id.m4a': [1, 2, 3],
    };
    final remote = _Remote();
    final speech = LayeredSpeech(VoicePack(load: (path) async => files[path]), () => remote);
    final clip = await speech.speak(lang: 'en', text: 'Hello');
    expect(clip!.bytes, [1, 2, 3]);
    expect(clip.durationMs, 1500);
    expect(remote.asked, isEmpty);
    final other = await speech.speak(lang: 'en', text: 'A new answer');
    expect(other!.bytes, [7]);
    expect(remote.asked, ['A new answer']);
  });

  test('no pack and no server means no clip, so the phone voice speaks', () async {
    final speech = LayeredSpeech(VoicePack(load: (_) async => null), () => null);
    expect(await speech.speak(lang: 'ta', text: 'x'), isNull);
  });

  testWidgets('the clips shipped in the app play for the fixed guide lines in every language', (tester) async {
    final pack = VoicePack();
    for (final language in guideLanguages) {
      final line = guideLine(language.code, 'ui.greet');
      final clip = await tester.runAsync(() => pack.speak(lang: language.code, text: line));
      if (language.code == 'en' || (language.script?.hasMatch(line) ?? false)) {
        expect(clip, isNotNull, reason: language.code);
        expect(clip!.bytes.length, greaterThan(2000), reason: language.code);
        expect(clip.durationMs, greaterThan(800), reason: language.code);
      }
    }
    expect(await tester.runAsync(() => pack.speak(lang: 'en', text: 'zzz not a real line')), isNull);
  });
}
