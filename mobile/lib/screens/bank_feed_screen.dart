import 'dart:convert';

import 'package:flutter/material.dart';

import '../api/myca_api.dart';
import '../app_state.dart';
import '../format.dart';
import '../india/india_strings.dart';
import '../proposal_flow.dart';
import '../theme.dart';

/// Bank balance and transactions straight from the bank through the RBI Account Aggregator.
/// The owner approves on the aggregator's own page with an OTP from the bank; MyCA never sees bank logins.
class BankFeedScreen extends StatefulWidget {
  const BankFeedScreen({super.key, this.account = '1002'});

  /// The own account the transactions are brought into.
  final String account;

  @override
  State<BankFeedScreen> createState() => _BankFeedScreenState();
}

class _BankFeedScreenState extends State<BankFeedScreen> with ProposalFlow {
  final _mobile = TextEditingController();
  bool _loading = true;
  bool _working = false;
  bool _available = false;
  String _hint = '';
  String _consentId = '';
  String _error = '';
  List<Map<String, dynamic>> _accounts = const [];
  Map<String, dynamic>? _statement;
  bool _loaded = false;

  @override
  MycaApi get api => AppScope.of(context).api;

  @override
  Future<void> onPosted() async {
    await AppScope.of(context).refresh();
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_loaded) return;
    _loaded = true;
    _load();
  }

  Future<void> _load() async {
    final cloud = AppScope.of(context).cloud;
    try {
      final status = cloud == null ? <String, dynamic>{'available': false} : await cloud.bankFeedStatus();
      _available = status['available'] == true;
      _hint = '${status['hint'] ?? ''}';
    } on MycaApiException catch (err) {
      _hint = err.message;
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  void dispose() {
    _mobile.dispose();
    super.dispose();
  }

  Future<void> _guard(Future<void> Function() work) async {
    setState(() {
      _working = true;
      _error = '';
    });
    try {
      await work();
    } on MycaApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
    }
    if (mounted) setState(() => _working = false);
  }

  Future<void> _start() => _guard(() async {
        final state = AppScope.of(context);
        final failed = inText(context, 'Could not open the approval page. Try again.');
        final out = await state.cloud!.bankFeedStep('start', mobile: _mobile.text.trim());
        _consentId = '${out['id']}';
        final opened = await state.openLink(Uri.parse('${out['url']}'));
        if (!opened && mounted) _error = failed;
      });

  Future<void> _fetch() => _guard(() async {
        final out = await AppScope.of(context).cloud!.bankFeedStep('fetch', id: _consentId);
        _accounts = [for (final row in (out['accounts'] as List? ?? const [])) (row as Map).cast<String, dynamic>()];
        _statement = (out['statement'] as Map?)?.cast<String, dynamic>();
      });

  Future<void> _bringIn() async {
    final statement = _statement;
    if (statement == null) return;
    final String sha;
    try {
      sha = await api.upload('bank-feed.json', jsonEncode(statement));
    } on MycaApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
      return;
    }
    if (!mounted) return;
    await propose(inText(context, 'Bank transactions from my bank'), 'import_bank', {
      'documentSha256': sha,
      'type': 'aa',
      'post': 'hold',
      'account': widget.account,
    });
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(inText(context, 'Fetch from my bank'))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              children: [
                Text(inText(context, 'Your bank sends the balance and the last six months of transactions after you approve on the bank\'s own page with an OTP. MyCA never sees your bank login.'), style: text.bodyMedium),
                const SizedBox(height: 12),
                if (!_available)
                  Text(_hint.isEmpty ? inText(context, 'Bank balance feeds are not switched on for this service yet.') : _hint, key: const ValueKey('bankFeed.off'), style: text.bodyMedium?.copyWith(color: Palette.danger))
                else if (_accounts.isEmpty) ...[
                  TextField(key: const ValueKey('bankFeed.mobile'), controller: _mobile, keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: inText(context, 'Mobile number your bank has on record'))),
                  const SizedBox(height: 12),
                  FilledButton(onPressed: _working ? null : _start, child: Text(inText(context, 'Open the bank approval page'))),
                  if (_consentId.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    OutlinedButton(onPressed: _working ? null : _fetch, child: Text(inText(context, 'I have approved, fetch my balance'))),
                  ],
                ] else ...[
                  for (final account in _accounts)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.account_balance_outlined),
                      title: Text('${account['maskedNumber']}  ${account['type'] ?? ''}'.trim()),
                      subtitle: Text(account['balance'] == null ? inText(context, 'No balance sent') : '${inText(context, 'Bank says')} ${rupees(account['balance'] as num)}${'${account['balanceAsOf']}'.length >= 10 ? ', ${'${account['balanceAsOf']}'.substring(0, 10)}' : ''}'),
                    ),
                  const SizedBox(height: 8),
                  for (final entry in entries) entry.toBubble(),
                  if (pending == null)
                    FilledButton(onPressed: busy ? null : _bringIn, child: Text(inText(context, 'Bring in the transactions')))
                  else
                    Row(
                      children: [
                        FilledButton(onPressed: busy ? null : postPending, child: Text(inText(context, 'Confirm'))),
                        const SizedBox(width: 8),
                        TextButton(onPressed: busy ? null : discardPending, child: Text(inText(context, 'Not now'))),
                      ],
                    ),
                ],
                if (_error.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(_error, style: TextStyle(color: Palette.danger)),
                ],
              ],
            ),
    );
  }
}
