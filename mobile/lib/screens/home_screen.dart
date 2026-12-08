import 'dart:async';

import 'package:flutter/material.dart';

import '../offline/offline_billing.dart' show isUnreachable;
import '../api/models.dart';
import '../notifications.dart';
import '../api/myca_api.dart';
import '../app_state.dart';
import 'offline_banner.dart';
import '../india/india_language_picker.dart';
import '../india/close_detail.dart';
import '../india/india_strings.dart';
import '../attention.dart';
import '../brand.dart';
import '../format.dart';
import '../marks.dart';
import '../registers.dart';
import '../mascot/explainer_launch.dart';
import '../tour/tour.dart';
import '../theme.dart';
import '../uae/uae_strings.dart';
import '../widgets.dart';
import '../widgets/glass.dart';
import '../widgets/motion.dart';
import 'ask_screen.dart';
import 'bank_screen.dart';
import 'books_check_screen.dart';
import 'loyalty_screen.dart';
import 'marketplace_screen.dart';
import 'online_store_screen.dart';
import 'recurring_screen.dart';
import 'reports_screen.dart';
import 'statements_screen.dart';
import 'employees_screen.dart';
import 'ca_screen.dart';
import 'cash_screen.dart';
import 'reminders_screen.dart';
import 'expenses_screen.dart';
import 'business_sheet.dart';
import 'new_entry_sheet.dart';
import 'party_picker.dart';
import 'pay_bills_screen.dart';
import 'register_screen.dart';
import 'sales_tax_screen.dart';
import 'us_taxes_screen.dart';
import 'taxes_screen.dart';
import '../uk/uk_hub_screen.dart';
import 'uae/uae_taxes_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.snapshot});

  final Snapshot snapshot;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  Future<Today>? _today;
  Future<SalesTaxOverview?>? _salesTax;
  Future<Map<String, dynamic>>? _week;
  Future<Map<String, dynamic>>? _close;
  Future<SupplierDues>? _dues;
  final _missed = <String>{};

  bool get _us => widget.snapshot.company.country == 'US';

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _today ??= _loadToday();
    _week ??= _loadWeek();
    _close ??= _loadClose();
    _dues ??= _loadDues();
    if (_us) _salesTax ??= loadSalesTax(AppScope.of(context).api);
  }

  Future<T> _section<T>(String name, Future<T> Function() load, T without) async {
    try {
      final loaded = await load();
      _missedSection(name, false);
      return loaded;
    } on MycaApiException catch (err) {
      _missedSection(name, isUnreachable(err));
      return without;
    }
  }

  void _missedSection(String name, bool missed) {
    if (!mounted || _missed.contains(name) == missed) return;
    setState(() => missed ? _missed.add(name) : _missed.remove(name));
  }

  Future<SupplierDues> _loadDues() async {
    if (_us) return SupplierDues.fromTool(null);
    if (AppScope.of(context).edition == 'GB' || widget.snapshot.company.country == 'AE') return SupplierDues.fromTool(null);
    final state = AppScope.of(context);
    return _section('dues', () async => SupplierDues.fromTool(await state.api.query('supplier_dues')), SupplierDues.fromTool(null));
  }

  Future<Map<String, dynamic>> _loadClose() {
    final state = AppScope.of(context);
    return _section('close', () async => toolData(await state.api.query('daily_close')), const <String, dynamic>{});
  }

  Future<Map<String, dynamic>> _loadWeek() {
    final state = AppScope.of(context);
    return _section('week', () async {
      final data = toolData(await state.api.query('week_ahead'));
      final items = [for (final row in (data['items'] as List? ?? const [])) DueItem.fromJson(row)].whereType<DueItem>().toList();
      unawaited(state.notifications.plan(items));
      return data;
    }, const <String, dynamic>{});
  }

  void _loadMissed() {
    setState(() {
      _today = _loadToday();
      _week = _loadWeek();
      _close = _loadClose();
      _dues = _loadDues();
    });
  }

  @override
  void didUpdateWidget(HomeScreen old) {
    super.didUpdateWidget(old);
    if (old.snapshot != widget.snapshot) {
      _today = _loadToday();
      _week = _loadWeek();
      _close = _loadClose();
      _dues = _loadDues();
      if (_us) _salesTax = loadSalesTax(AppScope.of(context).api);
    }
  }

  Future<Today> _loadToday() => loadToday(AppScope.of(context).api);

  void _openCheckOnce() {
    final state = AppScope.of(context);
    if (!state.showBooksCheck) return;
    state.showBooksCheck = false;
    final books = widget.snapshot;
    if (books.invoices.isEmpty &&
        books.purchases.isEmpty &&
        books.expenses.isEmpty) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _open(const BooksCheckScreen());
    });
  }

  void _open(Widget screen) => Navigator.of(
    context,
  ).push(MaterialPageRoute<void>(builder: (_) => screen));

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final snapshot = widget.snapshot;
    _openCheckOnce();
    final text = Theme.of(context).textTheme;
    final company = snapshot.company;
    final empty = snapshot.invoices.isEmpty && snapshot.purchases.isEmpty;
    final uk = state.edition == 'GB';
    final s = UaeStrings.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Wordmark(size: 18),
        actions: [
          if (state.edition == 'IN') const IndiaLanguageButton(),
          if (state.edition == 'IN' && TourScope.maybeOf(context) != null)
            IconButton(
              key: const Key('home.tour'),
              tooltip: inText(context, 'App tour'),
              icon: const Icon(Icons.help_outline),
              onPressed: () => TourScope.maybeOf(context)?.start(),
            ),
          Padding(
            padding: const EdgeInsets.only(right: 9),
            child: Tooltip(
              message: s.yourBusiness,
              child: InkWell(
                customBorder: const CircleBorder(),
                onTap: () => showBusinessSheet(context, snapshot),
                child: SizedBox(
                  width: 48,
                  height: 48,
                  child: Center(
                    child: TintTile(
                      tint: Tint.ask,
                      letter: company.name.trim().isEmpty
                          ? '?'
                          : company.name.trim()[0].toUpperCase(),
                      size: 34,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
      floatingActionButton: PressScale(child: FloatingActionButton.extended(
        tooltip: s.newEntry,
        onPressed: () => showNewEntrySheet(context),
        icon: const Icon(Icons.add, size: 20),
        label: Text(s.newEntry),
        elevation: 0,
        focusElevation: 0,
        hoverElevation: 0,
        highlightElevation: 0,
        shape: const StadiumBorder(side: BorderSide(color: Color(0x33FFFFFF))),
      )),
      body: FabFade(child: RefreshIndicator(
        onRefresh: state.refresh,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 110),
          children: [
            if (state.offline != null) OfflineBanner(offline: state.offline!),
            Padding(
              padding: const EdgeInsets.fromLTRB(2, 0, 2, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(s.greeting(state.now()), style: text.bodyMedium),
                  const SizedBox(height: 2),
                  Text(
                    company.name,
                    style: text.headlineMedium,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  if (widget.snapshot.sharedAsOf.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      s.sharedByOwner(sharedOn(widget.snapshot.sharedAsOf)),
                      style: text.bodyMedium?.copyWith(color: Palette.warn),
                    ),
                  ],
                ],
              ),
            ),
            if (state.recoveryNote.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: _RecoveryNote(words: state.recoveryNote, onDismiss: state.dismissRecoveryNote),
              ),
            _AskBar(onSubmit: (text) => _open(AskScreen(first: text))),
            const SizedBox(height: 18),
            if (uk)
              UkHomePanel(onTap: () => _open(const UkHubScreen()))
            else if (company.country == 'AE')
              UaeTaxesPanel(onTap: () => _open(const UaeTaxesScreen()))
            else if (company.country == 'IN')
              FutureBuilder<Today>(
                future: _today,
                builder: (context, today) => _TodayPanel(
                  today: today.data,
                  failed: today.hasError,
                  onTap: () => _open(const TaxesScreen()),
                ),
              )
            else
              FutureBuilder<SalesTaxOverview?>(
                future: _salesTax,
                builder: (context, snap) => _SalesTaxPanel(
                  overview: snap.data,
                  loading: snap.connectionState != ConnectionState.done,
                  onTap: () async {
                    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const SalesTaxScreen()));
                    if (!mounted) return;
                    setState(() { _salesTax = loadSalesTax(AppScope.of(context).api); });
                  },
                ),
              ),
            if (company.country != 'IN' && company.country != 'AE' && !uk)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: _UsTaxesPanel(onTap: () => _open(const UsTaxesScreen())),
              ),
            FutureBuilder<Map<String, dynamic>>(
              future: _close,
              builder: (context, snap) {
                final data = snap.data ?? const <String, dynamic>{};
                final checklist = [for (final row in (data['checklist'] as List? ?? const [])) if (row is Map) Map<String, dynamic>.from(row)];
                if (checklist.isEmpty) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: _ClosePanel(data: data, checklist: checklist),
                );
              },
            ),
            FutureBuilder<SupplierDues>(
              future: _dues,
              builder: (context, snap) {
                final dues = snap.data;
                if (_us || uk || dues == null || dues.msme.count == 0) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: _MsmePanel(dues: dues, onTap: () => _open(const PayBillsScreen())),
                );
              },
            ),
            FutureBuilder<Map<String, dynamic>>(
              future: _week,
              builder: (context, snap) {
                final items = [for (final row in (snap.data?['items'] as List? ?? const [])) if (row is Map) Map<String, dynamic>.from(row)];
                if (items.isEmpty) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: _WeekPanel(items: items),
                );
              },
            ),
            if (_missed.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: RowCard(
                  key: const Key('home.retry'),
                  leading: const TintTile(tint: Tint.urgent, mark: Mark.urgent),
                  title: s.ar ? s.homeMissed : inText(context, 'Dues and deadlines could not all be loaded.'),
                  subtitle: s.ar ? s.tryAgain : inText(context, 'Try again'),
                  onTap: _loadMissed,
                ),
              ),
            FutureBuilder<Today>(
              future: _today,
              builder: (context, today) {
                final due = (today.data?.reminders ?? const <Reminder>[])
                    .where((r) => r.isDue)
                    .toList();
                if (due.isEmpty) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: _DuePanel(
                    reminders: due,
                    onTap: (reminder) async {
                      if (await confirmReminderDone(context, reminder) &&
                          mounted) {
                        final next = _loadToday();
                        setState(() {
                          _today = next;
                        });
                      }
                    },
                  ),
                );
              },
            ),
            FutureBuilder<Today>(
              future: _today,
              builder: (context, today) {
                final summary = today.data?.summary;
                if (summary == null) return const SizedBox.shrink();
                return Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: _SummaryPanel(
                    summary: summary,
                    onSales: () =>
                        _open(const RegisterScreen(kind: RegisterKind.sales)),
                    onPurchases: () => _open(
                      const RegisterScreen(kind: RegisterKind.purchases),
                    ),
                    onExpenses: () => _open(const ExpensesScreen()),
                    onPayroll: company.country == 'AE' ? null : () => _open(const EmployeesScreen()),
                  ),
                );
              },
            ),
            const SizedBox(height: 26),
            if (empty) ...[
              _FirstSaleCard(
                onTap: () => startEntry(context, RegisterKind.sales),
              ),
              const SizedBox(height: 26),
            ],
            SectionLabel(s.yourBooks),
            Panel(
              children: [
                RowCard(
                  leading: const TintTile(tint: Tint.sales, mark: Mark.sales),
                  title: s.sales,
                  subtitle: s.registerSubtitle(
                    snapshot.invoices,
                    RegisterKind.sales,
                  ),
                  trailing: const Chevron(),
                  onTap: () =>
                      _open(const RegisterScreen(kind: RegisterKind.sales)),
                ),
                RowCard(
                  leading: const TintTile(
                    tint: Tint.purchases,
                    mark: Mark.purchases,
                  ),
                  title: s.purchases,
                  subtitle: s.registerSubtitle(
                    snapshot.purchases,
                    RegisterKind.purchases,
                  ),
                  trailing: const Chevron(),
                  onTap: () =>
                      _open(const RegisterScreen(kind: RegisterKind.purchases)),
                ),
                RowCard(
                  leading: const TintTile(
                    tint: Tint.expense,
                    mark: Mark.expense,
                  ),
                  title: s.expenses,
                  subtitle: s.expensesSubtitle(snapshot.expenses),
                  trailing: const Chevron(),
                  onTap: () => _open(const ExpensesScreen()),
                ),
                if (company.country != 'AE' &&
                    snapshot.activeUser?.role != 'staff' &&
                    snapshot.activeUser?.role != 'accountant')
                if (!uk)
                  RowCard(
                    leading: const TintTile(tint: Tint.ask, mark: Mark.employee),
                    title: inText(context, 'Employees'),
                    subtitle: inText(context, 'Who works for you and what they are paid'),
                    trailing: const Chevron(),
                    onTap: () => _open(const EmployeesScreen()),
                  ),
              ],
            ),
            const SizedBox(height: 26),
            SectionLabel(s.moneyAndFollowUp),
            Panel(
              children: [
                RowCard(
                  leading: const TintTile(tint: Tint.sales, mark: Mark.bringIn),
                  title: s.cash,
                  subtitle: s.cashSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const CashScreen()),
                ),
                if (company.country != 'AE' && company.country != 'US')
                if (!uk)
                RowCard(
                  leading: const TintTile(tint: Tint.sales, mark: Mark.otherApp),
                  title: inText(context, 'Marketplace'),
                  subtitle: inText(context, 'Payouts, TCS and TDS, margins by SKU, stock, GST registrations'),
                  trailing: const Chevron(),
                  onTap: () => _open(const MarketplaceScreen()),
                ),
                if (state.edition == 'IN' &&
                    company.country == 'IN' &&
                    snapshot.activeUser?.role != 'staff' &&
                    snapshot.activeUser?.role != 'accountant')
                RowCard(
                  key: const Key('home-online-store'),
                  leading: const TintTile(tint: Tint.sales, mark: Mark.sales),
                  title: inText(context, 'Online store'),
                  subtitle: inText(context, 'Publish items on a link buyers can order from on WhatsApp'),
                  trailing: const Chevron(),
                  onTap: () => _open(const OnlineStoreScreen()),
                ),
                if (state.edition == 'IN' && company.country == 'IN')
                RowCard(
                  leading: const TintTile(tint: Tint.sales, mark: Mark.bringIn),
                  title: inText(context, 'Loyalty points'),
                  subtitle: inText(context, 'Points customers earn and use, and what the shop owes in points'),
                  trailing: const Chevron(),
                  onTap: () => _open(const LoyaltyScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.ask, mark: Mark.switchBooks),
                  title: s.bank,
                  subtitle: s.bankSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const BankScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.ask, mark: Mark.comingUp),
                  title: s.repeatingEntries,
                  subtitle: s.repeatingSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const RecurringScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.taxes, mark: Mark.sales),
                  title: s.reports,
                  subtitle: s.reportsSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const ReportsScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.taxes, mark: Mark.taxes),
                  title: s.statements,
                  subtitle: s.statementsSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const StatementsScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.ask, mark: Mark.people),
                  title: company.country == 'AE' ? s.yourAccountant : uk || company.country == 'US' ? 'Your accountant' : inText(context, 'Your CA'),
                  subtitle: s.yourAccountantSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const CaScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.ask, mark: Mark.comingUp),
                  title: s.reminders,
                  subtitle: s.remindersSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const RemindersScreen()),
                ),
                RowCard(
                  leading: const TintTile(tint: Tint.taxes, mark: Mark.confirm),
                  title: s.booksCheck,
                  subtitle: s.booksCheckSubtitle,
                  trailing: const Chevron(),
                  onTap: () => _open(const BooksCheckScreen()),
                ),
                if (state.edition == 'IN' && TourScope.maybeOf(context) != null)
                  RowCard(
                    key: const Key('more.story'),
                    leading: const TintTile(tint: Tint.ask, mark: Mark.ask),
                    title: inText(context, 'Your business story'),
                    subtitle: inText(context, 'Bahi explains money, GST and MyCA for your kind of business.'),
                    trailing: const Chevron(),
                    onTap: () => playBusinessExplainer(context, businessName: company.name, serverKind: state.cloud?.businessType),
                  ),
                if (state.edition == 'IN' && TourScope.maybeOf(context) != null)
                  RowCard(
                    key: const Key('more.tour'),
                    leading: const TintTile(tint: Tint.ask, mark: Mark.ask),
                    title: inText(context, 'App tour'),
                    subtitle: inText(context, 'A 2-minute walk-through with a voice. You can pick your language.'),
                    trailing: const Chevron(),
                    onTap: () => TourScope.maybeOf(context)?.start(),
                  ),
              ],
            ),
          ],
        ),
      )),
    );
  }
}

