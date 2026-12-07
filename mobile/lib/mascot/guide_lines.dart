import 'guide_lines_a.dart';
import 'guide_lines_gu.dart';
import 'guide_lines_hi.dart';
import 'guide_lines_kn.dart';
import 'guide_lines_ml.dart';
import 'guide_lines_mr.dart';
import 'guide_lines_ta.dart';
import 'guide_lines_te.dart';

class GuideLanguage {
  const GuideLanguage(this.code, this.nativeName, this.englishName, this.locale, this.lines, this.mascotName, {this.script});

  final String code;
  final String nativeName;
  final String englishName;
  final String locale;
  final String mascotName;
  final Map<String, String> lines;
  final RegExp? script;
}

final guideLanguages = <GuideLanguage>[
  const GuideLanguage('en', 'English', 'English', 'en-IN', guideLinesEnglish, 'Bahi'),
  GuideLanguage('hi', 'हिन्दी', 'Hindi', 'hi-IN', guideLinesHindi, 'बही', script: RegExp(r'[ऀ-ॿ]')),
  GuideLanguage('te', 'తెలుగు', 'Telugu', 'te-IN', guideLinesTelugu, 'బహి', script: RegExp(r'[ఀ-౿]')),
  GuideLanguage('ta', 'தமிழ்', 'Tamil', 'ta-IN', guideLinesTamil, 'பஹி', script: RegExp(r'[஀-௿]')),
  GuideLanguage('kn', 'ಕನ್ನಡ', 'Kannada', 'kn-IN', guideLinesKannada, 'ಬಹಿ', script: RegExp(r'[ಀ-೿]')),
  GuideLanguage('ml', 'മലയാളം', 'Malayalam', 'ml-IN', guideLinesMalayalam, 'ബഹി', script: RegExp(r'[ഀ-ൿ]')),
  GuideLanguage('gu', 'ગુજરાતી', 'Gujarati', 'gu-IN', guideLinesGujarati, 'બહી', script: RegExp(r'[઀-૿]')),
  GuideLanguage('mr', 'मराठी', 'Marathi', 'mr-IN', guideLinesMarathi, 'बही', script: RegExp(r'[ऀ-ॿ]')),
];

GuideLanguage guideLanguage(String code) => guideLanguages.firstWhere((language) => language.code == code, orElse: () => guideLanguages.first);

String guideLine(String code, String id) => guideLanguage(code).lines[id] ?? guideLinesEnglish[id] ?? '';
