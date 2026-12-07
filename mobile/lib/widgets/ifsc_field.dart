import 'package:flutter/material.dart';

import '../api/myca_api.dart';
import '../app_state.dart';
import '../cloud/cloud_session.dart';
import '../india/india_strings.dart';
import '../theme.dart';

/// An IFSC field that names the bank, branch and address as soon as 11 valid characters are typed.
/// Nothing is guessed: if the directory cannot answer, the field stays a plain field and says so.
class IfscField extends StatefulWidget {
  const IfscField({super.key, required this.controller, this.label, this.fieldKey, this.onResolved, this.onChanged});

  final Key? fieldKey;

  final TextEditingController controller;
  final String? label;

  /// Called once with the directory answer for a valid IFSC.
  final ValueChanged<IfscDetails>? onResolved;
  final VoidCallback? onChanged;

  @override
  State<IfscField> createState() => _IfscFieldState();
}

class _IfscFieldState extends State<IfscField> {
  static final _pattern = RegExp(r'^[A-Z]{4}0[A-Z0-9]{6}$');
  IfscDetails? _found;
  String _note = '';
  String _asked = '';

  Future<void> _changed(String raw) async {
    widget.onChanged?.call();
    final code = raw.replaceAll(' ', '').toUpperCase();
    if (!_pattern.hasMatch(code)) {
      if (_found != null || _note.isNotEmpty || _asked.isNotEmpty) {
        setState(() {
          _found = null;
          _note = '';
          _asked = '';
        });
      }
      return;
    }
    if (code == _asked) return;
    final cloud = AppScope.maybeOf(context)?.cloud;
    if (cloud == null) return;
    _asked = code;
    try {
      final found = await cloud.ifscLookup(code);
      if (!mounted || _asked != code) return;
      setState(() {
        _found = found;
        _note = '';
      });
      widget.onResolved?.call(found);
    } on Object catch (error) {
      if (!mounted || _asked != code) return;
      setState(() {
        _found = null;
        _note = error is MycaApiException ? error.message : inText(context, 'The bank directory could not be reached. You can still type the details yourself.');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final found = _found;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: widget.fieldKey,
          controller: widget.controller,
          textCapitalization: TextCapitalization.characters,
          maxLength: 11,
          onChanged: _changed,
          decoration: InputDecoration(labelText: widget.label ?? 'IFSC', counterText: ''),
        ),
        if (found != null) ...[
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.account_balance_outlined, size: 18, color: Palette.ink),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(found.bank, style: text.titleSmall),
                    if (found.where.isNotEmpty) Text(found.where, style: text.bodySmall),
                    if (found.address.isNotEmpty) Text(found.address, style: text.bodySmall),
                    if (!found.complete) Text(inText(context, 'Only the bank is known offline; add the branch yourself if you need it.'), style: text.bodySmall),
                  ],
                ),
              ),
            ],
          ),
        ] else if (_note.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(_note, style: text.bodySmall?.copyWith(color: Palette.danger)),
        ],
      ],
    );
  }
}
