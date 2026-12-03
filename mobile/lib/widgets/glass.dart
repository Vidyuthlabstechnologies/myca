import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';

import '../theme.dart';
import 'motion.dart';

const double glassSheetRadius = 28;
const double glassBlur = 28;
const double glassOpacityLight = 0.97;
const double glassOpacityDark = 0.9;

bool glassBlurEnabled = true;

bool glassIsSolid(BuildContext context) => !glassBlurEnabled || (MediaQuery.maybeHighContrastOf(context) ?? false);

class MycaGlass extends StatelessWidget {
  const MycaGlass({
    super.key,
    required this.child,
    this.borderRadius = BorderRadius.zero,
    this.blur = glassBlur,
    this.opacity,
    this.edge = true,
  });

  final Widget child;
  final BorderRadius borderRadius;
  final double blur;
  final double? opacity;
  final bool edge;

  @override
  Widget build(BuildContext context) {
    final p = paletteOf(context);
    final dark = Theme.of(context).brightness == Brightness.dark;
    final solid = glassIsSolid(context);
    final fill = p.surface.withValues(alpha: solid ? 1 : (opacity ?? (dark ? glassOpacityDark : glassOpacityLight)));
    final sheen = (dark ? Colors.white : Colors.white).withValues(alpha: dark ? 0.06 : 0.55);
    final body = DecoratedBox(
      decoration: BoxDecoration(
        color: fill,
        borderRadius: borderRadius,
        gradient: solid
            ? null
            : LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.center,
                colors: [Color.alphaBlend(sheen, fill), fill],
              ),
        border: edge && !solid ? Border.all(color: p.line.withValues(alpha: 0.7), width: 0.8) : null,
      ),
      child: Material(type: MaterialType.transparency, child: child),
    );
    if (solid) return ClipRRect(borderRadius: borderRadius, child: body);
    return ClipRRect(
      borderRadius: borderRadius,
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: blur, sigmaY: blur),
        child: body,
      ),
    );
  }
}

class MycaGlassSheet extends StatelessWidget {
  const MycaGlassSheet({super.key, required this.child, this.handle = true});

  final Widget child;
  final bool handle;

  @override
  Widget build(BuildContext context) {
    final p = paletteOf(context);
    return MycaGlass(
      borderRadius: const BorderRadius.vertical(top: Radius.circular(glassSheetRadius)),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (handle)
            Padding(
              padding: const EdgeInsets.only(top: 8, bottom: 4),
              child: Semantics(
                label: 'Drag to close',
                child: Container(
                  width: 36,
                  height: 5,
                  decoration: BoxDecoration(color: p.line, borderRadius: BorderRadius.circular(3)),
                ),
              ),
            ),
          Flexible(child: child),
        ],
      ),
    );
  }
}

Future<T?> showMycaSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool isScrollControlled = false,
  bool useSafeArea = false,
  bool isDismissible = true,
  bool enableDrag = true,
  bool? showDragHandle,
  bool useRootNavigator = false,
  BoxConstraints? constraints,
  Color? barrierColor,
  RouteSettings? routeSettings,
}) {
  return showModalBottomSheet<T>(
    context: context,
    builder: (sheetContext) => MycaGlassSheet(handle: showDragHandle ?? true, child: builder(sheetContext)),
    isScrollControlled: isScrollControlled,
    useSafeArea: useSafeArea,
    isDismissible: isDismissible,
    enableDrag: enableDrag,
    useRootNavigator: useRootNavigator,
    constraints: constraints,
    barrierColor: barrierColor,
    routeSettings: routeSettings,
    backgroundColor: Colors.transparent,
    elevation: 0,
    showDragHandle: false,
    clipBehavior: Clip.none,
    sheetAnimationStyle: sheetMotion(context),
  );
}

class GlassSurface extends StatelessWidget {
  const GlassSurface({super.key, required this.child, this.radius = 22, this.padding, this.tint, this.edge, this.blur = 22});

