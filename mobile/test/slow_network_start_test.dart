import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:myca/app_state.dart';
import 'package:myca/cloud/cloud_session.dart';
import 'package:myca/cloud/token_store.dart';

import 'fake_api.dart';

Future<MemoryTokenStore> keptSignIn() async {
  final tokens = MemoryTokenStore();
  await tokens.write('cloud.access', 'access-1');
  await tokens.write('cloud.refresh', 'refresh-1');
  await tokens.write('cloud.business', 'biz-1');
  return tokens;
}

AppState onNetwork(MemoryTokenStore tokens, Future<http.Response> Function(http.Request) answer) => AppState(
  cloud: CloudSession(baseUrl: 'https://api.example.test', tokens: tokens, client: MockClient(answer)),
  store: MemoryOnboardingStore(isWelcomed: true, isMigrated: true),
  pickTextFile: (_) async => null,
  now: () => DateTime(2026, 12, 3, 10),
);

void main() {
  testWidgets('on a dead network the app stops waiting after one time-out, not one per request', (tester) async {
    final asked = <String>[];
    final state = onNetwork(await keptSignIn(), (request) {
      asked.add(request.url.path);
      return Completer<http.Response>().future;
    });
    unawaited(state.start());
    await tester.pump(const Duration(seconds: 1));
    expect(asked, contains('/v1/me'));
    expect(asked, contains('/v1/health/live'));
    expect(asked.where((path) => path != '/v1/me' && path != '/v1/health/live'), isNotEmpty);
    await tester.pump(const Duration(seconds: 20));
    expect(state.loading, isFalse);
    expect(state.error, 'Cannot reach MyCA. Check your connection and try again.');
  });

  testWidgets('nothing is counted for a person until it is known whether they still have to accept the notice', (tester) async {
    final answer = Completer<http.Response>();
    final state = onNetwork(await keptSignIn(), (request) {
      if (request.url.path == '/v1/me') return answer.future;
      if (request.url.path == '/v1/health/live') return Future.value(http.Response('{"ok":true,"environment":"production","providerMode":"test"}', 200));
      return Future.value(http.Response('{"error":"CONSENT_REQUIRED"}', 403));
    });
    unawaited(state.start());
    await tester.pump(const Duration(seconds: 2));
    expect(state.loading, isTrue);
    answer.complete(http.Response('{"consent":{"accepted":false}}', 200));
    await tester.pump(const Duration(seconds: 1));
    expect(state.loading, isFalse);
    expect(state.cloud!.needsConsent, isTrue);
    expect(state.server!.providerMode, 'test');
  });
}