class _RecoveryNote extends StatelessWidget {
  const _RecoveryNote({required this.words, required this.onDismiss});

  final String words;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return GlassSurface(
      key: const ValueKey('home.recovery'),
      tint: Palette.warnSoft,
      padding: const EdgeInsets.fromLTRB(16, 14, 8, 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(words, style: text.bodyLarge),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(onPressed: onDismiss, child: Text(UaeStrings.of(context).gotIt)),
          ),
        ],
      ),
    );
  }
}

class _UsTaxesPanel extends StatelessWidget {
  const _UsTaxesPanel({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return GlassSurface(child: Material(
      color: Colors.transparent,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('FEDERAL AND OWNER TAXES', style: text.labelSmall),
                    const SizedBox(height: 6),
                    Text('Estimated tax dates, Schedule C, Form 941, W-2 and 1099', style: text.titleMedium),
                  ],
                ),
              ),
              const Chevron(),
            ],
          ),
        ),
      ),
    ));
  }
}

class _SalesTaxPanel extends StatelessWidget {
  const _SalesTaxPanel({required this.overview, required this.loading, required this.onTap});

  final SalesTaxOverview? overview;
  final bool loading;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final data = overview;
    final first = data?.states.firstOrNull;
    final headline = loading
        ? 'Checking your sales tax…'
        : data == null
        ? 'Could not check your sales tax'
        : !data.hasNexus
        ? 'Set up sales tax'
        : data.overdue > 0
        ? (data.overdue == 1 ? '1 sales tax return is overdue' : '${data.overdue} sales tax returns are overdue')
        : 'Sales tax is on track';
    final detail = loading
        ? ''
        : data == null
        ? 'Pull down to try again.'
        : !data.hasNexus
        ? 'Say which states you collect sales tax in.'
        : first?.lastPeriod == null
        ? '${first?.state}: no period has ended yet.'
        : '${first!.state} ${salesTaxPeriodWords(first.lastPeriod!)}';
    return GlassSurface(child: Material(
      color: Colors.transparent,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('SALES TAX', style: text.labelSmall),
                    const SizedBox(height: 6),
                    Text(headline, style: text.titleLarge),
                    if (detail.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(detail, style: text.bodyMedium?.copyWith(color: Palette.muted)),
                    ],
                  ],
                ),
              ),
              const Chevron(),
            ],
          ),
        ),
      ),
    ));
  }
}

