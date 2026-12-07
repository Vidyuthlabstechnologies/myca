import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/invoice_bank_screen.dart';

import 'connectors_test.dart' show hostedOwner;
import 'fake_cloud.dart';

void main() {
  testWidgets('typing an IFSC names the bank and branch, and the invoice bank details are proposed with them', (tester) async {
    final cloud = FakeCloud();
    Map<String, Object?>? proposed;
    cloud.booksAnswer = (kind, body) {
      if (kind == 'query' && body['name'] == 'invoice_template') return {'ok': true, 'data': {'bank': {'name': '', 'account': '', 'ifsc': '', 'upi': ''}}};
      if (kind == 'propose' && body['name'] == 'set_invoice_template') {
        proposed = (body['args'] as Map).cast<String, Object?>();
        return {'reply': 'ok', 'posted': false, 'awaitingConfirmation': true, 'preview': {'token': 'tok', 'summary': 'Bank details on invoices', 'effects': const <Object?>[]}};
      }
      return null;
    };
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    tester.state<NavigatorState>(find.byType(Navigator).first).push(MaterialPageRoute<void>(builder: (_) => const InvoiceBankScreen()));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('invoiceBank.account')), '123456789012');
    await tester.enterText(find.byKey(const ValueKey('invoiceBank.ifsc')), 'hdfc000');
    await tester.pumpAndSettle();
    expect(cloud.ifscCalls, isEmpty, reason: 'nothing is looked up until the IFSC is complete');
    await tester.enterText(find.byKey(const ValueKey('invoiceBank.ifsc')), 'hdfc0000001');
    await tester.pumpAndSettle();
    expect(cloud.ifscCalls, ['HDFC0000001']);
    expect(find.text('HDFC Bank'), findsOneWidget);
    expect(find.text('MUMBAI - FORT, MUMBAI'), findsOneWidget);
    expect(find.widgetWithText(TextField, 'HDFC Bank, MUMBAI - FORT'), findsOneWidget);

    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(proposed, {
      'bank': {'name': 'HDFC Bank, MUMBAI - FORT', 'account': '123456789012', 'ifsc': 'HDFC0000001', 'upi': ''},
    });
  });

  testWidgets('an IFSC no branch has says so and leaves the fields for the user to type', (tester) async {
    final cloud = FakeCloud();
    cloud.booksAnswer = (kind, body) => kind == 'query' && body['name'] == 'invoice_template' ? {'ok': true, 'data': {'bank': {}}} : null;
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    tester.state<NavigatorState>(find.byType(Navigator).first).push(MaterialPageRoute<void>(builder: (_) => const InvoiceBankScreen()));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('invoiceBank.ifsc')), 'HDFC0999999');
    await tester.pumpAndSettle();
    expect(find.textContaining('No bank branch has that IFSC'), findsOneWidget);
    expect(find.text('HDFC Bank'), findsNothing);
  });
}
