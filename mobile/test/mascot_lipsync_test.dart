import 'dart:async';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/india/india_strings.dart';
import 'package:myca/mascot/mouth_driver.dart';
import 'package:myca/mascot/viseme_map.dart';
import 'package:myca_design/myca_design.dart' show Viseme;

class _Beats implements VoiceTiming {
  final controller = StreamController<VoiceBeat>.broadcast();

  @override
  Stream<VoiceBeat> get beats => controller.stream;
}

Set<Viseme> shapes(String text) => {for (final cue in visemeCues(text)) cue.viseme};

void main() {
  test('Latin letters map to mouth shapes', () {
    expect(visemeCues('mama').map((c) => c.viseme).toList(), [Viseme.closed, Viseme.open, Viseme.closed, Viseme.open]);
    expect(shapes('five'), containsAll([Viseme.teeth, Viseme.narrow, Viseme.wide]));
    expect(shapes('go to'), contains(Viseme.round));
  });

  test('Hindi, Marathi and Gujarati letters open, round and close the mouth', () {
    expect(shapes('नमस्ते'), containsAll([Viseme.closed, Viseme.soft, Viseme.wide]));
    expect(shapes('आओ'), containsAll([Viseme.open, Viseme.round]));
    expect(shapes('બિલ'), containsAll([Viseme.closed, Viseme.narrow]));
    expect(shapes('मराठी'), contains(Viseme.narrow));
  });

  test('Telugu, Kannada and Malayalam letters carry their vowels', () {
    expect(shapes('తెలుగు'), containsAll([Viseme.wide, Viseme.small]));
    expect(shapes('ಕನ್ನಡ'), contains(Viseme.open));
    expect(shapes('മലയാളം'), containsAll([Viseme.closed, Viseme.open]));
  });

  test('Tamil vowels and bilabials are read', () {
    expect(shapes('தமிழ்'), containsAll([Viseme.closed, Viseme.narrow]));
    expect(shapes('பூ'), containsAll([Viseme.closed, Viseme.small]));
  });

  test('a virama stops the inherent vowel', () {
    expect(visemeCues('क्त').where((c) => c.viseme == Viseme.open).length, 1);
    expect(visemeCues('कत').where((c) => c.viseme == Viseme.open).length, 2);
  });

  test('every language of the tour gives the mouth something to do for each tour line', () {
    for (final language in indiaTourLanguages) {
      for (final key in ['Show me around', 'End tour', 'Posted! The invoice is in the customer\'s thread, and GST is already counted for this month.']) {
        expect(visemeCues(inLine(language.code, key)), isNotEmpty, reason: '${language.code} $key');
      }
    }
  });

  test('on its own the mouth moves through the words and comes back to rest', () {
    fakeAsync((async) {
      final driver = MouthDriver();
      final seen = <Viseme>{};
      driver.mouth.addListener(() => seen.add(driver.mouth.value));
      driver.begin('Namaste, welcome to MyCA');
      expect(driver.speaking.value, isTrue);
      async.elapse(const Duration(seconds: 3));
      expect(seen, containsAll([Viseme.closed, Viseme.open]));
      async.elapse(const Duration(seconds: 8));
      expect(driver.speaking.value, isFalse);
      expect(driver.mouth.value, Viseme.rest);
      driver.dispose();
    });
  });

  test('word beats from the voice drive the mouth and the finish beat ends it', () {
    fakeAsync((async) {
      final beats = _Beats();
      final driver = MouthDriver();
      driver.begin('hello world', timing: beats);
      beats.controller.add(const VoiceBeat(VoiceBeatKind.word, start: 6, end: 11));
      async.elapse(const Duration(milliseconds: 20));
      expect(driver.mouth.value, isNot(Viseme.rest));
      beats.controller.add(const VoiceBeat(VoiceBeatKind.finished));
      async.flushMicrotasks();
      expect(driver.speaking.value, isFalse);
      expect(driver.mouth.value, Viseme.rest);
      driver.dispose();
    });
  });

  test('stopping cancels everything that was scheduled', () {
    fakeAsync((async) {
      final driver = MouthDriver();
      driver.begin('a long sentence that would take a while to say');
      async.elapse(const Duration(milliseconds: 300));
      driver.stop();
      expect(async.pendingTimers, isEmpty);
      driver.dispose();
    });
  });
}
