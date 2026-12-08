import 'dart:async';

import 'package:flutter/material.dart';
import 'package:myca_design/myca_design.dart' show Bahi, BahiMood;

import '../india/india_strings.dart';
import '../theme.dart';
import '../tour/tour.dart';
import '../tour/tour_voice.dart';
import 'business_kind.dart';
import 'explainer_text.dart';
import 'mouth_driver.dart';

/// Bahi asks what kind of business this is, aloud and in writing, and the owner taps one.
class BusinessKindPicker extends StatefulWidget {
  const BusinessKindPicker({super.key, required this.value, required this.onChanged});

  final String? value;
  final ValueChanged<String> onChanged;

  @override
  State<BusinessKindPicker> createState() => _BusinessKindPickerState();
}

class _BusinessKindPickerState extends State<BusinessKindPicker> {
  final _mouth = MouthDriver();
  TourVoice? _voice;
  bool _asked = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_asked) return;
    _asked = true;
    final voice = TourScope.maybeOf(context)?.voice;
    if (voice == null) return;
    _voice = voice;
    final lang = explainerLanguageCode(indiaLang(context));
    final text = explainerLanguages[lang]!.ask;
    unawaited(() async {
      final state = await voice.speak(text, lang);
      if (!mounted || state == TourVoiceState.unavailable) return;
      _mouth.begin(text, timing: voice is VoiceTiming ? voice as VoiceTiming : null);
    }());
  }

  @override
  void dispose() {
    _mouth.dispose();
    unawaited(_voice?.stop());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lang = explainerLanguages[explainerLanguageCode(indiaLang(context))]!;
    final text = Theme.of(context).textTheme;
    return Container(
      key: const Key('setup.kind'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: Palette.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: Palette.line)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              ValueListenableBuilder<bool>(
                valueListenable: _mouth.speaking,
                builder: (context, speaking, _) => Bahi(mood: BahiMood.happy, size: 84, talking: speaking, voice: _mouth.mouth, speaking: speaking),
              ),
              const SizedBox(width: 10),
              Expanded(child: Text(lang.ask, style: text.bodyLarge)),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final id in businessKinds)
                ChoiceChip(
                  key: Key('setup.kind.$id'),
                  label: Text(lang.kinds[id]!.label),
                  selected: widget.value == id,
                  onSelected: (_) => widget.onChanged(id),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
