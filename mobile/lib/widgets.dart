import 'package:flutter/material.dart';

import 'api/models.dart';
import 'india/india_strings.dart';
import 'marks.dart';
import 'theme.dart';
import 'widgets/glass.dart';
import 'uae/uae_edition.dart';
import 'uae/uae_strings.dart';

class RulesStatusNote extends StatelessWidget {
  const RulesStatusNote({super.key, required this.status});

  final Future<RulesStatus?> status;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return FutureBuilder<RulesStatus?>(
      future: status,
      builder: (context, snap) {
        final rules = snap.data;
        if (rules == null) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.only(top: 26),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SectionLabel(inText(context, 'Statutory rules')),
              Text(rules.summary, style: text.bodyMedium),
              for (final family in rules.attention)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(inFormat(context, 'Needs an update: {family}', {'family': family}), style: text.bodyMedium?.copyWith(color: paletteOf(context).warn)),
                ),
              for (final note in rules.notes)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(note, style: text.bodySmall?.copyWith(color: paletteOf(context).muted)),
                ),
            ],
          ),
        );
      },
    );
  }
}

class TintTile extends StatelessWidget {
  const TintTile({
    super.key,
    required this.tint,
    this.mark,
    this.letter,
    this.size = 40,
  });

  final Tint tint;
  final Mark? mark;
  final String? letter;
  final double size;

  @override
  Widget build(BuildContext context) {
    final glyph = mark;
    if (!glassLook(context)) {
      final p = paletteOf(context);
      return Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: glyph == null ? p.sunken : p.surface,
          borderRadius: BorderRadius.circular(glyph == null ? size : radiusControl),
          border: glyph == null ? null : Border.all(color: p.line),
        ),
        child: glyph != null
            ? MarkIcon(mark: glyph, color: toneOf(context, tint.stroke), size: size * 0.55)
            : Text(letter ?? '', style: TextStyle(color: p.ink, fontSize: size * 0.4, fontWeight: FontWeight.w500)),
      );
    }
    final colors = switch (tint) {
      Tint.sales => const [Color(0xFF4FB98A), Color(0xFF1B5E3F)],
      Tint.purchases => const [Color(0xFF7FC3E6), Color(0xFF2C7DA6)],
      Tint.taxes => const [Color(0xFFF6C560), Color(0xFFC98A14)],
      Tint.ask => const [Color(0xFF4FB98A), Color(0xFF1B5E3F)],
      Tint.expense => const [Color(0xFFFF9B7F), Color(0xFFD24A2B)],
      Tint.urgent => const [Color(0xFFE8554A), Color(0xFFA2271F)],
    };
    final fills = glyph == null ? const [Color(0xFF1F7A56), Color(0xFF14472F)] : colors;
    final corner = BorderRadius.circular(glyph == null ? size : size * 0.32);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: fills),
        borderRadius: corner,
        boxShadow: [BoxShadow(color: colors.last.withValues(alpha: 0.4), blurRadius: 10, offset: const Offset(0, 5), spreadRadius: -4)],
      ),
      foregroundDecoration: BoxDecoration(borderRadius: corner, border: Border.all(color: Colors.white.withValues(alpha: 0.35))),
      child: glyph != null
          ? MarkIcon(mark: glyph, color: Colors.white, size: size * 0.55)
          : Text(letter ?? '', style: TextStyle(color: Colors.white, fontSize: size * 0.4, fontWeight: FontWeight.w600)),
    );
  }
}

class ChoiceDot extends StatelessWidget {
  const ChoiceDot({super.key, required this.selected, this.size = 40});

  final bool selected;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      checked: selected,
      inMutuallyExclusiveGroup: true,
      child: SizedBox.square(
        dimension: size,
        child: Center(
          child: Container(
            width: size * 0.6,
            height: size * 0.6,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: selected ? Palette.ink : Colors.transparent,
              border: Border.all(color: selected ? Palette.ink : Palette.muted, width: 1.6),
            ),
            child: selected ? Icon(Icons.check, size: size * 0.4, color: Palette.onInk) : null,
          ),
        ),
      ),
    );
  }
}

