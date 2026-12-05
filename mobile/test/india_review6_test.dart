import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/api/myca_api.dart';
import 'package:myca/app_services.dart';
import 'package:myca/app_state.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/counter_sale_screen.dart';
import 'package:myca/screens/loyalty_screen.dart';
import 'package:myca/screens/tds_credit_screen.dart';

import 'ca_test.dart' show openHome;
import 'cloud_test.dart' show signedIn;
import 'connectors_test.dart' show hostedOwner, openConnectors, scrollTo;
import 'counter_sale_test.dart' show CounterApi, FakePrinter;
import 'employees_test.dart' show openEmployees;
import 'expenses_test.dart' show openExpenses;
import 'fake_api.dart';
import 'fake_cloud.dart';
import 'loyalty_test.dart' show LoyaltyApi;
import 'online_store_test.dart' show StoreApi, pumpStore;
import 'quicko_test.dart' show openChecks;
import 'review_test.dart' show openReview, tapVisible;

const offline = 'Cannot reach MyCA. Check your connection and try again.';

String textIn(WidgetTester tester, Finder field) => tester.widget<TextField>(field).controller!.text;

Future<void> tapShown(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

class SlowUploadApi extends FakeMycaApi {
  SlowUploadApi() : super(signedIn: true);

  final gate = Completer<String>();

  @override
  Future<String> upload(String name, String content) => gate.future;
}

void main() {
  testWidgets('changing a salary keeps every part of it', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    api.employees.first['salary'] = [
      {
        'from': '2026-09-01',
        'monthly': 26600,
        'components': [
          {'name': 'Basic', 'amount': 15000},
          {'name': 'HRA', 'amount': 10000},
          {'name': 'Conveyance', 'amount': 1600},
        ],
      },
    ];
    await openEmployees(tester, api);
    await tester.tap(find.text('Ravi Kumar'));
    await tester.pumpAndSettle();
    await tapShown(tester, find.text('Change salary'));
    expect(textIn(tester, find.widgetWithText(TextField, 'Basic')), '15000');
    expect(textIn(tester, find.widgetWithText(TextField, 'HRA (optional)')), '10000');
    expect(textIn(tester, find.widgetWithText(TextField, 'Conveyance')), '1600');
    await tester.enterText(find.widgetWithText(TextField, 'Basic'), '16000');
    await tapShown(tester, find.text('Preview'));
    expect(api.proposals.last.tool, 'change_salary');
    expect(api.proposals.last.args['components'], [
      {'name': 'Basic', 'amount': 16000},
      {'name': 'HRA', 'amount': 10000},
      {'name': 'Conveyance', 'amount': 1600},
    ]);
  });

  testWidgets('a question to the CA that could not be sent is still there to send', (tester) async {
    final api = FakeMycaApi(signedIn: true)..failingProposals.add('ask_ca');
    await openHome(tester, api);
    await tester.tap(find.text('3 things need you'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('INV-0003 cannot be reported in GSTR-1'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ask my CA'));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Your question'), 'What do I fix?');
    await tapShown(tester, find.text('Preview'));
    expect(find.text(offline), findsOneWidget);
    expect(textIn(tester, find.widgetWithText(TextField, 'Your question')), 'What do I fix?');
    api.failingProposals.clear();
    await tapShown(tester, find.text('Preview'));
    expect(api.proposals.last.args['note'], 'What do I fix?');
    expect(find.text('Send to your CA?'), findsOneWidget);
  });

  testWidgets('asking the CA from the month review says what happened', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    await openReview(tester, api);
    await tapVisible(tester, find.textContaining('Ask my CA about'));
    await tester.enterText(find.widgetWithText(TextField, 'Your question'), 'Is October complete?');
    await tapShown(tester, find.text('Preview'));
    await tapShown(tester, find.text('Send'));
    expect(find.textContaining('Sent to your CA in MyCA'), findsOneWidget);
  });

  testWidgets('posting an order action keeps store edits that were not saved', (tester) async {
    final api = StoreApi();
    await pumpStore(tester, api);
    await tester.enterText(find.byKey(const Key('store-name')), 'Sharma Super Store');
    await tapShown(tester, find.byKey(const Key('store-item-SOAP')));
    await tester.tap(find.text('Orders (1)'));
    await tester.pumpAndSettle();
    await tapShown(tester, find.byKey(const Key('store-accept-ORD-0001')));
    await tapShown(tester, find.byKey(const Key('store-confirm')));
    await tester.tap(find.text('Store'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.byKey(const Key('store-name')), -200, scrollable: find.byType(Scrollable).last);
    expect(textIn(tester, find.byKey(const Key('store-name'))), 'Sharma Super Store');
    await tester.scrollUntilVisible(find.byKey(const Key('store-item-SOAP')), 200, scrollable: find.byType(Scrollable).last);
    expect(tester.widget<CheckboxListTile>(find.byKey(const Key('store-item-SOAP'))).value, isTrue);
  });

  testWidgets('a loyalty setting that is not a number is pointed out, not dropped', (tester) async {
    tester.view.physicalSize = const Size(800, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = LoyaltyApi();
    await tester.pumpWidget(MaterialApp(home: AppScope(state: testState(api), child: const LoyaltyScreen())));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('loyalty-earn-points')), '1.5');
    await tapShown(tester, find.byKey(const Key('loyalty-save')));
    expect(api.proposals, isEmpty);
    expect(find.text('Check the number in “Points earned”.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('loyalty-earn-points')), '2');
    await tester.enterText(find.byKey(const Key('loyalty-point-value')), 'one');
    await tapShown(tester, find.byKey(const Key('loyalty-save')));
    expect(api.proposals, isEmpty);
    expect(find.text('Check the number in “Value of one point (₹)”.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('loyalty-point-value')), '0.5');
    await tapShown(tester, find.byKey(const Key('loyalty-save')));
    expect(api.proposals.single.args['pointValue'], 0.5);
  });

  testWidgets('an optional connector field can be emptied', (tester) async {
    final cloud = FakeCloud()
      ..connectorValues['amazon'] = {'clientId': 'id', 'clientSecret': 'secret', 'refreshToken': 'token', 'marketplaceId': 'A21TJRUUN4KGV', 'region': 'EU'};
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openConnectors(tester);
    final region = find.byKey(const ValueKey('amazon.region'));
    await scrollTo(tester, region);
    await tester.enterText(region, '');
    final save = find.descendant(of: find.byKey(const ValueKey('amazon')), matching: find.widgetWithText(FilledButton, 'Save'));
    await tapShown(tester, save);
    expect(cloud.connectorSaves.single['region'], '');
    expect(cloud.connectorSaves.single.containsKey('clientSecret'), isFalse);
    expect(cloud.connectorValues['amazon']!['region'], '');
  });

  testWidgets('a posted expense leaves an empty form for the next one', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    await openExpenses(tester, api);
    await tester.tap(find.widgetWithText(ActionChip, 'Expense'));
    await tester.pumpAndSettle();
    final what = find.widgetWithText(TextField, 'What was it for');
    final payee = find.widgetWithText(TextField, 'Paid to (optional)');
    final amount = find.widgetWithText(TextField, 'Amount paid, with GST');
    await tester.enterText(what, 'Diwali gifts');
    await tester.enterText(payee, 'Gift Gallery');
    await tester.enterText(amount, '2500');
    await tapShown(tester, find.text('Preview'));
    expect(textIn(tester, what), 'Diwali gifts');
    await tapShown(tester, find.text('Post it'));
    await tester.scrollUntilVisible(what, -200, scrollable: find.byType(Scrollable).last);
    expect(textIn(tester, what), isEmpty);
    expect(textIn(tester, payee), isEmpty);
    expect(textIn(tester, amount), isEmpty);
  });

  testWidgets('income-tax checks that did not load can be asked for again', (tester) async {
    final cloud = FakeCloud()..downPaths.add('/quicko');
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openChecks(tester);
    expect(find.byKey(const Key('load-failed')), findsOneWidget);
    cloud.downPaths.clear();
    await tapShown(tester, find.widgetWithText(FilledButton, 'Try again'));
    expect(find.byKey(const Key('load-failed')), findsNothing);
  });

  testWidgets('a counter search that failed is not shown as no such item', (tester) async {
    final api = CounterApi()..failingQueries.add('search_items');
    await tester.pumpWidget(MaterialApp(home: AppScope(state: testState(api), child: CounterSaleScreen(printer: FakePrinter()))));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('counter-code')), 'Salt');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('counter-search-failed')), findsOneWidget);
    expect(find.byKey(const Key('counter-quick-add')), findsOneWidget);
    api.failingQueries.clear();
    await tester.enterText(find.byKey(const Key('counter-code')), 'Salt packet');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('counter-search-failed')), findsNothing);
  });

  testWidgets('making someone an owner is confirmed first', (tester) async {
    final cloud = FakeCloud()
      ..userName = 'Asha'
      ..members.add({'id': 'u2', 'name': 'Ravi', 'role': 'staff'});
    final session = await signedIn(cloud);
    await session.createBusiness(name: 'Asha Traders', state: '29');
    await tester.pumpWidget(MycaApp(state: AppState(cloud: session, store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true), pickTextFile: (_) async => null)));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('People'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ravi'));
    await tester.pumpAndSettle();
    await tapShown(tester, find.widgetWithText(ListTile, 'Owner'));
    expect(find.text('Make Ravi an owner?'), findsOneWidget);
    expect(cloud.roleChanges, isEmpty);
    await tapShown(tester, find.text('Cancel'));
    expect(cloud.roleChanges, isEmpty);
    await tester.tap(find.text('Ravi'));
    await tester.pumpAndSettle();
    await tapShown(tester, find.widgetWithText(ListTile, 'Owner'));
    await tapShown(tester, find.text('Make owner'));
    expect(cloud.roleChanges, ['u2:owner']);
  });

  testWidgets('leaving the 26AS check while a file uploads raises no error', (tester) async {
    final api = SlowUploadApi();
    final state = AppState(
      api: api,
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => const PickedText(name: '26as.csv', content: 'a,b'),
      now: () => DateTime(2026, 10, 5, 22, 30),
    );
    await tester.pumpWidget(MaterialApp(home: Builder(builder: (context) => TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AppScope(state: state, child: const TdsCreditScreen()))), child: const Text('open')))));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tapShown(tester, find.text('Import 26AS'));
    await tester.pageBack();
    await tester.pumpAndSettle();
    api.gate.completeError(const MycaApiException(offline, code: 'UNREACHABLE'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
}
