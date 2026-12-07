import 'package:flutter/material.dart';

import '../india/india_strings.dart';
import '../tour/tour.dart';
import 'business_kind.dart';
import 'explainer.dart';
import 'explainer_text.dart';

/// Opens the explainer for the saved business kind. Returns false when nothing was saved.
Future<bool> playBusinessExplainer(BuildContext context, {NavigatorState? navigator, String? language, String? businessName}) async {
  final nav = navigator ?? Navigator.of(context);
  final voice = TourScope.maybeOf(context)?.voice;
  final fallback = language ?? indiaLang(context);
  final profile = await businessKindStore.load();
  if (profile == null || voice == null || !nav.mounted) return false;
  final lang = explainerLanguageCode(fallback);
  final name = (businessName ?? '').trim().isNotEmpty ? businessName!.trim() : profile.name;
  await businessKindStore.save(profile.copyWith(played: true));
  await nav.push(MaterialPageRoute<void>(
    builder: (_) => ExplainerScreen(
      scenes: explainerFor(kind: profile.kind, name: name, language: lang),
      voice: voice,
      language: lang,
      closeLabel: explainerLanguages[lang] == null ? 'Skip' : _labels[lang]![0],
      nextLabel: _labels[lang]![1],
      backLabel: _labels[lang]![2],
      startLabel: _labels[lang]![3],
      replayLabel: _labels[lang]![4],
    ),
  ));
  return true;
}

const _labels = <String, List<String>>{
  'en': ['Skip', 'Next', 'Back', 'Start my books', 'Watch again'],
  'hi': ['छोड़ें', 'आगे', 'पीछे', 'बही शुरू करें', 'फिर देखें'],
  'te': ['దాటవేయి', 'తర్వాత', 'వెనక్కి', 'నా బహి ప్రారంభించు', 'మళ్లీ చూడండి'],
};