class Panel extends StatelessWidget {
  const Panel({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return GlassSurface(
      child: Column(
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const Divider(indent: 68),
            children[i],
          ],
        ],
      ),
    );
  }
}

class RowCard extends StatelessWidget {
  const RowCard({
    super.key,
    required this.leading,
    required this.title,
    required this.subtitle,
    this.trailing,
    this.badge,
    this.onTap,
  });

  final Widget leading;
  final String title;
  final String subtitle;
  final Widget? trailing;
  final Widget? badge;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final big = MediaQuery.textScalerOf(context).scale(14) / 14 > 1.3;
    return Material(
      color: glassLook(context) ? Colors.transparent : paletteOf(context).surface,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          child: LayoutBuilder(
            builder: (context, box) => Row(
              children: [
                if (!big) ...[leading, const SizedBox(width: 14)],
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: text.titleMedium,
                        maxLines: big ? null : 2,
                        overflow: big ? null : TextOverflow.ellipsis,
                      ),
                      const SizedBox(height: 1),
                      Text(
                        subtitle,
                        style: text.bodyMedium,
                        maxLines: big ? null : 3,
                        overflow: big ? null : TextOverflow.ellipsis,
                      ),
                      if (badge != null) ...[const SizedBox(height: 6), badge!],
                    ],
                  ),
                ),
                if (trailing != null) ...[
                  const SizedBox(width: 10),
                  _capped(context, box.maxWidth, trailing!),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  static Widget _capped(BuildContext context, double width, Widget child) {
    if (!width.isFinite) return child;
    return ConstrainedBox(constraints: BoxConstraints(maxWidth: width * 0.45), child: child);
  }
}

class Amount extends StatelessWidget {
  const Amount(this.value, {super.key, this.style, this.alignment = Alignment.centerLeft});

  final String value;
  final TextStyle? style;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) {
    return FittedBox(
      fit: BoxFit.scaleDown,
      alignment: alignment,
      child: Text(value, style: style, maxLines: 1, softWrap: false),
    );
  }
}

class AmountRow extends StatelessWidget {
  const AmountRow({
    super.key,
    required this.start,
    required this.amount,
    this.style,
    this.after,
    this.align = CrossAxisAlignment.center,
  });

  final Widget start;
  final String amount;
  final TextStyle? style;
  final Widget? after;
  final CrossAxisAlignment align;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, box) => Row(
        crossAxisAlignment: align,
        children: [
          Expanded(child: start),
          ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: box.maxWidth.isFinite ? box.maxWidth * 0.6 : double.infinity,
            ),
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerRight,
              child: Text(amount, style: style),
            ),
          ),
          ?after,
        ],
      ),
    );
  }
}

class Chevron extends StatelessWidget {
  const Chevron({super.key});

  @override
  Widget build(BuildContext context) =>
      Icon(Icons.chevron_right, color: paletteOf(context).faint, size: 20);
}

class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(2, 0, 2, 8),
      child: Text(
        text.toUpperCase(),
        style: Theme.of(context).textTheme.labelSmall,
      ),
    );
  }
}

class CountBadge extends StatelessWidget {
  const CountBadge({super.key, required this.count, this.urgent = false});

  final int count;
  final bool urgent;

  @override
  Widget build(BuildContext context) {
    return StatusTag(
      text: '$count',
      color: urgent ? Palette.danger : Palette.warn,
    );
  }
}