class _TodayPanel extends StatelessWidget {
  const _TodayPanel({
    required this.today,
    required this.failed,
    required this.onTap,
  });

  final Today? today;
  final bool failed;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final data = today;
    final open = data == null ? const <ExceptionItem>[] : needsYou(data);
    final urgent = open.any(isUrgent);
    final gst = data?.gst;
    final headline = failed
        ? inText(context, 'Could not check your taxes')
        : data == null
        ? inText(context, 'Checking your books…')
        : open.isEmpty
        ? inText(context, 'You are all caught up')
        : open.length == 1
        ? inThingsNeedYou(context, 1)
        : inThingsNeedYou(context, open.length);
    final detail = failed
        ? inText(context, 'Pull down to try again.')
        : open.isNotEmpty
        ? humanDates(closeDetail(context, open.first.title))
        : data == null
        ? ''
        : inText(context, 'No returns overdue and nothing waiting on you.');
    return GlassSurface(child: Material(
      color: Colors.transparent,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 12,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(inText(context, 'TAXES AND FILINGS'), style: text.labelSmall),
                            if (open.isNotEmpty)
                              StatusTag(
                                text: urgent ? inText(context, 'Overdue') : inText(context, 'Due soon'),
                                color: urgent ? Palette.danger : Palette.warn,
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(headline, style: text.headlineSmall),
                        if (detail.isNotEmpty) ...[
                          const SizedBox(height: 3),
                          Text(detail, style: text.bodyMedium),
                        ],
                      ],
                    ),
                  ),
                  const Padding(
                    padding: EdgeInsets.only(top: 2),
                    child: Chevron(),
                  ),
                ],
              ),
            ),
            if (gst != null) ...[
              const Divider(),
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 14, 18, 16),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            inFormat(context, 'TAX ON SALES, {month}', {'month': monthLabel(gst.period).toUpperCase()}),
                            style: text.labelSmall,
                          ),
                          const SizedBox(height: 4),
                          Amount(
                            rupees(gst.outputTax.total),
                            style: text.headlineMedium?.copyWith(
                              fontFeatures: moneyFigures,
                              fontWeight: FontWeight.w400,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    Flexible(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            inCount(context, gst.salesCount, '1 sale', '{n} sales'),
                            textAlign: TextAlign.end,
                            style: text.bodySmall?.copyWith(
                              fontFeatures: moneyFigures,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            inFormat(context, 'Credit on purchases {amount}', {'amount': rupees(gst.inputCredit.total)}),
                            textAlign: TextAlign.end,
                            style: text.bodySmall?.copyWith(
                              fontFeatures: moneyFigures,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    ));
  }
}

class _FirstSaleCard extends StatelessWidget {
  const _FirstSaleCard({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final s = UaeStrings.of(context);
    return Material(
      color: Palette.accentSoft,
      borderRadius: BorderRadius.circular(radiusCard),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 16, 14, 16),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      s.firstSale,
                      style: text.titleLarge?.copyWith(color: Palette.accent),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      s.firstSaleLine,
                      style: text.bodyMedium?.copyWith(color: Palette.accent),
                    ),
                  ],
                ),
              ),
              Icon(Icons.arrow_forward, color: Palette.accent, size: 20),
            ],
          ),
        ),
      ),
    );
  }
}

