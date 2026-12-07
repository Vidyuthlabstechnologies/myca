import 'dart:async';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/mascot/guide_source.dart';
import 'package:myca/mascot/mouth_driver.dart';
import 'package:myca/tour/cloud_voice.dart';
import 'package:myca/tour/tour_voice.dart';

class _Source implements SpeechSource {
  _Source(this.clip);
  final SpokenClip? clip;
  final asked = <String>[];

  @override
  Future<SpokenClip?> speak({required String lang, required String text}) async {
    asked.add('$lang:$text');
    return clip;
  }
}

class _Player implements ClipPlayer {
  final played = <int>[];
  final done = StreamController<void>.broadcast();
  int stops = 0;

  @override
  Future<void> play(List<int> bytes) async => played.add(bytes.length);

  @override
  Future<void> stop() async => stops++;

  @override
  Stream<void> get completed => done.stream;
}

class _Device implements TourVoice {
  final spoken = <String>[];

  @override
  Future<TourVoiceState> speak(String text, String language) async {
    spoken.add('$language:$text');
    return TourVoiceState.speaking;
  }

  @override
  Future<void> stop() async {}
}

void main() {
  test('a server clip is played and word beats are spread over its length', () {
    fakeAsync((async) {
      final player = _Player();
      final device = _Device();
      final voice = CloudTourVoice(source: () => _Source(const SpokenClip([1, 2, 3], durationMs: 2000)), device: device, player: player);
      final beats = <VoiceBeat>[];
      voice.beats.listen(beats.add);
      TourVoiceState? state;
      voice.speak('namaste dost ji', 'hi').then((v) => state = v);
      async.flushMicrotasks();
      expect(state, TourVoiceState.speaking);
      expect(player.played, [3]);
      expect(device.spoken, isEmpty);
      async.elapse(const Duration(milliseconds: 2500));
      expect(beats.first.kind, VoiceBeatKind.started);
      expect(beats.where((b) => b.kind == VoiceBeatKind.word).length, 3);
      expect(beats.last.kind, VoiceBeatKind.finished);
    });
  });

  test('no server voice means the phone voice speaks', () {
    fakeAsync((async) {
      final device = _Device();
      final voice = CloudTourVoice(source: () => _Source(null), device: device, player: _Player());
      voice.speak('hello', 'en');
      async.flushMicrotasks();
      expect(device.spoken, ['en:hello']);
      final none = CloudTourVoice(source: () => null, device: device, player: _Player());
      none.speak('again', 'ta');
      async.flushMicrotasks();
      expect(device.spoken, ['en:hello', 'ta:again']);
    });
  });

  test('a newer line replaces the one still playing', () {
    fakeAsync((async) {
      final player = _Player();
      final voice = CloudTourVoice(source: () => _Source(const SpokenClip([9], durationMs: 3000)), device: _Device(), player: player);
      final beats = <VoiceBeat>[];
      voice.beats.listen(beats.add);
      voice.speak('one two', 'en');
      async.flushMicrotasks();
      expect(player.played, [1]);
      voice.speak('three', 'en');
      async.elapse(const Duration(milliseconds: 10));
      expect(player.played, [1, 1]);
      expect(player.stops, 1);
      async.elapse(const Duration(seconds: 5));
      expect(beats.where((b) => b.kind == VoiceBeatKind.finished).length, 1);
    });
  });

  test('a slow server falls back to the phone voice', () {
    fakeAsync((async) {
      final device = _Device();
      final slow = _Slow();
      final voice = CloudTourVoice(source: () => slow, device: device, player: _Player(), wait: const Duration(seconds: 2));
      voice.speak('hi', 'en');
      async.elapse(const Duration(seconds: 3));
      expect(device.spoken, ['en:hi']);
    });
  });
}

class _Slow implements SpeechSource {
  @override
  Future<SpokenClip?> speak({required String lang, required String text}) => Completer<SpokenClip?>().future;
}
