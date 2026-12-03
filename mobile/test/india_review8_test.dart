import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/api/models.dart';
import 'package:myca/app_state.dart';
import 'package:myca/cloud/cloud_session.dart';
import 'package:myca/cloud/token_store.dart';
import 'package:myca/screens/books_check_screen.dart';
import 'package:myca/screens/migration_flow.dart';
import 'package:myca/screens/privacy_rights_screen.dart';
import 'package:myca/widgets.dart';

import 'fake_api.dart';
import 'fake_cloud.dart';

class HeldApi extends FakeMycaApi {
  HeldApi() : super(signedIn: true);

  Completer<void>? hold;

  @override
  Future<Snapshot> snapshot() async {
    await hold?.future;
    return super.snapshot();
  }
}

void main() {
  testWidgets('backing out of bringing in more while it finishes closes nothing else', (tester) async {
    final api = HeldApi();
    final state = testState(api);
    await state.refresh();
    final snapshot = state.snapshot!;
    await tester.pumpWidget(MaterialApp(
      home: Builder(builder: (context) => Scaffold(body: TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AppScope(state: state, child: MigrationFlow(snapshot: snapshot, bringMore: true)))), child: const Text('open')))),
    ));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(RowCard).first);
    await tester.pumpAndSettle();
    api.hold = Completer<void>();
    await tester.tap(find.text('Done'));
    await tester.pump();
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.text('open'), findsOneWidget);
    api.hold!.complete();
    await tester.pumpAndSettle();
    expect(find.text('open'), findsOneWidget);
    expect(find.byType(BooksCheckScreen), findsNothing);
    expect(tester.takeException(), isNull);
  });

  for (final (key, address) in const [
    ('rights.link.terms', 'https://myca.test/terms'),
    ('rights.grievance', 'grievance@myca.test'),
  ]) {
    testWidgets('$key that the phone cannot open shows the address', (tester) async {
      final cloud = FakeCloud()..userName = 'Asha';
      final tokens = MemoryTokenStore();
      final session = CloudSession(baseUrl: 'https://api.example.test', tokens: tokens, client: cloud.client);
      await session.requestCode('9876543210');
      await session.verifyCode(FakeCloud.code);
      final state = AppState(cloud: session, store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true), pickTextFile: (_) async => null);
      await tester.pumpWidget(MaterialApp(home: AppScope(state: state, child: const PrivacyRightsScreen())));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey(key)));
      await tester.pumpAndSettle();
      expect(find.text('This phone could not open $address.'), findsOneWidget);
    });
  }
}
