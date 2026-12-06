import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:myca/main.dart' as app;
import 'package:myca/widgets.dart' show RowCard;

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  Future<void> settle(WidgetTester tester, [int seconds = 3]) async {
    for (var i = 0; i < seconds * 4; i++) {
      await tester.pump(const Duration(milliseconds: 250));
    }
  }

  final clock = Stopwatch()..start();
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
    await tester.ensureVisible(found.first);
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(found.first, warnIfMissed: false);
    await settle(tester, 2);
    return true;
  }

  Future<void> back(WidgetTester tester) async {
    final scaffolds = find.byType(Scaffold);
    if (scaffolds.evaluate().isEmpty) return;
    final navigator = Navigator.of(tester.element(scaffolds.last), rootNavigator: true);
    if (navigator.canPop()) {
      await navigator.maybePop();
      await settle(tester, 2);
    }
  }

  String slug(String label) => label.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-');

  Future<void> visit(WidgetTester tester, String label) async {
    if (clock.elapsed > const Duration(minutes: 14)) return;
    final target = find.text(label);
    for (var i = 0; i < 6 && target.evaluate().isEmpty; i++) {
      if (find.byType(Scrollable).evaluate().isEmpty) break;
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -500));
      await settle(tester, 1);
    }
    if (target.evaluate().isEmpty) return;
    await tester.ensureVisible(target.first);
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(target.first, warnIfMissed: false);
    await settle(tester, 3);
    await shot(tester, slug(label));
    await back(tester);
    for (var i = 0; i < 6; i++) {
      if (find.byType(Scrollable).evaluate().isEmpty) break;
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 500));
      await tester.pump(const Duration(milliseconds: 200));
    }
    await settle(tester, 1);
  }

  const mode = String.fromEnvironment('MYCA_WALK_MODE', defaultValue: 'english');

  Future<void> switchToHindi(WidgetTester tester) async {
    final avatar = find.text('D');
    if (avatar.evaluate().isEmpty) return;
    await tester.tap(avatar.first);
    await settle(tester, 2);
    if (await tapText(tester, 'Language')) {
      await tapText(tester, 'हिन्दी');
    }
    await back(tester);
    await settle(tester, 2);
  }

  Future<void> tapNth(WidgetTester tester, int index, String name) async {
    if (clock.elapsed > const Duration(minutes: 14)) return;
    final tiles = find.byType(ListTile);
    if (tiles.evaluate().length <= index) return;
    await tester.ensureVisible(tiles.at(index));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(tiles.at(index), warnIfMissed: false);
    await settle(tester, 3);
    await shot(tester, name);
    await back(tester);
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
      if (find.byKey(const ValueKey('consent.list')).evaluate().isNotEmpty && find.text('I agree').evaluate().isEmpty && find.byType(Scrollable).evaluate().isNotEmpty) {
        await tester.drag(find.byType(Scrollable).first, const Offset(0, -2500));
        await settle(tester, 1);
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
      if (find.text('Business name').evaluate().isNotEmpty && find.text('Try a demo business first').evaluate().isEmpty && find.byType(Scrollable).evaluate().isNotEmpty) {
        await tester.drag(find.byType(Scrollable).first, const Offset(0, -400));
        await settle(tester, 1);
      }
      if (find.text('Try a demo business first').evaluate().isNotEmpty) {
        await fill('Business name', 'Emulator Traders');
        FocusManager.instance.primaryFocus?.unfocus();
        await settle(tester, 1);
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

    if (mode == 'tools' || mode == 'tools-small') {
      Future<void> top() async {
        for (var i = 0; i < 8; i++) {
          if (find.byType(Scrollable).evaluate().isEmpty) break;
          await tester.drag(find.byType(Scrollable).first, const Offset(0, 800));
          await tester.pump(const Duration(milliseconds: 150));
        }
        await settle(tester, 1);
      }

      Future<void> openAndShoot(Finder target, String name) async {
        await tester.ensureVisible(target);
        await tester.pump(const Duration(milliseconds: 300));
        await tester.tap(target, warnIfMissed: false);
        await settle(tester, 3);
        await shot(tester, name);
        final inner = find.byType(ListTile).evaluate().isNotEmpty
            ? find.byType(ListTile).first
            : (find.byType(RowCard).evaluate().isNotEmpty ? find.byType(RowCard).first : null);
        if (inner != null) {
          await tester.ensureVisible(inner);
          await tester.tap(inner, warnIfMissed: false);
          await settle(tester, 3);
          await shot(tester, '$name-sub');
          await back(tester);
        }
        await back(tester);
        await settle(tester, 1);
      }

      final taxes = find.byWidgetPredicate((w) => w is Text && RegExp(r'^\d+ things? (need|needs|waiting)', caseSensitive: false).hasMatch(w.data ?? ''));
      if (taxes.evaluate().isNotEmpty) await openAndShoot(taxes.first, 'tools-taxes');
      if (taxes.evaluate().isNotEmpty) {
        await tester.tap(taxes.first, warnIfMissed: false);
        await settle(tester, 3);
        for (var i = 0; i < 10 && find.text('Income tax checks').evaluate().isEmpty; i++) {
          if (find.byType(Scrollable).evaluate().isEmpty) break;
          await tester.drag(find.byType(Scrollable).first, const Offset(0, -500));
          await settle(tester, 1);
        }
        await shot(tester, 'tools-taxes-bottom');
        if (find.text('Income tax checks').evaluate().isNotEmpty) {
          await tester.ensureVisible(find.text('Income tax checks').first);
          await tester.tap(find.text('Income tax checks').first, warnIfMissed: false);
          await settle(tester, 3);
          await shot(tester, 'tools-income-tax-checks');
          await back(tester);
        }
        await back(tester);
        await settle(tester, 1);
      }
      await top();
      final seen = <String>{};
      var quiet = 0;
      for (var pass = 0; pass < 30 && quiet < 4 && clock.elapsed < const Duration(minutes: 20); pass++) {
        final fresh = [for (final element in find.byType(RowCard).evaluate()) (element.widget as RowCard).title].where((title) => !seen.contains(title)).toList();
        if (fresh.isEmpty) {
          quiet++;
        } else {
          quiet = 0;
        }
        for (final title in fresh) {
          seen.add(title);
          final row = find.byWidgetPredicate((w) => w is RowCard && w.title == title);
          if (row.evaluate().isEmpty) continue;
          await openAndShoot(row.first, 'tools-row-${seen.length}');
          if (find.byType(Scrollable).evaluate().isEmpty) break;
        }
        if (find.byType(Scrollable).evaluate().isNotEmpty) {
          await tester.drag(find.byType(Scrollable).first, const Offset(0, -300));
          await settle(tester, 1);
        }
      }
      return;
    }

    if (mode == 'hindi-dark') {
      await switchToHindi(tester);
      await shot(tester, 'hi-home');
      if (find.byType(Scrollable).evaluate().isNotEmpty) {
        await tester.drag(find.byType(Scrollable).first, const Offset(0, -700));
        await settle(tester, 1);
        await shot(tester, 'hi-home-scrolled');
        await tester.drag(find.byType(Scrollable).first, const Offset(0, 1400));
        await settle(tester, 1);
      }
      final hiTaxes = find.byWidgetPredicate((w) => w is Text && RegExp(r'^\d+ काम').hasMatch(w.data ?? ''));
      if (hiTaxes.evaluate().isNotEmpty) {
        await tester.ensureVisible(hiTaxes.first);
        await tester.tap(hiTaxes.first, warnIfMissed: false);
        await settle(tester, 3);
        await shot(tester, 'hi-taxes');
        final first = find.byType(RowCard);
        if (first.evaluate().isNotEmpty) {
          await tester.tap(first.first, warnIfMissed: false);
          await settle(tester, 3);
          await shot(tester, 'hi-taxes-detail');
          await back(tester);
        }
        await back(tester);
        await settle(tester, 1);
      }
      final fab = find.byType(FloatingActionButton);
      if (fab.evaluate().isNotEmpty) {
        await tester.tap(fab.first);
        await settle(tester, 2);
        await shot(tester, 'hi-new-entry');
        await back(tester);
      }
      for (var i = 0; i < 8; i++) {
        await tapNth(tester, i, 'hi-home-item-$i');
      }
      final avatar = find.text('D');
      if (avatar.evaluate().isNotEmpty) {
        await tester.tap(avatar.first);
        await settle(tester, 2);
        await shot(tester, 'hi-business-menu');
        for (var i = 1; i < 8; i++) {
          await tapNth(tester, i, 'hi-menu-item-$i');
          if (find.byType(Scrollable).evaluate().isEmpty || find.byType(ListTile).evaluate().length <= i) {
            await tester.tap(avatar.first, warnIfMissed: false);
            await settle(tester, 2);
          }
        }
      }
      return;
    }

    for (final label in ['I sold something', 'I bought something', 'I paid an expense', 'Counter sale', 'Just ask']) {
      if (await tapText(tester, 'New entry')) {
        if (await tapText(tester, label)) {
          await shot(tester, slug(label));
          await back(tester);
        }
        await back(tester);
        await settle(tester, 1);
      }
    }

    for (final label in ['Sales', 'Purchases', 'Owed to you', 'You owe suppliers', 'GSTR-1 (monthly) for October 2026', 'Pune Office Supplies']) {
      await visit(tester, label);
    }

    final avatar = find.text('D');
    if (avatar.evaluate().isNotEmpty) {
      await tester.tap(avatar.first);
      await settle(tester, 2);
      await shot(tester, 'business-menu');
      for (final label in ['Plan and billing', 'Security', 'People', 'Language', 'Connections', 'Your privacy', 'Your businesses']) {
        await visit(tester, label);
        if (find.text('Sign out').evaluate().isEmpty && find.text(label).evaluate().isEmpty) {
          await tester.tap(avatar.first);
          await settle(tester, 2);
        }
      }
    }
  });
}
