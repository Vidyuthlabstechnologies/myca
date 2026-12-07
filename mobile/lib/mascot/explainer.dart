import 'dart:async';

import 'package:flutter/material.dart';
import 'package:myca_design/myca_design.dart' show Bahi;

import '../theme.dart';
import '../tour/tour_voice.dart';
import 'explainer_text.dart';
import 'mouth_driver.dart';

/// Plays the personalised explainer scene by scene: Bahi speaks, the parts of the
/// scene light up one by one in step, and the next scene follows when the voice is done.
class ExplainerController extends ChangeNotifier {
  ExplainerController({required this.scenes, required this.voice, required this.language, this.mute = false});

  final List<ExplainerScene> scenes;
  final TourVoice voice;
  final String language;
  final bool mute;
  final mouth = MouthDriver();

  int index = 0;
  int lit = 0;
  bool done = false;
  bool paused = false;
  bool voiceUnavailable = false;
  int _turn = 0;
  Timer? _beat;
  Timer? _next;

  ExplainerScene get scene => scenes[index];

  Future<void> start() => _play();

  /// How long a scene stays when no voice is heard, by reading pace.
  Duration get readTime => Duration(milliseconds: 1500 + scene.say.runes.length * 62);

  Future<void> _play() async {
    final turn = ++_turn;
    _clock();
    lit = 0;
    notifyListeners();
    final text = scene.say;
    var spoken = TourVoiceState.unavailable;
    if (!mute) {
      mouth.stop();
      spoken = await voice.speak(text, language);
    }
    if (turn != _turn) return;
    voiceUnavailable = spoken == TourVoiceState.unavailable;
    if (!voiceUnavailable) mouth.begin(text, timing: voice is VoiceTiming ? voice as VoiceTiming : null);
    notifyListeners();
    final pace = readTime;
    _beat = Timer.periodic(Duration(milliseconds: (pace.inMilliseconds / (scene.marks.length + 1)).round().clamp(500, 3000)), (_) {
      if (lit < scene.marks.length) {
        lit++;
        notifyListeners();
      }
    });
    _next = Timer(pace + const Duration(milliseconds: 600), () {
      if (turn == _turn && !paused) advance();
    });
  }

  void _clock() {
    _beat?.cancel();
    _next?.cancel();
  }

  Future<void> advance() async {
    if (index >= scenes.length - 1) return finish();
    index++;
    await _play();
  }

  Future<void> back() async {
    if (index == 0) return _play();
    index--;
    await _play();
  }

  Future<void> replay() async {
    done = false;
    index = 0;
    await _play();
  }

  void togglePause() {
    paused = !paused;
    if (paused) {
      _clock();
      mouth.stop();
      unawaited(voice.stop());
      notifyListeners();
    } else {
      unawaited(_play());
    }
  }

  Future<void> finish() async {
    _turn++;
    _clock();
    mouth.stop();
    unawaited(voice.stop());
    done = true;
    lit = scene.marks.length;
    notifyListeners();
  }

  @override
  void dispose() {
    _turn++;
    _clock();
    mouth.dispose();
    unawaited(voice.stop());
    super.dispose();
  }
}

class ExplainerScreen extends StatefulWidget {
  const ExplainerScreen({super.key, required this.scenes, required this.voice, required this.language, this.closeLabel = 'Skip', this.nextLabel = 'Next', this.backLabel = 'Back', this.startLabel = 'Start my books', this.replayLabel = 'Watch again'});

  final List<ExplainerScene> scenes;
  final TourVoice voice;
  final String language;
  final String closeLabel;
  final String nextLabel;
  final String backLabel;
  final String startLabel;
  final String replayLabel;

  @override
  State<ExplainerScreen> createState() => _ExplainerScreenState();
}

class _ExplainerScreenState extends State<ExplainerScreen> {
  late final ExplainerController _c = ExplainerController(scenes: widget.scenes, voice: widget.voice, language: widget.language);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _c.start());
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final reduce = MediaQuery.of(context).disableAnimations;
    return Scaffold(
      key: const Key('explainer.screen'),
      body: SafeArea(
        child: ListenableBuilder(
          listenable: _c,
          builder: (context, _) {
            final scene = _c.scene;
            return Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: Column(
                children: [
                  Row(
                    children: [
                      for (var i = 0; i < _c.scenes.length; i++)
                        Expanded(
                          child: Container(
                            height: 4,
                            margin: const EdgeInsets.symmetric(horizontal: 2),
                            decoration: BoxDecoration(color: i <= _c.index ? Palette.accent : Palette.line, borderRadius: BorderRadius.circular(2)),
                          ),
                        ),
                      TextButton(key: const Key('explainer.skip'), onPressed: () => Navigator.of(context).pop(), child: Text(widget.closeLabel)),
                    ],
                  ),
                  Expanded(
                    child: AnimatedSwitcher(
                      duration: reduce ? Duration.zero : const Duration(milliseconds: 350),
                      child: Column(
                        key: ValueKey(_c.index),
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(scene.icon, size: 72, color: Palette.accent),
                          const SizedBox(height: 18),
                          Wrap(
                            alignment: WrapAlignment.center,
                            spacing: 10,
                            runSpacing: 10,
                            children: [
                              for (var i = 0; i < scene.marks.length; i++)
                                AnimatedContainer(
                                  key: Key('explainer.mark.$i'),
                                  duration: reduce ? Duration.zero : const Duration(milliseconds: 300),
                                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                                  decoration: BoxDecoration(
                                    color: i < _c.lit ? Palette.accent : Palette.surface,
                                    borderRadius: BorderRadius.circular(14),
                                    border: Border.all(color: i < _c.lit ? Palette.accent : Palette.line, width: 1.5),
                                  ),
                                  child: Text(scene.marks[i], style: text.titleMedium?.copyWith(color: i < _c.lit ? Colors.white : Palette.muted, fontWeight: FontWeight.w600)),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      ValueListenableBuilder<bool>(
                        valueListenable: _c.mouth.speaking,
                        builder: (context, speaking, _) => Bahi(mood: scene.mood, size: 120, talking: speaking, voice: _c.mouth.mouth, speaking: speaking),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Container(
                          key: const Key('explainer.caption'),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(color: Palette.surface, borderRadius: BorderRadius.circular(16), border: Border.all(color: Palette.line)),
                          child: Text(scene.say, style: text.bodyLarge),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      TextButton(key: const Key('explainer.back'), onPressed: _c.back, child: Text(widget.backLabel)),
                      IconButton(key: const Key('explainer.pause'), onPressed: _c.togglePause, icon: Icon(_c.paused ? Icons.play_arrow_rounded : Icons.pause_rounded)),
                      const Spacer(),
                      if (_c.done) TextButton(key: const Key('explainer.replay'), onPressed: _c.replay, child: Text(widget.replayLabel)),
                      const SizedBox(width: 8),
                      FilledButton(
                        key: const Key('explainer.next'),
                        onPressed: _c.done ? () => Navigator.of(context).pop() : _c.advance,
                        child: Text(_c.done ? widget.startLabel : widget.nextLabel),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
