import 'dart:async';
import 'dart:ui';

import 'package:myca_design/myca_design.dart' show MycaDesign, MycaPalette;
import 'package:shared_preferences/shared_preferences.dart';

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api/http_myca_api.dart';
import 'app_config.dart';
import 'app_services.dart';
import 'app_state.dart';
import 'format.dart' show formatLanguage;
import 'india/india_strings.dart';
import 'brand.dart';
import 'cloud/apple_auth.dart';
import 'cloud/cloud_session.dart';
import 'cloud/google_auth.dart';
import 'cloud/keystore_token_store.dart';
import 'cloud/oidc_auth.dart';
import 'cloud/plaid_link.dart';
import 'crash_reports.dart';
import 'lock/app_lock.dart';
import 'notifications.dart';
import 'offline/offline_billing.dart';
import 'offline/offline_files.dart';
import 'package:path_provider/path_provider.dart';
import 'lock/device_app_lock.dart';
import 'screens/bill_capture_screen.dart';
import 'screens/business_setup_screen.dart';
import 'screens/lock_screen.dart';
import 'screens/name_screen.dart';
import 'screens/phone_sign_in_screen.dart';
import 'screens/privacy_notice_screen.dart';
import 'screens/home_screen.dart';
import 'screens/migration_flow.dart';
import 'screens/sign_in_screen.dart';
import 'screens/welcome_screen.dart';
import 'screens/us/us_return_home_screen.dart';
import 'growth.dart';
import 'screens/my/my_home_screen.dart';
import 'screens/my/my_profile_screens.dart';
import 'screens/my/my_welcome_screen.dart';
import 'my/my_strings.dart';
import 'shared_file.dart';
import 'theme.dart';
import 'us/us_text_scaler.dart';
import 'mascot/business_kind.dart';
import 'mascot/explainer_launch.dart';
import 'mascot/guide.dart';
import 'mascot/guide_lines.dart';
import 'mascot/guide_overlay.dart';
import 'mascot/guide_source.dart';
import 'mascot/voice_pack.dart';
import 'tour/cloud_voice.dart';
import 'tour/tour.dart';
import 'widgets/wallpaper.dart';
import 'tour/tour_coach.dart';
import 'tour/tour_voice.dart';
import 'uae/uae_cloud_strings.dart';
import 'uae/uae_format.dart';
import 'uae/uae_strings.dart';

void main() {
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks([
      'Inter',
    ], await rootBundle.loadString('assets/fonts/Inter-LICENSE.txt'));
  });
  const config = AppConfig.fromEnvironment;
  final crashes = config.hosted
      ? CrashReporter(store: DeviceCrashStore())
      : null;
  if (crashes != null) {
    final shown = FlutterError.onError;
    FlutterError.onError = (details) {
      shown?.call(details);
      crashes.capture(details.exception, details.stack);
    };
    PlatformDispatcher.instance.onError = (error, stack) {
      crashes.capture(error, stack, kind: 'async');
      return true;
    };
  }
  runApp(
    MycaApp(
      state: AppState(
        api: config.hosted ? null : HttpMycaApi(config),
        cloud: config.hosted
            ? CloudSession(
                baseUrl: config.cloudUrl,
                tokens: KeystoreTokenStore.recovering(),
              )
            : null,
        store: DeviceOnboardingStore(),
        lock: config.hosted ? DeviceAppLock() : const NoAppLock(),
        pickTextFile: pickTextFileFromDevice,
        pickAnyFile: pickAnyFileFromDevice,
        takeSharedFile: takeSharedFileFromDevice,
        notifications: DeviceNotifications(),
        saveTextFile: saveTextFileOnDevice,
        saveBytesFile: saveBytesFileOnDevice,
        shareText: shareTextFromDevice,
        pdf: const PdfActions(share: sharePdfFromDevice, print: printPdfFromDevice),
        crashes: crashes,
        funnel: config.hosted ? FunnelTracker(store: DeviceFunnelStore(), edition: editionFor(appFlavor)) : null,
        google: config.hosted && config.googleServerClientId.isNotEmpty && defaultTargetPlatform != TargetPlatform.windows
            ? DeviceGoogleAuth(config.googleServerClientId)
            : null,
        apple: config.hosted && appleSignInOffered(platform: defaultTargetPlatform, edition: editionFor(appFlavor))
            ? DeviceAppleAuth()
            : null,
        oidc: config.hosted && config.oidcClientId.isNotEmpty
            ? OidcAuth(
                clientId: config.oidcClientId,
                open: (url) => launchUrl(url, mode: LaunchMode.externalApplication),
                links: AppLinks().uriLinkStream,
              )
            : null,
        plaidLink: const DevicePlaidLink(),
        openLink: (url) => launchUrl(url, mode: LaunchMode.externalApplication),
        edition: editionFor(appFlavor),
        installationId: deviceInstallationId,
        languages: const DeviceLanguageStore(),
        offline: OfflineBilling(DirectoryOfflineFiles(getApplicationSupportDirectory), rescue: DirectoryOfflineFiles(getApplicationSupportDirectory, folderName: 'rescue')),
      ),
    ),
  );
}

