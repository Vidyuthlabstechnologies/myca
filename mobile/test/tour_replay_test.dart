import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/tour/sample_books_api.dart';

import 'fake_api.dart';

Future<void> settle(WidgetTester tester) async {
  await tester.pumpAndSettle();
  await tester.pump(const Duration(seconds: 4));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('the tour can be replayed from the home bar after setup, and ends back on the real books', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final api = FakeMycaApi(signedIn: true);
    await tester.pumpWidget(MycaApp(state: testState(api)));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home.tour')), findsOneWidget);
    await tester.tap(find.byKey(const Key('home.tour')));
    await settle(tester);
    expect(find.text('Show me around'), findsOneWidget);
    await tester.tap(find.text('End tour'));
    await settle(tester);
    expect(find.text('Show me around'), findsNothing);
    expect(find.byKey(const Key('home.tour')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the tour entry in More is there whatever country the books say', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(MycaApp(state: testState(FakeMycaApi(signedIn: true))));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.byKey(const Key('more.tour')), 400, scrollable: find.byType(Scrollable).first);
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -300));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('more.tour')));
    await settle(tester);
    expect(find.text('Show me around'), findsOneWidget);
  });
}
