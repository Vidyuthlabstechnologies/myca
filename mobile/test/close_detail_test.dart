import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/india/close_detail.dart';
import 'package:myca/india/india_strings.dart';

import 'fake_api.dart';

const lines = {
  '3 today, 12 this month': ['3', '12'],
  'last balance 2026-10-01, today': ['2026-10-01'],
  'last balance 2026-10-01, 1 day ago': ['2026-10-01'],
  'last balance 2026-10-01, 4 days ago': ['2026-10-01', '4'],
  'no bank balance recorded yet': <String>[],
  '5 imported': ['5'],
  '5 imported, 2 not in the bank': ['5', '2'],
  '5 imported, 2 not in the bank, 1 short': ['5', '2', '1'],
  '5 imported, 3 short': ['5', '3'],
  'none imported': <String>[],
  '6 not matched yet': ['6'],
  '6 not matched yet, 2 older than 7 days': ['6', '2', '7'],
  'all matched': <String>[],
  'no statement lines yet': <String>[],
  '4 open, 1 past the limit': ['4', '1'],
  'none open': <String>[],
  '1 gap against the statements': <String>[],
  '3 gaps against the statements': ['3'],
  'no gaps': <String>[],
  'nothing deducted yet': <String>[],
  '1 SKU losing money in 2026-09': ['2026-09'],
  '2 SKUs losing money in 2026-09': ['2', '2026-09'],
  'no marketplace orders': <String>[],
  'last valued 2026-09-30 at 150000': ['2026-09-30', '150000'],
  'last valued 2026-09-30 at 150000.5, 1200.25 more on hand now': ['2026-09-30', '150000.5', '1200.25'],
  'last valued 2026-09-30 at 150000, 900 less on hand now': ['2026-09-30', '150000', '900'],
  'never valued; say "value inventory"': ['value inventory'],
  '8 open, 2 high': ['8', '2'],
  'GSTR-1 for 2026-10 has no filing recorded': ['GSTR-1', '2026-10'],
  'GSTR-1 for October 2026 has no filing recorded': ['GSTR-1', 'October 2026'],
  'GSTR-1 for November 2026 is due on 11 December 2026': ['November 2026', '11 December 2026'],
  'GSTR-3B for 2026-10 is due on 2026-11-20': ['GSTR-3B', '2026-10', '2026-11-20'],
  'TDS for 2026-10 is not recorded as deposited': ['TDS', '2026-10'],
  'INV-0003 cannot be reported in GSTR-1 for October 2026': ['INV-0003', 'October 2026'],
  'The trial balance does not tie': <String>[],
  'GSTR-1 (monthly) for 2026-10': ['GSTR-1 (monthly)', '2026-10'],
  'Overdue': <String>[],
  'Today': <String>[],
  'Due 2026-12-11': ['2026-12-11'],
  'Pay by 2026-12-11': ['2026-12-11'],
  'Overdue since 2026-11-01': ['2026-11-01'],
  'Past the MSMED limit since 2026-11-01': ['MSMED', '2026-11-01'],
  '1 employee': <String>[],
  '3 employees': ['3'],
  'Payroll for 2026-11 not yet approved': ['2026-11'],
  'Salaries for 2026-11 not yet recorded as paid': ['2026-11'],
  'Say "paid salaries" once they are': <String>[],
  'Input credit of ₹1,800.00 on INV-0007 cannot be claimed': ['₹1,800.00', 'INV-0007'],
  'Reverse ₹450.00 of credit on INV-0007': ['₹450.00', 'INV-0007'],
  'INV-0007 is booked but absent from GSTR-2B': ['INV-0007', 'GSTR-2B'],
  'INV-0007 differs from GSTR-2B': ['INV-0007', 'GSTR-2B'],
  'Pune Office Supplies BILL-12 is past the MSMED pay-by date': ['Pune Office Supplies', 'BILL-12', 'MSMED'],
  'The ledger checksum chain is broken': <String>[],
  'It was due on 11 November 2026, 25 days ago, and MyCA has no filing recorded. If it was filed, record it with its ARN; if not, late filing carries interest and a late fee.': ['11 November 2026', '25'],
  'It is due on 11 December 2026, in 5 days.': ['11 December 2026', '5'],
  'Debits ₹1,000.00 against credits ₹900.00. Every report built on these books is unreliable until this is explained.': ['₹1,000.00', '₹900.00'],
};

final english = RegExp(r'\b(today|month|balance|ago|imported|bank|short|matched|older|days?|open|past|limit|high|gaps?|statements?|losing|money|valued|hand|deducted|orders|recorded|lines|never|say|filing|overdue|due|deposited|reported|trial|payroll|salaries|approved|employees?|paid|since|pay)\b', caseSensitive: false);

Future<BuildContext> contextFor(WidgetTester tester, Locale locale) async {
  late BuildContext found;
  await tester.pumpWidget(AppScope(
    state: testState(FakeMycaApi(signedIn: true)),
    child: MaterialApp(
      locale: locale,
      localizationsDelegates: indiaLocalizationsDelegates,
      supportedLocales: indiaLocales,
      home: Builder(builder: (context) {
        found = context;
        return const SizedBox();
      }),
    ),
  ));
  await tester.pumpAndSettle();
  return found;
}

void main() {
  for (final language in indiaOfferedLanguages.where((language) => language.code != 'en')) {
    testWidgets('every daily close detail reads in ${language.englishName} and keeps its figures', (tester) async {
      final context = await contextFor(tester, language.locale);
      for (final line in lines.entries) {
        final said = closeDetail(context, line.key);
        expect(language.script!.hasMatch(said), isTrue, reason: line.key);
        expect(english.hasMatch(said.replaceAll('value inventory', '')), isFalse, reason: '${line.key} => $said');
        for (final figure in line.value) {
          expect(said, contains(figure), reason: line.key);
        }
      }
    });
  }

  testWidgets('English and unknown wording are shown as they came', (tester) async {
    final context = await contextFor(tester, const Locale('en', 'US'));
    for (final line in lines.keys) {
      expect(closeDetail(context, line), line);
    }
    expect(closeDetail(context, 'something new from the server'), 'something new from the server');
  });
}