class DeviceLanguageStore implements LanguageStore {
  const DeviceLanguageStore();

  static const _key = 'app.language';

  @override
  Future<String> load() async => (await SharedPreferences.getInstance()).getString(_key) ?? '';

  @override
  Future<void> save(String code) async => (await SharedPreferences.getInstance()).setString(_key, code);
}

final _myDesign = MycaDesign.forFlavor('my');

const _myDelegates = [MyStrings.delegate, ...MycaDesign.localizationsDelegates];

Locale? _myLocale(String language) => MyStrings.supportedLanguages.contains(language) ? Locale(language, 'MY') : null;

class MycaApp extends StatefulWidget {
  const MycaApp({super.key, required this.state, this.voice});

  final AppState state;
  final TourVoice? voice;

  @override
  State<MycaApp> createState() => _MycaAppState();
}

class _MycaAppState extends State<MycaApp> with WidgetsBindingObserver {
  final _navigator = GlobalKey<NavigatorState>();
  late final _guide = GuideController(
    voice: _tour.voice,
    currentScreen: () => _navigator.currentContext is Element ? guideScreenAt(_navigator.currentContext! as Element) : 'other',
    currentFacts: () => guideFacts(widget.state.snapshot),
    appLanguage: () => widget.state.language.isNotEmpty ? widget.state.language : WidgetsBinding.instance.platformDispatcher.locale.languageCode,
    source: () => widget.state.api is GuideSource ? widget.state.api as GuideSource : null,
    store: const DeviceGuideStore(),
  );
  late final _tour = TourController(navigator: _navigator, onFinished: _tourFinished, onFailed: _tourFailed, languageChoice: widget.state.languageChoice, voice: widget.voice ?? CloudTourVoice(source: () => _speech), shareText: widget.state.shareText);
  late final _speech = LayeredSpeech(VoicePack(), () => widget.state.api is SpeechSource ? widget.state.api as SpeechSource : null);
  final _messenger = GlobalKey<ScaffoldMessengerState>();
  bool _openingShared = false;
  bool _explaining = false;

  void _tourFailed() => _messenger.currentState?.showSnackBar(SnackBar(content: Text(guideLine(_guide.language, 'ui.tourFailed'))));

  Future<void> _tourFinished(bool startBooks) async {
    if (startBooks && !widget.state.welcomed) await widget.state.finishWelcome();
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.state.addListener(_openSharedFile);
    widget.state.addListener(_maybeExplain);
    _tour.addListener(_quietGuide);
    unawaited(_guide.start());
    widget.state.start().then((_) => widget.state.checkSharedFile());
  }

  @override
  void dispose() {
    widget.state.removeListener(_openSharedFile);
    widget.state.removeListener(_maybeExplain);
    WidgetsBinding.instance.removeObserver(this);
    _tour.removeListener(_quietGuide);
    _guide.dispose();
    _tour.dispose();
    super.dispose();
  }

  void _quietGuide() {
    if (_tour.active && _guide.open) unawaited(_guide.close());
  }

  Future<void> _maybeExplain() async {
    final state = widget.state;
    if (_explaining || state.edition != 'IN' || !state.readyForEntries || _tour.active || state.sharedFile != null) return;
    final navigator = _navigator.currentState;
    final context = _navigator.currentContext;
    if (navigator == null || context == null) return;
    _explaining = true;
    try {
      final profile = await businessKindStore.load();
      if (profile == null || profile.played || !context.mounted) return;
      await playBusinessExplainer(context, navigator: navigator, language: _guide.language, businessName: state.snapshot?.company.name);
    } finally {
      _explaining = false;
    }
  }

