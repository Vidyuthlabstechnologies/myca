import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/screens/ims_screen.dart';
import 'package:myca/screens/pay_bills_screen.dart';
import 'package:myca/screens/recurring_screen.dart';
import 'package:myca/screens/remind_customer_screen.dart';
import 'package:myca/screens/remind_supplier_screen.dart';
import 'package:myca/screens/reminders_screen.dart';
import 'package:myca/screens/year_close_screen.dart';

import 'fake_api.dart';

void main() {
  final screens = <String, (String, Widget, String)>{
    'repeating entries': ('list_recurring', const RecurringScreen(), 'Nothing repeats yet.'),
    'reminders': ('list_reminders', const RemindersScreen(), 'No reminders.'),
    'a customer reminder': ('collection_drafts', const RemindCustomerScreen(customer: 'Gupta Traders'), 'has nothing overdue'),
    'a supplier reminder': ('supplier_reminder_draft', const RemindSupplierScreen(supplier: 'Ganga Mills', period: '2026-09'), 'There is nothing to ask this supplier'),
    'IMS decisions': ('ims_review', const ImsScreen(period: '2026-09'), 'Add the GSTR-2B'),
    'paying bills': ('payment_run', const PayBillsScreen(), 'could not be worked out'),
    'year closings': ('list_year_closings', const YearCloseScreen(), 'Closed'),
  };

  for (final MapEntry(key: name, value: (query, screen, wrong)) in screens.entries) {
    testWidgets('$name that cannot be loaded says so and can be tried again', (tester) async {
      final api = FakeMycaApi(signedIn: true)..failingQueries.add(query);
      final state = testState(api);
      await tester.pumpWidget(AppScope(state: state, child: MaterialApp(home: screen)));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('load-failed')), findsOneWidget);
      expect(find.textContaining(wrong), findsNothing);
      final asked = api.queries.where((q) => q == query).length;
      api.failingQueries.clear();
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(api.queries.where((q) => q == query).length, asked + 1);
      expect(find.byKey(const Key('load-failed')), findsNothing);
      expect(tester.takeException(), isNull);
    });
  }
}