  final Widget child;
  final double radius;
  final EdgeInsetsGeometry? padding;
  final Color? tint;
  final Color? edge;
  final double blur;

  @override
  Widget build(BuildContext context) {
    final p = paletteOf(context);
    if (!glassLook(context)) {
      return DecoratedBox(
        decoration: BoxDecoration(color: p.surface, borderRadius: BorderRadius.circular(radiusCard), border: Border.all(color: edge ?? p.line)),
        child: ClipRRect(borderRadius: BorderRadius.circular(radiusCard), child: padding == null ? child : Padding(padding: padding!, child: child)),
      );
    }
    final dark = Theme.of(context).brightness == Brightness.dark;
    final solid = glassIsSolid(context);
    final shape = BorderRadius.circular(radius);
    final base = dark ? const Color(0xFF182420).withValues(alpha: 0.5) : Colors.white.withValues(alpha: 0.6);
    final fill = solid
        ? p.surface
        : tint == null
            ? base
            : Color.alphaBlend(tint!.withValues(alpha: dark ? 0.18 : 0.35), base);
    final body = DecoratedBox(
      decoration: BoxDecoration(
        color: fill,
        borderRadius: shape,
        border: Border.all(color: edge ?? (solid ? p.line : Colors.white.withValues(alpha: dark ? 0.16 : 0.8)), width: edge == null ? 1 : 1.6),
      ),
      child: padding == null ? child : Padding(padding: padding!, child: child),
    );
    return CustomPaint(
      painter: solid ? null : _OutsideShadow(radius: radius, strong: dark),
      child: ClipRRect(
        borderRadius: shape,
        child: solid ? body : BackdropFilter(filter: ImageFilter.blur(sigmaX: blur, sigmaY: blur), child: body),
      ),
    );
  }
}

class _OutsideShadow extends CustomPainter {
  const _OutsideShadow({required this.radius, required this.strong});

  final double radius;
  final bool strong;

  @override
  void paint(Canvas canvas, Size size) {
    final card = RRect.fromRectAndRadius(Offset.zero & size, Radius.circular(radius));
    canvas.save();
    canvas.clipPath(Path.combine(PathOperation.difference, Path()..addRect((Offset.zero & size).inflate(80)), Path()..addRRect(card)));
    canvas.drawRRect(
      card.shift(const Offset(0, 10)),
      Paint()
        ..color = const Color(0xFF0E3B2B).withValues(alpha: strong ? 0.55 : 0.2)
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 14),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(_OutsideShadow old) => old.radius != radius || old.strong != strong;
}

BoxDecoration glassPlate(BuildContext context, {double radius = radiusCard}) {
  final p = paletteOf(context);
  if (!glassLook(context)) return BoxDecoration(color: p.surface, borderRadius: BorderRadius.circular(radius), border: Border.all(color: p.line));
  final dark = Theme.of(context).brightness == Brightness.dark;
  final solid = glassIsSolid(context);
  return BoxDecoration(
    color: solid ? p.surface : (dark ? const Color(0xFF182420).withValues(alpha: 0.62) : Colors.white.withValues(alpha: 0.7)),
    borderRadius: BorderRadius.circular(solid ? radius : 22),
    border: Border.all(color: solid ? p.line : Colors.white.withValues(alpha: dark ? 0.16 : 0.8)),
  );
}

class FabFade extends StatelessWidget {
  const FabFade({super.key, required this.child});

  final Widget child;

  static const dock = 72.0;

  @override
  Widget build(BuildContext context) {
    if (!glassLook(context) || MediaQuery.sizeOf(context).height < 480) return child;
    return Column(
      children: [
        Expanded(
          child: ShaderMask(
            shaderCallback: (rect) => LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: const [Color(0xFF000000), Color(0xFF000000), Color(0x00000000)],
              stops: [0, 1 - 28 / rect.height, 1],
            ).createShader(rect),
            blendMode: BlendMode.dstIn,
            child: child,
          ),
        ),
        const SizedBox(height: dock),
      ],
    );
  }
}
