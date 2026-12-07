import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

enum Viseme { rest, closed, open, wide, narrow, round, small, teeth, soft }

class MouthPose {
  const MouthPose({required this.width, required this.top, required this.bottom, required this.sag, this.teeth = 0, this.tongue = 0, this.round = 0});

  final double width;
  final double top;
  final double bottom;
  final double sag;
  final double teeth;
  final double tongue;
  final double round;

  static MouthPose lerp(MouthPose a, MouthPose b, double t) => MouthPose(
    width: ui.lerpDouble(a.width, b.width, t)!,
    top: ui.lerpDouble(a.top, b.top, t)!,
    bottom: ui.lerpDouble(a.bottom, b.bottom, t)!,
    sag: ui.lerpDouble(a.sag, b.sag, t)!,
    teeth: ui.lerpDouble(a.teeth, b.teeth, t)!,
    tongue: ui.lerpDouble(a.tongue, b.tongue, t)!,
    round: ui.lerpDouble(a.round, b.round, t)!,
  );

  static const restPose = MouthPose(width: 0.92, top: 0, bottom: 0, sag: 4);
  static const closedPose = MouthPose(width: 0.8, top: 0, bottom: 0, sag: 1.5);
  static const openPose = MouthPose(width: 1.0, top: 5, bottom: 19, sag: 3, teeth: 0.35, tongue: 0.8);
  static const widePose = MouthPose(width: 1.2, top: 4, bottom: 9, sag: 2, teeth: 1, tongue: 0.25);
  static const narrowPose = MouthPose(width: 1.0, top: 2, bottom: 5, sag: 3, teeth: 1);
  static const roundPose = MouthPose(width: 0.55, top: 8, bottom: 15, sag: 2, tongue: 0.4, round: 1);
  static const smallPose = MouthPose(width: 0.35, top: 3.5, bottom: 7, sag: 2, round: 1);
  static const teethPose = MouthPose(width: 0.85, top: 3, bottom: 3, sag: 1, teeth: 1.6);
  static const softPose = MouthPose(width: 0.8, top: 2.5, bottom: 5, sag: 2, teeth: 0.6, tongue: 0.3);

  static MouthPose of(Viseme viseme) => switch (viseme) {
    Viseme.rest => restPose,
    Viseme.closed => closedPose,
    Viseme.open => openPose,
    Viseme.wide => widePose,
    Viseme.narrow => narrowPose,
    Viseme.round => roundPose,
    Viseme.small => smallPose,
    Viseme.teeth => teethPose,
    Viseme.soft => softPose,
  };
}

class MouthSite {
  const MouthSite({required this.x, required this.y, required this.width, required this.height, this.slant = 0});

  final double x;
  final double y;
  final double width;
  final double height;
  final double slant;
}

const _artSize = 312.0;
const _mouthFill = Color(0xFF5A1A22);
const _mouthInk = Color(0xFF1E1A1D);
const _tongue = Color(0xFFF0788A);
const _teeth = Color(0xFFFFF7EE);

const _sites = <String, MouthSite>{
  'happy': MouthSite(x: 166, y: 173, width: 22, height: 1),
  'thinking': MouthSite(x: 181, y: 178, width: 13, height: 0.8, slant: -3),
  'celebrate': MouthSite(x: 166, y: 186, width: 28, height: 1.2),
  'worried': MouthSite(x: 160, y: 184, width: 14, height: 0.8),
  'wave': MouthSite(x: 169, y: 173, width: 24, height: 1.1),
};

MouthSite mouthSiteOf(String mood) => _sites[mood] ?? _sites['happy']!;

class MouthPainter extends CustomPainter {
  MouthPainter({required this.pose, required this.site, required this.mood});

