import 'package:flutter/material.dart';

import '../open_link.dart';
import '../api/myca_api.dart';
import '../app_state.dart';
import '../cloud/cloud_session.dart';
import '../india/india_strings.dart';
import '../theme.dart';
import '../uae/uae_cloud_strings.dart';
import '../uae/uae_edition.dart';
import '../uae/uae_strings.dart';
import '../widgets.dart';
import 'privacy_notice_screen.dart';

const privacyRequestKinds = ['access', 'correction', 'erasure', 'withdraw', 'nominate', 'grievance'];

(String, String)? privacyRequestWords(BuildContext context, String kind) => switch (kind) {
  'access' => (inText(context, 'See what MyCA holds about me'), inText(context, 'A summary of your personal data and who it was shared with')),
  'correction' => (inText(context, 'Correct or complete my information'), inText(context, 'Tell us what is wrong')),
  'erasure' => (inText(context, 'Erase my information'), inText(context, 'Something you cannot delete yourself in the app')),
  'withdraw' => (inText(context, 'Withdraw my consent'), inText(context, 'We stop using your information; your account is closed')),
  'nominate' => (inText(context, 'Nominate someone to act for me'), inText(context, 'If you die or cannot act yourself')),
  'grievance' => (inText(context, 'Make a complaint'), inText(context, 'Goes to the Grievance Officer')),
  _ => null,
};

String grievanceEmail(String line) => RegExp(r'[\w.+-]+@[\w-]+\.[\w.-]+').firstMatch(line)?.group(0) ?? '';

String requestStatusWords(BuildContext context, PrivacyRequest r) {
  final due = r.dueAt.length >= 10 ? r.dueAt.substring(0, 10) : '';
  if (r.status == 'open') return due.isEmpty ? inText(context, 'Open') : inFormat(context, 'Open, answer due by {date}', {'date': due});
  if (r.status == 'answered') return inText(context, 'Answered');
  return inText(context, 'Closed');
}

class PrivacyRightsScreen extends StatefulWidget {
  const PrivacyRightsScreen({super.key});

  @override
  State<PrivacyRightsScreen> createState() => _PrivacyRightsScreenState();
}

