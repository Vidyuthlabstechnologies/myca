import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/connectors_screen.dart';
import 'package:myca/screens/plan_screen.dart';
import 'package:myca/screens/privacy_rights_screen.dart';

import 'connectors_test.dart' show hostedOwner;
import 'fake_cloud.dart';
import 'test_mode_test.dart' show ownerOn;

Future<void> open(WidgetTester tester, FakeCloud cloud, Widget screen) async {
  await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
  await tester.pumpAndSettle();
  tester.state<NavigatorState>(find.byType(Navigator).first).push(MaterialPageRoute<void>(builder: (_) => screen));
  await tester.pumpAndSettle();
}

Future<void> retry(WidgetTester tester) async {
  final again = find.widgetWithText(FilledButton, 'Try again');
  await tester.ensureVisible(again);
  await tester.tap(again);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('a state list that did not load can be asked for again during setup', (tester) async {
    final cloud = FakeCloud()
      ..userName = 'Asha'
      ..downPaths.add('/reference/states');
    await tester.pumpWidget(MycaApp(state: await ownerOn(cloud, business: false)));
    await tester.pumpAndSettle();
    expect(find.text('Could not load the list of states.'), findsOneWidget);
    cloud.downPaths.clear();
    final again = find.byKey(const Key('setup.states.retry'));
    await tester.ensureVisible(again);
    await tester.tap(again);
    await tester.pumpAndSettle();
    expect(find.text('Could not load the list of states.'), findsNothing);
    expect(find.byKey(const Key('setup.states.retry')), findsNothing);
    await tester.ensureVisible(find.byType(DropdownButtonFormField<String>));
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    expect(find.text('Karnataka'), findsWidgets);
  });

  testWidgets('plan and billing offers Try again', (tester) async {
    final cloud = FakeCloud()..downPaths.add('/plans');
    await open(tester, cloud, const PlanScreen());
    expect(find.byKey(const Key('load-failed')), findsOneWidget);
    cloud.downPaths.clear();
    await retry(tester);
    expect(find.byKey(const Key('load-failed')), findsNothing);
    expect(find.byKey(const ValueKey('plan.notAdvice')), findsOneWidget);
  });

  testWidgets('connections offers Try again', (tester) async {
    final cloud = FakeCloud()..downPaths.add('/connectors');
    await open(tester, cloud, const ConnectorsScreen());
    expect(find.byKey(const Key('load-failed')), findsOneWidget);
    cloud.downPaths.clear();
    await retry(tester);
    expect(find.byKey(const Key('load-failed')), findsNothing);
    expect(find.byType(ConnectorCard), findsWidgets);
  });

  testWidgets('privacy requests that did not load can be asked for again', (tester) async {
    final cloud = FakeCloud()..downPaths.add('/me/privacy-requests');
    await open(tester, cloud, const PrivacyRightsScreen());
    await tester.scrollUntilVisible(find.byKey(const Key('load-failed')), 300, scrollable: find.byType(Scrollable).last);
    cloud.downPaths.clear();
    await retry(tester);
    expect(find.byKey(const Key('load-failed')), findsNothing);
  });
}
