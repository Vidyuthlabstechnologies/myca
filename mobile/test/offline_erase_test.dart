import 'package:flutter_test/flutter_test.dart';
import 'package:myca/offline/offline_billing.dart';
import 'package:myca/offline/offline_files.dart';
import 'package:myca/offline/offline_models.dart';
import 'package:myca/screens/offline_bills_screen.dart';

import 'offline_support.dart';

Map<String, Object?> sale() => {
  'partyName': 'Walk-in customer',
  'lines': [
    {'description': 'Parle-G 250g', 'qty': 2, 'rate': 25, 'gstRate': 18},
  ],
};

void main() {
  test('deleting the account wipes the offline folder and the backed-up rescue copy', () async {
    final files = MemoryOfflineFiles();
    final rescue = MemoryOfflineFiles();
    final offline = OfflineBilling(files, rescue: rescue, now: () => DateTime(2026, 12, 1, 10));
    final server = OfflineServer();
    await offline.open('biz-1');
    await offline.prepare(server);
    await offline.saveSale(sale());
    await offline.cacheSnapshot({'company': {'name': 'Sharma Kirana'}});
    expect(files.files, isNotEmpty);
    expect(rescue.files, isNotEmpty);

    await offline.eraseAll();
    expect(files.files, isEmpty);
    expect(rescue.files, isEmpty);
    expect(offline.bills, isEmpty);
    expect(offline.business, '');
    expect(offline.deviceId, '');
  });

  test('deleting a business removes only its files', () async {
    final files = MemoryOfflineFiles();
    final rescue = MemoryOfflineFiles();
    final offline = OfflineBilling(files, rescue: rescue, now: () => DateTime(2026, 12, 1, 10));
    final server = OfflineServer();
    await offline.open('biz-1');
    await offline.prepare(server);
    await offline.saveSale(sale());
    await offline.open('biz-2');
    await offline.eraseBusiness('biz-1');
    expect(files.files.keys.where((k) => k.contains('biz-1')), isEmpty);
    expect(rescue.files.keys.where((k) => k.contains('biz-1')), isEmpty);
    expect(files.files.keys.any((k) => k.contains('biz-2')) || files.files.containsKey('device.json'), isTrue);
  });

  test('signing out drops the customer cache but keeps an unsent bill and its number', () async {
    final files = MemoryOfflineFiles();
    final offline = OfflineBilling(files, now: () => DateTime(2026, 12, 1, 10));
    final server = OfflineServer();
    await offline.open('biz-1');
    await offline.prepare(server);
    final unsent = await offline.saveSale(sale());
    await offline.cacheSnapshot({'company': {'name': 'Sharma Kirana'}});
    await offline.forgetCaches();
    expect(files.files.keys.where((k) => k.startsWith('snapshot-')), isEmpty);
    expect(offline.kit, isNull);
    expect(offline.bills.map((b) => b.id), [unsent.id]);

    await offline.prepare(server);
    final next = await offline.saveSale(sale());
    expect(next.id, isNot(unsent.id), reason: 'the number is never reused');
  });

  test('a bill cancelled while its sync is in flight is not marked as done, so the cancellation still goes out', () async {
    final offline = OfflineBilling(MemoryOfflineFiles(), now: () => DateTime(2026, 12, 1, 10));
    final server = OfflineServer();
    await offline.open('biz-1');
    await offline.prepare(server);
    final bill = await offline.saveSale(sale());
    server.duringConfirm = () async {
      await offline.voidBill(bill.ref, 'Customer left');
    };
    await offline.sync(server);
    final after = offline.bills.single;
    expect(after.status, EntryStatus.waiting);
    expect(after.voided, isNotNull);
    await offline.sync(server);
    expect(server.batches.last['sales'].toString(), contains('voided'));
  });

  test('the server\'s English hints are shown in the app\'s language when it knows them', () {
    expect(offlineHintWords(''), '');
    expect(offlineHintWords('The books are locked through 2026-11-30. Ask the owner to unlock that period on MyCA, then sync again.'), contains('2026-11-30'));
  });
}