class _SummaryPanel extends StatelessWidget {
  const _SummaryPanel({
    required this.summary,
    required this.onSales,
    required this.onPurchases,
    required this.onExpenses,
    this.onPayroll,
  });

  final BusinessSummary summary;
  final VoidCallback onSales;
  final VoidCallback onPurchases;
  final VoidCallback onExpenses;
  final VoidCallback? onPayroll;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final s = UaeStrings.of(context);
    final owed = summary.customers;
    return GlassSurface(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            s.monthLabel(summary.period).toUpperCase(),
            style: text.labelSmall,
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              _Figure(
                label: s.sold,
                amount: summary.current.salesNet,
                before: summary.previous.salesNet,
                onTap: onSales,
              ),
              _Figure(
                label: s.bought,
                amount: summary.current.purchases,
                before: summary.previous.purchases,
                onTap: onPurchases,
              ),
              _Figure(
                label: s.spent,
                amount: summary.current.expenses,
                before: summary.previous.expenses,
                onTap: onExpenses,
              ),
              if (summary.current.payrollStatus == 'approved' ||
                  summary.previous.payrollStatus == 'approved')
                _Figure(
                  label: s.paidStaff,
                  amount: summary.current.payrollGross,
                  before: summary.previous.payrollGross,
                  onTap: onPayroll ?? () {},
                ),
            ],
          ),
          const SizedBox(height: 14),
          const Divider(),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(flex: 3, child: Text(s.owedToYou, style: text.titleMedium)),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerRight,
                  child: Text(
                    rupees(summary.owedToYou),
                    style: text.titleMedium?.copyWith(fontFeatures: moneyFigures),
                  ),
                ),
              ),
            ],
          ),
          Text(
            summary.openInvoices == 0
                ? s.noInvoiceWaiting
                : owed.map((c) => '${c.name} ${rupees(c.due)}').join(' · '),
            style: text.bodySmall?.copyWith(fontFeatures: moneyFigures),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                flex: 3,
                child: Text(s.youOweSuppliers, style: text.titleMedium),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerRight,
                  child: Text(
                    rupees(summary.owedBySuppliers),
                    style: text.titleMedium?.copyWith(fontFeatures: moneyFigures),
                  ),
                ),
              ),
            ],
          ),
          Text(
            summary.unpaidBills == 0
                ? s.noBillWaiting
                : summary.suppliers
                      .map((supplier) => '${supplier.name} ${rupees(supplier.due)}')
                      .join(' · '),
            style: text.bodySmall?.copyWith(fontFeatures: moneyFigures),
          ),
        ],
      ),
    );
  }
}