  final MouthPose pose;
  final MouthSite site;
  final String mood;

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.width / _artSize;
    canvas.save();
    canvas.translate(site.x * scale, site.y * scale);
    canvas.scale(scale);
    final w = site.width * pose.width;
    final top = pose.top * site.height;
    final bottom = pose.bottom * site.height;
    final sag = pose.sag * (mood == 'worried' ? -0.8 : 1.0);
    final left = Offset(-w, 0);
    final right = Offset(w, site.slant * 0.0);
    final openness = top + bottom;
    if (openness < 1.2) {
      final line = Path()
        ..moveTo(left.dx, left.dy)
        ..quadraticBezierTo(0, sag * 2 * site.height, right.dx, right.dy);
      canvas.drawPath(
        line,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 5
          ..strokeCap = StrokeCap.round
          ..color = _mouthInk,
      );
      canvas.restore();
      return;
    }
    final pinch = pose.round;
    final upperY = sag - top;
    final lowerY = sag + bottom;
    final mouth = Path()
      ..moveTo(left.dx, left.dy)
      ..cubicTo(left.dx * (1 - 0.45 * pinch), upperY * 1.35, right.dx * (1 - 0.45 * pinch), upperY * 1.35, right.dx, right.dy)
      ..cubicTo(right.dx * (1 - 0.15 * pinch), lowerY * 1.28, left.dx * (1 - 0.15 * pinch), lowerY * 1.28, left.dx, left.dy)
      ..close();
    canvas.drawPath(mouth, Paint()..color = _mouthFill);
    canvas.save();
    canvas.clipPath(mouth);
    if (pose.teeth > 0.05) {
      final strip = (math.min(pose.teeth, 1.0) * 0.55 + 0.1) * (top + sag.abs() * 0.5 + 3);
      canvas.drawRRect(
        RRect.fromRectAndCorners(Rect.fromLTRB(left.dx * 0.8, upperY - 4, right.dx * 0.8, upperY + strip.clamp(2.0, 9.0)), bottomLeft: const Radius.circular(3), bottomRight: const Radius.circular(3)),
        Paint()..color = _teeth,
      );
    }
    if (pose.tongue > 0.05 && bottom > 4) {
      final tongueWidth = w * (0.55 + 0.1 * pose.tongue);
      final tongueHeight = bottom * 0.5 * pose.tongue + 2;
      canvas.drawOval(Rect.fromCenter(center: Offset(0, lowerY - tongueHeight * 0.55), width: tongueWidth * 2, height: tongueHeight * 1.4), Paint()..color = _tongue);
    }
    canvas.restore();
    canvas.drawPath(
      mouth,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..strokeJoin = StrokeJoin.round
        ..color = _mouthInk,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(MouthPainter old) => old.pose != pose || old.site != site || old.mood != mood;
}

class BahiSpeaking extends StatefulWidget {
  const BahiSpeaking({super.key, required this.mood, required this.size, required this.voice});

  final String mood;
  final double size;
  final ValueListenable<Viseme> voice;

  @override
  State<BahiSpeaking> createState() => _BahiSpeakingState();
}

class _BahiSpeakingState extends State<BahiSpeaking> with SingleTickerProviderStateMixin {
  late final Ticker _ticker = createTicker(_tick);
  MouthPose _pose = MouthPose.restPose;
  Duration _last = Duration.zero;
  double _bob = 0;
  double _phase = 0;

  @override
  void initState() {
    super.initState();
    _ticker.start();
  }

  void _tick(Duration elapsed) {
    final dt = ((elapsed - _last).inMicroseconds / 1e6).clamp(0.0, 0.06);
    _last = elapsed;
    final target = MouthPose.of(widget.voice.value);
    final follow = 1 - math.exp(-dt * 24);
    final next = MouthPose.lerp(_pose, target, follow);
    final speaking = widget.voice.value != Viseme.rest;
    _phase += dt * 5.5;
    final bobTarget = speaking ? math.sin(_phase * 2) * 1.2 + (next.top + next.bottom) * 0.12 : 0.0;
    setState(() {
      _pose = next;
      _bob += (bobTarget - _bob) * (1 - math.exp(-dt * 10));
    });
  }

  @override
  void dispose() {
    _ticker.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final size = widget.size;
    final speaking = widget.voice.value != Viseme.rest;
    final lean = speaking ? math.sin(_phase) * 0.012 : 0.0;
    final squash = 1 + (_pose.top + _pose.bottom) * 0.0007;
    return Transform.translate(
      offset: Offset(0, _bob * size / _artSize),
      child: Transform(
        alignment: Alignment.bottomCenter,
        transform: Matrix4.diagonal3Values(1 / squash, squash, 1)..rotateZ(lean),
        child: Stack(
          fit: StackFit.expand,
          children: [
            Image.asset('assets/mascot/${widget.mood}_quiet.png', package: 'myca_design', width: size, height: size, fit: BoxFit.contain, filterQuality: FilterQuality.medium, excludeFromSemantics: true),
            CustomPaint(painter: MouthPainter(pose: _pose, site: mouthSiteOf(widget.mood), mood: widget.mood)),
          ],
        ),
      ),
    );
  }
}
