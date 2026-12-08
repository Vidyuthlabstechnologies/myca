import 'package:flutter/material.dart';

import '../india/india_strings.dart';
import '../tour/tour.dart';
import 'business_kind.dart';
import 'explainer.dart';
import 'explainer_text.dart';

/// Opens the explainer for the saved business kind. Returns false when nothing was saved.
Future<bool> playBusinessExplainer(BuildContext context, {NavigatorState? navigator, String? language, String? businessName, Future<String> Function()? serverKind}) async {
  final nav = navigator ?? Navigator.of(context);
  final voice = TourScope.maybeOf(context)?.voice;
  final fallback = language ?? indiaLang(context);
  BusinessProfile? profile = await businessKindStore.load();
  if (profile == null && serverKind != null) {
    try {
      final kind = await serverKind();
      if (isBusinessKind(kind)) profile = BusinessProfile(kind: kind, name: businessName ?? '');
    } on Object {
      profile = null;
    }
  }
  final found = profile;
  if (found == null || voice == null || !nav.mounted) return false;
  final lang = explainerLanguageCode(fallback);
  final name = (businessName ?? '').trim().isNotEmpty ? businessName!.trim() : found.name;
  await businessKindStore.save(found.copyWith(played: true));
  await nav.push(MaterialPageRoute<void>(
    builder: (_) => ExplainerScreen(
      scenes: explainerFor(kind: found.kind, name: name, language: lang),
      voice: voice,
      language: lang,
      closeLabel: explainerButtonLabels[lang]![0],
      nextLabel: explainerButtonLabels[lang]![1],
      backLabel: explainerButtonLabels[lang]![2],
      startLabel: explainerButtonLabels[lang]![3],
      replayLabel: explainerButtonLabels[lang]![4],
    ),
  ));
  return true;
}

const explainerButtonLabels = <String, List<String>>{
  'en': ['Skip', 'Next', 'Back', 'Start my books', 'Watch again'],
  'hi': ['छोड़ें', 'आगे', 'पीछे', 'बही शुरू करें', 'फिर देखें'],
  'te': ['దాటవేయి', 'తర్వాత', 'వెనక్కి', 'నా బహి ప్రారంభించు', 'మళ్లీ చూడండి'],
  'ta': ['தவிர்', 'அடுத்து', 'பின்', 'என் பஹியைத் தொடங்கு', 'மீண்டும் பார்'],
  'kn': ['ಬಿಟ್ಟುಬಿಡಿ', 'ಮುಂದೆ', 'ಹಿಂದೆ', 'ನನ್ನ ಬಹಿ ಶುರು ಮಾಡಿ', 'ಮತ್ತೆ ನೋಡಿ'],
  'ml': ['ഒഴിവാക്കുക', 'അടുത്തത്', 'പിന്നോട്ട്', 'എന്റെ ബഹി തുടങ്ങുക', 'വീണ്ടും കാണുക'],
  'gu': ['છોડો', 'આગળ', 'પાછળ', 'મારી બહી શરૂ કરો', 'ફરી જુઓ'],
  'mr': ['वगळा', 'पुढे', 'मागे', 'माझी बही सुरू करा', 'पुन्हा पाहा'],
};