class _AskBar extends StatefulWidget {
  const _AskBar({required this.onSubmit});

  final ValueChanged<String> onSubmit;

  @override
  State<_AskBar> createState() => _AskBarState();
}

class _AskBarState extends State<_AskBar> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _send() {
    final message = _text.text.trim();
    if (message.isEmpty) return;
    _text.clear();
    FocusManager.instance.primaryFocus?.unfocus();
    widget.onSubmit(message);
  }

  @override
  Widget build(BuildContext context) {
    final s = UaeStrings.of(context);
    return TextField(
      controller: _text,
      textInputAction: TextInputAction.send,
      onSubmitted: (_) => _send(),
      decoration: InputDecoration(
        hintText: s.askAnything,
        prefixIcon: Padding(
          padding: EdgeInsets.all(12),
          child: MarkIcon(mark: Mark.ask, size: 20, color: Palette.muted),
        ),
        suffixIcon: IconButton(
          tooltip: s.send,
          icon: const Icon(Icons.arrow_upward, size: 20),
          onPressed: _send,
        ),
      ),
    );
  }
}

class _Figure extends StatelessWidget {
  const _Figure({
    required this.label,
    required this.amount,
    required this.before,
    required this.onTap,
  });

  final String label;
  final num amount;
  final num before;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(radiusControl),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: text.bodySmall),
              const SizedBox(height: 2),
              Text(
                compactRupees(amount),
                style: text.titleLarge?.copyWith(fontFeatures: moneyFigures),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              Text(
                UaeStrings.of(context).lastFigure(compactRupees(before)),
                style: text.bodySmall?.copyWith(fontFeatures: moneyFigures),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _closeTitle(BuildContext context, String english) => switch (english) {
  'Sales posted' => inText(context, 'Sales posted'),
  'Purchases and expenses posted' => inText(context, 'Purchases and expenses posted'),
  'Bank statement current' => inText(context, 'Bank statement current'),
  'No recent bank balance' => inText(context, 'No recent bank balance'),
  'Settlements do not match the bank' => inText(context, 'Settlements do not match the bank'),
  'Bank lines waiting to be matched' => inText(context, 'Bank lines waiting to be matched'),
  'MSME bills past their limit' => inText(context, 'MSME bills past their limit'),
  'TCS and TDS 194-O do not tie' => inText(context, 'TCS and TDS 194-O do not tie'),
  'Some SKUs are losing money' => inText(context, 'Some SKUs are losing money'),
  'Inventory not valued this month' => inText(context, 'Inventory not valued this month'),
  'High-severity items are open' => inText(context, 'High-severity items are open'),
  _ => english,
};

class _ClosePanel extends StatelessWidget {
  const _ClosePanel({required this.data, required this.checklist});

  final Map<String, dynamic> data;
  final List<Map<String, dynamic>> checklist;

  @override
  Widget build(BuildContext context) {
    final closed = data['status'] == 'closed';
    final needs = [for (final item in (data['needsYou'] as List? ?? const [])) '$item'];
    final cash = data['cash'] is Map ? Map<String, dynamic>.from(data['cash'] as Map) : const <String, dynamic>{};
    final rows = closed ? checklist.take(3).toList() : checklist.where((row) => row['ok'] != true).toList();
    final s = UaeStrings.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionLabel(s.booksToday(closed, needs.length)),
        Panel(
          children: [
            for (final row in rows)
              RowCard(
                leading: TintTile(tint: row['ok'] == true ? Tint.ask : Tint.urgent, mark: row['ok'] == true ? Mark.comingUp : Mark.urgent),
                title: _closeTitle(context, '${(row['ok'] == true ? null : (data['problems'] as Map?)?[row['item']]) ?? row['item']}'),
                subtitle: humanDates(closeDetail(context, '${row['detail'] ?? ''}')),
              ),
            RowCard(
              leading: const TintTile(tint: Tint.taxes, mark: Mark.sales),
              title: s.closeCash(rupees(cash['bank'] as num? ?? 0), rupees(data['receivable'] as num? ?? 0)),
              subtitle: s.closeSource(cash['source'] == 'recorded', humanDates('${cash['readingOn'] ?? ''}')),
            ),
          ],
        ),
      ],
    );
  }
}