class _PrivacyRightsScreenState extends State<PrivacyRightsScreen> {
  Future<List<PrivacyRequest>>? _requests;
  Future<PrivacyNotice>? _notice;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final cloud = AppScope.of(context).cloud;
    _requests ??= cloud?.privacyRequests();
    _notice ??= cloud?.privacyNotice(region: AppScope.of(context).edition);
  }

  void _reload() {
    final next = AppScope.of(context).cloud?.privacyRequests();
    setState(() {
      _requests = next;
    });
  }

  Future<void> _forgetChats() async {
    final cloud = AppScope.of(context).cloud;
    if (cloud == null) return;
    final messenger = ScaffoldMessenger.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(inText(context, 'Forget my chats with the assistant')),
        content: Text(inText(context, 'The assistant will no longer remember anything you told it before. This cannot be undone.')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(inText(context, 'Cancel'))),
          FilledButton(key: const ValueKey('rights.forgetChats.confirm'), onPressed: () => Navigator.pop(context, true), child: Text(inText(context, 'Forget'))),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await cloud.forgetChats();
      if (!mounted) return;
      messenger.showSnackBar(SnackBar(content: Text(inText(context, 'The assistant has forgotten your earlier chats.'))));
    } on MycaApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _ask(String kind) async {
    final message = TextEditingController();
    final nomineeName = TextEditingController();
    final nomineeContact = TextEditingController();
    final s = UaeStrings.of(context);
    final ae = uaeEdition(context);
    final title = ae ? s.privacyKind(kind) : privacyRequestWords(context, kind)!.$1;
    final send = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (kind == 'nominate') ...[
                TextField(key: const ValueKey('rights.nomineeName'), controller: nomineeName, decoration: InputDecoration(labelText: inText(context, 'Their name'))),
                const SizedBox(height: 8),
                TextField(key: const ValueKey('rights.nomineeContact'), controller: nomineeContact, decoration: InputDecoration(labelText: inText(context, 'Their phone number or email'))),
                const SizedBox(height: 8),
              ],
              TextField(
                key: const ValueKey('rights.message'),
                controller: message,
                minLines: 3,
                maxLines: 6,
                maxLength: 2000,
                decoration: InputDecoration(labelText: kind == 'grievance' || kind == 'correction' ? s.whatHappenedLabel : s.anythingToKnow),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(s.cancel)),
          FilledButton(key: const ValueKey('rights.send'), onPressed: () => Navigator.pop(context, true), child: Text(s.send)),
        ],
      ),
    );
    if (send != true || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      final (request, selfService) = await AppScope.of(context).cloud!.sendPrivacyRequest(kind, message: message.text, nomineeName: nomineeName.text, nomineeContact: nomineeContact.text);
      messenger.showSnackBar(SnackBar(content: Text('${s.requestSent(request.reference)}${selfService.isEmpty || s.ar ? '' : ' $selfService'}')));
      _reload();
    } on MycaApiException catch (err) {
      messenger.showSnackBar(SnackBar(content: Text(s.cloudSaid(err.message))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final s = UaeStrings.of(context);
    final ae = uaeEdition(context);
    final kinds = ae ? UaeCloudStrings.privacyKinds : privacyRequestKinds;
    return Scaffold(
      appBar: AppBar(title: Text(s.yourPrivacyRights)),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          Text(ae ? s.rightsIntro : inText(context, 'Under the Digital Personal Data Protection Act, 2023. Every request gets a reference number and an answer within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India.'), style: text.bodyMedium),
          const SizedBox(height: 12),
          if (!ae)
            ListTile(
              key: const ValueKey('rights.forgetChats'),
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.history_toggle_off),
              title: Text(inText(context, 'Forget my chats with the assistant')),
              subtitle: Text(inText(context, 'The assistant remembers your chats for two years. This erases that memory on every device. Your books are not touched.')),
              onTap: _forgetChats,
            ),
          FutureBuilder<PrivacyNotice>(
            future: _notice,
            builder: (context, snap) {
              final notice = snap.data;
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (!ae && notice != null && notice.grievance.isNotEmpty)
                    ListTile(
                      key: const ValueKey('rights.grievance'),
                      contentPadding: EdgeInsets.zero,
                      title: Text(notice.grievance),
                      subtitle: grievanceEmail(notice.grievance).isEmpty ? null : Text(inText(context, 'Tap to write to them')),
                      onTap: grievanceEmail(notice.grievance).isEmpty ? null : () => openOrSay(context, Uri(scheme: 'mailto', path: grievanceEmail(notice.grievance))),
                    ),
                  ListTile(
                    key: const ValueKey('rights.notice'),
                    contentPadding: EdgeInsets.zero,
                    title: Text(s.readTheNotice),
                    trailing: Icon(Icons.chevron_right, semanticLabel: s.open),
                    onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PrivacyNoticeScreen(readOnly: true))),
                  ),
                  for (final (key, label) in [('terms', inText(context, 'Terms of service')), ('refunds', inText(context, 'Refunds and cancellation')), ('grievance', inText(context, 'Grievance redressal'))])
                    if (notice != null && (notice.links[key] ?? '').isNotEmpty && !(ae && key == 'grievance'))
                      ListTile(
                        key: ValueKey('rights.link.$key'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(ae ? s.legalLink(key) : label),
                        trailing: Icon(Icons.open_in_new, semanticLabel: s.opensInBrowser),
                        onTap: () => openOrSay(context, Uri.parse(notice.links[key]!)),
                      ),
                ],
              );
            },
          ),
          const SizedBox(height: 16),
          Semantics(header: true, child: Text(s.askUs, style: text.titleMedium)),
          for (final kind in kinds)
            ListTile(
              key: ValueKey('rights.ask.$kind'),
              contentPadding: EdgeInsets.zero,
              title: Text(ae ? s.privacyKind(kind) : privacyRequestWords(context, kind)!.$1),
              subtitle: Text(ae ? s.privacyKindHelp(kind) : privacyRequestWords(context, kind)!.$2),
              onTap: () => _ask(kind),
            ),
          const SizedBox(height: 16),
          Semantics(header: true, child: Text(s.yourRequests, style: text.titleMedium)),
          FutureBuilder<List<PrivacyRequest>>(
            future: _requests,
            builder: (context, snap) {
              if (snap.connectionState == ConnectionState.done && snap.hasError) return LoadFailed(message: s.requestsNotLoaded, onRetry: _reload);
              final rows = snap.data;
              if (rows == null) return const Padding(padding: EdgeInsets.all(12), child: Center(child: CircularProgressIndicator()));
              if (rows.isEmpty) return Text(s.noneYet, style: text.bodyMedium);
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final r in rows)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text('${ae ? s.privacyKind(r.kind) : privacyRequestWords(context, r.kind)?.$1 ?? r.kind} · ${r.reference}'),
                      subtitle: Text([ae ? s.requestStatus(r.status, r.dueAt.length >= 10 ? r.dueAt.substring(0, 10) : '') : requestStatusWords(context, r), if (r.reply.isNotEmpty) r.reply].join('\n')),
                    ),
                ],
              );
            },
          ),
          const SizedBox(height: 16),
          Text(ae ? s.notTaxAdvice : inText(context, 'MyCA is software by ML Dynamic Solutions Private Limited. It is not a firm of chartered accountants and does not give tax or legal advice. You approve every return before it is filed.'), style: text.bodySmall?.copyWith(color: paletteOf(context).muted)),
        ],
      ),
    );
  }
}