class StatusTag extends StatelessWidget {
  const StatusTag({super.key, required this.text, required this.color});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 6,
          height: 6,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 6),
        Flexible(
          child: Text(
            text,
            style: TextStyle(
              color: color,
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}

enum BubbleTone { plain, mine, posted, pending, problem }

class Bubble extends StatelessWidget {
  const Bubble({
    super.key,
    required this.text,
    this.tone = BubbleTone.plain,
    this.label,
    this.amount,
    this.stamp,
    this.footnotes = const [],
    this.animate = false,
    this.onTap,
  });

  final String text;
  final BubbleTone tone;
  final String? label;
  final String? amount;
  final String? stamp;
  final List<String> footnotes;
  final bool animate;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final mine = tone == BubbleTone.mine;
    final status = switch (tone) {
      BubbleTone.pending => Palette.warn,
      BubbleTone.problem => Palette.danger,
      BubbleTone.posted => Palette.accent,
      _ => Palette.muted,
    };
    final foreground = mine ? Palette.onInk : Palette.ink;
    final s = UaeStrings.of(context);
    final stampColor = switch (stamp) {
      'Unpaid' || 'Part paid' || 'Declined' || 'Expired' => Palette.warn,
      'Cancelled' => Palette.danger,
      'Open' => Palette.muted,
      _ => Palette.accent,
    };
    final body = Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          constraints: BoxConstraints(
            maxWidth: MediaQuery.sizeOf(context).width * 0.8,
          ),
          decoration: BoxDecoration(
            color: mine ? Palette.ink : Palette.surface,
            borderRadius: BorderRadius.circular(radiusCard),
            border: mine
                ? null
                : Border.all(
                    color: tone == BubbleTone.pending
                        ? Palette.warn.withValues(alpha: 0.45)
                        : Palette.line,
                  ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (label != null || stamp != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 5),
                  child: Wrap(
                    spacing: 12,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (label != null)
                        Text(
                          s.readableDay(s.bubbleLabel(label)).toUpperCase(),
                          style: TextStyle(
                            color: status,
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 0.8,
                          ),
                        ),
                      if (stamp != null)
                        StatusTag(text: s.stamp(stamp), color: stampColor),
                    ],
                  ),
                ),
              Text(
                text,
                style: TextStyle(
                  color: foreground,
                  fontSize: 15,
                  height: 1.4,
                  fontFeatures: moneyFigures,
                ),
              ),
              if (amount != null)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Amount(
                    amount!,
                    alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                    style: TextStyle(
                      color: foreground,
                      fontSize: 20,
                      fontWeight: FontWeight.w500,
                      letterSpacing: -0.3,
                      fontFeatures: moneyFigures,
                    ),
                  ),
                ),
              for (final note in footnotes)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    note,
                    style: TextStyle(
                      color: Palette.muted,
                      fontSize: 13,
                      height: 1.35,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    if (!animate) return body;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOutCubic,
      builder: (context, t, child) => Opacity(
        opacity: t,
        child: Transform.translate(
          offset: Offset(0, 8 * (1 - t)),
          child: child,
        ),
      ),
      child: body,
    );
  }
}

class ProposalBar extends StatelessWidget {
  const ProposalBar({
    super.key,
    required this.busy,
    required this.onPost,
    required this.onDiscard,
    this.postLabel = 'Post it',
  });

  final bool busy;
  final VoidCallback onPost;
  final VoidCallback onDiscard;
  final String postLabel;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Container(
        decoration: BoxDecoration(
          color: paletteOf(context).surface,
          border: Border(top: BorderSide(color: paletteOf(context).line)),
        ),
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        child: Row(
          children: [
            Expanded(
              child: OutlinedButton(
                onPressed: busy ? null : onDiscard,
                child: Text(UaeStrings.of(context).discard),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              flex: 2,
              child: FilledButton(
                onPressed: busy ? null : onPost,
                child: Text(postLabel == 'Post it' ? UaeStrings.of(context).postIt : postLabel),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Bubble previewBubble(ChatPreview preview) => Bubble(
  text: preview.summary,
  tone: BubbleTone.pending,
  label: 'Not posted yet',
  footnotes: preview.effects,
);

/// Shown when a screen's data could not be fetched: says so plainly and offers
/// a retry, instead of leaving a spinner turning forever.
class LoadFailed extends StatelessWidget {
  const LoadFailed({super.key, required this.onRetry, this.message});

  final VoidCallback onRetry;
  final String? message;

  @override
  Widget build(BuildContext context) {
    final ae = uaeEdition(context) ? UaeStrings.of(context) : null;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              (message ?? '').isNotEmpty ? message! : ae?.couldNotLoad ?? inText(context, 'Could not load.'),
              key: const Key('load-failed'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: 12),
            FilledButton(onPressed: onRetry, child: Text(ae?.tryAgain ?? inText(context, 'Try again'))),
          ],
        ),
      ),
    );
  }
}

class EmptyNote extends StatelessWidget {
  const EmptyNote({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: Theme.of(context).textTheme.bodyMedium,
      ),
    );
  }
}
