import 'dart:convert';

import 'package:flutter/services.dart';

import 'guide_source.dart';

String voiceLineKey(String lang, String text) {
  final mask = (BigInt.one << 64) - BigInt.one;
  final prime = BigInt.parse('100000001b3', radix: 16);
  var hash = BigInt.parse('cbf29ce484222325', radix: 16);
  for (final unit in '$lang\n$text'.codeUnits) {
    hash = ((hash ^ BigInt.from(unit)) * prime) & mask;
  }
  return hash.toRadixString(16).padLeft(16, '0');
}

typedef AssetBytes = Future<List<int>?> Function(String path);

Future<List<int>?> _bundleBytes(String path) async {
  try {
    final data = await rootBundle.load(path);
    return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
  } on Object {
    return null;
  }
}

class VoicePack implements SpeechSource {
  VoicePack({AssetBytes? load}) : _load = load ?? _bundleBytes;

  final AssetBytes _load;
  Map<String, Map<String, int>>? _manifest;

  Future<Map<String, Map<String, int>>> _read() async {
    final cached = _manifest;
    if (cached != null) return cached;
    final raw = await _load('assets/voice/manifest.json');
    final out = <String, Map<String, int>>{};
    if (raw != null) {
      final decoded = jsonDecode(utf8.decode(raw));
      if (decoded is Map) {
        decoded.forEach((lang, clips) {
          if (clips is Map) out['$lang'] = {for (final entry in clips.entries) '${entry.key}': (entry.value as num).toInt()};
        });
      }
    }
    return _manifest = out;
  }

  @override
  Future<SpokenClip?> speak({required String lang, required String text}) async {
    final id = voiceLineKey(lang, text);
    final ms = (await _read())[lang]?[id];
    if (ms == null) return null;
    final bytes = await _load('assets/voice/$lang/$id.m4a');
    return bytes == null || bytes.isEmpty ? null : SpokenClip(bytes, durationMs: ms);
  }
}

class LayeredSpeech implements SpeechSource {
  LayeredSpeech(this.pack, this.remote);

  final SpeechSource pack;
  final SpeechSource? Function() remote;

  @override
  Future<SpokenClip?> speak({required String lang, required String text}) async {
    final stored = await pack.speak(lang: lang, text: text);
    if (stored != null) return stored;
    return remote()?.speak(lang: lang, text: text);
  }
}
