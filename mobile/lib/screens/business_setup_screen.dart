import 'package:flutter/material.dart';

import '../api/myca_api.dart';
import '../app_state.dart';
import '../cloud/cloud_session.dart';
import '../india/india_strings.dart';
import '../mascot/business_kind.dart';
import '../mascot/business_kind_picker.dart';
import '../migration.dart';
import 'invitation_cards.dart';
import '../theme.dart';
import '../uae/uae_strings.dart';
import 'us/us_setup_screen.dart';
import '../uk/uk_setup_screen.dart';

class BusinessSetupScreen extends StatefulWidget {
  const BusinessSetupScreen({super.key});

  @override
  State<BusinessSetupScreen> createState() => _BusinessSetupScreenState();
}

class _BusinessSetupScreenState extends State<BusinessSetupScreen> {
  final _name = TextEditingController();
  final _gstin = TextEditingController();
  Future<List<StateRef>>? _states;
  Future<Me>? _me;
  String? _state;
  bool _composition = false;
  String? _kind;
  String _error = '';
  bool _busy = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _states ??= AppScope.of(context).cloud!.states();
    _me ??= AppScope.of(context).cloud!.me();
  }

  @override
  void dispose() {
    _name.dispose();
    _gstin.dispose();
    super.dispose();
  }

  Future<void> _answered({required bool joined}) async {
    final state = AppScope.of(context);
    if (joined) return state.refresh();
    setState(() {
      _me = state.cloud!.me();
    });
  }

  bool get _registered => _gstin.text.trim().isNotEmpty;

  Future<void> _create() async {
    final name = _name.text.trim();
    final gstin = _gstin.text.trim().toUpperCase();
    final shape = gstinShapeError(gstin);
    if (name.isEmpty) {
      return setState(() => _error = inText(context, 'Enter your business name.'));
    }
    if (shape != null) return setState(() => _error = shape);
    if (_kind == null) {
      return setState(() => _error = inText(context, 'Tell Bahi what kind of business you run.'));
    }
    if (gstin.isEmpty && _state == null) {
      return setState(() => _error = inText(context, 'Choose the state your business is in.'));
    }
    final state = AppScope.of(context);
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await state.cloud!.createBusiness(
        name: name,
        gstin: gstin,
        state: gstin.isEmpty ? _state! : '',
        composition: gstin.isNotEmpty && _composition,
        businessType: _kind!,
      );
      await businessKindStore.save(BusinessProfile(kind: _kind!, name: name));
      await state.refresh();
    } on MycaApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _createUae() async {
    final s = UaeStrings.of(context);
    final name = _name.text.trim();
    if (name.isEmpty) return setState(() => _error = s.needBusinessName);
    final state = AppScope.of(context);
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await state.cloud!.createBusiness(name: name, country: 'AE');
      await state.refresh();
    } on MycaApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _uaeSetup(BuildContext context, TextTheme text) {
    final s = UaeStrings.of(context);
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        actions: [
          TextButton(onPressed: AppScope.of(context).signOut, child: Text(s.signOut)),
          const SizedBox(width: 8),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          children: [
            FutureBuilder<Me>(
              future: _me,
              builder: (context, loaded) {
                final invitations = loaded.data?.invitations ?? const <InvitationRef>[];
                if (invitations.isEmpty) return const SizedBox.shrink();
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    InvitationCards(invitations: invitations, onChanged: _answered),
                    const SizedBox(height: 10),
                    const Divider(),
                    const SizedBox(height: 18),
                  ],
                );
              },
            ),
            Text(s.setupTitle, style: text.headlineMedium),
            const SizedBox(height: 6),
            Text(s.setupLine, style: text.bodyLarge?.copyWith(color: Palette.muted)),
            const SizedBox(height: 24),
            TextField(
              key: const Key('setup.uae.name'),
              controller: _name,
              autofocus: true,
              textCapitalization: TextCapitalization.words,
              decoration: InputDecoration(labelText: s.businessName),
            ),
            if (_error.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(_error, style: TextStyle(color: Palette.danger, fontWeight: FontWeight.w500)),
            ],
            const SizedBox(height: 24),
            FilledButton(
              key: const Key('setup.uae.continue'),
              onPressed: _busy ? null : _createUae,
              child: Text(_busy ? s.settingUp : s.continueLabel),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _tryDemo() async {
    final state = AppScope.of(context);
    setState(() {
      _busy = true;
      _error = '';
    });
    try {
      await state.cloud!.createDemoBusiness();
      await state.refresh();
    } on MycaApiException catch (err) {
      if (mounted) setState(() => _error = err.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    if (AppScope.of(context).edition == 'US') return const UsSetupScreen();
    if (AppScope.of(context).edition == 'AE') return _uaeSetup(context, text);
    if (AppScope.of(context).edition == 'GB') return const UkSetupScreen();
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        actions: [
          TextButton(
            onPressed: AppScope.of(context).signOut,
            child: Text(inText(context, 'Sign out')),
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          children: [
            FutureBuilder<Me>(
              future: _me,
              builder: (context, loaded) {
                final invitations = loaded.data?.invitations ?? const <InvitationRef>[];
                if (invitations.isEmpty) return const SizedBox.shrink();
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(inText(context, 'You have been invited'), style: text.headlineMedium),
                    const SizedBox(height: 14),
                    InvitationCards(invitations: invitations, onChanged: _answered),
                    const SizedBox(height: 10),
                    const Divider(),
                    const SizedBox(height: 18),
                  ],
                );
              },
            ),
            Text(inText(context, 'Tell us about the business'), style: text.headlineMedium),
            const SizedBox(height: 6),
            Text(
              inText(context, 'This goes on your invoices and returns.'),
              style: text.bodyLarge?.copyWith(color: Palette.muted),
            ),
            const SizedBox(height: 18),
            BusinessKindPicker(value: _kind, onChanged: (id) => setState(() => _kind = id)),
            const SizedBox(height: 18),
            TextField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: InputDecoration(labelText: inText(context, 'Business name')),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _gstin,
              textCapitalization: TextCapitalization.characters,
              decoration: InputDecoration(
                labelText: 'GSTIN',
                helperText: inText(context, 'Leave empty if you are not registered for GST'),
              ),
              onChanged: (_) => setState(() {
                if (!_registered) _composition = false;
              }),
            ),
            if (_registered)
              SwitchListTile(
                key: const Key('setup.composition'),
                contentPadding: EdgeInsets.zero,
                title: Text(inText(context, 'I am a composition dealer')),
                subtitle: Text(inText(context, 'You pay a fixed share of turnover, so your bills are bills of supply and carry no GST.')),
                value: _composition,
                onChanged: (value) => setState(() => _composition = value),
              ),
            if (!_registered) ...[
              const SizedBox(height: 14),
              FutureBuilder<List<StateRef>>(
                future: _states,
                builder: (context, loaded) {
                  final states = loaded.data ?? const <StateRef>[];
                  final failed = loaded.connectionState == ConnectionState.done && loaded.hasError;
                  final choice = DropdownButtonFormField<String>(
                    initialValue: _state,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: inText(context, 'State'),
                      helperText: failed
                          ? inText(context, 'Could not load the list of states.')
                          : null,
                    ),
                    items: [
                      for (final state in states)
                        DropdownMenuItem(
                          value: state.code,
                          child: Text(state.name),
                        ),
                    ],
                    onChanged: (value) => setState(() => _state = value),
                  );
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      choice,
                      if (failed)
                        TextButton(
                          key: const Key('setup.states.retry'),
                          onPressed: () => setState(() {
                            _states = AppScope.of(context).cloud!.states();
                          }),
                          child: Text(inText(context, 'Try again')),
                        ),
                    ],
                  );
                },
              ),
            ],
            if (_error.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                _error,
                style: TextStyle(
                  color: Palette.danger,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
            const SizedBox(height: 24),
            FilledButton(
              onPressed: _busy ? null : _create,
              child: Text(_busy ? inText(context, 'Setting up…') : inText(context, 'Continue')),
            ),
            const SizedBox(height: 10),
            OutlinedButton(
              key: const Key('setup.tryDemo'),
              onPressed: _busy ? null : _tryDemo,
              child: Text(inText(context, 'Try a demo business first')),
            ),
            const SizedBox(height: 6),
            Text(
              inText(context, 'A made-up trader with three months of invoices, purchases and expenses. It cannot reach the GST portal, banks or other people, and you can delete it any time.'),
              style: text.bodySmall?.copyWith(color: Palette.muted),
            ),
          ],
        ),
      ),
    );
  }
}
