import 'package:flutter/material.dart';

import '../api/models.dart';
import '../app_state.dart';
import '../marks.dart';
import '../registers.dart';
import '../theme.dart';
import '../uae/uae_strings.dart';
import '../widgets.dart';
import '../tour/tour_space.dart';
import 'business_sheet.dart';
import 'register_screen.dart';
import 'taxes_screen.dart';
import 'uae/uae_taxes_screen.dart';

class BooksCheckScreen extends StatefulWidget {
  const BooksCheckScreen({super.key});

  @override
  State<BooksCheckScreen> createState() => _BooksCheckScreenState();
}

class _BooksCheckScreenState extends State<BooksCheckScreen> {
  Future<BooksCheck?>? _check;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _check ??= _load();
  }

  Future<BooksCheck?> _load() async =>
      BooksCheck.fromTool(await AppScope.of(context).api.query('books_check'));

  Future<void> _reload() async {
    final next = _load();
    setState(() {
      _check = next;
    });
    await next.then((_) {}, onError: (_) {});
  }

  void _open(CheckFinding finding) {
    final snapshot = AppScope.of(context).snapshot;
    final Widget? screen = switch (finding.action) {
      'taxes' => snapshot?.company.country == 'AE' ? const UaeTaxesScreen() : const TaxesScreen(),
      'sales' => const RegisterScreen(kind: RegisterKind.sales),
      'purchases' => const RegisterScreen(kind: RegisterKind.purchases),
      _ => null,
    };
    if (screen != null) {
      Navigator.of(
        context,
      ).push(MaterialPageRoute<void>(builder: (_) => screen));
    } else if (finding.action == 'business' && snapshot != null) {
      showBusinessSheet(context, snapshot);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final s = UaeStrings.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(s.booksCheckTitle)),
      body: FutureBuilder<BooksCheck?>(
        future: _check,
        builder: (context, state) {
          if (state.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          final check = state.data;
          if (check == null) {
            return Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(s.checkFailed),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: _reload,
                    child: Text(s.tryAgain),
                  ),
                ],
              ),
            );
          }
          return RefreshIndicator(
            onRefresh: _reload,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
              children: [
                Text(
                  s.asOf(s.longDate(check.asOfDate).toUpperCase()),
                  style: text.labelSmall,
                ),
                const SizedBox(height: 4),
                Text(check.headline, style: text.headlineSmall),
                const SizedBox(height: 4),
                Text(
                  s.workedOutNothingChanged,
                  style: text.bodyMedium,
                ),
                const SizedBox(height: 18),
                Panel(
                  children: [
                    for (final finding in check.findings)
                      RowCard(
                        leading: TintTile(
                          tint: switch (finding.severity) {
                            'act' => Tint.urgent,
                            'check' => Tint.taxes,
                            _ => Tint.sales,
                          },
                          mark: switch (finding.severity) {
                            'act' => Mark.urgent,
                            'check' => Mark.dueSoon,
                            _ => Mark.confirm,
                          },
                        ),
                        title: finding.title,
                        subtitle: finding.detail,
                        whole: true,
                        trailing:
                            finding.action.isEmpty ||
                                finding.action == 'migrate'
                            ? null
                            : const Chevron(),
                        onTap:
                            finding.action.isEmpty ||
                                finding.action == 'migrate'
                            ? null
                            : () => _open(finding),
                      ),
                  ],
                ),
                const TourSpace(),
              ],
            ),
          );
        },
      ),
    );
  }
}