class _MsmePanel extends StatelessWidget {
  const _MsmePanel({required this.dues, required this.onTap});

  final SupplierDues dues;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final position = dues.msme;
    final count = position.count;
    final overdue = position.overdue;
    final next = dues.bills.where((bill) => bill.msme).firstOrNull;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionLabel(inText(context, 'MSME suppliers')),
        Panel(
          children: [
            RowCard(
              key: const ValueKey('home.msme'),
              leading: overdue > 0
                  ? const TintTile(tint: Tint.urgent, mark: Mark.urgent)
                  : const TintTile(tint: Tint.taxes, mark: Mark.comingUp),
              title: overdue > 0
                  ? inCount(context, overdue, '1 bill past the MSMED limit', '{n} bills past the MSMED limit')
                  : inCount(context, count, '1 MSME bill to pay inside the limit', '{n} MSME bills to pay inside the limit'),
              subtitle: overdue > 0
                  ? inCount(context, count, '{amount} not deductible until paid · 1 MSME bill open', '{amount} not deductible until paid · {n} MSME bills open', {'amount': rupees(position.overdueOutstanding)})
                  : (next == null
                        ? inFormat(context, '{amount} open', {'amount': rupees(position.outstanding)})
                        : inFormat(context, 'Next: {name} by {date} · {amount} open', {'name': next.supplier, 'date': longDate(next.payBy), 'amount': rupees(position.outstanding)})),
              trailing: const Chevron(),
              onTap: onTap,
            ),
          ],
        ),
      ],
    );
  }
}

