import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/screens/gst_portal_screen.dart';
import 'package:myca/screens/people_screen.dart';

import 'connectors_test.dart' show hostedOwner;
import 'fake_cloud.dart';

Future<void> openPortal(WidgetTester tester, {String form = 'gstr1'}) async {
  tester.state<NavigatorState>(find.byType(Navigator).first).push(
        MaterialPageRoute<void>(builder: (_) => GstPortalScreen(period: '2026-10', gstin: '29ABCDE1234F1Z5', form: form)),
      );
  await tester.pumpAndSettle();
}

Future<void> tapText(WidgetTester tester, String label) async {
  final target = find.text(label);
  await tester.scrollUntilVisible(target, 200, scrollable: find.byType(Scrollable).last);
  await tester.tap(target);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('an owner connects the GST portal with the OTP and files GSTR-1 step by step', (tester) async {
    final cloud = FakeCloud();
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester);

    expect(find.text('File on the GST portal'), findsOneWidget);
    expect(find.textContaining('Test portal'), findsOneWidget);
    expect(find.text('Connect this GSTIN to the GST portal.'), findsOneWidget);

    await tapText(tester, 'Send OTP');
    expect(find.text('Enter the GST portal username of this GSTIN.'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('gstPortal.username')), 'asha_traders');
    await tapText(tester, 'Send OTP');
    expect(find.textContaining('sent an OTP'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('gstPortal.otp')), '111111');
    await tapText(tester, 'Connect');
    expect(find.text('The GST portal did not accept that OTP.'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('gstPortal.otp')), '575757');
    await tapText(tester, 'Connect');
    expect(find.textContaining('Connected as asha_traders'), findsOneWidget);

    final submit = find.widgetWithText(OutlinedButton, '3. Submit');
    expect(tester.widget<OutlinedButton>(submit).onPressed, isNull);

    await tapText(tester, '1. Save to the portal');
    await tapText(tester, '2. Check the save');
    expect(find.text('The portal accepted every invoice.'), findsOneWidget);
    await tapText(tester, '3. Submit');
    expect(find.text('PORTAL SUMMARY'), findsOneWidget);
    expect(find.textContaining('B2B: 2 records'), findsOneWidget);

    await tapText(tester, '4. Send the EVC OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.evc')), '424242');
    await tapText(tester, '5. File GSTR-1');
    expect(find.text('Filing cannot be undone. Check the portal summary first.'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'File'));
    await tester.pumpAndSettle();
    expect(find.text('Filed. Acknowledgement AA2711260012345.'), findsOneWidget);

    expect(cloud.gstr1Steps.map((s) => s['step']).toList(), ['save', 'check', 'submit', 'summary', 'otp', 'file']);
    expect(cloud.gstr1Steps.every((s) => s['period'] == '2026-10' && s['gstin'] == '29ABCDE1234F1Z5'), isTrue);
    expect(cloud.gstr1Steps.last['otp'], '424242');

    await tapText(tester, 'Disconnect the GST portal');
    expect(find.text('Disconnected from the GST portal.'), findsOneWidget);
    expect(cloud.gstPortalSessions, isEmpty);
  });

  testWidgets('an owner saves GSTR-3B, pays the tax from credit and cash, then files it with the EVC OTP', (tester) async {
    final cloud = FakeCloud();
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester, form: 'gstr3b');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.username')), 'asha_traders');
    await tapText(tester, 'Send OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.otp')), '575757');
    await tapText(tester, 'Connect');
    expect(find.textContaining('GSTR-3B for'), findsOneWidget);

    final pay = find.widgetWithText(OutlinedButton, '3. Pay the tax');
    expect(tester.widget<OutlinedButton>(pay).onPressed, isNull);
    await tapText(tester, '1. Save to the portal');
    expect(find.text('Outward taxable ₹12,000.00, tax ₹740.00, credit ₹200.00.'), findsOneWidget);
    await tapText(tester, '2. Read the tax the portal works out');
    await tapText(tester, '3. Pay the tax');
    await tester.tap(find.widgetWithText(FilledButton, 'Pay'));
    await tester.pumpAndSettle();
    expect(find.textContaining('₹200.00 from credit and ₹540.00 from cash'), findsOneWidget);
    await tapText(tester, '4. Send the EVC OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.evc')), '424242');
    await tapText(tester, '5. File GSTR-3B');
    await tester.tap(find.widgetWithText(FilledButton, 'File'));
    await tester.pumpAndSettle();
    expect(find.text('Filed. Acknowledgement AA2711260099999.'), findsOneWidget);
    expect(cloud.gstr3bSteps.map((s) => s['step']).toList(), ['save', 'liability', 'offset', 'otp', 'file']);
    expect(cloud.gstr3bSteps.last['otp'], '424242');
  });

  testWidgets('the screen says plainly when the server has no GST portal keys', (tester) async {
    final cloud = FakeCloud()..gstPortalAvailable = false;
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester);
    expect(find.text('The GST portal keys are not set on this server yet.'), findsOneWidget);
    expect(find.text('Send OTP'), findsNothing);
  });

  testWidgets('in live mode a filing step asks a second person to approve, then sends the approval id with the step', (tester) async {
    final cloud = FakeCloud()..filingNeedsApproval = true;
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester);
    await tapText(tester, 'Send OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.username')), 'asha_traders');
    await tapText(tester, 'Send OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.otp')), '575757');
    await tapText(tester, 'Connect');

    await tapText(tester, '1. Save to the portal');
    expect(find.textContaining('Asked for approval'), findsOneWidget);
    expect(cloud.filingApprovals.single['operation'], 'gstr1_save');
    expect((cloud.filingApprovals.single['params'] as Map)['period'], '2026-10');

    await tapText(tester, '1. Save to the portal');
    expect(find.textContaining('Waiting for an owner or your accountant, other than you'), findsOneWidget);

    cloud.approverIsSomeoneElse = true;
    await tapText(tester, '1. Save to the portal');
    expect(find.textContaining('Saved to the portal'), findsOneWidget);
    expect(cloud.gstr1Steps.last['caApprovalId'], 'APR-1');
    expect(cloud.gstr1Steps.last['refused'], isNull);
  });

  testWidgets('a simulated filing says so instead of showing the reference as a real acknowledgement', (tester) async {
    final cloud = FakeCloud()..filingSimulated = true;
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester);
    await tapText(tester, 'Send OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.username')), 'asha_traders');
    await tapText(tester, 'Send OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.otp')), '575757');
    await tapText(tester, 'Connect');
    await tapText(tester, '1. Save to the portal');
    await tapText(tester, '2. Check the save');
    await tapText(tester, '3. Submit');
    await tapText(tester, '4. Send the EVC OTP');
    await tester.enterText(find.byKey(const ValueKey('gstPortal.evc')), '424242');
    await tapText(tester, '5. File GSTR-1');
    await tester.tap(find.widgetWithText(FilledButton, 'File'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Filed (simulated)'), findsOneWidget);
  });

  testWidgets('a sole owner in live mode is told up front to invite a second approver, and can do it from the screen', (tester) async {
    final cloud = FakeCloud()..gstPortalMode = 'live';
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester, form: 'gstr3b');
    expect(find.byKey(const Key('gstPortal.secondApprover')), findsOneWidget);
    expect(find.text('Live filing needs a second person'), findsOneWidget);
    await tester.tap(find.byKey(const Key('gstPortal.inviteApprover')));
    await tester.pumpAndSettle();
    expect(find.byType(PeopleScreen), findsOneWidget);
  });

  testWidgets('with a CA already on the team, or in test mode, there is no such warning', (tester) async {
    final withCa = FakeCloud()
      ..gstPortalMode = 'live'
      ..members.add({'id': 'u2', 'name': 'CA Rao', 'role': 'accountant'});
    await tester.pumpWidget(MycaApp(state: await hostedOwner(withCa)));
    await tester.pumpAndSettle();
    await openPortal(tester, form: 'gstr3b');
    expect(find.byKey(const Key('gstPortal.secondApprover')), findsNothing);
  });

  testWidgets('in test mode a sole owner sees no second-approver card', (tester) async {
    final cloud = FakeCloud();
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester, form: 'gstr3b');
    expect(find.byKey(const Key('gstPortal.secondApprover')), findsNothing);
  });

  testWidgets('a second owner counts as a second approver too', (tester) async {
    final cloud = FakeCloud()
      ..gstPortalMode = 'live'
      ..members.add({'id': 'u3', 'name': 'Partner', 'role': 'owner'});
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester, form: 'gstr3b');
    expect(find.byKey(const Key('gstPortal.secondApprover')), findsNothing);
  });

  testWidgets('on a Hindi phone an ended portal session asks for a new OTP', (tester) async {
    tester.platformDispatcher.localesTestValue = const [Locale('hi', 'IN')];
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
    final cloud = FakeCloud()..gstPortalSessionEnds = true;
    cloud.gstPortalSessions['29ABCDE1234F1Z5'] = {'gstin': '29ABCDE1234F1Z5', 'username': 'asha_traders', 'connected': true, 'waitingForOtp': false, 'needsReconnect': false, 'lastError': ''};
    await tester.pumpWidget(MycaApp(state: await hostedOwner(cloud)));
    await tester.pumpAndSettle();
    await openPortal(tester);
    expect(find.byKey(const ValueKey('gstPortal.username')), findsNothing);
    final save = find.byType(OutlinedButton).first;
    await tester.ensureVisible(save);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('gstPortal.username')), findsOneWidget);
  });
}
