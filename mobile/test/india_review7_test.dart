import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/main.dart';
import 'package:myca/registers.dart';
import 'package:myca/screens/party_screen.dart';
import 'package:myca/screens/taxes_screen.dart';

import 'fake_api.dart';

const offline = 'Cannot reach MyCA. Check your connection and try again.';

Future<void> tall(WidgetTester tester, FakeMycaApi api, Widget screen) async {
  tester.view.physicalSize = const Size(800, 4000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final state = testState(api);
  if (screen is! MycaApp) await state.refresh();
  await tester.pumpWidget(screen is MycaApp ? screen : MaterialApp(home: AppScope(state: state, child: screen)));
  await tester.pumpAndSettle();
}

Future<void> retry(WidgetTester tester, FakeMycaApi api, Finder finder) async {
  api.failingQueries.clear();
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('a reminder that could not be marked done says why', (tester) async {
    final api = FakeMycaApi(signedIn: true)..failingProposals.add('complete_reminder');
    await tester.pumpWidget(MycaApp(state: testState(api)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Call Rajesh about the order'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mark done'));
    await tester.pumpAndSettle();
    expect(find.text(offline), findsOneWidget);
    expect(find.text('Call Rajesh about the order'), findsOneWidget);
  });

  for (final query in const ['supplier_dues', 'week_ahead', 'daily_close']) {
    testWidgets('Home says when $query did not load, and loads it on request', (tester) async {
      final api = FakeMycaApi(signedIn: true)..failingQueries.add(query);
      await tall(tester, api, MycaApp(state: testState(api)));
      expect(find.byKey(const Key('home.retry')), findsOneWidget);
      final before = api.queries.where((q) => q == query).length;
      await retry(tester, api, find.byKey(const Key('home.retry')));
      expect(find.byKey(const Key('home.retry')), findsNothing);
      expect(api.queries.where((q) => q == query).length, before + 1);
    });
  }

  for (final query in const ['supplier_dues', 'credit_at_risk']) {
    testWidgets('a supplier thread says when $query did not load', (tester) async {
      final api = FakeMycaApi(signedIn: true)..failingQueries.add(query);
      await tall(tester, api, const PartyScreen(kind: RegisterKind.purchases, partyName: 'Fabric Co', partyGstin: ''));
      expect(find.byKey(const Key('party.checks.retry')), findsOneWidget);
      await retry(tester, api, find.byKey(const Key('party.checks.retry')));
      expect(find.byKey(const Key('party.checks.retry')), findsNothing);
    });
  }

  testWidgets('Taxes says when the statutory rules could not be checked', (tester) async {
    final api = FakeMycaApi(signedIn: true)..failingQueries.add('rules_status');
    await tall(tester, api, const TaxesScreen());
    expect(find.byKey(const Key('taxes.rules.retry')), findsOneWidget);
    await retry(tester, api, find.byKey(const Key('taxes.rules.retry')));
    expect(find.byKey(const Key('taxes.rules.retry')), findsNothing);
    expect(find.text('STATUTORY RULES'), findsOneWidget);
  });
}