class _WeekPanel extends StatelessWidget {
  const _WeekPanel({required this.items});

  final List<Map<String, dynamic>> items;

  static String _title(BuildContext context, Map<String, dynamic> item, UaeStrings s) {
    final title = '${item['title']}';
    final amount = item['amount'];
    if (item['kind'] == 'receivable') {
      return s.owesOn(title.split(' owes ').first, rupees(amount as num? ?? 0), '${item['invoiceId'] ?? ''}');
    }
    if (item['kind'] != 'payable' || amount is! num) return title;
    final supplier = RegExp(r'^Pay (.+) \S+ on \S+?(?: \(MSME\))?$').firstMatch(title)?.group(1);
    if (supplier == null) return title;
    final parts = {'name': supplier, 'amount': rupees(amount), 'bill': '${item['billId'] ?? ''}'};
    return item['msme'] == true ? inFormat(context, 'Pay {name} {amount} on {bill} (MSME)', parts) : inFormat(context, 'Pay {name} {amount} on {bill}', parts);
  }

  @override
  Widget build(BuildContext context) {
    final overdue = items.where((item) => item['overdue'] == true).length;
    final s = UaeStrings.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionLabel(s.thisWeek(overdue)),
        Panel(
          children: [
            for (final item in items.take(6))
              RowCard(
                leading: TintTile(tint: item['overdue'] == true ? Tint.urgent : Tint.taxes, mark: item['overdue'] == true ? Mark.urgent : Mark.comingUp),
                title: humanDates(closeDetail(context, _title(context, item, s))),
                subtitle: humanDates(closeDetail(context, '${item['detail'] ?? ''}')),
              ),
          ],
        ),
      ],
    );
  }
}

class _DuePanel extends StatelessWidget {
  const _DuePanel({required this.reminders, required this.onTap});

  final List<Reminder> reminders;
  final void Function(Reminder) onTap;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SectionLabel(UaeStrings.of(context).dueTodayTitle),
        Panel(
          children: [
            for (final reminder in reminders)
              RowCard(
                leading: TintTile(
                  tint: reminder.state == 'overdue' ? Tint.urgent : Tint.taxes,
                  mark: Mark.dueSoon,
                ),
                title: reminder.text,
                subtitle: [
                  reminderWhen(reminder, UaeStrings.of(context)),
                  if (reminder.aboutLabel.isNotEmpty) reminder.aboutLabel,
                ].join(' · '),
                onTap: () => onTap(reminder),
              ),
          ],
        ),
      ],
    );
  }
}
