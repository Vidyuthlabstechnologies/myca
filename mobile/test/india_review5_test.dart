import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/businesses_screen.dart';
import 'package:myca/screens/people_screen.dart';

import 'cloud_test.dart' show signedIn;
import 'fake_api.dart';
import 'fake_cloud.dart';

Future<void> wait(WidgetTester tester) async {
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 200));
  }
}

Future<AppState> owner(FakeCloud cloud, List<String> names) async {
  final session = await signedIn(cloud);
  for (final name in names) {
    await session.createBusiness(name: name, state: '29');
  }
  return AppState(cloud: session, store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true), pickTextFile: (_) async => null);
}

void main() {
  testWidgets('swiping away the invite sheet while it sends leaves People open', (tester) async {
    final cloud = FakeCloud()..userName = 'Asha';
    await tester.pumpWidget(MycaApp(state: await owner(cloud, ['Asha Traders'])));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('People'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Invite someone'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '98765 43210');
    final hold = Completer<void>();
    cloud.hold = hold;
    await tester.tap(find.text('Invite'));
    await tester.pump();
    await tester.tapAt(const Offset(10, 10));
    await wait(tester);
    cloud.hold = null;
    hold.complete();
    await tester.pumpAndSettle();
    expect(cloud.invited, hasLength(1));
    expect(find.byType(PeopleScreen), findsOneWidget);
    expect(find.text('Number ending 210'), findsOneWidget);
  });

  testWidgets('going back while a business is still opening leaves Home on screen', (tester) async {
    final cloud = FakeCloud()..userName = 'Asha';
    final state = await owner(cloud, ['Asha Traders']);
    cloud.businesses.add({...cloud.businesses.single, 'id': '33333333-3333-4333-8333-333333333333', 'name': 'Meena Stores'});
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Your businesses'));
    await tester.pumpAndSettle();
    final hold = Completer<void>();
    cloud.hold = hold;
    await tester.tap(find.text('Meena Stores'));
    await tester.pump();
    expect(state.cloud!.businessId, '33333333-3333-4333-8333-333333333333');
    await tester.pageBack();
    await wait(tester);
    expect(find.byType(BusinessesScreen), findsNothing);
    cloud.hold = null;
    hold.complete();
    await tester.pumpAndSettle();
    expect(find.byType(AppGate), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
