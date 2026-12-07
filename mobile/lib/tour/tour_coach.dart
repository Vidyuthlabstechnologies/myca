import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'package:myca_design/myca_design.dart' show Bahi;
import '../india/india_strings.dart';
import '../theme.dart';
import '../widgets/height_report.dart';
import '../widgets/motion.dart';
import 'tour.dart';

class TourCoach extends StatelessWidget {
  const TourCoach({super.key, required this.tour});

  final TourController tour;

  @override
  Widget build(BuildContext context) {
    if (tour.hidden) return const SizedBox.shrink();
    final step = tour.step;
    final media = MediaQuery.of(context);
    final top = step.place == TourPlace.top || tour.sheetOpen;
    final working = tour.sheetOpen || (step.place == TourPlace.top && tour.openScreens > 0);
    final compact = working || media.size.height < 500;
    final overApp = tour.sheetOpen || (compact && media.size.height < 700) ? 4.0 : 58.0;
    final wide = media.size.width > 600;
    final typing = media.viewInsets.bottom > 0;
    final underneath = step.place == TourPlace.aboveInput ? 26 + 56 * media.textScaler.scale(1).clamp(1.0, 2.0) : 12.0;
    final room = media.size.height - media.padding.vertical;
    final maxHeight = compact
        ? (media.size.height * 0.26).clamp(104.0, 220.0)
        : top
        ? math.max(160.0, room - overApp - 150)
        : math.min(room - underneath - 8, math.max(200.0, media.size.height * (step.place == TourPlace.aboveInput ? 0.45 : 0.55)));
    final lang = tour.language;
    final card = lang == null
        ? _CoachCard(tour: tour, step: step, compact: compact)
        : Localizations.override(
            context: context,
            locale: indiaLanguage(lang).locale,
            child: _CoachCard(tour: tour, step: step, compact: compact),
          );
    return Positioned(
      left: 0,
      right: 0,
      top: top ? media.padding.top + overApp : null,
      bottom: top ? null : media.padding.bottom + underneath,
      child: IgnorePointer(
        ignoring: typing,
        child: AnimatedOpacity(
          opacity: typing ? 0 : 1,
          duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 180),
          child: Center(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: wide ? 520 : double.infinity,
              ),
              child: HeightReport(
                onHeight: (height) {
                  if (!top) tour.coachReach.value = typing ? 0 : media.padding.bottom + underneath + height;
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: AnimatedSwitcher(
                    duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 240),
                    transitionBuilder: (child, animation) => FadeTransition(
                      opacity: animation,
                      child: SlideTransition(
                        position: Tween(
                          begin: Offset(0, top ? -0.08 : 0.08),
                          end: Offset.zero,
                        ).animate(animation),
                        child: child,
                      ),
                    ),
                    child: ConstrainedBox(
                      key: ValueKey('${tour.index}-${tour.language}'),
                      constraints: BoxConstraints(maxHeight: maxHeight),
                      child: card,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _CoachCard extends StatefulWidget {
  const _CoachCard({required this.tour, required this.step, required this.compact});

  final TourController tour;
  final TourStep step;
  final bool compact;

  @override
  State<_CoachCard> createState() => _CoachCardState();
}

class _CoachCardState extends State<_CoachCard> {
  bool _talking = true;
  Timer? _quiet;
  final _scroll = ScrollController();

  TourController get tour => widget.tour;
  TourStep get step => widget.step;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_quiet != null) return;
    final spoken = step.say(context);
    if (!MediaQuery.of(context).accessibleNavigation) {
      unawaited(tour.speak(spoken, indiaLang(context)));
    }
    final words = spoken.split(' ').length;
    _quiet = Timer(Duration(milliseconds: (words * 140).clamp(900, 3200)), () {
      if (mounted) setState(() => _talking = false);
    });
  }

  @override
  void dispose() {
    _quiet?.cancel();
    _scroll.dispose();
    super.dispose();
  }

  Widget _languageButton(BuildContext context) => Semantics(
    label: inText(context, 'Language'),
    button: true,
    child: IconButton(
      key: const Key('tour.language'),
      constraints: const BoxConstraints(minWidth: 48, minHeight: 44),
      icon: const Icon(Icons.translate),
      onPressed: () {
        final inside = tour.navigator.currentContext;
        if (inside != null) {
          showTourLanguageSheet(inside, tour);
        }
      },
    ),
  );

  Widget _voiceButton(BuildContext context) => IconButton(
    key: const Key('tour.voice'),
    constraints: const BoxConstraints(minWidth: 48, minHeight: 44),
    icon: Semantics(
      label: tour.muted ? inText(context, 'Voice off') : inText(context, 'Voice on'),
      child: Icon(tour.muted ? Icons.volume_off : Icons.volume_up),
    ),
    onPressed: () {
      tour.toggleVoice();
      if (!tour.muted) {
        unawaited(tour.speak(step.say(context), indiaLang(context)));
      }
    },
  );

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final scale = MediaQuery.textScalerOf(context).scale(1).clamp(1.0, 1.6);
    final compact = widget.compact;
    final mascot = compact ? 36.0 : (76 * scale).clamp(76.0, 104.0);
    return Material(
      color: Colors.transparent,
      child: Container(
        decoration: BoxDecoration(
          color: Palette.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: Palette.line),
          boxShadow: const [
            BoxShadow(
              color: Color(0x1F15181B),
              blurRadius: 24,
              offset: Offset(0, 10),
            ),
            BoxShadow(
              color: Color(0x0F15181B),
              blurRadius: 4,
              offset: Offset(0, 1),
            ),
          ],
        ),
        padding: compact ? const EdgeInsets.fromLTRB(10, 6, 10, 4) : const EdgeInsets.fromLTRB(10, 12, 14, 10),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Flexible(
              child: Scrollbar(
                controller: _scroll,
                thumbVisibility: true,
                child: SingleChildScrollView(
                  controller: _scroll,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        ValueListenableBuilder<bool>(
                          valueListenable: tour.mouth.speaking,
                          builder: (context, speaking, _) => Bahi(mood: step.mood, size: mascot, talking: _talking && !speaking, voice: tour.mouth.mouth, speaking: speaking),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Padding(
                            padding: const EdgeInsets.only(top: 4),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        inFormat(context, '{name} · {step} of {count}', {'name': Bahi.name, 'step': tour.index + 1, 'count': tour.count}),
                                        style: text.labelSmall?.copyWith(
                                          color: Palette.accent,
                                        ),
                                      ),
                                    ),
                                    if (!compact && tour.index == 0) _languageButton(context),
                                    if (!compact) _voiceButton(context),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Semantics(
                                  liveRegion: true,
                                  child: Text(
                                    step.say(context),
                                    style: text.bodyLarge?.copyWith(height: 1.38),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        if (compact && tour.index == 0) _languageButton(context),
                        if (compact) _voiceButton(context),
                      ],
                    ),
                    if (tour.voiceUnavailable && !tour.muted && !compact)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          inText(context, 'No voice for this language on this phone. Reading is on.'),
                          key: const Key('tour.voice.none'),
                          style: text.bodySmall?.copyWith(color: Palette.muted),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (!compact) ...[
              const SizedBox(height: 8),
              _Progress(index: tour.index, count: tour.count),
              const SizedBox(height: 6),
            ],
            MediaQuery.withClampedTextScaling(
              maxScaleFactor: compact ? 1.3 : double.infinity,
              child: OverflowBar(
                alignment: MainAxisAlignment.end,
                overflowAlignment: OverflowBarAlignment.end,
                spacing: 8,
                overflowSpacing: 4,
                children: [
                  TextButton(
                    onPressed: () => tour.finish(),
                    style: TextButton.styleFrom(
                      foregroundColor: Palette.muted,
                      minimumSize: const Size(48, 44),
                    ),
                    child: Text(inText(context, 'End tour')),
                  ),
                  if (step.showMe != null && !(compact && tour.openScreens > 0) && !tour.sheetOpen)
                    OutlinedButton(
                      onPressed: tour.showMe,
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 44),
                      ),
                      child: Text(inText(context, 'Show me')),
                    ),
                  FilledButton(
                    onPressed: tour.next,
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 44),
                      backgroundColor: step.wait == TourWait.next
                          ? Palette.accent
                          : Palette.ink,
                    ),
                    child: Text(
                      step.wait == TourWait.next
                          ? step.nextLabel(context)
                          : inText(context, 'Skip ahead'),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Progress extends StatelessWidget {
  const _Progress({required this.index, required this.count});

  final int index;
  final int count;

  @override
  Widget build(BuildContext context) {
    return ExcludeSemantics(
      child: ClipRRect(
        borderRadius: BorderRadius.circular(3),
        child: TweenAnimationBuilder<double>(
          tween: Tween(end: (index + 1) / count),
          duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 300),
          builder: (context, value, _) => LinearProgressIndicator(
            value: value,
            minHeight: 4,
            backgroundColor: Palette.sunken,
            color: Palette.accent,
          ),
        ),
      ),
    );
  }
}

Future<void> showTourLanguageSheet(
  BuildContext context,
  TourController tour,
) async {
  final current = tour.language ?? '';
  tour.hide(true);
  final picked = await showModalBottomSheet<String>(
    sheetAnimationStyle: sheetMotion(context),
    context: context,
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
              child: Text(inText(context, 'Tour language'), style: Theme.of(sheet).textTheme.titleMedium),
            ),
            ListTile(
              key: const Key('tour.lang.app'),
              title: Text(inText(context, 'Same as my phone')),
              trailing: current.isEmpty ? const Icon(Icons.check) : null,
              onTap: () => Navigator.of(sheet).pop(''),
            ),
            for (final language in indiaTourLanguages)
              ListTile(
                key: Key('tour.lang.${language.code}'),
                title: Text(language.nativeName),
                subtitle: language.code == 'en'
                    ? null
                    : Text(language.englishName),
                trailing: language.code == current
                    ? const Icon(Icons.check)
                    : null,
                onTap: () => Navigator.of(sheet).pop(language.code),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    ),
  );
  tour.hide(false);
  if (picked != null) tour.setLanguage(picked.isEmpty ? null : picked);
}
