import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/screens/taxes_screen.dart';

import 'fake_api.dart';

class _WaitingChange extends FakeMycaApi {
  _WaitingChange() : super(signedIn: true);

  @override
  Future<Object?> query(String name, [Map<String, Object?> args = const {}]) async {
    if (name != 'deadlines') return super.query(name, args);
    return {
      'ok': true,
      'data': {
        'deadlines': [
          {
            'returnType': 'ITR',
            'returnLabel': 'ITR (audit)',
            'period': 'FY 2025-26',
            'dueDate': '2026-10-31',
            'daysUntil': 26,
            'level': 'on_track',
            'lawNote': 'CBDT moved this return date from 31 October to 21 November 2026 (Circular 07/2026). MyCA has not applied it yet: it is waiting for your CA\'s approval.',
          },
        ],
      },
    };
  }
}

void main() {
  testWidgets('a due date with a change waiting for CA approval says so in full', (tester) async {
    tester.view.physicalSize = const Size(400, 4000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(MaterialApp(home: AppScope(state: testState(_WaitingChange()), child: const TaxesScreen())));
    await tester.pumpAndSettle();
    final note = find.textContaining('waiting for your CA\'s approval');
    expect(note, findsOneWidget);
    expect(tester.widget<Text>(note).maxLines, isNull);
    expect(tester.takeException(), isNull);
  });
}
