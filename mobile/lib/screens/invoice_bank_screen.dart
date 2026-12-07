import 'package:flutter/material.dart';

import '../api/models.dart';
import '../api/myca_api.dart';
import '../app_state.dart';
import '../india/india_strings.dart';
import '../proposal_flow.dart';
import '../theme.dart';
import '../widgets/ifsc_field.dart';

/// Where the business's own bank details for invoices are saved once. Typing the IFSC names the bank,
/// and every invoice and quote PDF then carries the payment line without typing it again.
class InvoiceBankScreen extends StatefulWidget {
  const InvoiceBankScreen({super.key});

  @override
  State<InvoiceBankScreen> createState() => _InvoiceBankScreenState();
}

class _InvoiceBankScreenState extends State<InvoiceBankScreen> with ProposalFlow {
  final _name = TextEditingController();
  final _account = TextEditingController();
  final _ifsc = TextEditingController();
  final _upi = TextEditingController();
  String _error = '';
  bool _loading = true;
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
    try {
      final data = toolData(await api.query('invoice_template'));
      final bank = data['bank'];
      if (bank is Map && mounted) {
        _name.text = '${bank['name'] ?? ''}';
        _account.text = '${bank['account'] ?? ''}';
        _ifsc.text = '${bank['ifsc'] ?? ''}';
        _upi.text = '${bank['upi'] ?? ''}';
      }
    } on MycaApiException {
      // Nothing saved yet or the template cannot be read: start with empty fields.
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  void dispose() {
    _name.dispose();
    _account.dispose();
    _ifsc.dispose();
    _upi.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final account = _account.text.replaceAll(RegExp(r'\s'), '');
    final ifsc = _ifsc.text.replaceAll(' ', '').toUpperCase();
    final upi = _upi.text.trim().toLowerCase();
    if (account.isNotEmpty && !RegExp(r'^[0-9]{6,20}$').hasMatch(account)) return setState(() => _error = inText(context, 'Enter the account number: digits only.'));
    if (account.isNotEmpty && !RegExp(r'^[A-Z]{4}0[A-Z0-9]{6}$').hasMatch(ifsc)) return setState(() => _error = inText(context, 'Enter the IFSC (11 characters, like HDFC0001234).'));
    setState(() => _error = '');
    await propose(inText(context, 'Show these bank details on invoices'), 'set_invoice_template', {
      'bank': {'name': _name.text.trim(), 'account': account, 'ifsc': ifsc, 'upi': upi},
    });
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(inText(context, 'Bank details on invoices'))),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              children: [
                Text(inText(context, 'Saved once, then printed on every invoice and quote so customers know where to pay. Type the IFSC and the bank is filled in for you.'), style: text.bodyMedium),
                const SizedBox(height: 16),
                TextField(key: const ValueKey('invoiceBank.account'), controller: _account, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: inText(context, 'Account number'))),
                const SizedBox(height: 12),
                IfscField(
                  fieldKey: const ValueKey('invoiceBank.ifsc'),
                  controller: _ifsc,
                  onResolved: (found) {
                    final branch = found.branch.isEmpty ? '' : ', ${found.branch}';
                    _name.text = '${found.bank}$branch';
                  },
                ),
                const SizedBox(height: 12),
                TextField(key: const ValueKey('invoiceBank.name'), controller: _name, decoration: InputDecoration(labelText: inText(context, 'Bank and branch'))),
                const SizedBox(height: 12),
                TextField(key: const ValueKey('invoiceBank.upi'), controller: _upi, keyboardType: TextInputType.emailAddress, decoration: InputDecoration(labelText: inText(context, 'UPI ID (optional)'), hintText: 'name@bank')),
                if (_error.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(_error, style: TextStyle(color: Palette.danger)),
                ],
                const SizedBox(height: 16),
                for (final entry in entries) entry.toBubble(),
                const SizedBox(height: 12),
                if (pending == null)
                  FilledButton(onPressed: busy ? null : _submit, child: Text(inText(context, 'Save')))
                else
                  Row(
                    children: [
                      FilledButton(onPressed: busy ? null : postPending, child: Text(inText(context, 'Confirm'))),
                      const SizedBox(width: 8),
                      TextButton(onPressed: busy ? null : discardPending, child: Text(inText(context, 'Not now'))),
                    ],
                  ),
              ],
            ),
    );
  }
}
