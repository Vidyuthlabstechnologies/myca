import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';

import '../mascot/guide_source.dart';
import '../mascot/mouth_driver.dart';
import '../mascot/viseme_map.dart';
import 'tour_voice.dart';

abstract class ClipPlayer {
  Future<void> play(List<int> bytes);
  Future<void> stop();
  Stream<void> get completed;
}

class DeviceClipPlayer implements ClipPlayer {
  AudioPlayer? _player;

  AudioPlayer get _it => _player ??= AudioPlayer();

  @override
  Future<void> play(List<int> bytes) =>
      _it.play(BytesSource(Uint8List.fromList(bytes)));

  @override
  Future<void> stop() async => _player?.stop();

  @override
  Stream<void> get completed => _it.onPlayerComplete;
}

class CloudTourVoice implements TourVoice, VoiceTiming {
  CloudTourVoice({
    required this.source,
    TourVoice? device,
    ClipPlayer? player,
    this.wait = const Duration(seconds: 8),
  }) : _device = device ?? DeviceTourVoice(),
       _player = player ?? DeviceClipPlayer() {
    final inner = _device;
    if (inner is VoiceTiming) {
      (inner as VoiceTiming).beats.listen((beat) {
        if (!_playing) _beats.add(beat);
      });
    }
  }

  final SpeechSource? Function() source;
  final Duration wait;
  final TourVoice _device;
  final ClipPlayer _player;
  final _beats = StreamController<VoiceBeat>.broadcast();
  final _timers = <Timer>[];
  StreamSubscription<void>? _done;
  int _run = 0;
  bool _playing = false;

  @override
  Stream<VoiceBeat> get beats => _beats.stream;

  @override
  Future<TourVoiceState> speak(String text, String language) async {
    final run = ++_run;
    await _quiet();
    final remote = source();
    SpokenClip? clip;
    if (remote != null) {
      try {
        clip = await remote.speak(lang: language, text: text).timeout(wait);
      } catch (_) {
        clip = null;
      }
    }
    if (run != _run) return TourVoiceState.speaking;
    if (clip == null || clip.bytes.isEmpty) {
      return _device.speak(text, language);
    }
    try {
      _playing = true;
      _done = _player.completed.listen((_) => _finish(run));
      await _player.play(clip.bytes);
    } catch (_) {
      _playing = false;
      await _done?.cancel();
      return _device.speak(text, language);
    }
    if (run != _run) return TourVoiceState.speaking;
    _beats.add(const VoiceBeat(VoiceBeatKind.started));
    _schedule(text, clip.durationMs ?? text.length * 70);
    return TourVoiceState.speaking;
  }

  void _schedule(String text, int totalMs) {
    final words = speechWords(text);
    if (words.isEmpty) return;
    final length = words.last.end <= 0 ? 1 : words.last.end;
    for (final word in words) {
      final at = Duration(
        milliseconds: (totalMs * word.start / length * 0.96).round(),
      );
      _timers.add(
        Timer(
          at,
          () => _beats.add(
            VoiceBeat(VoiceBeatKind.word, start: word.start, end: word.end),
          ),
        ),
      );
    }
    _timers.add(
      Timer(Duration(milliseconds: totalMs + 400), () => _finish(_run)),
    );
  }

  void _finish(int run) {
    if (run != _run || !_playing) return;
    _playing = false;
    for (final timer in _timers) {
      timer.cancel();
    }
    _timers.clear();
    _beats.add(const VoiceBeat(VoiceBeatKind.finished));
  }

  Future<void> _quiet() async {
    for (final timer in _timers) {
      timer.cancel();
    }
    _timers.clear();
    unawaited(_done?.cancel());
    _done = null;
    if (_playing) {
      _playing = false;
      try {
        await _player.stop();
      } catch (_) {
        return;
      }
    }
  }

  @override
  Future<void> stop() async {
    _run++;
    await _quiet();
    await _device.stop();
  }
}
