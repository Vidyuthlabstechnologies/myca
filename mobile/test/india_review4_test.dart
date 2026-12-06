import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_services.dart';
import 'package:myca/api/myca_api.dart';
import 'package:myca/app_state.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/books_check_screen.dart';
import 'package:myca/screens/credit_card.dart';
import 'package:myca/screens/privacy_notice_screen.dart';
import 'package:myca/screens/statements_screen.dart';
import 'package:myca/screens/stock_alerts_screen.dart';

import 'connectors_test.dart' show hostedOwner;
import 'fake_api.dart';
import 'fake_cloud.dart';
import 'stock_alerts_test.dart' show StockApi;

class FailingStockApi extends StockApi {
  @override
  Future<Object?> query(String name, [Map<String, Object?> args = const {}]) async {
    if (failingQueries.contains(name)) throw const MycaApiException('Cannot reach MyCA. Check your connection and try again.', code: 'UNREACHABLE');
    return super.query(name, args);
  }
}

Future<void> show(WidgetTester tester, FakeMycaApi api, Widget screen) async {
  await tester.pumpWidget(MaterialApp(home: AppScope(state: testState(api), child: screen)));
  await tester.pumpAndSettle();
}

Future<void> hosted(WidgetTester tester, FakeCloud cloud) async {
  await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
  await tester.pumpAndSettle();
}

Future<void> tapShown(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('a statement shows each amount once', (tester) async {
    tester.view.physicalSize = const Size(800, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await show(tester, FakeMycaApi(signedIn: true), const StatementsScreen());
    expect(find.text('₹60,000.00'), findsOneWidget);
    expect(find.text('₹15,000.00'), findsOneWidget);
    expect(find.text('₹1,50,000.00'), findsNWidgets(2));
    expect(find.text('₹75,000.00'), findsNWidgets(2));
  });

  testWidgets('a statement that did not load can be asked for again', (tester) async {
    final api = FakeMycaApi(signedIn: true)..failingQueries.add('profit_and_loss');
    await show(tester, api, const StatementsScreen());
    expect(find.byKey(const Key('load-failed')), findsOneWidget);
    api.failingQueries.clear();
    await tapShown(tester, find.widgetWithText(FilledButton, 'Try again'));
    expect(find.byKey(const Key('load-failed')), findsNothing);
    expect(find.text('Net profit'), findsOneWidget);
  });

  testWidgets('input credit that could not be checked offers Try again', (tester) async {
    final api = FakeMycaApi(signedIn: true)..failingQueries.add('credit_at_risk');
    await show(tester, api, const Scaffold(body: SingleChildScrollView(child: CreditCard(period: '2026-10'))));
    expect(find.text('Could not check.'), findsOneWidget);
    api.failingQueries.clear();
    await tapShown(tester, find.byKey(const Key('credit.retry')));
    expect(find.text('Could not check.'), findsNothing);
    expect(find.byKey(const Key('credit.retry')), findsNothing);
  });

  testWidgets('a Monday brief setting that did not load is not shown as off', (tester) async {
    final cloud = FakeCloud()
      ..weeklyBrief = true
      ..downPaths.add('/brief');
    await hosted(tester, cloud);
    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('business.brief')), findsNothing);
    expect(find.byKey(const Key('business.brief.retry')), findsOneWidget);
    cloud.downPaths.clear();
    await tapShown(tester, find.byKey(const Key('business.brief.retry')));
    expect(tester.widget<SwitchListTile>(find.byKey(const Key('business.brief'))).value, isTrue);
  });

  testWidgets('a new connection key is listed even when its sheet is swiped away', (tester) async {
    final cloud = FakeCloud();
    await hosted(tester, cloud);
    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    await tapShown(tester, find.text('POS and inbox feeds'));
    await tester.tap(find.text('Connect something'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Counter till');
    await tapShown(tester, find.text('Create key'));
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(find.text('Done'), findsNothing);
    expect(find.text('Counter till'), findsOneWidget);
  });

  testWidgets('cancelling Choose another bill keeps the bill already read', (tester) async {
    PickedFile? next = PickedFile(name: 'receipt.jpg', mime: 'image/jpeg', bytes: Uint8List.fromList(utf8.encode('jpeg bytes')));
    final state = AppState(
      api: FakeMycaApi(signedIn: true),
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => null,
      pickAnyFile: () async => next,
      now: () => DateTime(2026, 10, 5, 22, 30),
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(FloatingActionButton));
    await tester.pumpAndSettle();
    await tapShown(tester, find.text('Read a bill from a photo'));
    await tapShown(tester, find.text('Choose a bill'));
    expect(find.text('Preview the purchase'), findsOneWidget);
    next = null;
    await tapShown(tester, find.text('Choose another bill'));
    expect(find.text('Preview the purchase'), findsOneWidget);
  });

  testWidgets('pulling to refresh the books check offline ends on Try again without an error', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    await show(tester, api, const BooksCheckScreen());
    api.failingQueries.add('books_check');
    final refreshed = tester.widget<RefreshIndicator>(find.byType(RefreshIndicator)).onRefresh();
    await tester.pumpAndSettle();
    await expectLater(refreshed, completes);
    expect(find.text('Try again'), findsOneWidget);
  });

  testWidgets('pulling to refresh stock alerts offline says it could not', (tester) async {
    final api = FailingStockApi();
    await show(tester, api, const StockAlertsScreen());
    api.failingQueries.add('stock_alerts');
    await tester.widget<RefreshIndicator>(find.byType(RefreshIndicator)).onRefresh();
    await tester.pumpAndSettle();
    expect(find.text('Cannot reach MyCA. Check your connection and try again.'), findsOneWidget);
  });

  testWidgets('trying the privacy notice again shows that it is loading', (tester) async {
    final cloud = FakeCloud()..downPaths.add('/privacy-notice');
    await tester.pumpWidget(MaterialApp(home: AppScope(state: await hostedOwner(cloud), child: const PrivacyNoticeScreen(readOnly: true))));
    await tester.pumpAndSettle();
    expect(find.text('Try again'), findsOneWidget);
    cloud.downPaths.clear();
    final hold = Completer<void>();
    cloud.hold = hold;
    await tester.tap(find.text('Try again'));
    await tester.pump();
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    cloud.hold = null;
    hold.complete();
    await tester.pumpAndSettle();
    expect(find.text('Try again'), findsNothing);
  });
}
