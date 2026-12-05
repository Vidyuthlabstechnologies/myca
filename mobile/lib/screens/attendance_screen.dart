import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api/models.dart';
import '../api/myca_api.dart';
import '../app_state.dart';
import '../format.dart';
import '../india/india_strings.dart';
import '../proposal_flow.dart';
import '../theme.dart';
import '../widgets.dart';
import '../widgets/glass.dart';
import 'counter_items.dart' show qtyText;

/// Mark who was absent, on half-day, on leave or off in one month. Days nobody
/// marks count as worked; loss of pay is worked out on the server.
class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key, required this.period});

  final String period;

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

const _statuses = ['absent', 'half', 'leave', 'off', 'clear'];

class _AttendanceScreenState extends State<AttendanceScreen> with ProposalFlow {
  Future<List<Map<String, Object?>>?>? _rows;
  bool _changed = false;

  @override
  MycaApi get api => AppScope.of(context).api;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _rows ??= _load();
  }

  Future<List<Map<String, Object?>>?> _load() async {
    final data = toolData(await AppScope.of(context).api.query('attendance_sheet', {'period': widget.period}));
    final rows = data['rows'];
    if (rows is! List<Object?>) return null;
    return [for (final row in rows) if (row is Map<String, Object?>) row];
  }

  @override
  Future<void> onPosted() async {
    HapticFeedback.mediumImpact();
    setState(() {
      _changed = true;
      _rows = _load();
    });
  }

  Future<void> _mark(Map<String, Object?> row) async {
    final status = await showMycaSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Text(inFormat(context, '{name}: mark days as', {'name': '${row['name']}'}), style: Theme.of(context).textTheme.titleLarge),
            ),
            for (final code in _statuses)
              ListTile(
                key: Key('attendance-$code'),
                title: Text(switch (code) {
                  'absent' => inText(context, 'Absent (loss of pay)'),
                  'half' => inText(context, 'Half day (half loss of pay)'),
                  'leave' => inText(context, 'Paid leave'),
                  'off' => inText(context, 'Weekly off'),
                  _ => inText(context, 'Present (remove marks)'),
                }),
                onTap: () => Navigator.of(sheet).pop(code),
              ),
          ],
        ),
      ),
    );
    if (status == null || !mounted) return;
    final parts = widget.period.split('-');
    final year = int.parse(parts[0]);
    final month = int.parse(parts[1]);
    final range = await showDateRangePicker(
      context: context,
      firstDate: DateTime(year, month, 1),
      lastDate: DateTime(year, month + 1, 0),
      initialDateRange: DateTimeRange(start: DateTime(year, month, 1), end: DateTime(year, month, 1)),
      helpText: inText(context, 'Pick the first and last day'),
    );
    if (range == null || !mounted) return;
    await propose(inFormat(context, 'Attendance for {name}', {'name': '${row['name']}'}), 'mark_attendance', {
      'id': row['id'],
      'from': isoDate(range.start),
      'to': isoDate(range.end),
      'status': status,
    });
  }

  String _summary(Map<String, Object?> row) {
    num n(String key) => (row[key] as num?) ?? 0;
    final bits = <String>[
      if (n('absent') > 0) inFormat(context, 'absent {n}', {'n': qtyText(n('absent'))}),
      if (n('half') > 0) inFormat(context, 'half days {n}', {'n': qtyText(n('half'))}),
      if (n('leave') > 0) inFormat(context, 'leave {n}', {'n': qtyText(n('leave'))}),
      if (n('off') > 0) inFormat(context, 'weekly off {n}', {'n': qtyText(n('off'))}),
    ];
    final paid = inFormat(context, '{worked} of {days} days paid', {'worked': qtyText(n('paidDays')), 'days': qtyText(n('daysEmployed'))});
    return bits.isEmpty ? '${inText(context, 'No marks')} · $paid' : '${bits.join(', ')} · $paid';
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_changed);
      },
      child: Scaffold(
        appBar: AppBar(title: Text(inFormat(context, 'Attendance for {month}', {'month': monthLabel(widget.period)}))),
        body: FutureBuilder<List<Map<String, Object?>>?>(
          future: _rows,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
            final rows = snap.data;
            if (snap.hasError || rows == null) {
              return LoadFailed(onRetry: () => setState(() => _rows = _load()));
            }
            return Column(
              children: [
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                    children: [
                      Text(inText(context, 'Days you do not mark count as worked. Mark only the exceptions.'), style: Theme.of(context).textTheme.bodySmall),
                      const SizedBox(height: 12),
                      if (rows.isEmpty) Text(inFormat(context, 'No one was employed in {month}.', {'month': monthLabel(widget.period)})),
                      for (final row in rows)
                        RowCard(
                          key: Key('attendance-row-${row['id']}'),
                          leading: TintTile(tint: Tint.ask, letter: '${row['name']}'.isEmpty ? '?' : '${row['name']}'[0].toUpperCase()),
                          title: '${row['name']}',
                          subtitle: _summary(row),
                          onTap: busy ? null : () => _mark(row),
                        ),
                      for (final entry in entries) entry.toBubble(),
                    ],
                  ),
                ),
                if (pending != null) ProposalBar(busy: busy, onPost: postPending, onDiscard: discardPending),
              ],
            );
          },
        ),
      ),
    );
  }
}
