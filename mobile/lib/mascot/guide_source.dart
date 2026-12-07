abstract interface class GuideSource {
  Future<String?> guide({required String lang, required String screen, Map<String, Object?> facts = const {}, String question = ''});
}

class SpokenClip {
  const SpokenClip(this.bytes, {this.durationMs});

  final List<int> bytes;
  final int? durationMs;
}

abstract interface class SpeechSource {
  Future<SpokenClip?> speak({required String lang, required String text});
}
