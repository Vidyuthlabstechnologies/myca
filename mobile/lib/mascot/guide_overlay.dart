import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:myca_design/myca_design.dart' show Bahi, BahiMood;

import '../screens/ask_screen.dart';
import '../theme.dart';
import '../widgets/motion.dart';
import 'guide.dart';
import 'guide_lines.dart';

class GuideOverlay extends StatelessWidget {
  const GuideOverlay({super.key, required this.guide, required this.navigator, required this.onTour});

  final GuideController guide;
  final GlobalKey<NavigatorState> navigator;
  final Future<void> Function() onTour;

  @override
  Widget build(BuildContext context) {
    final typing = MediaQuery.of(context).viewInsets.bottom > 0;
    if (typing) return const SizedBox.shrink();
    return ListenableBuilder(
      listenable: guide,
      builder: (context, _) => guide.hidden ? const SizedBox.shrink() : guide.open ? _GuidePanel(guide: guide, navigator: navigator, onTour: onTour) : _GuideButton(guide: guide),
    );
  }
}

class _GuideButton extends StatefulWidget {
  const _GuideButton({required this.guide});

  final GuideController guide;

  @override
  State<_GuideButton> createState() => _GuideButtonState();
}

class _GuideButtonState extends State<_GuideButton> with SingleTickerProviderStateMixin {
  late final AnimationController _wave = AnimationController(vsync: this, duration: const Duration(milliseconds: 2400));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Bahi.live && !reduceMotion(context)) {
      if (!_wave.isAnimating) _wave.repeat();
    } else {
      _wave.stop();
      _wave.value = 0;
    }
  }

  @override
  void dispose() {
    _wave.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final size = media.size;
    const dimension = 60.0;
    final reduce = reduceMotion(context);
    final guide = widget.guide;
    final home = Offset(size.width - dimension - 10, size.height - media.padding.bottom - dimension - 96);
    final at = guide.dragged ?? home;
    final left = at.dx.clamp(6.0, size.width - dimension - 6);
    final top = at.dy.clamp(media.padding.top + 6, size.height - media.padding.bottom - dimension - 6);
    return Positioned(
      left: left,
      top: top,
      child: GestureDetector(
        onPanUpdate: (details) => guide.drag(Offset(left, top) + details.delta),
        onPanEnd: (_) {
          final toLeft = left + dimension / 2 < size.width / 2;
          guide.drag(Offset(toLeft ? 6 : size.width - dimension - 6, top));
        },
        child: Semantics(
          button: true,
          label: guideLine(guide.language, 'ui.label'),
          child: Material(
            key: const Key('guide.button'),
            color: Palette.surface,
            elevation: 6,
            shadowColor: const Color(0x4015181B),
            shape: CircleBorder(side: BorderSide(color: Palette.accent, width: 2)),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: guide.toggle,
              child: SizedBox(
                width: dimension,
                height: dimension,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(3),
                      child: AnimatedBuilder(
                        animation: _wave,
                        builder: (context, child) => Transform.translate(offset: Offset(0, reduce ? 0 : -1.5 * math.sin(_wave.value * 2 * math.pi)), child: child),
                        child: const Bahi(mood: BahiMood.happy, size: 54),
                      ),
                    ),
                    Positioned(
                      right: -2,
                      top: -2,
                      child: Container(
                        width: 20,
                        height: 20,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: Palette.accent, shape: BoxShape.circle, border: Border.all(color: Palette.surface, width: 2)),
                        child: const Text('?', style: TextStyle(color: Color(0xFFFFFFFF), fontSize: 12, fontWeight: FontWeight.w700, height: 1)),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _GuidePanel extends StatelessWidget {
  const _GuidePanel({required this.guide, required this.navigator, required this.onTour});

  final GuideController guide;
  final GlobalKey<NavigatorState> navigator;
  final Future<void> Function() onTour;

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final language = guideLanguage(guide.language);
    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 1.6);
    final mascot = (media.size.height < 560 ? 56.0 : 84.0 * scale).clamp(56.0, 110.0);
    final maxHeight = math.max(200.0, media.size.height * 0.62);
    final text = Theme.of(context).textTheme;
    String line(String id) => guideLine(language.code, id);
    final card = Material(
      color: Colors.transparent,
      child: Container(
        key: const Key('guide.panel'),
        constraints: BoxConstraints(maxHeight: maxHeight),
        padding: const EdgeInsets.fromLTRB(10, 10, 8, 8),
        decoration: BoxDecoration(
          color: Palette.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: Palette.line),
          boxShadow: const [BoxShadow(color: Color(0x2915181B), blurRadius: 24, offset: Offset(0, 10))],
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Flexible(
              child: SingleChildScrollView(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ValueListenableBuilder<bool>(
                      valueListenable: guide.mouth.speaking,
                      builder: (context, speaking, _) => Bahi(mood: guide.loading ? BahiMood.thinking : BahiMood.happy, size: mascot, talking: speaking, voice: guide.mouth.mouth, speaking: speaking),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(child: Text(language.mascotName, style: text.labelSmall?.copyWith(color: Palette.accent))),
                              Semantics(
                                label: line('ui.language'),
                                button: true,
                                child: IconButton(
                                  key: const Key('guide.language'),
                                  constraints: const BoxConstraints(minWidth: 44, minHeight: 40),
                                  icon: const Icon(Icons.translate),
                                  onPressed: () => _pickLanguage(context),
                                ),
                              ),
                              Semantics(
                                label: guide.muted ? line('ui.voiceOff') : line('ui.voiceOn'),
                                button: true,
                                child: IconButton(
                                  key: const Key('guide.voice'),
                                  constraints: const BoxConstraints(minWidth: 44, minHeight: 40),
                                  icon: Icon(guide.muted ? Icons.volume_off : Icons.volume_up),
                                  onPressed: () {
                                    guide.setMuted(!guide.muted);
                                    if (!guide.muted) unawaited(guide.speak());
                                  },
                                ),
                              ),
                              Semantics(
                                label: line('ui.close'),
                                button: true,
                                child: IconButton(
                                  key: const Key('guide.close'),
                                  constraints: const BoxConstraints(minWidth: 44, minHeight: 40),
                                  icon: const Icon(Icons.close),
                                  onPressed: guide.close,
                                ),
                              ),
                            ],
                          ),
                          Semantics(
                            liveRegion: true,
                            child: guide.loading && guide.say.isEmpty
                                ? Text(line('ui.thinking'), style: text.bodyLarge?.copyWith(color: Palette.muted))
                                : Text(guide.say, key: const Key('guide.say'), style: text.bodyLarge?.copyWith(height: 1.4)),
                          ),
                          if (guide.voiceUnavailable && !guide.muted)
                            Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: Text(line('ui.noVoice'), key: const Key('guide.voice.none'), style: text.bodySmall?.copyWith(color: Palette.muted)),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 6),
            MediaQuery.withClampedTextScaling(
              maxScaleFactor: 1.3,
              child: OverflowBar(
                alignment: MainAxisAlignment.end,
                overflowAlignment: OverflowBarAlignment.end,
                spacing: 8,
                overflowSpacing: 4,
                children: [
                  TextButton(
                    key: const Key('guide.tour'),
                    onPressed: () async {
                      await guide.close();
                      await onTour();
                    },
                    style: TextButton.styleFrom(minimumSize: const Size(48, 44)),
                    child: Text(line('ui.tour')),
                  ),
                  OutlinedButton(
                    key: const Key('guide.askQuestion'),
                    onPressed: () async {
                      await guide.close();
                      unawaited(navigator.currentState?.push(MaterialPageRoute<void>(builder: (_) => const AskScreen())));
                    },
                    style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44)),
                    child: Text(line('ui.ask')),
                  ),
                  FilledButton(
                    key: const Key('guide.again'),
                    onPressed: guide.speak,
                    style: FilledButton.styleFrom(minimumSize: const Size(0, 44), backgroundColor: Palette.accent),
                    child: Text(line('ui.again')),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
    return Positioned(
      left: 0,
      right: 0,
      bottom: media.padding.bottom + 12,
      child: Center(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: media.size.width > 600 ? 520 : double.infinity),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Localizations.override(context: context, locale: Locale(language.code, language.code == 'en' ? 'US' : 'IN'), child: card),
          ),
        ),
      ),
    );
  }

  Future<void> _pickLanguage(BuildContext context) async {
    final inside = navigator.currentContext;
    if (inside == null) return;
    guide.hide(true);
    final picked = await showModalBottomSheet<String>(
      context: inside,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheet) => SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text(guideLine(guide.language, 'ui.language'), style: Theme.of(sheet).textTheme.titleMedium),
              ),
              for (final option in guideLanguages)
                ListTile(
                  key: Key('guide.lang.${option.code}'),
                  title: Text(option.nativeName),
                  subtitle: option.code == 'en' ? null : Text(option.englishName),
                  trailing: option.code == guide.language ? const Icon(Icons.check) : null,
                  onTap: () => Navigator.of(sheet).pop(option.code),
                ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
    guide.hide(false);
    if (picked != null) unawaited(guide.setLanguage(picked));
  }
}
