import 'package:flutter/material.dart';
import 'package:myca_design/myca_design.dart' show Bahi;

import '../app_state.dart';
import '../brand.dart';
import '../india/india_language_picker.dart';
import '../india/india_strings.dart';
import '../marks.dart';
import '../theme.dart';
import '../tour/tour.dart';
import '../uae/uae_strings.dart';
import '../widgets.dart';
import '../widgets/glass.dart';
import '../widgets/motion.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  static List<(Mark, String)> _points(BuildContext context) => [
    (Mark.sales, inText(context, 'Log a sale the way you would send a message')),
    (Mark.taxes, inText(context, 'GST and due dates worked out for you')),
    (Mark.confirm, inText(context, 'Nothing reaches your books until you say so')),
  ];

  static const _ukPoints = [
    (Mark.taxes, 'VAT returns and Making Tax Digital updates, checked before they go'),
    (Mark.sales, 'Your Self Assessment bill and payments on account, worked out'),
    (Mark.confirm, 'Nothing is sent to HMRC until you say so'),
  ];

  static const _usPoints = [
    (Mark.taxes, 'Snap your W-2 and 1099s, and we read them for you'),
    (Mark.sales, 'Plain questions instead of IRS forms'),
    (Mark.confirm, 'Review every line, then sign and e-file with the IRS'),
  ];

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final state = AppScope.of(context);
    final us = state.edition == 'US';
    final ae = state.edition == 'AE' ? UaeStrings.of(context) : null;
    final uk = state.edition == 'GB';
    final points = us
        ? _usPoints
        : uk
        ? _ukPoints
        : ae != null
        ? [(Mark.sales, ae.welcomeSale), (Mark.taxes, ae.welcomeTaxes), (Mark.confirm, ae.welcomeConfirm)]
        : _points(context);
    final tour = us || uk || ae != null ? null : TourScope.maybeOf(context);
    final india = state.edition == 'IN';
    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 20),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight - 44),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: IntrinsicHeight(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Wordmark(),
                            if (india) ...[const Spacer(), const IndiaLanguageButton()],
                          ],
                        ),
                        const Spacer(flex: 2),
                        const Align(
                          alignment: Alignment.centerLeft,
                          child: Bahi(size: 112),
                        ),
                        const SizedBox(height: 12),
                        Text(
                          us ? 'Your taxes,\ndone as easily\nas a conversation.' : ae?.welcomeTitle ?? inFormat(context, 'Your books,{br}kept as easily{br}as a conversation.', {'br': '\n'}),
                          style: text.displaySmall,
                        ),
                        const SizedBox(height: 14),
                        Text(
                          us
                              ? 'Your federal return, Form 1040, prepared from your forms and your answers, and e-filed with the IRS.'
                              : uk
                              ? 'VAT, Self Assessment and Making Tax Digital for Income Tax, kept right without the paperwork.'
                              : ae?.welcomeLine ?? inText(context, 'Sales, purchases and GST for your business, kept right without the paperwork.'),
                          style: text.bodyLarge?.copyWith(color: paletteOf(context).muted),
                        ),
                        const SizedBox(height: 28),
                        if (glassLook(context))
                          GlassSurface(
                            padding: const EdgeInsets.symmetric(horizontal: 18),
                            child: Column(
                              children: [
                                for (var i = 0; i < points.length; i++) ...[
                                  if (i > 0) const Divider(),
                                  Padding(
                                    padding: const EdgeInsets.symmetric(vertical: 14),
                                    child: Row(
                                      children: [
                                        TintTile(tint: i == 1 ? Tint.taxes : Tint.sales, mark: points[i].$1, size: 36),
                                        const SizedBox(width: 14),
                                        Expanded(child: Text(points[i].$2, style: text.bodyLarge)),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          )
                        else ...[
                        const Divider(),
                        for (final (mark, line) in points) ...[
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            child: Row(
                              children: [
                                MarkIcon(mark: mark, size: 22),
                                const SizedBox(width: 16),
                                Expanded(child: Text(line, style: text.bodyLarge)),
                              ],
                            ),
                          ),
                          const Divider(),
                        ],
                        ],
                        const SizedBox(height: 22),
                        const Spacer(flex: 2),
                        SizedBox(
                          width: double.infinity,
                          child: PressScale(
                            child: FilledButton(
                              onPressed: state.finishWelcome,
                              child: Text(ae?.getStarted ?? inText(context, 'Get started')),
                            ),
                          ),
                        ),
                        if (tour != null) ...[
                          const SizedBox(height: 10),
                          SizedBox(
                            width: double.infinity,
                            child: PressScale(
                              child: OutlinedButton(
                                onPressed: tour.start,
                                child: Text(inText(context, 'Take a 2-minute tour first')),
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        Center(
                          child: Text(
                            us ? 'Most returns take about 20 minutes' : ae?.setupMinutes ?? inText(context, 'About two minutes to set up'),
                            style: text.bodySmall,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
