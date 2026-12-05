import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/invoice_screen.dart';

import 'connectors_test.dart' show hostedOwner;
import 'fake_api.dart';
import 'fake_cloud.dart';

Future<FakeCloud> liveCloud() async {
  final answer = await FakeMycaApi(signedIn: true).query('invoice_document', {'id': 'INV-0002'}) as Map;
  final data = Map<String, Object?>.from(answer['data'] as Map)..['einvoice'] = {'status': 'ready', 'irn': '', 'why': 'This business is above the e-invoice turnover limit.'};
  final document = <String, Object?>{'ok': true, 'data': data};
  final cloud = FakeCloud()..einvoiceNeedsApproval = true;
  cloud.booksAnswer = (kind, body) => kind == 'query' && body['name'] == 'invoice_document' ? document : null;
  return cloud;
}

Future<void> tapGenerate(WidgetTester tester, FakeCloud cloud) async {
  await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
  await tester.pumpAndSettle();
  tester.state<NavigatorState>(find.byType(Navigator).first).push(
        MaterialPageRoute<void>(builder: (_) => const InvoiceScreen(invoiceId: 'INV-0002')),
      );
  await tester.pumpAndSettle();
  await tester.scrollUntilVisible(find.text('Generate e-invoice'), 200, scrollable: find.byType(Scrollable).last);
  await tester.ensureVisible(find.text('Generate e-invoice'));
  await tester.pumpAndSettle();
  await tester.tap(find.text('Generate e-invoice'));
  await tester.pumpAndSettle();
}

Map<String, Object?> pendingFrom(String user) => {'approvalId': 'APR-1', 'operation': 'einvoice', 'params': {'invoiceId': 'INV-0002'}, 'status': 'pending', 'requestedBy': user};

void main() {
  testWidgets('a second person is asked to confirm before approving a real IRN, and cancelling approves nothing', (tester) async {
    final cloud = await liveCloud()
      ..approverIsSomeoneElse = true;
    cloud.filingApprovals.add(pendingFrom('u2'));
    await tapGenerate(tester, cloud);

    expect(find.text('Approve a real e-invoice for INV-0002?'), findsOneWidget);
    expect(find.descendant(of: find.byType(AlertDialog), matching: find.textContaining('for Gujarat Weaves, total ₹')), findsOneWidget);
    expect(cloud.filingApprovals.single['status'], 'pending');

    await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
    await tester.pumpAndSettle();
    expect(cloud.filingApprovals.single['status'], 'pending');
    expect(cloud.einvoicesIssued, isEmpty);
  });

  testWidgets('confirming approves the request and generates the IRN', (tester) async {
    final cloud = await liveCloud()
      ..approverIsSomeoneElse = true;
    cloud.filingApprovals.add(pendingFrom('u2'));
    await tapGenerate(tester, cloud);

    await tester.tap(find.widgetWithText(FilledButton, 'Approve and generate'));
    await tester.pumpAndSettle();
    expect(cloud.filingApprovals.single['status'], 'approved');
    expect(cloud.einvoicesIssued, ['INV-0002']);
    expect(find.textContaining('IRN issued'), findsOneWidget);
  });

  testWidgets('the person who asked is told to wait and is not offered the approval', (tester) async {
    final cloud = await liveCloud();
    cloud.filingApprovals.add(pendingFrom('u1'));
    await tapGenerate(tester, cloud);

    expect(find.byType(AlertDialog), findsNothing);
    expect(find.textContaining('Waiting for an owner or your accountant, other than you'), findsOneWidget);
    expect(cloud.filingApprovals.single['status'], 'pending');
    expect(cloud.einvoicesIssued, isEmpty);
  });
}
