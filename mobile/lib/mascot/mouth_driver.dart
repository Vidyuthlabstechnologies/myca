import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:myca_design/myca_design.dart' show Viseme;

import 'viseme_map.dart';

enum VoiceBeatKind { started, word, finished }

class VoiceBeat {
  const VoiceBeat(this.kind, {this.start = 0, this.end = 0});

  final VoiceBeatKind kind;
  final int start;
  final int end;
}

abstract class VoiceTiming {
  Stream<VoiceBeat> get beats;
}

const _defaultUnit = Duration(milliseconds: 78);
const _wordGap = Duration(milliseconds: 55);

class MouthDriver {
  MouthDriver({this.unit = _defaultUnit});

  final Duration unit;
  final mouth = ValueNotifier<Viseme>(Viseme.rest);
  final speaking = ValueNotifier<bool>(false);

  List<SpeechWord> _words = const [];
  Timer? _timer;
  StreamSubscription<VoiceBeat>? _beats;
  int _next = 0;
  bool _eventsSeen = false;
  int _cueRun = 0;
  final _cueTimers = <Timer>[];

  void begin(String text, {VoiceTiming? timing}) {
    stop();
    _words = speechWords(text);
    if (_words.isEmpty) return;
    speaking.value = true;
    _next = 0;
    _eventsSeen = false;
    _beats = timing?.beats.listen(_onBeat);
    _timer = Timer(const Duration(milliseconds: 90), _advance);
  }

  void _onBeat(VoiceBeat beat) {
    switch (beat.kind) {
      case VoiceBeatKind.started:
        return;
      case VoiceBeatKind.finished:
        finish();
      case VoiceBeatKind.word:
        _eventsSeen = true;
        _timer?.cancel();
        final index = _words.indexWhere((word) => word.end > beat.start && word.start <= beat.start + 1);
        if (index < 0) return;
        _next = index + 1;
        _timer = Timer(const Duration(milliseconds: 1600), finish);
        final span = beat.end > beat.start ? _words[index].weight * unit.inMilliseconds : null;
        _playWord(_words[index], span == null ? null : Duration(milliseconds: span.round()));
    }
  }

  void _advance() {
    if (_eventsSeen) return;
    if (_next >= _words.length) {
      finish();
      return;
    }
    final word = _words[_next++];
    final played = _playWord(word, null);
    _timer = Timer(played + _wordGap, _advance);
  }

  Duration _playWord(SpeechWord word, Duration? over) {
    final run = ++_cueRun;
    _cueTimers
      ..forEach((timer) => timer.cancel())
      ..clear();
    final total = word.weight * unit.inMilliseconds;
    final scale = over == null ? 1.0 : (over.inMilliseconds / total).clamp(0.5, 2.5);
    var at = Duration.zero;
    for (final cue in word.cues) {
      _cueTimers.add(Timer(at, () {
        if (run == _cueRun && speaking.value) mouth.value = cue.viseme;
      }));
      at += Duration(milliseconds: (cue.weight * unit.inMilliseconds * scale).round());
    }
    _cueTimers.add(Timer(at, () {
      if (run == _cueRun && speaking.value) mouth.value = Viseme.closed;
    }));
    return at;
  }

  void finish() {
    _timer?.cancel();
    _beats?.cancel();
    _beats = null;
    _cueRun++;
    _cueTimers
      ..forEach((timer) => timer.cancel())
      ..clear();
    mouth.value = Viseme.rest;
    speaking.value = false;
  }

  void stop() => finish();

  void dispose() {
    finish();
    mouth.dispose();
    speaking.dispose();
  }
}