  void _openSharedFile() {
    final state = widget.state;
    if (state.sharedNote.isNotEmpty && _messenger.currentState != null) {
      final note = state.sharedNote;
      state.sharedNote = '';
      _messenger.currentState!.showSnackBar(SnackBar(content: Text(note)));
    }
    if (state.sharedFile == null || !state.readyForEntries || _openingShared) return;
    if (_tour.active) unawaited(_tour.finish());
    final navigator = _navigator.currentState;
    if (navigator == null) return;
    _openingShared = true;
    final file = state.takeSharedFileForEntry()!;
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await navigator.push(MaterialPageRoute<void>(builder: (_) => BillCaptureScreen(initial: file)));
      _openingShared = false;
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState lifecycle) {
    if (lifecycle == AppLifecycleState.paused || lifecycle == AppLifecycleState.hidden) widget.state.leftApp();
    if (lifecycle == AppLifecycleState.resumed) {
      widget.state.returnedToApp();
      widget.state.checkSharedFile();
    }
  }

  @override
  Widget build(BuildContext context) {
    return TourScope(
      tour: _tour,
      child: ListenableBuilder(
        listenable: Listenable.merge([_tour, widget.state.languageChoice]),
        builder: (context, _) => AppScope(
          state: _tour.sample ?? widget.state,
          child: MaterialApp(
            navigatorKey: _navigator,
            navigatorObservers: [_tour.observer],
            scaffoldMessengerKey: _messenger,
            title: switch (widget.state.edition) {
              'MY' => 'MyCA Malaysia',
              'US' => 'MyCA US',
              'GB' => 'MyCA UK',
              'AE' => 'MyCA UAE',
              _ => 'MyCA',
            },
            debugShowCheckedModeBanner: false,
            theme: widget.state.edition == 'MY' ? _myDesign.light : widget.state.edition == 'AE' ? uaeDesign.light : widget.state.edition == 'US' ? usAppTheme() : widget.state.edition == 'GB' ? MycaDesign.forFlavor('uk').light : mycaTheme(),
            darkTheme: widget.state.edition == 'MY' ? _myDesign.dark : widget.state.edition == 'AE' ? uaeDesign.dark : widget.state.edition == 'US' ? usAppTheme(brightness: Brightness.dark) : widget.state.edition == 'GB' ? MycaDesign.forFlavor('uk').dark : mycaTheme(Brightness.dark),
            themeMode: ThemeMode.system,
            localizationsDelegates: widget.state.edition == 'MY' ? _myDelegates : widget.state.edition == 'AE' ? MycaDesign.localizationsDelegates : widget.state.edition == 'IN' ? indiaLocalizationsDelegates : null,
            supportedLocales: widget.state.edition == 'MY' ? const [Locale('en', 'MY'), Locale('ms', 'MY')] : widget.state.edition == 'AE' ? uaeDesign.supportedLocales : widget.state.edition == 'IN' ? indiaLocales : const [Locale('en', 'US')],
            locale: widget.state.edition == 'MY' ? _myLocale(widget.state.language) : widget.state.edition == 'IN' ? indiaChosenLocale(widget.state.language) : null,
            localeResolutionCallback: widget.state.edition == 'MY' ? (device, supported) => device?.languageCode == 'ms' ? const Locale('ms', 'MY') : const Locale('en', 'MY') : widget.state.edition == 'AE' ? uaeResolveLocale : widget.state.edition == 'IN' ? indiaResolveLocale : null,
            builder: (context, child) => PaletteSync(
              brightness: Theme.of(context).brightness,
              child: ListenableBuilder(
              listenable: widget.state,
              builder: (context, _) {
                formatLanguage = indiaLang(context);
                return Stack(
                children: [
                  if (child != null) _Readable(us: widget.state.edition == 'US', child: child),
                  if (_tour.coaching && !widget.state.locked) TourCoach(tour: _tour),
                  if (widget.state.edition == 'IN' && !_tour.active && !widget.state.locked && !widget.state.loading) GuideOverlay(guide: _guide, navigator: _navigator, onTour: _tour.start),
                  if (widget.state.locked) AppScope(state: widget.state, child: const MycaWallpaper(child: LockScreen())),
                ],
                );
              },
              ),
            ),
            home: const AppGate(),
          ),
        ),
      ),
    );
  }
}

