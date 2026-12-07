import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/api/myca_api.dart';
import 'package:myca/app_services.dart';
import 'package:myca/app_state.dart';
import 'package:myca/cloud/cloud_session.dart';
import 'package:myca/cloud/token_store.dart';
import 'package:myca/main.dart';

import 'fake_api.dart';
import 'fake_cloud.dart';
import 'package:shared_preferences/shared_preferences.dart';

CloudSession sessionOn(FakeCloud cloud, [MemoryTokenStore? tokens]) =>
    CloudSession(baseUrl: 'https://api.example.test', tokens: tokens ?? MemoryTokenStore(), client: cloud.client);

Future<CloudSession> signedIn(FakeCloud cloud, [MemoryTokenStore? tokens]) async {
  final session = sessionOn(cloud, tokens);
  await session.requestCode('9876543210');
  await session.verifyCode(FakeCloud.code);
  return session;
}

AppState hostedState(CloudSession session, {bool welcomed = true}) => AppState(
      cloud: session,
      store: MemoryOnboardingStore(isWelcomed: welcomed),
      pickTextFile: (_) async => const PickedText(name: 'daybook.csv', content: 'Date,Voucher Type\n01-08-2026,Sales\n'),
      now: () => DateTime(2026, 10, 6, 10),
    );

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('signing in keeps the tokens in the store and never the code', () async {
    final cloud = FakeCloud();
    final tokens = MemoryTokenStore();
    final session = await signedIn(cloud, tokens);
    expect(session.signedIn, isTrue);
    expect(session.ready, isFalse);
    expect(tokens.values['cloud.access'], 'access-1');
    expect(tokens.values['cloud.refresh'], 'refresh-1');
    expect(tokens.values.values.any((value) => value.contains(FakeCloud.code)), isFalse);
  });

  test('a composition dealer is sent to the server as one, and a regular business is not', () async {
    final cloud = FakeCloud();
    final session = await signedIn(cloud);
    await session.createBusiness(name: 'Sharma Kirana', gstin: '29AAACH7409R1ZV', composition: true);
    expect(cloud.createdBodies.single['composition'], true);
    expect(cloud.company['composition'], true);
    final other = await signedIn(FakeCloud());
    final plain = FakeCloud();
    final regular = await signedIn(plain);
    await regular.createBusiness(name: 'Gupta Traders', gstin: '29AAACH7409R1ZV');
    expect(plain.createdBodies.single.containsKey('composition'), isFalse);
    expect(other.signedIn, isTrue);
  });

  testWidgets('setup offers the composition choice only once a GSTIN is typed, and sends it', (tester) async {
    final cloud = FakeCloud()..userName = 'Asha';
    final tokens = MemoryTokenStore();
    final session = await tester.runAsync(() => signedIn(cloud, tokens));
    final state = AppState(
      cloud: session,
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => null,
      now: () => DateTime(2026, 10, 6, 10),
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    expect(find.text('Tell us about the business'), findsOneWidget);
    expect(find.byKey(const Key('setup.composition')), findsNothing);
    await tester.enterText(find.widgetWithText(TextField, 'Business name'), 'Sharma Kirana');
    await tester.ensureVisible(find.byKey(const Key('setup.kind.retail')));
    await tester.tap(find.byKey(const Key('setup.kind.retail')));
    await tester.pump();
    await tester.enterText(find.widgetWithText(TextField, 'GSTIN'), '29AAACH7409R1ZV');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('setup.composition')), findsOneWidget);
    expect(tester.widget<SwitchListTile>(find.byKey(const Key('setup.composition'))).value, isFalse);
    await tester.tap(find.byKey(const Key('setup.composition')));
    await tester.pumpAndSettle();
    expect(tester.widget<SwitchListTile>(find.byKey(const Key('setup.composition'))).value, isTrue);
    await tester.enterText(find.widgetWithText(TextField, 'GSTIN'), '');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('setup.composition')), findsNothing);
    await tester.enterText(find.widgetWithText(TextField, 'GSTIN'), '29AAACH7409R1ZV');
    await tester.pumpAndSettle();
    expect(tester.widget<SwitchListTile>(find.byKey(const Key('setup.composition'))).value, isFalse, reason: 'clearing the GSTIN turned it off');
    await tester.tap(find.byKey(const Key('setup.composition')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(cloud.createdBodies.single['composition'], true);
    expect(cloud.createdBodies.single['gstin'], '29AAACH7409R1ZV');
  });

  test('wrong code and bad phone surface plain messages', () async {
    final session = sessionOn(FakeCloud());
    await expectLater(session.requestCode('12345'), throwsA(isA<MycaApiException>().having((e) => e.message, 'message', contains('10-digit'))));
    await session.requestCode('9876543210');
    await expectLater(session.verifyCode('000000'), throwsA(isA<MycaApiException>().having((e) => e.message, 'message', contains('not right'))));
    expect(session.signedIn, isFalse);
  });

  test('an expired access token is refreshed once and the call is retried', () async {
    final cloud = FakeCloud();
    final session = await signedIn(cloud);
    await session.createBusiness(name: 'Asha Traders', state: '29');
    cloud.expireAccessOnce = true;
    final snapshot = await session.api.snapshot();
    expect(snapshot.company.name, 'Asha Traders');
    expect(cloud.refreshes, 1);
    expect(snapshot.activeUser?.name, 'Asha');
  });

  test('several calls hitting an expired token share one refresh', () async {
    final cloud = FakeCloud();
    final session = await signedIn(cloud);
    await session.createBusiness(name: 'Asha Traders', state: '29');
    cloud.access = 'expired';
    await Future.wait([session.api.snapshot(), session.api.query('gst_period_summary'), session.api.query('deadlines')]);
    expect(cloud.refreshes, 1);
  });

  test('when refresh is refused the phone forgets everything and reports signed out', () async {
    final cloud = FakeCloud();
    final tokens = MemoryTokenStore();
    final session = await signedIn(cloud, tokens);
    await session.createBusiness(name: 'Asha Traders', state: '29');
    cloud
      ..access = 'expired'
      ..refreshFails = true;
    await expectLater(session.api.snapshot(), throwsA(isA<SignedOutException>()));
    expect(session.signedIn, isFalse);
    expect(tokens.values, isEmpty);
  });

  test('a restart restores the session and the chosen business from the store', () async {
    final cloud = FakeCloud();
    final tokens = MemoryTokenStore();
    final first = await signedIn(cloud, tokens);
    await first.createBusiness(name: 'Asha Traders', state: '29');
    final second = sessionOn(cloud, tokens);
    expect(second.ready, isFalse);
    await second.restore();
    expect(second.ready, isTrue);
    expect((await second.api.snapshot()).company.name, 'Asha Traders');
  });

  test('signing out works with no connection and clears the phone', () async {
    final cloud = FakeCloud();
    final tokens = MemoryTokenStore();
    final session = await signedIn(cloud, tokens);
    await session.signOut();
    expect(cloud.logouts, 1);
    expect(session.signedIn, isFalse);
    expect(tokens.values, isEmpty);
  });

  test('server refusals become plain words', () async {
    final cloud = FakeCloud();
    final session = await signedIn(cloud);
    await expectLater(
      session.createBusiness(name: 'X', gstin: '27AABCU9603R1ZX'),
      throwsA(isA<MycaApiException>().having((e) => e.message, 'message', contains('GSTIN is not valid'))),
    );
    await session.createBusiness(name: 'Asha Traders', state: '29');
    await expectLater(
      session.api.propose('import_tally', {'csv': 'x'}),
      throwsA(isA<MycaApiException>().having((e) => e.message, 'message', contains('has to be uploaded'))),
    );
  });

  testWidgets('hosted first run: phone, code, business, then home with the first-sale prompt', (tester) async {
    final cloud = FakeCloud();
    final state = hostedState(sessionOn(cloud), welcomed: false);
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Get started'));
    await tester.pumpAndSettle();
    expect(find.text('Your mobile number'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '98765 43210');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    expect(find.text('Enter the code'), findsOneWidget);

    await tester.enterText(find.byType(TextField), '000000');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.textContaining('not right'), findsOneWidget);
    await tester.enterText(find.byType(TextField), FakeCloud.code);
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();

    expect(find.text('What should we call you?'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Asha');
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(cloud.userName, 'Asha');

    expect(find.text('Tell us about the business'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Business name'), 'Asha Traders');
    await tester.ensureVisible(find.byKey(const Key('setup.kind.retail')));
    await tester.tap(find.byKey(const Key('setup.kind.retail')));
    await tester.pump();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Choose the state your business is in.'), findsOneWidget);
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Karnataka').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(cloud.company, {'name': 'Asha Traders', 'gstin': '', 'state': '29'});

    expect(find.text('Where are your books today?'), findsOneWidget);
    await tester.tap(find.text('Tally'));
    await tester.pumpAndSettle();
    expect(find.text('Bring your books across'), findsOneWidget);
    expect(find.text('Business name'), findsNothing);
    await tester.tap(find.text('Tally Day Book (CSV)'));
    await tester.pumpAndSettle();
    expect(cloud.uploads, {'hash-1': 'Date,Voucher Type\n01-08-2026,Sales\n'});
    expect(cloud.imports, ['import_tally:hash-1']);
    expect(find.text('Tally import: 12 vouchers ready, 1 skipped.'), findsOneWidget);
    await tester.tap(find.text('Bring it in'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Open my books'));
    await tester.pumpAndSettle();
    expect(find.text('Your books check'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('explainer.screen')), findsOneWidget, reason: 'Bahi plays the story for the kind of business just chosen');
    await tester.tap(find.byKey(const Key('explainer.skip')));
    await tester.pumpAndSettle();
    expect(find.text('Asha Traders'), findsOneWidget);
    expect(find.text('You are all caught up'), findsOneWidget);
  });

  testWidgets('hosted: a returning owner goes straight home, and signing out returns to the phone screen', (tester) async {
    final cloud = FakeCloud();
    final tokens = MemoryTokenStore();
    final first = await signedIn(cloud, tokens);
    await first.createBusiness(name: 'Asha Traders', gstin: '29AAACH7409R1ZV');
    final state = AppState(
      cloud: sessionOn(cloud, tokens),
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => null,
      now: () => DateTime(2026, 10, 6, 10),
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    expect(find.text('Good morning'), findsOneWidget);
    expect(find.text('Asha Traders'), findsOneWidget);

    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    expect(find.text('Bring in more books'), findsOneWidget);
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
    expect(find.text('Your mobile number'), findsOneWidget);
    expect(tokens.values, isEmpty);
  });

  testWidgets('hosted: an owner invites an accountant, sees it pending, and cancels it', (tester) async {
    final cloud = FakeCloud()..userName = 'Asha';
    final tokens = MemoryTokenStore();
    final first = await signedIn(cloud, tokens);
    await first.createBusiness(name: 'Asha Traders', state: '29');
    cloud.members.add({'id': 'u2', 'name': 'Ravi', 'role': 'staff'});
    final state = AppState(
      cloud: sessionOn(cloud, tokens),
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => null,
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('People'));
    await tester.pumpAndSettle();
    expect(find.text('Asha (you)'), findsOneWidget);
    expect(find.text('Ravi'), findsOneWidget);

    await tester.tap(find.text('Invite someone'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '12345');
    await tester.tap(find.text('Invite'));
    await tester.pumpAndSettle();
    expect(find.textContaining('10-digit'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '98765 43210');
    await tester.tap(find.widgetWithText(ChoiceChip, 'Accountant'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Invite'));
    await tester.pumpAndSettle();
    expect(cloud.invited, ['9876543210:accountant']);
    await tester.pumpAndSettle();
    expect(find.text('Number ending 210'), findsOneWidget);
    expect(find.text('Number ending 210'), findsOneWidget);

    await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
    await tester.pumpAndSettle();
    expect(find.text('Number ending 210'), findsNothing);

    await tester.tap(find.widgetWithText(TextButton, 'Remove'));
    await tester.pumpAndSettle();
    expect(cloud.removed, isEmpty, reason: 'nothing is removed before confirming');
    await tester.tap(find.widgetWithText(TextButton, 'Remove').last);
    await tester.pumpAndSettle();
    expect(cloud.removed, ['u2']);
    expect(find.text('Ravi'), findsNothing);
  });

  testWidgets('hosted: an invited person signs in, joins, and lands in that business', (tester) async {
    final cloud = FakeCloud()
      ..userName = 'Ravi'
      ..myInvitations.add({'id': 'inv-9', 'businessName': 'Asha Traders', 'role': 'accountant', 'invitedBy': 'Asha'});
    final state = AppState(
      cloud: sessionOn(cloud),
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => null,
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '9876543210');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), FakeCloud.code);
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();

    expect(find.text('What should we call you?'), findsNothing, reason: 'a named user is not asked again');
    expect(find.text('You have been invited'), findsOneWidget);
    expect(find.text('Asha invited you as accountant.'), findsOneWidget);
    expect(find.text('Tell us about the business'), findsOneWidget, reason: 'they can still set up their own');
    await tester.tap(find.text('Join'));
    await tester.pumpAndSettle();
    expect(find.text('Asha Traders'), findsOneWidget);
    expect(find.text('YOUR BOOKS'), findsOneWidget);

    await tester.tap(find.byTooltip('Your business'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('People'));
    await tester.pumpAndSettle();
    expect(find.text('Invite someone'), findsNothing, reason: 'only owners invite');
    expect(find.widgetWithText(TextButton, 'Leave'), findsOneWidget);
  });

  testWidgets('hosted: when the session dies mid-use the app returns to sign-in', (tester) async {
    final cloud = FakeCloud();
    final tokens = MemoryTokenStore();
    final first = await signedIn(cloud, tokens);
    await first.createBusiness(name: 'Asha Traders', state: '29');
    final state = AppState(
      cloud: sessionOn(cloud, tokens),
      store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
      pickTextFile: (_) async => null,
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    cloud
      ..access = 'expired'
      ..refreshFails = true;
    await state.refresh();
    await tester.pumpAndSettle();
    expect(find.text('Your mobile number'), findsOneWidget);
  });
}
