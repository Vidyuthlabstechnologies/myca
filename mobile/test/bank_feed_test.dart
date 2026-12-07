import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/bank_feed_screen.dart';

import 'connectors_test.dart' show hostedOwner;
import 'fake_cloud.dart';

Future<void> open(WidgetTester tester) async {
  tester.state<NavigatorState>(find.byType(Navigator).first).push(MaterialPageRoute<void>(builder: (_) => const BankFeedScreen()));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('when the service has no aggregator keys the screen says so and offers no fake balance', (tester) async {
    final cloud = FakeCloud()..bankFeedAvailable = false;
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await open(tester);
    expect(find.byKey(const ValueKey('bankFeed.off')), findsOneWidget);
    expect(find.byKey(const ValueKey('bankFeed.mobile')), findsNothing);
  });

  testWidgets('the owner approves at the bank, then sees the balance the bank sent and brings the transactions in on hold', (tester) async {
    final cloud = FakeCloud();
    Map<String, Object?>? proposed;
    cloud.booksAnswer = (kind, body) {
      if (kind == 'propose' && body['name'] == 'import_bank') {
        proposed = (body['args'] as Map).cast<String, Object?>();
        return {'reply': 'ok', 'posted': false, 'awaitingConfirmation': true, 'preview': {'token': 'tok', 'summary': '2 bank lines ready', 'effects': const <Object?>[]}};
      }
      return null;
    };
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await open(tester);
    await tester.enterText(find.byKey(const ValueKey('bankFeed.mobile')), '9876543210');
    await tester.tap(find.text('Open the bank approval page'));
    await tester.pumpAndSettle();
    expect(cloud.bankFeedSteps, ['start']);
    await tester.tap(find.text('I have approved, fetch my balance'));
    await tester.pumpAndSettle();
    expect(cloud.bankFeedSteps, ['start', 'fetch']);
    expect(find.textContaining('XXXXXX4373'), findsOneWidget);
    expect(find.textContaining('1,01,666.33'), findsOneWidget);
    await tester.tap(find.text('Bring in the transactions'));
    await tester.pumpAndSettle();
    expect(proposed?['type'], 'aa');
    expect(proposed?['post'], 'hold');
    expect(proposed?['account'], '1002');
    expect(cloud.uploads.values.single, contains('XXXXXX4373'));
  });
}
