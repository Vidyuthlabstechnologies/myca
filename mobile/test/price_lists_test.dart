import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/api/models.dart';
import 'package:myca/app_state.dart';
import 'package:myca/screens/price_lists_screen.dart';

import 'fake_api.dart';

class PriceApi extends FakeMycaApi {
  @override
  Future<Object?> query(String name, [Map<String, Object?> args = const {}]) async {
    if (name == 'list_price_lists') {
      return {'ok': true, 'data': {'lists': [{'name': 'WHOLESALE', 'items': 1, 'prices': {'PEN': 7}, 'parties': ['Ravi Stores']}]}};
    }
    return super.query(name, args);
  }

  @override
  Future<ChatReply> propose(String name, Map<String, Object?> args) async {
    proposals.add(Proposal(name, args));
    return ChatReply.fromJson({'reply': 'Check $name', 'posted': false, 'awaitingConfirmation': true, 'preview': {'token': 'tok-$name', 'summary': name, 'effects': <String>[], 'figures': {}}});
  }
}

void main() {
  test('price lines accept SKU price and SKU price UNIT, and skip bad rows', () {
    expect(parsePriceLines('PEN 7\nINK 84 BOX; bad row\nX -1'), [
      {'sku': 'PEN', 'price': 7.0},
      {'sku': 'INK', 'price': 84.0, 'unit': 'BOX'},
    ]);
    expect(parseNames('Ravi Stores, , Sita\nMohan'), ['Ravi Stores', 'Sita', 'Mohan']);
  });

  testWidgets('a list is edited, dropped items and customers are sent, and a unit goes through a preview', (tester) async {
    final api = PriceApi();
    await tester.pumpWidget(AppScope(state: testState(api), child: const MaterialApp(home: PriceListsScreen())));
    await tester.pumpAndSettle();
    expect(find.text('WHOLESALE'), findsOneWidget);
    expect(find.text('1 items · 1 customers'), findsOneWidget);
    await tester.tap(find.byKey(const Key('pl-WHOLESALE')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('pl-parties')), 'Sita');
    await tester.enterText(find.byKey(const Key('pl-items')), 'INK 84 BOX');
    await tester.tap(find.byKey(const Key('pl-save')));
    await tester.pumpAndSettle();
    final sent = api.proposals.single;
    expect(sent.tool, 'set_price_list');
    expect(sent.args['partyNames'], ['Sita']);
    expect(sent.args['removeParties'], ['Ravi Stores']);
    expect(sent.args['prices'], [
      {'sku': 'INK', 'price': 84.0, 'unit': 'BOX'},
      {'sku': 'PEN', 'price': null},
    ]);
  });

  testWidgets('another unit for an item is proposed as set_item_units', (tester) async {
    final api = PriceApi();
    await tester.pumpWidget(AppScope(state: testState(api), child: const MaterialApp(home: PriceListsScreen())));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('au-open')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('au-sku')), 'PEN');
    await tester.enterText(find.byKey(const Key('au-per')), '12');
    await tester.tap(find.byKey(const Key('au-save')));
    await tester.pumpAndSettle();
    expect(api.proposals.single.tool, 'set_item_units');
    expect(api.proposals.single.args, {'sku': 'PEN', 'unit': 'BOX', 'perBase': 12.0});
  });
}
