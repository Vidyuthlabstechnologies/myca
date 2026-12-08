import 'package:flutter_test/flutter_test.dart';
import 'package:myca/offline/offline_billing.dart';
import 'package:myca/offline/offline_files.dart';

import 'offline_support.dart';

Map<String, Object?> sale() => {
  'partyName': 'Walk-in customer',
  'lines': [
    {'description': 'Parle-G 250g', 'qty': 2, 'rate': 25, 'gstRate': 18},
  ],
};

void main() {
  test('unsent bills survive an uninstall and go out under the old phone, new bills use a new series', () async {
    final rescue = MemoryOfflineFiles();
    final first = OfflineBilling(MemoryOfflineFiles(), rescue: rescue, now: () => DateTime(2026, 11, 21, 10));
    final server = OfflineServer();
    await first.open('biz-1');
    await first.prepare(server);
    final bill = await first.saveSale(sale());
    final oldDevice = first.deviceId;
    expect(rescue.files.keys, ['rescue-books-biz-1.json']);

    // Uninstall: the offline folder is gone, the rescue copy comes back from Android's backup.
    final second = OfflineBilling(MemoryOfflineFiles(), rescue: rescue, now: () => DateTime(2026, 11, 22, 10));
    await second.open('biz-1');
    expect(second.deviceId, isNot(oldDevice));
    expect(second.bills.map((b) => b.id), [bill.id]);
    expect(second.waitingCount, 1);

    server.series = null;
    await second.prepare(server);
    final outcome = await second.sync(server);
    expect(outcome.synced, 1);
    expect(server.batches.last['deviceId'], oldDevice);
    expect(second.waitingCount, 0);
    expect(rescue.files, isEmpty, reason: 'nothing unsent is left to back up');
  });

  test('a phone that still has its own files never takes entries from the rescue copy', () async {
    final rescue = MemoryOfflineFiles();
    final files = MemoryOfflineFiles();
    final first = OfflineBilling(files, rescue: rescue, now: () => DateTime(2026, 11, 21, 10));
    final server = OfflineServer();
    await first.open('biz-1');
    await first.prepare(server);
    await first.saveSale(sale());
    final again = OfflineBilling(files, rescue: rescue, now: () => DateTime(2026, 11, 21, 11));
    await again.open('biz-1');
    expect(again.bills.length, 1);
    expect(again.deviceId, first.deviceId);
  });
}
