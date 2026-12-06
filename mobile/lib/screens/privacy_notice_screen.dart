import 'package:flutter/material.dart';

import '../api/myca_api.dart';
import '../app_state.dart';
import '../cloud/cloud_session.dart';
import '../india/india_strings.dart';
import '../my/my_strings.dart';
import '../theme.dart';
import '../uae/uae_cloud_strings.dart';
import '../uae/uae_edition.dart';
import '../uae/uae_privacy_notice.dart';
import '../uae/uae_strings.dart';

class PrivacyNoticeScreen extends StatefulWidget {
  const PrivacyNoticeScreen({super.key, this.readOnly = false});

  final bool readOnly;

  @override
  State<PrivacyNoticeScreen> createState() => _PrivacyNoticeScreenState();
}

class _PrivacyNoticeScreenState extends State<PrivacyNoticeScreen> {
  Future<PrivacyNotice>? _notice;
  String _error = '';
  bool _busy = false;
  bool _crashReports = false;
  bool _adult = false;
  bool _sensitive = false;
  String _lang = '';

  Future<PrivacyNotice> _load(BuildContext context) {
    final state = AppScope.of(context);
    if (_lang.isEmpty && state.edition == 'MY') _lang = myMalayOr(context, 'en', 'ms');
    return state.cloud!.privacyNotice(region: state.edition, lang: _lang);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _notice ??= _load(context);
  }