class PaletteSync extends StatefulWidget {
  const PaletteSync({super.key, required this.brightness, required this.child});

  final Brightness brightness;
  final Widget child;

  @override
  State<PaletteSync> createState() => _PaletteSyncState();
}

class _PaletteSyncState extends State<PaletteSync> {
  static void _rebuild(Element element) {
    element.markNeedsBuild();
    element.visitChildElements(_rebuild);
  }

  @override
  Widget build(BuildContext context) {
    if (Palette.brightness != widget.brightness) {
      Palette.brightness = widget.brightness;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) context.visitChildElements(_rebuild);
      });
    }
    return widget.child;
  }
}


const usDarkHint = Color(0xFF888C91);

ThemeData usAppTheme({Brightness brightness = Brightness.light}) {
  final design = MycaDesign.forFlavor('us');
  final base = brightness == Brightness.dark ? design.dark : design.light;
  const roomy = WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 16, vertical: 10));
  return base.copyWith(
    inputDecorationTheme: base.inputDecorationTheme.copyWith(
      helperMaxLines: 4,
      errorMaxLines: 4,
      hintStyle: brightness == Brightness.dark ? base.inputDecorationTheme.hintStyle?.copyWith(color: usDarkHint) : null,
    ),
    filledButtonTheme: FilledButtonThemeData(style: (base.filledButtonTheme.style ?? const ButtonStyle()).copyWith(padding: roomy)),
    outlinedButtonTheme: OutlinedButtonThemeData(style: (base.outlinedButtonTheme.style ?? const ButtonStyle()).copyWith(padding: roomy)),
  );
}

class _Readable extends StatelessWidget {
  const _Readable({required this.child, this.us = false});

  static const widest = 720.0;

  final Widget child;
  final bool us;

  @override
  Widget build(BuildContext context) {
    final outer = MediaQuery.of(context);
    final media = us ? outer.copyWith(textScaler: UsTextScaler.wrap(outer.textScaler)) : outer;
    final child = us ? MediaQuery(data: media, child: this.child) : this.child;
    if (media.size.width <= widest + 120) return child;
    return ColoredBox(
      color: Theme.of(context).extension<MycaPalette>()?.sunken ?? Palette.sunken,
      child: Center(
        child: SizedBox(
          width: widest,
          child: MediaQuery(
            data: media.copyWith(size: Size(widest, media.size.height)),
            child: child,
          ),
        ),
      ),
    );
  }
}

class AppGate extends StatelessWidget {
  const AppGate({super.key});

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final snapshot = state.snapshot;
    if (state.loading && snapshot == null) {
      return const Scaffold(body: Center(child: BrandMark(size: 72)));
    }
    final malaysia = state.edition == 'MY';
    if (!state.welcomed) return malaysia ? const MyWelcomeScreen() : const WelcomeScreen();
    final cloud = state.cloud;
    if (cloud != null && !cloud.signedIn) return const PhoneSignInScreen();
    if (cloud != null && cloud.needsConsent) return const PrivacyNoticeScreen();
    if (cloud != null && cloud.needsName) return const NameScreen();
    if (cloud != null && !cloud.ready) return malaysia ? const MySetupScreen() : const BusinessSetupScreen();
    if (snapshot == null) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(28),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const BrandMark(size: 56),
                const SizedBox(height: 24),
                Text(
                  malaysia ? MyStrings.of(context).outOfReach : indiaLang(context) != 'en' ? inText(context, 'MyCA is out of reach') : UaeStrings.of(context).outOfReach,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                Text(UaeStrings.of(context).cloudSaid(state.error), textAlign: TextAlign.center),
                const SizedBox(height: 24),
                FilledButton(
                  onPressed: state.refresh,
                  child: Text(malaysia ? MyStrings.of(context).tryAgain : UaeStrings.of(context).tryAgain),
                ),
              ],
            ),
          ),
        ),
      );
    }
    if (snapshot.activeUser == null) return SignInScreen(snapshot: snapshot);
    if (snapshot.company.household) return UsReturnHomeScreen(snapshot: snapshot);
    if (malaysia || snapshot.company.country == 'MY') return MyHomeScreen(snapshot: snapshot);
    if (!state.migrated) return MigrationFlow(snapshot: snapshot);
    return HomeScreen(snapshot: snapshot);
  }
}
