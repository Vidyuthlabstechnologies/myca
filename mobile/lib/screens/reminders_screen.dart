import 'package:flutter/material.dart';

import '../api/models.dart';
import 'bill_capture_screen.dart';
import '../api/myca_api.dart';
import '../app_state.dart';
import '../format.dart';
import '../marks.dart';
import '../proposal_flow.dart';
import '../theme.dart';
import '../tour/tour_space.dart';
import '../uae/uae_strings.dart';
import '../widgets.dart';
import '../widgets/utf16_limit.dart';
import '../widgets/glass.dart';

class ReminderDraft {
  const ReminderDraft({required this.text, required this.due});

  final String text;
  final String due;
}

String reminderWhen(Reminder reminder, [UaeStrings s = const UaeStrings(false)]) => switch (reminder.state) {
  'overdue' =>
    reminder.inDays == -1 ? s.yesterday : s.daysAgo(-reminder.inDays),
  'today' => s.today,
  _ => reminder.inDays == 1 ? s.tomorrow : s.longDate(reminder.due),
};

Future<ReminderDraft?> showReminderSheet(
  BuildContext context, {
  String text = '',
}) {
  return showMycaSheet<ReminderDraft>(
    context: context,
    isScrollControlled: true,
    builder: (sheet) => _ReminderSheet(text: text),
  );
}

class _ReminderSheet extends StatefulWidget {
  const _ReminderSheet({required this.text});

  final String text;

  @override
  State<_ReminderSheet> createState() => _ReminderSheetState();
}

class _ReminderSheetState extends State<_ReminderSheet> {
  late final _text = TextEditingController(text: widget.text);
  DateTime? _due;
  String _error = '';

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  DateTime get _today {
    final now = AppScope.of(context).now();
    return DateTime(now.year, now.month, now.day);
  }

  Future<void> _pick() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _due ?? _today.add(const Duration(days: 1)),
      firstDate: _today,
      lastDate: _today.add(const Duration(days: 730)),
    );
    if (picked != null) setState(() => _due = picked);
  }

  void _done() {
    final text = _text.text.trim();
    if (text.isEmpty) {
      return setState(() => _error = UaeStrings.of(context).sayWhatToRemind);
    }
    final due = _due;
    if (due == null) return setState(() => _error = UaeStrings.of(context).chooseADay);
    Navigator.of(context).pop(ReminderDraft(text: text, due: isoDate(due)));
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final today = _today;
    final s = UaeStrings.of(context);
    final choices = {
      s.today: today,
      s.tomorrow: today.add(const Duration(days: 1)),
      s.inAWeek: today.add(const Duration(days: 7)),
    };
    final picked = _due;
    final custom = picked != null && !choices.values.contains(picked);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        22,
        4,
        22,
        22 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: SingleChildScrollView(child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(s.remindMe, style: text.headlineSmall),
          const SizedBox(height: 14),
          TextField(
            controller: _text,
            autofocus: widget.text.isEmpty,
            textCapitalization: TextCapitalization.sentences,
            inputFormatters: const [Utf16LengthLimit(200)],
            decoration: InputDecoration(
              labelText: s.whatAbout,
              counterText: '',
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final entry in choices.entries)
                ChoiceChip(
                  label: Text(entry.key),
                  selected: picked == entry.value,
                  selectedColor: Palette.sunken,
                  showCheckmark: false,
                  onSelected: (_) => setState(() => _due = entry.value),
                ),
              ChoiceChip(
                label: Text(custom ? s.longDate(isoDate(picked)) : s.pickADay),
                selected: custom,
                selectedColor: Palette.sunken,
                showCheckmark: false,
                onSelected: (_) => _pick(),
              ),
            ],
          ),
          if (_error.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              _error,
              style: TextStyle(
                color: Palette.danger,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton(onPressed: _done, child: Text(s.preview)),
          ),
        ],
      )),
    );
  }
}