  Future<void> _agree(PrivacyNotice notice) async {
    final state = AppScope.of(context);
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await state.cloud!.acceptNotice(notice, adult: _adult, sensitive: _sensitive);
      if (_crashReports) await state.setCrashReports(true);
      await state.refresh();
    } on MycaApiException catch (err) {
      if (mounted) {
        setState(() {
          _error = err.message;
          _notice = _load(context);
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _retry() {
    setState(() {
      _notice = _load(context);
    });
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final state = AppScope.of(context);
    final malaysia = state.edition == 'MY';
    String w(String english, String malay) => myMalayOr(context, english, malay);
    final s = UaeStrings.of(context);
    final ae = uaeEdition(context);
    return Scaffold(
      appBar: widget.readOnly ? AppBar(title: Text(w(s.privacyNotice, 'Notis privasi'))) : null,
      body: SafeArea(
        child: FutureBuilder<PrivacyNotice>(
          future: _notice,
          builder: (context, snap) {
            if (snap.hasError && snap.connectionState == ConnectionState.done) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        snap.error is MycaApiException
                            ? s.cloudSaid((snap.error! as MycaApiException).message)
                            : w(s.noticeNotLoaded, 'Notis privasi tidak dapat dimuatkan.'),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: _retry,
                        child: Text(w(s.tryAgain, 'Cuba lagi')),
                      ),
                    ],
                  ),
                ),
              );
            }
            final notice = snap.data;
            if (notice == null) {
              return const Center(child: CircularProgressIndicator());
            }
            final us = state.edition == 'US';
            final sections = ae ? [for (final section in uaeNoticeSections(s.ar)) (section.heading, section.body)] : [for (final section in notice.sections) (section.heading, section.body)];
            final body = [
              Text(ae ? uaeNoticeTitle(s.ar) : notice.title, style: text.headlineMedium),
              if (malaysia) ...[
                const SizedBox(height: 4),
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton(
                    key: const ValueKey('consent.language'),
                    onPressed: _busy
                        ? null
                        : () => setState(() {
                              _lang = notice.language == 'ms' ? 'en' : 'ms';
                              _notice = _load(context);
                            }),
                    child: Text(notice.language == 'ms' ? 'Read in English' : 'Baca dalam Bahasa Melayu'),
                  ),
                ),
              ],
              if (notice.status.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  ae ? s.noticeDraft : notice.status,
                  style: text.bodyMedium?.copyWith(color: paletteOf(context).warn),
                ),
              ],
              for (final (heading, words) in sections) ...[
                const SizedBox(height: 20),
                Semantics(header: true, child: Text(heading, style: text.titleMedium)),
                const SizedBox(height: 6),
                Text(words, style: text.bodyLarge),
              ],
            ];
            final consent = [
              if (_error.isNotEmpty) ...[
                Text(
                  s.cloudSaid(_error),
                  style: TextStyle(color: paletteOf(context).danger),
                ),
                const SizedBox(height: 8),
              ],
              Material(
                color: Colors.transparent,
                child: CheckboxListTile(
                  key: const ValueKey('consent.crashReports'),
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  value: _crashReports,
                  onChanged: _busy
                      ? null
                      : (value) => setState(
                          () => _crashReports = value ?? false,
                        ),
                  title: Text(w(s.alsoCrashReports, 'Hantar juga laporan ranap')),
                  subtitle: Text(
                    malaysia
                        ? w(
                            'Off unless you tick it. Only what went wrong in the app, with names, amounts, TINs, MyKad numbers and phone numbers removed.',
                            'Dimatikan melainkan anda menandakannya. Hanya perkara yang tidak kena dalam aplikasi, dengan nama, amaun, TIN, nombor MyKad dan nombor telefon dibuang.',
                          )
                        : ae
                        ? s.alsoCrashReportsNote
                        : us
                        ? 'Off unless you check it. Only what went wrong in the app, with names, amounts, Social Security numbers and phone numbers removed. You can change this later under Your account.'
                        : state.edition == 'GB'
                        ? 'Off unless you tick it. Only what went wrong in the app, with names, amounts, tax references and phone numbers removed. You can change this later under Your business.'
                        : inText(context, 'Off unless you tick it. Only what went wrong in the app, with names, amounts, GSTINs and phone numbers removed. You can change this later under Your business.'),
                  ),
                ),
              ),
              if (notice.requiresAdult)
                Material(
                  color: Colors.transparent,
                  child: CheckboxListTile(
                    key: const ValueKey('consent.adult'),
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: _adult,
                    onChanged: _busy ? null : (value) => setState(() => _adult = value ?? false),
                    title: Text(w(s.eighteenOrOver, 'Saya berumur 18 tahun atau lebih')),
                  ),
                ),
              if (notice.requiresSensitive)
                Material(
                  color: Colors.transparent,
                  child: CheckboxListTile(
                    key: const ValueKey('consent.sensitive'),
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: _sensitive,
                    onChanged: _busy ? null : (value) => setState(() => _sensitive = value ?? false),
                    title: Text(
                      notice.language == 'ms'
                          ? 'Saya memberi persetujuan nyata untuk MyCA memproses data peribadi sensitif yang saya masukkan (zakat, kecacatan atau penyakit serius) hanya untuk mengira cukai.'
                          : 'I give explicit consent for MyCA to process the sensitive personal data I enter (zakat, disability or serious illness) only to work out tax.',
                    ),
                  ),
                ),
              const SizedBox(height: 4),
              FilledButton(
                key: const ValueKey('consent.agree'),
                onPressed: _busy || (notice.requiresAdult && !_adult) || (notice.requiresSensitive && !_sensitive) ? null : () => _agree(notice),
                child: Text(_busy ? w(s.saving, 'Menyimpan…') : w(s.iAgree, 'Saya bersetuju')),
              ),
              const SizedBox(height: 4),
              TextButton(
                onPressed: _busy ? null : state.signOut,
                child: Text(w(s.notNowSignOut, 'Bukan sekarang, log keluar')),
              ),
            ];
            return LayoutBuilder(
              builder: (context, box) {
                final roomy = box.maxHeight >= 440 && MediaQuery.textScalerOf(context).scale(10) <= 11.5;
                if (widget.readOnly) {
                  return ListView(
                    padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
                    children: body,
                  );
                }
                if (!roomy) {
                  return ListView(
                    key: const ValueKey('consent.list'),
                    padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
                    children: [...body, const SizedBox(height: 20), const Divider(), const SizedBox(height: 8), ...consent],
                  );
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(24, 24, 24, 12),
                        children: body,
                      ),
                    ),
                    Container(
                      constraints: BoxConstraints(maxHeight: box.maxHeight * 0.6),
                      decoration: malaysia
                          ? BoxDecoration(
                              color: Theme.of(context).colorScheme.surface,
                              border: Border(top: BorderSide(color: Theme.of(context).colorScheme.outlineVariant)),
                            )
                          : BoxDecoration(
                              color: paletteOf(context).surface,
                              border: Border(top: BorderSide(color: paletteOf(context).line)),
                            ),
                      padding: const EdgeInsets.fromLTRB(24, 12, 24, 16),
                      child: SingleChildScrollView(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: consent,
                        ),
                      ),
                    ),
                  ],
                );
              },
            );
          },
        ),
      ),
    );
  }
}
