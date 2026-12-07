abstract interface class GuideSource {
  Future<String?> guide({required String lang, required String screen, Map<String, Object?> facts = const {}, String question = ''});
}
