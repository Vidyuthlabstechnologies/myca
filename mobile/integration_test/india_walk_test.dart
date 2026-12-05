import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:myca/main.dart' as app;

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  Future<void> settle(WidgetTester tester, [int seconds = 3]) async {
    for (var i = 0; i < seconds * 4; i++) {
      await tester.pump(const Duration(milliseconds: 250));
    }
  }

  var shotNumber = 0;
  var converted = false;
  Future<void> shot(WidgetTester tester, String name) async {
    await settle(tester, 1);
    if (!converted) {
      await binding.convertFlutterSurfaceToImage();
      converted = true;
    }
    await tester.pump();
    shotNumber++;
    await binding.takeScreenshot('${shotNumber.toString().padLeft(2, '0')}-$name');
  }

  Future<bool> tapText(WidgetTester tester, String text) async {
    final found = find.text(text);
    if (found.evaluate().isEmpty) return false;
    await tester.tap(found.first, warnIfMissed: false);
    await settle(tester, 2);
    return true;
  }

  Future<void> back(WidgetTester tester) async {
    final button = find.byType(BackButton);
    final icon = find.byTooltip('Back');
    if (button.evaluate().isNotEmpty) {
      await tester.tap(button.first);
    } else if (icon.evaluate().isNotEmpty) {
      await tester.tap(icon.first);
    } else {
      return;
    }
    await settle(tester, 2);
  }

  testWidgets('India app walk: first run, setup, home and the main screens', (tester) async {
    app.main();
    await settle(tester, 4);
    await shot(tester, 'first-screen');

    const phone = String.fromEnvironment('MYCA_WALK_PHONE', defaultValue: '+919000000001');
    const code = String.fromEnvironment('MYCA_WALK_CODE', defaultValue: '246810');

    Future<bool> fill(String label, String value) async {
      final field = find.widgetWithText(TextField, label);
      if (field.evaluate().isEmpty) return false;
      await tester.enterText(field.first, value);
      FocusManager.instance.primaryFocus?.unfocus();
      await settle(tester, 1);
      return true;
    }

    for (var step = 0; step < 30; step++) {
      if (find.text('New entry').evaluate().isNotEmpty) break;
      await shot(tester, 'onboarding-$step');
      if (await tapText(tester, 'Get started')) continue;
      if (await fill('Mobile number', phone)) {
        await tapText(tester, 'Send code');
        continue;
      }
      if (await fill('Code', code)) {
        await tapText(tester, 'Sign in');
        continue;
      }
      if (find.text('I agree').evaluate().isNotEmpty) {
        for (final box in find.byType(CheckboxListTile).evaluate().toList()) {
          final tile = find.byWidget(box.widget).first;
          await tester.ensureVisible(tile);
          await tester.tap(tile, warnIfMissed: false);
          await settle(tester, 1);
        }
        await tester.ensureVisible(find.text('I agree'));
        await tapText(tester, 'I agree');
        continue;
      }
      if (await fill('Your name', 'Asha')) {
        await tapText(tester, 'Continue');
        continue;
      }
      if (find.text('Try a demo business first').evaluate().isNotEmpty) {
        await fill('Business name', 'Emulator Traders');
        await shot(tester, 'business-setup-filled');
        await tapText(tester, 'Try a demo business first');
        await settle(tester, 8);
        continue;
      }
      if (await tapText(tester, 'Starting fresh')) continue;
      if (await tapText(tester, 'Skip for now')) continue;
      if (await tapText(tester, 'Continue')) continue;
      await settle(tester, 3);
    }
    expect(find.text('New entry'), findsWidgets, reason: 'the walk should reach the home screen');
    await shot(tester, 'home');

    if (find.byType(Scrollable).evaluate().isNotEmpty) {
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -600));
      await settle(tester, 1);
      await shot(tester, 'home-scrolled');
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 1200));
      await settle(tester, 1);
    }

    if (await tapText(tester, 'New entry')) {
      await shot(tester, 'new-entry');
      for (final label in ['I sold something', 'I bought something', 'I paid an expense', 'Counter sale']) {
        if (await tapText(tester, label)) {
          await shot(tester, label.toLowerCase().replaceAll(' ', '-'));
          await back(tester);
          await tapText(tester, 'New entry');
        }
      }
      await tester.tapAt(const Offset(10, 60));
      await settle(tester, 1);
    }

    for (final label in ['Taxes and filings', 'Reports', 'Cash', 'Sales', 'Purchases', 'Customers']) {
      if (await tapText(tester, label)) {
        await shot(tester, label.toLowerCase().replaceAll(' ', '-'));
        await back(tester);
      }
    }

    final avatar = find.text('N');
    if (avatar.evaluate().isNotEmpty) {
      await tester.tap(avatar.first);
      await settle(tester, 2);
      await shot(tester, 'business-menu');
    }
  });
}
