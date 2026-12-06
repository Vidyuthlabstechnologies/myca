import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/app_state.dart';
import 'package:myca/format.dart';
import 'package:myca/main.dart';
import 'package:myca/migration.dart';
import 'package:myca/offline/offline_billing.dart';
import 'package:myca/offline/offline_files.dart';
import 'package:myca/screens/counter_draft.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fake_api.dart';

const _bill = CounterDraft(
  lines: [DraftLine(sku: 'PARLE-G', name: 'Parle-G 250g', price: 25, listPrice: 25, gstRate: 18, qty: 2, hsn: '1905', unit: 'PCS')],
  customer: 'Gupta Traders',
);

void main() {
  tearDown(() => moneyCountry = 'IN');

  group('due wording', () {
    test('one day late is said in the singular', () {
      expect(dueLabel(-1), 'Overdue by 1 day');
      expect(dueLabel(-2), '2 days overdue');
    });
  });

  group('dates inside lines the books send', () {
    test('India reads days and months in words', () {
      expect(humanDates('last balance 2026-09-28, 5 days ago'), 'last balance 28 Sep 2026, 5 days ago');
      expect(humanDates('GSTR-1 for 2026-08 is overdue'), 'GSTR-1 for August 2026 is overdue');
      expect(humanDates('It was due on 2026-09-11.'), 'It was due on 11 Sep 2026.');
      expect(humanDates('average of 2026-07 to 2026-09, spread over the days'), 'average of July 2026 to September 2026, spread over the days');
    });

    test('English month names follow the chosen language', () {
      formatLanguage = 'hi';
      addTearDown(() => formatLanguage = 'en');
      expect(humanDates('October 2026 का GSTR-1'), 'अक्टूबर 2026 का GSTR-1');
      formatLanguage = 'en';
      expect(humanDates('October 2026 का GSTR-1'), 'October 2026 का GSTR-1');
    });

    test('numbers, years and file names that only look like dates are left alone', () {
      for (final line in const [
        'INV-KA2627-0001',
        'INV-2026-0912',
        'FY 2026-27',
        'myca-2026-10-05.json',
        '2026-10-05T10:00:00Z',
        '2026/10-05',
        'Invoice 2026-13-01',
      ]) {
        expect(humanDates(line), line, reason: line);
      }
    });

    test('other countries keep what the books sent', () {
      moneyCountry = 'US';
      expect(humanDates('due on 2026-09-11'), 'due on 2026-09-11');
    });
  });

  group('bills parked at the counter', () {
    test('ringing up in a second business keeps the first one\'s parked bills', () async {
      SharedPreferences.setMockInitialValues({});
      const store = PreferencesDraftStore();
      await store.save('Sharma Kirana|', const DraftShelf(current: _bill, parked: [_bill]));

      expect((await store.load('Sharma Medicals|')).isEmpty, isTrue);
      await store.save('Sharma Medicals|', const DraftShelf(current: _bill));
      await store.save('Sharma Medicals|', const DraftShelf());

      final kept = await store.load('Sharma Kirana|');
      expect(kept.current?.customer, 'Gupta Traders');
      expect(kept.parked, hasLength(1));
    });

    test('bills parked by the previous version are still there after updating', () async {
      SharedPreferences.setMockInitialValues({
        'counter.drafts.v1':
            '{"business":"Sharma Kirana|","current":null,"parked":[{"lines":[{"sku":"PARLE-G","name":"Parle-G 250g","price":25,"listPrice":25,"gstRate":18,"qty":2,"hsn":"1905","unit":"PCS"}],"customer":"Gupta Traders","address":"","gstin":"","pay":"cash"}]}',
      });
      const store = PreferencesDraftStore();
      await store.save('Sharma Medicals|', const DraftShelf());
      expect((await store.load('Sharma Kirana|')).parked, hasLength(1));

      await store.save('Sharma Kirana|', const DraftShelf());
      expect((await store.load('Sharma Kirana|')).isEmpty, isTrue);
    });
  });

  group('offline books that cannot be read', () {
    test('the unreadable file is set aside before anything is written over it', () async {
      final files = MemoryOfflineFiles();
      files.files['books-biz-1.json'] = '{"bills":[{"id":"INV-KA2627-0001"';
      final books = OfflineBilling(files, now: () => DateTime(2026, 11, 21, 10, 30));
      await books.open('biz-1');

      final aside = files.files.entries.where((entry) => entry.key.startsWith('damaged-') && entry.key.endsWith('books-biz-1.json'));
      expect(aside.single.value, '{"bills":[{"id":"INV-KA2627-0001"');
    });

    test('a readable file and a missing file set nothing aside', () async {
      final files = MemoryOfflineFiles();
      files.files['books-biz-1.json'] = '{"bills":[]}';
      final books = OfflineBilling(files);
      await books.open('biz-1');
      await books.open('biz-2');
      expect(files.files.keys.where((name) => name.startsWith('damaged-')), isEmpty);
    });
  });

  test('India is not offered the import for American books', () {
    expect(migrationPathsFor('IN').map((path) => path.source), isNot(contains(BooksSource.usBooks)));
    expect(migrationPathsFor('US').map((path) => path.source), contains(BooksSource.usBooks));
  });

  testWidgets('on a Hindi phone the choices for bringing books across are in Hindi', (tester) async {
    tester.platformDispatcher.localesTestValue = const [Locale('hi', 'IN')];
    addTearDown(tester.platformDispatcher.clearLocalesTestValue);
    addTearDown(() => formatLanguage = 'en');
    final state = AppState(api: FakeMycaApi(signedIn: true), store: MemoryOnboardingStore(isWelcomed: true), pickTextFile: (_) async => null, now: () => DateTime(2026, 10, 5, 22, 30));
    await tester.pumpWidget(MycaApp(state: state));
    await tester.pumpAndSettle();
    expect(find.text('कोई दूसरा बिलिंग ऐप'), findsOneWidget);
    expect(find.text('Another billing app'), findsNothing);
    await tester.tap(find.text('Tally'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byType(FilledButton));
    await tester.pumpAndSettle();
    await tester.tap(find.byType(FilledButton));
    await tester.pumpAndSettle();
    expect(find.text('डे बुक एक्सपोर्ट से अपने वाउचर लाएँ। दर्ज करने से पहले हर पंक्ति जाँची जाती है।'), findsOneWidget);
    expect(find.text('Tally डे बुक (CSV)'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
