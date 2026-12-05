import 'package:flutter/material.dart';

const mycaEaseOut = Cubic(0.23, 1, 0.32, 1);
const mycaDrawerCurve = Cubic(0.32, 0.72, 0, 1);

bool reduceMotion(BuildContext context) =>
    MediaQuery.disableAnimationsOf(context);

AnimationStyle sheetMotion(BuildContext context) => reduceMotion(context)
    ? AnimationStyle.noAnimation
    : const AnimationStyle(
        duration: Duration(milliseconds: 320),
        reverseDuration: Duration(milliseconds: 240),
        curve: mycaDrawerCurve,
        reverseCurve: mycaDrawerCurve,
      );

class PressScale extends StatefulWidget {
  const PressScale({super.key, required this.child, this.scale = 0.97});

  final Widget child;
  final double scale;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;

  void _set(bool value) {
    if (_down != value && mounted) setState(() => _down = value);
  }

  @override
  Widget build(BuildContext context) {
    final still = reduceMotion(context);
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (_) => _set(true),
      onPointerUp: (_) => _set(false),
      onPointerCancel: (_) => _set(false),
      child: AnimatedScale(
        scale: _down && !still ? widget.scale : 1,
        duration: still
            ? Duration.zero
            : Duration(milliseconds: _down ? 100 : 160),
        curve: mycaEaseOut,
        child: widget.child,
      ),
    );
  }
}
