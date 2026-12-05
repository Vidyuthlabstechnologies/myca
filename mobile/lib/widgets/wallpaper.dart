import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../theme.dart';
import 'glass.dart';

class MycaWallpaper extends StatelessWidget {
  const MycaWallpaper({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final p = paletteOf(context);
    if (glassIsSolid(context)) return ColoredBox(color: p.canvas, child: child);
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Stack(
      fit: StackFit.expand,
      children: [
        RepaintBoundary(
          child: CustomPaint(
            painter: _WallpaperPainter(dark: dark, canvas: p.canvas),
          ),
        ),
        child,
      ],
    );
  }
}

class _WallpaperPainter extends CustomPainter {
  const _WallpaperPainter({required this.dark, required this.canvas});

  final bool dark;
  final Color canvas;

  static final _grain = () {
    final random = Random(7);
    return [
      for (var i = 0; i < 700; i++) (random.nextDouble(), random.nextDouble()),
    ];
  }();

  void _glow(Canvas canvas, Size size, Offset at, double radius, Color color) {
    final center = Offset(size.width * at.dx, size.height * at.dy);
    final paint = Paint()
      ..shader = ui.Gradient.radial(center, radius, [
        color,
        color.withValues(alpha: 0),
      ]);
    canvas.drawRect(Offset.zero & size, paint);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final base = dark
        ? const [Color(0xFF0B2A1E), Color(0xFF0A1713)]
        : const [Color(0xFFFBF8F0), Color(0xFFEDF2E8)];
    canvas.drawRect(
      rect,
      Paint()
        ..shader = ui.Gradient.linear(
          Offset.zero,
          Offset(0, size.height),
          base,
        ),
    );
    final r = size.longestSide;
    if (dark) {
      _glow(
        canvas,
        size,
        const Offset(0, 0),
        r * 0.55,
        const Color(0x8C2F9D6F),
      );
      _glow(
        canvas,
        size,
        const Offset(1.05, 0.3),
        r * 0.5,
        const Color(0x47E2A93B),
      );
      _glow(
        canvas,
        size,
        const Offset(0.3, 1.08),
        r * 0.55,
        const Color(0x4DC8312B),
      );
    } else {
      _glow(
        canvas,
        size,
        const Offset(0.05, -0.02),
        r * 0.5,
        const Color(0x8CE2A93B),
      );
      _glow(
        canvas,
        size,
        const Offset(1.05, 0.12),
        r * 0.5,
        const Color(0x802F9D6F),
      );
      _glow(
        canvas,
        size,
        const Offset(0.2, 1.04),
        r * 0.55,
        const Color(0xF2BFE0EE),
      );
      _glow(
        canvas,
        size,
        const Offset(1.0, 0.98),
        r * 0.45,
        const Color(0x4DFF7B5C),
      );
    }
    final dots = Paint()
      ..color = (dark ? Colors.white : const Color(0xFF15181B)).withValues(
        alpha: dark ? 0.07 : 0.06,
      )
      ..strokeWidth = 1.1
      ..strokeCap = StrokeCap.round;
    canvas.drawPoints(ui.PointMode.points, [
      for (final (x, y) in _grain) Offset(x * size.width, y * size.height),
    ], dots);
  }

  @override
  bool shouldRepaint(_WallpaperPainter old) =>
      old.dark != dark || old.canvas != canvas;
}
