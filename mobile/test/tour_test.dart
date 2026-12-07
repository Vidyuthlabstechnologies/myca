import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/main.dart';
import 'package:myca/api/models.dart';
import 'package:myca/tour/sample_books_api.dart';
import 'package:myca/tour/tour_coach.dart';
import 'package:myca_design/myca_design.dart' show Bahi;

import 'fake_api.dart';

Future<void> settle(WidgetTester tester) async {
  await tester.pumpAndSettle();
  await tester.pump(const Duration(seconds: 4));
  await tester.pumpAndSettle();
}

void main() {
  sampleBooksFigures();
  testWidgets('the coach moves above a sheet that opens under it and comes back when it closes', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    final state = testState(api, onboarded: false);
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Take a 2-minute tour first'));
    await settle(tester);
    await tester.tap(find.text('Show me around'));
    await settle(tester);
    expect(find.textContaining('day at a glance'), findsOneWidget);
    final resting = tester.getTopLeft(find.text('Bahi · 2 of 14')).dy;
    expect(resting, greaterThan(tester.view.physicalSize.height / tester.view.devicePixelRatio / 2));

    final context = tester.element(find.text('Nalanda Textiles LLP'));
    final sheet = showModalBottomSheet<void>(context: context, builder: (_) => const SizedBox(height: 300, child: Center(child: Text('Detail sheet'))));
    await settle(tester);
    expect(find.text('Detail sheet'), findsOneWidget);
    final above = tester.getTopLeft(find.text('Bahi · 2 of 14')).dy;
    expect(above, lessThan(resting));
    expect(tester.getBottomLeft(find.text('Bahi · 2 of 14')).dy, lessThan(tester.getTopLeft(find.text('Detail sheet')).dy));

    Navigator.of(context).pop();
    await sheet;
    await settle(tester);
    expect(tester.getTopLeft(find.text('Bahi · 2 of 14')).dy, resting);
  });
  for (final scale in [1.0, 1.6]) {
    testWidgets('the guide card leaves the question box free when it asks for a question, text at $scale', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 3;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final api = FakeMycaApi(signedIn: true);
      await tester.pumpWidget(MycaApp(state: testState(api, onboarded: false)));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Take a 2-minute tour first'));
      await tester.tap(find.text('Take a 2-minute tour first'));
      await settle(tester);
      for (final label in ['Show me around', 'Next', 'Skip ahead', 'Next', 'Next', 'Next', 'Next', 'Next']) {
        await tester.tap(find.text(label).last);
        await settle(tester);
      }
      for (final step in ['Bahi \u00b7 12 of 14', 'Bahi \u00b7 13 of 14', 'Bahi \u00b7 14 of 14']) {
        expect(find.text(step), findsOneWidget);
        final box = find.byType(TextField).hitTestable();
        expect(box, findsOneWidget, reason: step);
        expect(tester.getBottomLeft(find.text('End tour')).dy, lessThan(tester.getTopLeft(box).dy), reason: step);
        if (!step.contains('14 of')) {
          await tester.tap(find.text('Next').last);
          await settle(tester);
        }
      }
      expect(tester.takeException(), isNull);
    });
  }
  for (final (scale, height) in [(1.0, 1920.0), (1.6, 2880.0)]) {
    testWidgets('on a small phone the answer to the guide card question stays above the card, text at $scale', (tester) async {
      tester.view.physicalSize = Size(1080, height);
      tester.view.devicePixelRatio = 3;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpWidget(MycaApp(state: testState(FakeMycaApi(signedIn: true), onboarded: false)));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Take a 2-minute tour first'));
      await tester.tap(find.text('Take a 2-minute tour first'));
      await settle(tester);
      for (final label in ['Show me around', 'Next', 'Skip ahead', 'Next', 'Next', 'Next', 'Next', 'Next']) {
        await tester.tap(find.text(label).last);
        await settle(tester);
      }
      expect(find.text('Bahi \u00b7 12 of 14'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'Who owes me?');
      await tester.testTextInput.receiveAction(TextInputAction.send);
      await settle(tester);
      for (final step in ['Bahi \u00b7 12 of 14', 'Bahi \u00b7 13 of 14', 'Bahi \u00b7 14 of 14']) {
        expect(find.text(step), findsOneWidget);
        final report = find.text('Report this answer').last;
        expect(tester.getBottomLeft(report).dy, lessThanOrEqualTo(tester.getRect(find.byType(TourCoach)).top), reason: step);
        if (!step.contains('14 of')) {
          await tester.tap(find.text('Next').last);
          await settle(tester);
        }
      }
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets('the tour runs a sale end to end on sample books and then starts setup', (tester) async {
    final api = FakeMycaApi(signedIn: true);
    final state = testState(api, onboarded: false);
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();

    expect(find.byType(Bahi), findsNWidgets(2));
    expect(find.byKey(const ValueKey('guide.button')), findsOneWidget);
    await tester.tap(find.text('Take a 2-minute tour first'));
    await settle(tester);

    expect(find.textContaining('Namaste!'), findsOneWidget);
    expect(find.text('Nalanda Textiles LLP'), findsOneWidget);
    expect(find.text('Bahi · 1 of 14'), findsOneWidget);

    await tester.tap(find.text('Show me around'));
    await settle(tester);
    expect(find.textContaining('day at a glance'), findsOneWidget);

    await tester.tap(find.text('Next').last);
    await settle(tester);
    expect(find.textContaining('log a sale'), findsOneWidget);

    await tester.tap(find.text('Show me'));
    await settle(tester);
    expect(find.textContaining('Type an amount'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextField, 'Amount before GST'), '8000');
    await tester.tap(find.widgetWithText(ActionChip, '18%'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Preview'));
    await settle(tester);
    expect(find.textContaining('only a preview'), findsOneWidget);

    await tester.tap(find.text('Post it'));
    await settle(tester);
    expect(find.textContaining('Posted!'), findsOneWidget);

    await tester.tap(find.text('Next').last);
    await settle(tester);
    expect(find.text('Taxes and filings'), findsOneWidget);

    for (var step = 0; step < 7; step++) {
      await tester.tap(find.text('Next').last);
      await settle(tester);
    }
    expect(find.textContaining('Ready to set up your own books'), findsOneWidget);

    await tester.tap(find.text('Start my books'));
    await settle(tester);
    expect(state.welcomed, isTrue);
    expect(find.textContaining('Namaste!'), findsNothing);
    expect(api.confirmed, isEmpty);
    expect(api.proposals, isEmpty, reason: 'the sample sale never reaches the real books');
    expect(api.sent, isEmpty, reason: 'no tour message is sent to the real assistant');
    expect(api.uploads, isEmpty, reason: 'no sample file is uploaded');
    expect(api.companyUpdates, isEmpty, reason: 'the sample business never renames the real one');
  });

  testWidgets('the coach steps aside while the keyboard is open, so the field being typed in stays visible', (tester) async {
    final state = testState(FakeMycaApi(signedIn: true), onboarded: false);
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Take a 2-minute tour first'));
    await settle(tester);
    await tester.tap(find.text('Show me around'));
    await settle(tester);
    await tester.tap(find.text('Next').last);
    await settle(tester);
    await tester.tap(find.text('Show me'));
    await settle(tester);

    expect(find.textContaining('Type an amount'), findsOneWidget);
    AnimatedOpacity coachFade() => tester.widget<AnimatedOpacity>(find.descendant(of: find.byType(TourCoach), matching: find.byType(AnimatedOpacity)).first);
    IgnorePointer coachTaps() => tester.widget<IgnorePointer>(find.descendant(of: find.byType(TourCoach), matching: find.byType(IgnorePointer)).first);
    expect(coachFade().opacity, 1);
    expect(coachTaps().ignoring, isFalse);

    tester.view.viewInsets = const FakeViewPadding(bottom: 800);
    addTearDown(tester.view.resetViewInsets);
    await tester.pumpAndSettle();
    expect(coachFade().opacity, 0);
    expect(coachTaps().ignoring, isTrue);
    expect(find.semantics.byLabel(RegExp('Type an amount')), findsNothing);

    tester.view.resetViewInsets();
    await tester.pumpAndSettle();
    expect(coachFade().opacity, 1);
    expect(coachTaps().ignoring, isFalse);
  });

  testWidgets('ending the tour early leaves the welcome screen as it was', (tester) async {
    final state = testState(FakeMycaApi(signedIn: true), onboarded: false);
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Take a 2-minute tour first'));
    await settle(tester);
    await tester.tap(find.text('End tour'));
    await settle(tester);
    expect(state.welcomed, isFalse);
    expect(find.text('Get started'), findsOneWidget);
  });

  testWidgets('the US edition welcome has no India sample tour', (tester) async {
    final state = AppState(
      api: FakeMycaApi(signedIn: true),
      store: MemoryOnboardingStore(isWelcomed: false, isMigrated: false),
      pickTextFile: (_) async => null,
      edition: 'US',
    );
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    expect(find.text('Get started'), findsOneWidget);
    expect(find.text('Take a 2-minute tour first'), findsNothing);
  });
}

void sampleBooksFigures() {
  Future<void> postSale(SampleBooksApi api) async {
    await api.propose('create_invoice', {
      'partyName': 'Gujarat Weaves',
      'partyGstin': '24AAACG1234F1Z5',
      'lines': [
        {'qty': 1, 'rate': 1000, 'gstRate': 18},
      ],
    });
    await api.confirm(SampleBooksApi.token);
  }

  test('every invoice the sample shop lists opens and its parts add up', () async {
    final api = SampleBooksApi();
    await postSale(api);
    await api.propose('convert_quote', {'id': 'QT-0001'});
    await api.confirm(SampleBooksApi.token);
    expect(api.invoices.map((invoice) => invoice['id']), ['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004']);
    for (final invoice in api.invoices) {
      final id = '${invoice['id']}';
      final doc = InvoiceDocument.fromTool(await api.query('invoice_document', {'id': id}));
      expect(doc, isNotNull, reason: id);
      expect(doc!.buyerName, invoice['partyName'], reason: id);
      expect(doc.total, invoice['total'], reason: id);
      expect(doc.lines, isNotEmpty, reason: id);
      expect(doc.taxable + doc.cgst + doc.sgst + doc.igst, closeTo(doc.total, 0.01), reason: id);
      expect(doc.lines.fold<num>(0, (sum, line) => sum + line.amount), closeTo(doc.total, 0.01), reason: id);
      expect(doc.received + doc.balance, closeTo(doc.total, 0.01), reason: id);
    }
    final sale = InvoiceDocument.fromTool(await api.query('invoice_document', {'id': 'INV-0003'}))!;
    expect([sale.taxable, sale.igst, sale.cgst, sale.total, sale.balance], [1000, 180, 0, 1180, 1180]);
    final paid = InvoiceDocument.fromTool(await api.query('invoice_document', {'id': 'INV-0001'}))!;
    expect([paid.cgst, paid.sgst, paid.igst, paid.received, paid.balance], [12500, 12500, 0, 525000, 0]);
  });

  test('the sample shop states the same amount owed on every screen', () async {
    final api = SampleBooksApi();
    Future<Map> data(String name, [Map<String, Object?> args = const {}]) async => (await api.query(name, args) as Map)['data'] as Map;

    expect(InvoiceDocument.fromTool(await api.query('invoice_document', {'id': 'INV-0002'}))!.balance, 377600);
    expect((await data('daily_close'))['receivable'], 377600);
    final due = ((await data('week_ahead'))['items'] as List).cast<Map>().firstWhere((item) => item['kind'] == 'receivable');
    expect(due['title'], 'Gujarat Weaves owes 377600 on INV-0002');
    expect([due['amount'], due['when']], [377600, '2026-09-11']);

    await postSale(api);
    expect((await data('daily_close'))['receivable'], 378780);
    final statement = await data('customer_statement', {'party': 'Gujarat Weaves'});
    expect(statement['closing'], 378780);
    expect((statement['rows'] as List).map((row) => (row as Map)['reference']), ['INV-0002', 'INV-0003']);
    expect(statement['text'], contains('Gujarat Weaves owes you ₹3,78,780.00'));
    final settled = await data('customer_statement', {'party': 'retail mart'});
    expect(settled['closing'], 0);
    expect((settled['rows'] as List).length, 2);
    expect((await api.query('customer_statement', {'party': 'Nobody'}) as Map)['error'], 'PARTY_NOT_FOUND');

    final draft = CollectionDraft.fromTool(await api.query('collection_drafts', {'customer': 'Gujarat Weaves'}))!;
    expect([draft.customer, draft.total, draft.invoices, draft.oldestDaysLate], ['Gujarat Weaves', 377600, 1, 24]);
    expect(draft.message, 'Hello Gujarat Weaves,\n\nThis is Nalanda Textiles LLP. This invoice is past due:\n• INV-0002 dated 12 August 2026, ₹3,77,600.00 (24 days past 11 September 2026)\n\nPlease pay ₹3,77,600.00 at your convenience, or let us know if anything on it needs correcting.\nThank you.');
    expect((await api.query('collection_drafts', {'customer': 'Retail Mart'}) as Map)['error'], 'NOTHING_OVERDUE');
    expect(((await data('collection_drafts'))['customers'] as List).map((row) => (row as Map)['customer']), ['Gujarat Weaves']);
  });

  test('every invoice the sample shop warns about is one of its invoices', () async {
    final api = SampleBooksApi();
    final held = {for (final invoice in api.invoices) '${invoice['id']}'};
    for (final name in ['books_check', 'exceptions', 'gst_period_summary', 'daily_close', 'week_ahead', 'business_summary']) {
      for (final args in <Map<String, Object?>>[{}, {'period': '2026-08'}, {'period': '2026-10'}]) {
        final named = RegExp(r'INV-\d{4}').allMatches(jsonEncode(await api.query(name, args))).map((m) => m[0]!).toSet();
        expect(named.difference(held), isEmpty, reason: '$name $args');
      }
    }
  });

  test('the sample shop answers what it can and says so for anything else', () async {
    final api = SampleBooksApi();
    for (final asked in ['Who owes me?', 'How is business?', 'Dhanda kaisa chal raha hai?', 'Who should I chase?']) {
      expect((await api.chat(asked)).reply, startsWith('Customers owe you '), reason: asked);
    }
    for (final asked in ['Close the month', 'Who do I need to pay?', 'How much tax do I owe?', 'Cash forecast', 'Can I make payroll?']) {
      expect((await api.chat(asked)).reply, 'This is the sample shop, so here I can only tell you who owes it money. Try "Who owes me?". In your own books you can ask the rest. Nothing was recorded.', reason: asked);
    }
  });

  test('what customers owe on sample books includes a sale just posted', () async {
    final api = SampleBooksApi();
    expect((await api.chat('Who owes me?')).reply, 'Customers owe you \u20b93,77,600.00 in all: Gujarat Weaves \u20b93,77,600.00. Nothing was recorded.');
    await api.propose('create_invoice', {
      'partyName': 'Gujarat Weaves',
      'partyGstin': '24AAACG1234F1Z5',
      'lines': [
        {'qty': 1, 'rate': 1000, 'gstRate': 18},
      ],
    });
    await api.confirm(SampleBooksApi.token);
    expect((await api.chat('Who owes me?')).reply, 'Customers owe you \u20b93,78,780.00 in all: Gujarat Weaves \u20b93,78,780.00. Nothing was recorded.');

    final check = (await api.query('books_check') as Map)['data'] as Map;
    final owed = (check['findings'] as List).cast<Map>().firstWhere((finding) => finding['id'] == 'owed');
    expect(owed['title'], 'Customers owe you \u20b93,78,780.00');
    expect(owed['detail'], 'On 2 invoices. The largest is Gujarat Weaves.');

    final period = (await api.query('business_summary', {'period': '2026-10'}) as Map)['data'] as Map;
    final toYou = period['owedToYou'] as Map;
    expect(toYou['total'], 378780);
    expect(toYou['invoices'], 2);
    expect(toYou['customers'], [
      {'name': 'Gujarat Weaves', 'due': 378780, 'invoices': 2},
    ]);
  });

  test('a sale posted on sample books takes the next invoice number and moves the GST figures', () async {
    final api = SampleBooksApi();
    final args = {
      'partyName': 'Gujarat Weaves',
      'partyGstin': '24AAACG1234F1Z5',
      'lines': [
        {'description': 'Cloth', 'qty': 1, 'rate': 8000, 'gstRate': 18},
      ],
    };
    final preview = await api.propose('create_invoice', args);
    expect(preview.reply, contains('9,440.00'));
    final posted = await api.confirm(SampleBooksApi.token);
    expect(posted.reply, 'Posted INV-0003 to Gujarat Weaves for ₹9,440.00.');
    expect(api.invoices.map((i) => i['id']).toSet().length, api.invoices.length);
    final summary = await api.query('gst_period_summary', {'period': '2026-10'}) as Map;
    final data = summary['data'] as Map;
    expect(data['salesCount'], 2);
    expect(data['taxableSales'], 28000);
    expect((data['outputTax'] as Map)['total'], 5040);
    expect((data['outputTax'] as Map)['igst'], 1440);
    final second = await api.propose('create_invoice', {...args, 'lines': [{'qty': 1, 'rate': 1000, 'gstRate': 5}]});
    expect(second.reply, contains('1,050.00'));
    final next = await api.confirm(SampleBooksApi.token);
    expect(next.reply, startsWith('Posted INV-0004 '));
  });
}
