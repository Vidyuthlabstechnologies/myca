import 'package:flutter/widgets.dart';

import 'india_strings.dart';

typedef _Say = String Function(BuildContext context, List<String?> found);

final _rules = <(RegExp, _Say)>[
  (RegExp(r'^(\d+) today, (\d+) this month$'), (c, f) => inFormat(c, '{today} today, {month} this month', {'today': f[1], 'month': f[2]})),
  (RegExp(r'^last balance (\S+), today$'), (c, f) => inFormat(c, 'last balance {date}, today', {'date': f[1]})),
  (RegExp(r'^last balance (\S+), 1 day ago$'), (c, f) => inFormat(c, 'last balance {date}, 1 day ago', {'date': f[1]})),
  (RegExp(r'^last balance (\S+), (-?\d+) days ago$'), (c, f) => inFormat(c, 'last balance {date}, {days} days ago', {'date': f[1], 'days': f[2]})),
  (RegExp(r'^no bank balance recorded yet$'), (c, f) => inText(c, 'no bank balance recorded yet')),
  (
    RegExp(r'^(\d+) imported(?:, (\d+) not in the bank)?(?:, (\d+) short)?$'),
    (c, f) => [
      inFormat(c, '{count} imported', {'count': f[1]}),
      if (f[2] != null) inFormat(c, '{count} not in the bank', {'count': f[2]}),
      if (f[3] != null) inFormat(c, '{count} short', {'count': f[3]}),
    ].join(', '),
  ),
  (RegExp(r'^none imported$'), (c, f) => inText(c, 'none imported')),
  (
    RegExp(r'^(\d+) not matched yet(?:, (\d+) older than (\d+) days)?$'),
    (c, f) => [
      inFormat(c, '{count} not matched yet', {'count': f[1]}),
      if (f[2] != null) inFormat(c, '{count} older than {days} days', {'count': f[2], 'days': f[3]}),
    ].join(', '),
  ),
  (RegExp(r'^all matched$'), (c, f) => inText(c, 'all matched')),
  (RegExp(r'^no statement lines yet$'), (c, f) => inText(c, 'no statement lines yet')),
  (RegExp(r'^(\d+) open, (\d+) past the limit$'), (c, f) => inFormat(c, '{count} open, {late} past the limit', {'count': f[1], 'late': f[2]})),
  (RegExp(r'^none open$'), (c, f) => inText(c, 'none open')),
  (RegExp(r'^1 gap against the statements$'), (c, f) => inText(c, '1 gap against the statements')),
  (RegExp(r'^(\d+) gaps against the statements$'), (c, f) => inFormat(c, '{count} gaps against the statements', {'count': f[1]})),
  (RegExp(r'^no gaps$'), (c, f) => inText(c, 'no gaps')),
  (RegExp(r'^nothing deducted yet$'), (c, f) => inText(c, 'nothing deducted yet')),
  (RegExp(r'^1 SKU losing money in (\S+)$'), (c, f) => inFormat(c, '1 SKU losing money in {month}', {'month': f[1]})),
  (RegExp(r'^(\d+) SKUs losing money in (\S+)$'), (c, f) => inFormat(c, '{count} SKUs losing money in {month}', {'count': f[1], 'month': f[2]})),
  (RegExp(r'^no marketplace orders$'), (c, f) => inText(c, 'no marketplace orders')),
  (
    RegExp(r'^last valued (\S+) at (\S+?)(?:, (\S+) (more|less) on hand now)?$'),
    (c, f) => [
      inFormat(c, 'last valued {date} at {value}', {'date': f[1], 'value': f[2]}),
      if (f[4] == 'more') inFormat(c, '{amount} more on hand now', {'amount': f[3]}),
      if (f[4] == 'less') inFormat(c, '{amount} less on hand now', {'amount': f[3]}),
    ].join(', '),
  ),
  (RegExp(r'^never valued; say "value inventory"$'), (c, f) => inText(c, 'never valued; say "value inventory"')),
  (RegExp(r'^(\d+) open, (\d+) high$'), (c, f) => inFormat(c, '{count} open, {high} high', {'count': f[1], 'high': f[2]})),
  (RegExp(r'^(.+) for (\d{4}-\S+|[A-Za-z]+ \d{4}) has no filing recorded$'), (c, f) => inFormat(c, '{return} for {period} has no filing recorded', {'return': f[1], 'period': f[2]})),
  (RegExp(r'^(.+) for (\d{4}-\S+|[A-Za-z]+ \d{4}) is due on (\S+)$'), (c, f) => inFormat(c, '{return} for {period} is due on {date}', {'return': f[1], 'period': f[2], 'date': f[3]})),
  (RegExp(r'^(.+) for (\d{4}-\S+|[A-Za-z]+ \d{4}) is not recorded as deposited$'), (c, f) => inFormat(c, '{return} for {period} is not recorded as deposited', {'return': f[1], 'period': f[2]})),
  (RegExp(r'^(\S+) cannot be reported in GSTR-1 for (.+)$'), (c, f) => inFormat(c, '{inum} cannot be reported in GSTR-1 for {period}', {'inum': f[1], 'period': f[2]})),
  (RegExp(r'^The trial balance does not tie$'), (c, f) => inText(c, 'The trial balance does not tie')),
  (RegExp(r'^Payroll for (\S+) not yet approved$'), (c, f) => inFormat(c, 'Payroll for {month} not yet approved', {'month': f[1]})),
  (RegExp(r'^Salaries for (\S+) not yet recorded as paid$'), (c, f) => inFormat(c, 'Salaries for {month} not yet recorded as paid', {'month': f[1]})),
  (RegExp(r'^Say "paid salaries" once they are$'), (c, f) => inText(c, 'Say "paid salaries" once they are')),
  (RegExp(r'^Overdue$'), (c, f) => inText(c, 'Overdue')),
  (RegExp(r'^Today$'), (c, f) => inText(c, 'Today')),
  (RegExp(r'^Due (\S+)$'), (c, f) => inFormat(c, 'Due {date}', {'date': f[1]})),
  (RegExp(r'^Pay by (\S+)$'), (c, f) => inFormat(c, 'Pay by {date}', {'date': f[1]})),
  (RegExp(r'^Overdue since (\S+)$'), (c, f) => inFormat(c, 'Overdue since {date}', {'date': f[1]})),
  (RegExp(r'^Past the MSMED limit since (\S+)$'), (c, f) => inFormat(c, 'Past the MSMED limit since {date}', {'date': f[1]})),
  (RegExp(r'^Input credit of (\S+) on (\S+) cannot be claimed$'), (c, f) => inFormat(c, 'Input credit of {amount} on {inum} cannot be claimed', {'amount': f[1], 'inum': f[2]})),
  (RegExp(r'^Reverse (\S+) of credit on (\S+)$'), (c, f) => inFormat(c, 'Reverse {amount} of credit on {inum}', {'amount': f[1], 'inum': f[2]})),
  (RegExp(r'^(\S+) is booked but absent from GSTR-2B$'), (c, f) => inFormat(c, '{inum} is booked but absent from GSTR-2B', {'inum': f[1]})),
  (RegExp(r'^(\S+) differs from GSTR-2B$'), (c, f) => inFormat(c, '{inum} differs from GSTR-2B', {'inum': f[1]})),
  (RegExp(r'^(.+) (\S+) is past the MSMED pay-by date$'), (c, f) => inFormat(c, '{supplier} {bill} is past the MSMED pay-by date', {'supplier': f[1], 'bill': f[2]})),
  (RegExp(r'^The ledger checksum chain is broken$'), (c, f) => inText(c, 'The ledger checksum chain is broken')),
  (
    RegExp(r'^It was due on (.+?), (\d+) days ago, and MyCA has no filing recorded\. If it was filed, record it with its ARN; if not, late filing carries interest and a late fee\.(?: (.*))?$', dotAll: true),
    (c, f) => [inFormat(c, 'It was due on {date}, {days} days ago, and MyCA has no filing recorded. If it was filed, record it with its ARN; if not, late filing carries interest and a late fee.', {'date': f[1], 'days': f[2]}), if (f[3] != null) f[3]!].join(' '),
  ),
  (
    RegExp(r'^It is due on (.+?), in (\d+) days\.(?: (.*))?$', dotAll: true),
    (c, f) => [inFormat(c, 'It is due on {date}, in {days} days.', {'date': f[1], 'days': f[2]}), if (f[3] != null) f[3]!].join(' '),
  ),
  (RegExp(r'^Debits (\S+) against credits (\S+)\. Every report built on these books is unreliable until this is explained\.$'), (c, f) => inFormat(c, 'Debits {debit} against credits {credit}. Every report built on these books is unreliable until this is explained.', {'debit': f[1], 'credit': f[2]})),
  (RegExp(r'^1 employee$'), (c, f) => inText(c, '1 employee')),
  (RegExp(r'^(\d+) employees$'), (c, f) => inFormat(c, '{n} employees', {'n': f[1]})),
  (RegExp(r'^(.+) for (\d{4}-\S+)$'), (c, f) => inFormat(c, '{return} for {period}', {'return': f[1], 'period': f[2]})),
];

String closeDetail(BuildContext context, String english) {
  for (final (pattern, say) in _rules) {
    final match = pattern.firstMatch(english);
    if (match != null) return say(context, [for (var group = 0; group <= match.groupCount; group++) match.group(group)]);
  }
  return english;
}
