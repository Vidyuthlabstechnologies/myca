import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';

import 'fake_api.dart';

void main() {
  testWidgets('attendance is marked from the payroll draft and goes through a preview', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    await tester.pumpWidget(MycaApp(state: testState(api)));
    await tester.pumpAndSettle();
    await tapRow(tester, 'Employees');
    await tester.tap(find.text('Payroll for October 2026'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('payroll-attendance')));
    await tester.pumpAndSettle();
    expect(find.text('Attendance for October 2026'), findsOneWidget);
    expect(find.textContaining('absent 1, half days 1'), findsOneWidget);
    await tester.tap(find.text('Ravi Kumar'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('attendance-absent')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(api.proposals.single.tool, 'mark_attendance');
    expect(api.proposals.single.args['id'], 'EMP-0001');
    expect(api.proposals.single.args['status'], 'absent');
    expect(api.proposals.single.args['from'], '2026-10-01');
  });
}
