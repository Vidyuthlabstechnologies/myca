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

    await tapText(tester, 'Get started');
    await shot(tester, 'after-get-started');

    for (var i = 0; i < 4; i++) {
      if (await tapText(tester, 'Skip for now')) continue;
      final fields = find.byType(TextField);
      if (fields.evaluate().isNotEmpty && find.text('Continue').evaluate().isNotEmpty) {
        await tester.enterText(fields.first, 'Emulator Traders');
        await settle(tester, 1);
        await shot(tester, 'setup-filled');
        await tapText(tester, 'Continue');
        continue;
      }
      break;
    }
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
