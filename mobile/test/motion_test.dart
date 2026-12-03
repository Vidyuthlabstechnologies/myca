import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/theme.dart';
import 'package:myca/widgets/glass.dart';
import 'package:myca/widgets/motion.dart';

Widget host(Widget child, {bool still = false}) => MediaQuery(
  data: MediaQueryData(disableAnimations: still),
  child: MaterialApp(
    theme: mycaTheme(),
    home: Scaffold(body: Center(child: child)),
  ),
);

double scaleOf(WidgetTester tester) =>
    tester.widget<AnimatedScale>(find.byType(AnimatedScale)).scale;

void main() {
  testWidgets('a pressed button shrinks at once and returns on release', (
    tester,
  ) async {
    await tester.pumpWidget(
      host(
        PressScale(
          child: FilledButton(onPressed: () {}, child: const Text('Go')),
        ),
      ),
    );
    expect(scaleOf(tester), 1);
    final press = await tester.startGesture(tester.getCenter(find.text('Go')));
    await tester.pump();
    expect(scaleOf(tester), 0.97);
    await press.up();
    await tester.pump();
    expect(scaleOf(tester), 1);
  });

  testWidgets(
    'a cancelled press (the finger slides away) also returns to full size',
    (tester) async {
      await tester.pumpWidget(
        host(
          PressScale(
            child: FilledButton(onPressed: () {}, child: const Text('Go')),
          ),
        ),
      );
      final press = await tester.startGesture(
        tester.getCenter(find.text('Go')),
      );
      await tester.pump();
      await press.cancel();
      await tester.pump();
      expect(scaleOf(tester), 1);
    },
  );

  testWidgets('with animations removed, pressing does not scale', (
    tester,
  ) async {
    await tester.pumpWidget(
      host(
        PressScale(
          child: FilledButton(onPressed: () {}, child: const Text('Go')),
        ),
        still: true,
      ),
    );
    final press = await tester.startGesture(tester.getCenter(find.text('Go')));
    await tester.pump();
    expect(scaleOf(tester), 1);
    await press.up();
  });

  testWidgets(
    'a sheet slides with the drawer curve, and appears at once when animations are removed',
    (tester) async {
      late BuildContext context;
      await tester.pumpWidget(
        host(
          Builder(
            builder: (c) {
              context = c;
              return const SizedBox();
            },
          ),
        ),
      );
      unawaited(
        showMycaSheet<void>(
          context: context,
          builder: (_) =>
              const SizedBox(height: 120, child: Text('Sheet body')),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 60));
      expect(find.text('Sheet body'), findsOneWidget);
      final mid = tester.getTopLeft(find.text('Sheet body')).dy;
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(find.text('Sheet body')).dy, lessThan(mid));

      Navigator.of(context).pop();
      await tester.pumpAndSettle();

      await tester.pumpWidget(
        host(
          Builder(
            builder: (c) {
              context = c;
              return const SizedBox();
            },
          ),
          still: true,
        ),
      );
      unawaited(
        showMycaSheet<void>(
          context: context,
          builder: (_) =>
              const SizedBox(height: 120, child: Text('Sheet body')),
        ),
      );
      await tester.pump();
      await tester.pump();
      final settled = tester.getTopLeft(find.text('Sheet body')).dy;
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(find.text('Sheet body')).dy, settled);
    },
  );
}
