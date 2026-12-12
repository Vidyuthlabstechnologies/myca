import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api/myca_api.dart';
import '../app_state.dart';
import '../india/india_strings.dart';
import '../proposal_flow.dart';
import '../widgets.dart';

/// Price lists per customer group (for example Wholesale) and the other units an
/// item is sold in (1 BOX = 12 NOS). Every change goes through the usual preview
/// and confirm step; the server fills a bill line's rate from the list.
class PriceListsScreen extends StatefulWidget {
  const PriceListsScreen({super.key});

  @override
  State<PriceListsScreen> createState() => _PriceListsScreenState();
}

/// One line per item: `SKU price` or `SKU price UNIT` (price of one UNIT).
List<Map<String, Object?>> parsePriceLines(String text) {
  final rows = <Map<String, Object?>>[];
  for (final line in text.split(RegExp(r'[\r\n;]+'))) {
    final parts = line.trim().split(RegExp(r'\s+'));
    if (parts.length < 2 || parts[0].isEmpty) continue;
    final price = double.tryParse(parts[1].replaceAll(',', ''));
    if (price == null || price < 0) continue;
    rows.add({'sku': parts[0], 'price': price, if (parts.length > 2) 'unit': parts[2]});
  }
  return rows;
}

List<String> parseNames(String text) => [
      for (final name in text.split(RegExp(r'[,\n]')))
        if (name.trim().isNotEmpty) name.trim(),
    ];

class _PriceListsScreenState extends State<PriceListsScreen> with ProposalFlow {
  List<Map<String, dynamic>>? _lists;
  String _message = '';

  @override
  MycaApi get api => AppScope.of(context).api;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_lists == null && _message.isEmpty) _load();
  }

  Future<void> _load() async {
    try {
      final data = loadedData(await AppScope.of(context).api.query('list_price_lists', const {}));
      final rows = data['lists'];
      final list = rows is List ? [for (final row in rows) if (row is Map) Map<String, dynamic>.from(row)] : <Map<String, dynamic>>[];
      if (mounted) setState(() { _lists = list; _message = ''; });
    } on MycaApiException catch (err) {
      if (mounted) setState(() => _message = err.message.isEmpty ? inText(context, 'Could not load.') : err.message);
    }
  }

  @override
  Future<void> onPosted() async {
    HapticFeedback.mediumImpact();
    await _load();
  }

  Future<void> _editList([Map<String, dynamic>? list]) async {
    final name = TextEditingController(text: '${list?['name'] ?? ''}');
    final old = [for (final party in (list?['parties'] as List? ?? const [])) '$party'];
    final parties = TextEditingController(text: old.join(', '));
    final prices = (list?['prices'] as Map?) ?? const {};
    final items = TextEditingController(text: [for (final e in prices.entries) '${e.key} ${e.value}'].join('\n'));
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(list == null ? inText(context, 'New price list') : inText(context, 'Edit price list')),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(key: const Key('pl-name'), controller: name, enabled: list == null, decoration: InputDecoration(labelText: inText(context, 'List name (for example Wholesale)'))),
            TextField(key: const Key('pl-parties'), controller: parties, decoration: InputDecoration(labelText: inText(context, 'Customers billed from this list, separated by commas'))),
            TextField(key: const Key('pl-items'), controller: items, minLines: 3, maxLines: 8, decoration: InputDecoration(labelText: inText(context, 'One item per line: SKU price, or SKU price BOX'))),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: Text(inText(context, 'Cancel'))),
          FilledButton(key: const Key('pl-save'), onPressed: () => Navigator.of(dialog).pop(true), child: Text(inText(context, 'Review'))),
        ],
      ),
    );
    if (ok != true || !mounted || name.text.trim().isEmpty) return;
    final now = parseNames(parties.text);
    final lower = {for (final n in now) n.toLowerCase()};
    final written = {for (final row in parsePriceLines(items.text)) '${row['sku']}'.toUpperCase()};
    await propose(inFormat(context, 'Price list {name}', {'name': name.text.trim()}), 'set_price_list', {
      'name': name.text.trim(),
      'prices': [
        ...parsePriceLines(items.text),
        for (final sku in prices.keys) if (!written.contains('$sku')) {'sku': '$sku', 'price': null},
      ],
      'partyNames': now,
      'removeParties': [for (final party in old) if (!lower.contains(party.toLowerCase())) party],
    });
  }

  Future<void> _editUnit() async {
    final sku = TextEditingController();
    final unit = TextEditingController(text: 'BOX');
    final per = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(inText(context, 'Another unit for an item')),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(key: const Key('au-sku'), controller: sku, decoration: InputDecoration(labelText: inText(context, 'Item SKU'))),
            TextField(key: const Key('au-unit'), controller: unit, decoration: InputDecoration(labelText: inText(context, 'Other unit (for example BOX)'))),
            TextField(key: const Key('au-per'), controller: per, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: inText(context, 'How many of the item\'s own unit in one'))),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: Text(inText(context, 'Cancel'))),
          FilledButton(key: const Key('au-save'), onPressed: () => Navigator.of(dialog).pop(true), child: Text(inText(context, 'Review'))),
        ],
      ),
    );
    final factor = double.tryParse(per.text.trim());
    if (ok != true || !mounted || sku.text.trim().isEmpty || factor == null) return;
    await propose(inFormat(context, 'Units for {sku}', {'sku': sku.text.trim()}), 'set_item_units', {'sku': sku.text.trim(), 'unit': unit.text.trim(), 'perBase': factor});
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final lists = _lists;
    return Scaffold(
      appBar: AppBar(title: Text(inText(context, 'Price lists and units'))),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('pl-new'),
        onPressed: _editList,
        icon: const Icon(Icons.add),
        label: Text(inText(context, 'New price list')),
      ),
      body: lists == null
          ? _message.isEmpty
              ? const Center(child: CircularProgressIndicator())
              : LoadFailed(onRetry: () { setState(() => _message = ''); _load(); })
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
              children: [
                Text(inText(context, 'A bill line with no rate takes the customer\'s list price. A rate you type always wins.'), style: text.bodySmall),
                const SizedBox(height: 8),
                if (lists.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 24), child: Text(inText(context, 'No price lists yet.'))),
                for (final list in lists)
                  Card(
                    child: ListTile(
                      key: Key('pl-${list['name']}'),
                      title: Text('${list['name']}'),
                      subtitle: Text(inFormat(context, '{items} items · {customers} customers', {'items': '${list['items']}', 'customers': '${(list['parties'] as List?)?.length ?? 0}'})),
                      onTap: () => _editList(list),
                      trailing: IconButton(
                        tooltip: inText(context, 'Delete'),
                        icon: const Icon(Icons.delete_outline),
                        onPressed: () => propose(inFormat(context, 'Delete price list {name}', {'name': '${list['name']}'}), 'delete_price_list', {'name': list['name']}),
                      ),
                    ),
                  ),
                const Divider(height: 32),
                ListTile(
                  key: const Key('au-open'),
                  leading: const Icon(Icons.inventory_2_outlined),
                  title: Text(inText(context, 'Another unit for an item')),
                  subtitle: Text(inText(context, 'For example 1 BOX = 12 NOS')),
                  onTap: _editUnit,
                ),
              ],
            ),
    );
  }
}