Future<bool> confirmReminderDone(
  BuildContext context,
  Reminder reminder,
) async {
  final api = AppScope.of(context).api;
  final navigator = Navigator.of(context);
  final messenger = ScaffoldMessenger.maybeOf(context);
  final yes = await showMycaSheet<bool>(
    context: context,
    builder: (sheet) {
      final text = Theme.of(sheet).textTheme;
      final s = UaeStrings.of(sheet);
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 4, 22, 22),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                reminderWhen(reminder, s).toUpperCase(),
                style: text.labelSmall,
              ),
              const SizedBox(height: 4),
              Text(reminder.text, style: text.headlineSmall),
              if (reminder.aboutLabel.isNotEmpty)
                Text(reminder.aboutLabel, style: text.bodyMedium),
              const SizedBox(height: 18),
              if (reminder.hasDocument) ...[
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: () {
                      Navigator.of(sheet).pop(false);
                      navigator.push(
                        MaterialPageRoute<void>(
                          builder: (_) => BillCaptureScreen(
                            documentSha256: reminder.documentSha256,
                            fileName: reminder.documentName,
                          ),
                        ),
                      );
                    },
                    icon: const Icon(Icons.receipt_long_outlined),
                    label: Text(s.openTheBill),
                  ),
                ),
                const SizedBox(height: 8),
              ],
              SizedBox(
                width: double.infinity,
                child: reminder.hasDocument
                    ? OutlinedButton(
                        onPressed: () => Navigator.of(sheet).pop(true),
                        child: Text(s.markDone),
                      )
                    : FilledButton(
                        onPressed: () => Navigator.of(sheet).pop(true),
                        child: Text(s.markDone),
                      ),
              ),
            ],
          ),
        ),
      );
    },
  );
  if (yes != true) return false;
  void say(String words) {
    if (words.isNotEmpty) messenger?.showSnackBar(SnackBar(content: Text(words)));
  }

  try {
    final held = await api.propose('complete_reminder', {'id': reminder.id});
    final preview = held.preview;
    if (preview == null) {
      say(held.reply);
      return false;
    }
    final done = await api.confirm(preview.token);
    if (!done.posted) say(done.reply);
    return done.posted;
  } on MycaApiException catch (err) {
    say(err.message);
    return false;
  }
}

class RemindersScreen extends StatefulWidget {
  const RemindersScreen({super.key});

  @override
  State<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends State<RemindersScreen> with ProposalFlow {
  Future<List<Reminder>>? _reminders;

  @override
  MycaApi get api => AppScope.of(context).api;

  @override
  Future<void> onPosted() async {
    _reload();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reminders ??= _load();
  }

  Future<List<Reminder>> _load() async =>
      remindersFrom(await api.query('list_reminders'));

  void _reload() {
    final next = _load();
    setState(() {
      _reminders = next;
    });
  }

  Future<void> _add() async {
    final draft = await showReminderSheet(context);
    if (draft == null || !mounted) return;
    await propose(UaeStrings.of(context).remindSaid(draft.text), 'add_reminder', {
      'text': draft.text,
      'due': draft.due,
    });
  }

  Future<void> _done(Reminder reminder) async {
    if (await confirmReminderDone(context, reminder) && mounted) _reload();
  }

  @override
  Widget build(BuildContext context) {
    final s = UaeStrings.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(s.reminders)),
      body: Column(
        children: [
          Expanded(
            child: FutureBuilder<List<Reminder>>(
              future: _reminders,
              builder: (context, state) {
                final reminders = state.data ?? const <Reminder>[];
                return ListView(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                  children: [
                    if (state.connectionState == ConnectionState.done && state.hasError)
                      LoadFailed(onRetry: _reload)
                    else if (state.connectionState == ConnectionState.done &&
                        reminders.isEmpty &&
                        entries.isEmpty)
                      EmptyNote(text: s.noReminders),
                    if (reminders.isNotEmpty)
                      Panel(
                        children: [
                          for (final reminder in reminders)
                            RowCard(
                              leading: TintTile(
                                tint: reminder.state == 'overdue'
                                    ? Tint.urgent
                                    : (reminder.state == 'today'
                                          ? Tint.taxes
                                          : Tint.ask),
                                mark: reminder.state == 'later'
                                    ? Mark.comingUp
                                    : Mark.dueSoon,
                              ),
                              title: reminder.text,
                              subtitle: [
                                reminderWhen(reminder, s),
                                if (reminder.aboutLabel.isNotEmpty)
                                  reminder.aboutLabel,
                              ].join(' · '),
                              onTap: busy ? null : () => _done(reminder),
                            ),
                        ],
                      ),
                    const SizedBox(height: 12),
                    for (final entry in entries) entry.toBubble(),
                    const TourSpace(),
                  ],
                );
              },
            ),
          ),
          if (pending != null)
            ProposalBar(
              busy: busy,
              onPost: postPending,
              onDiscard: discardPending,
            )
          else
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: ActionChip(
                    avatar: const Icon(Icons.add, size: 18),
                    label: Text(s.reminder),
                    onPressed: busy ? null : _add,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
