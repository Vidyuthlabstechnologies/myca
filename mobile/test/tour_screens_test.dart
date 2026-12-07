import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/tour/tour_coach.dart';

import 'fake_api.dart';

Future<void> settle(WidgetTester tester) async {
  await tester.pumpAndSettle();
  await tester.pump(const Duration(seconds: 4));
  await tester.pumpAndSettle();
}

void main() {
  setUpAll(() async {
    final loader = FontLoader('Inter');
    for (final weight in ['Regular', 'Medium', 'SemiBold']) {
      loader.addFont(rootBundle.load('assets/fonts/Inter-$weight.ttf'));
    }
    await loader.load();
  });
  for (final (size, scale) in [
    (const Size(320, 568), 1.0),
    (const Size(320, 568), 1.6),
    (const Size(360, 640), 1.0),
    (const Size(360, 640), 2.0),
    (const Size(360, 800), 1.6),
    (const Size(411, 914), 1.0),
    (const Size(411, 914), 2.0),
    (const Size(740, 360), 1.0),
  ]) {
    testWidgets('the whole tour can be walked on a ${size.width.toInt()}x${size.height.toInt()} screen with text at $scale', (tester) async {
      tester.view.devicePixelRatio = 3;
      tester.view.physicalSize = size * 3;
      tester.view.padding = const FakeViewPadding(top: 72, bottom: 72);
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final found = <String>[];
      void errors(String at) {
        Object? e;
        while ((e = tester.takeException()) != null) {
          found.add('$at exception ${e.toString().split('\n').first}');
        }
      }

      Rect? card() => find.byType(TourCoach).evaluate().isEmpty ? null : tester.getRect(find.byType(TourCoach));
      Future<void> reach(String at, Finder target, String name) async {
        if (!tester.any(target)) {
          found.add('$at missing $name card=${card()}');
          return;
        }
        if (target.hitTestable().evaluate().isEmpty) {
          await tester.ensureVisible(target.first);
          await settle(tester);
        }
        if (target.hitTestable().evaluate().isEmpty) found.add('$at unreachable $name ${tester.getRect(target.first)} card=${card()}');
      }

      Future<bool> press(String at, Finder target, String name) async {
        await reach(at, target, name);
        if (!tester.any(target) || target.hitTestable().evaluate().isEmpty) return false;
        await tester.tap(target.hitTestable().first);
        await settle(tester);
        errors('$at after $name');
        return true;
      }

      Finder next() => tester.any(find.text('Next')) ? find.text('Next').last : find.text('Next');
      Future<void> coach(String at) async {
        final r = card();
        if (r == null) return;
        if (r.top < 24 || r.bottom > size.height - 24) found.add('$at card off screen $r');
        if (find.text('End tour').hitTestable().evaluate().isEmpty) found.add('$at End tour not tappable card=$r');
      }

      await tester.pumpWidget(MycaApp(state: testState(FakeMycaApi(signedIn: true), onboarded: false)));
      await tester.pumpAndSettle();
      errors('welcome');
      await press('welcome', find.text('Take a 2-minute tour first'), 'tour');
      await settle(tester);
      await coach('s1');
      if (await press('s1', find.text('Show me around'), 'Show me around')) {
        await coach('s2');
        await press('s2', next(), 'Next');
        await coach('s3');
        await reach('s3', find.text('New entry'), 'New entry');
        if (await press('s3', find.text('Show me'), 'Show me')) {
          await coach('s4');
          final amount = find.widgetWithText(TextField, 'Amount before GST');
          await reach('s4', amount, 'amount');
          if (amount.evaluate().isNotEmpty) await tester.enterText(amount, '8000');
          await press('s4', find.widgetWithText(ActionChip, '18%'), '18%');
          await press('s4', find.text('Preview'), 'Preview');
          await coach('s5');
          await press('s5', find.text('Post it'), 'Post it');
          await coach('s6');
          for (final at in ['s6', 's7', 's8', 's8a', 's8b', 's9']) {
            await press(at, next(), 'Next');
            await coach('after $at');
            final r = card();
            if (at != 's9' && r != null && tester.any(find.byType(ListView))) {
              final list = find.byType(ListView).last;
              final position = tester.state<ScrollableState>(find.descendant(of: list, matching: find.byType(Scrollable)).first).position;
              for (var i = 0; i < 4; i++) {
                position.jumpTo(position.maxScrollExtent);
                await settle(tester);
              }
              final lowest = find.descendant(of: list, matching: find.byType(Text)).evaluate().map((e) => tester.getRect(find.byWidget(e.widget).first).bottom).fold(0.0, (a, b) => a > b ? a : b);
              if (lowest > r.top) found.add('after $at last row hidden behind card lowest=$lowest card=$r');
            }
          }
          final question = find.widgetWithText(TextField, 'Message MyCA');
          if (!tester.any(question)) found.add('never reached the question box; on card ${find.textContaining(' of 14').evaluate().map((e) => (e.widget as Text).data).toList()}');
          if (tester.any(question)) {
            await reach('s10', question, 'question box');
            await tester.enterText(question, 'Who owes me?');
            await tester.testTextInput.receiveAction(TextInputAction.send);
            await settle(tester);
            errors('s10 asked');
            final r = card();
            final report = find.text('Report this answer');
            if (report.evaluate().isEmpty || (r != null && tester.getRect(report.last).bottom > r.top) || tester.getRect(report.last).top < 76) {
              found.add('s10 answer not in view report=${report.evaluate().isEmpty ? null : tester.getRect(report.last)} card=$r');
            }
            await press('s10', next(), 'Next');
            await coach('s10b');
            await press('s10b', next(), 'Next');
            await coach('s11');
            await press('s11', find.text('Start my books'), 'Start my books');
          }
        }
      }
      errors('end');
      expect(found, isEmpty);
    });
  }
}
