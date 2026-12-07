import 'dart:async';

import 'package:flutter/material.dart';

import '../api/models.dart';
import '../api/myca_api.dart';
import '../app_services.dart';
import '../app_state.dart';
import '../india/india_strings.dart';
import 'package:myca_design/myca_design.dart' show Bahi, BahiMood;
import '../registers.dart';
import '../screens/ask_screen.dart';
import '../screens/books_check_screen.dart';
import '../screens/expenses_screen.dart';
import '../screens/party_screen.dart';
import '../screens/reminders_screen.dart';
import '../screens/reports_screen.dart';
import '../screens/taxes_screen.dart';
import 'sample_books_api.dart';
import '../mascot/guide_lines.dart';
import '../mascot/mouth_driver.dart';
import 'tour_voice.dart';

enum TourWait { next, sale, posted }

enum TourPlace { top, bottom, aboveInput }

class TourStep {
  const TourStep({
    required this.mood,
    required this.say,
    this.wait = TourWait.next,
    this.place = TourPlace.bottom,
    this.open,
    this.showMe,
    this.nextLabel = _next,
  });

  final BahiMood mood;

  final String Function(BuildContext context) say;
  final TourWait wait;
  final TourPlace place;
  final Widget Function()? open;
  final Widget Function()? showMe;
  final String Function(BuildContext context) nextLabel;
}

String _next(BuildContext context) => inText(context, 'Next');

const sampleCustomer = 'Gujarat Weaves';
const sampleCustomerGstin = '24AAACG1234F1Z5';

Widget _saleComposer() => const PartyScreen(
  kind: RegisterKind.sales,
  partyName: sampleCustomer,
  partyGstin: sampleCustomerGstin,
  openComposer: true,
);

final tourSteps = <TourStep>[
  TourStep(
    mood: BahiMood.wave,
    say: (c) => inFormat(c, 'Namaste! I\'m {name}. This is Nalanda Textiles, a sample shop. Everything here is pretend, so tap anything you like. Your own books are not touched.', {'name': Bahi.name}),
    nextLabel: (c) => inText(c, 'Show me around'),
  ),
  TourStep(
    mood: BahiMood.thinking,
    say: (c) => inText(c, 'The top card is your day at a glance: GST you owe this month, and anything that needs you before a filing.'),
  ),
  TourStep(
    mood: BahiMood.happy,
    say: (c) => inFormat(c, 'Let\'s log a sale. Tap New entry, then I sold something, and pick {customer}.', {'customer': sampleCustomer}),
    wait: TourWait.sale,
    place: TourPlace.top,
    showMe: _saleComposer,
  ),
  TourStep(
    mood: BahiMood.thinking,
    say: (c) => inText(c, 'Type an amount, say 8000, choose 18% GST, then tap Preview. MyCA works out the tax.'),
    wait: TourWait.sale,
    place: TourPlace.top,
    showMe: _saleComposer,
  ),
  TourStep(
    mood: BahiMood.happy,
    say: (c) => inText(c, 'This is only a preview. Nothing reaches your books until you tap Post it.'),
    wait: TourWait.posted,
    place: TourPlace.top,
  ),
  TourStep(
    mood: BahiMood.celebrate,
    say: (c) => inText(c, 'Posted! The invoice is in the customer\'s thread, and GST is already counted for this month.'),
    place: TourPlace.top,
  ),
  TourStep(
    mood: BahiMood.thinking,
    say: (c) => inText(c, 'Here is what you owe. Tax on sales, less credit on purchases, and the due date for each filing.'),
    open: () => const TaxesScreen(),
  ),
  TourStep(
    mood: BahiMood.happy,
    say: (c) => inText(c, 'Rent, fuel, tea for the staff: log expenses here. MyCA picks the head and tells you why.'),
    open: () => const ExpensesScreen(),
  ),
  TourStep(
    mood: BahiMood.worried,
    say: (c) => inText(c, 'When something looks off, like a bank line that matches nothing, it shows up here with the reason.'),
    open: () => const BooksCheckScreen(),
  ),
  TourStep(
    mood: BahiMood.happy,
    say: (c) => guideLine(indiaLang(c), 'tour.reminders'),
    open: () => const RemindersScreen(),
  ),
  TourStep(
    mood: BahiMood.thinking,
    say: (c) => guideLine(indiaLang(c), 'tour.reports'),
    open: () => const ReportsScreen(),
  ),
  TourStep(
    mood: BahiMood.happy,
    say: (c) => inText(c, 'And you can just ask, in English or Hinglish. Try "Who owes me?"'),
    open: () => const AskScreen(first: 'How is business?'),
    place: TourPlace.aboveInput,
  ),
  TourStep(
    mood: BahiMood.wave,
    say: (c) => guideLine(indiaLang(c), 'tour.helper'),
    place: TourPlace.aboveInput,
  ),
  TourStep(
    mood: BahiMood.celebrate,
    say: (c) => inText(c, 'That\'s MyCA! Ready to set up your own books? It takes about two minutes.'),
    place: TourPlace.aboveInput,
    nextLabel: (c) => inText(c, 'Start my books'),
  ),
];

class _TourStore implements OnboardingStore {
  @override
  Future<bool> welcomed() async => true;
  @override
  Future<void> markWelcomed() async {}
  @override
  Future<bool> migrated() async => true;
  @override
  Future<void> markMigrated() async {}
  @override
  Future<bool> lockEnabled() async => false;
  @override
  Future<void> setLockEnabled(bool enabled) async {}
}

class TourApi implements MycaApi {
  TourApi(this.books, this.onEvent);

  final SampleBooksApi books;
  final void Function(String event, String name) onEvent;

  @override
  Future<Snapshot> snapshot() => books.snapshot();
  @override
  Future<SignInResult> signIn(String userId, String pin) => books.signIn(userId, pin);
  @override
  Future<void> signOut() async {}
  @override
  Future<ChatReply> chat(String message, {String lang = 'en'}) =>
      books.chat(message, lang: lang);
  @override
  Future<ChatReply> propose(String name, Map<String, Object?> args) async {
    final reply = await books.propose(name, args);
    onEvent('propose', name);
    return reply;
  }

  @override
  Future<ChatReply> confirm(String token) async {
    final reply = await books.confirm(token);
    onEvent('confirm', books.proposals.isEmpty ? '' : books.proposals.last.tool);
    return reply;
  }

  @override
  Future<ChatReply> discard() => books.discard();
  @override
  Future<Object?> query(String name, [Map<String, Object?> args = const {}]) => books.query(name, args);
  @override
  Future<String> upload(String name, String content) => books.upload(name, content);
  @override
  Future<ToolOutcome> updateCompany({required String name, String gstin = ''}) async =>
      ToolOutcome.fromJson({'ok': false, 'error': 'The sample business cannot be renamed.'});
}

class TourController extends ChangeNotifier {
  TourController({required this.navigator, this.onFinished, this.onFailed, this.languageChoice, TourVoice? voice, DateTime Function()? now, Future<bool> Function(String text)? shareText})
    : voice = voice ?? DeviceTourVoice(),
      _now = now ?? (() => DateTime(2026, 10, 5, 10, 30)),
      _shareText = shareText ?? _noShare;

  static Future<bool> _noShare(String text) async => false;

  final GlobalKey<NavigatorState> navigator;
  final ValueNotifier<String>? languageChoice;
  final TourVoice voice;
  final mouth = MouthDriver();
  bool muted = false;
  String? language;
  bool hidden = false;
  int popups = 0;
  bool get sheetOpen => popups > 0;
  final coachReach = ValueNotifier<double>(0);
  bool get coachBelow => coaching && !hidden && !sheetOpen && step.place != TourPlace.top;
  bool voiceUnavailable = false;
  final Future<void> Function(bool startBooks)? onFinished;
  final VoidCallback? onFailed;
  final DateTime Function() _now;
  final Future<bool> Function(String text) _shareText;
  late final observer = _TourObserver(this);

  AppState? sample;
  int index = 0;
  int _routes = 0;
  List<TourStep> _steps = tourSteps;

  bool get active => sample != null;
  bool get coaching => active && _steps.isNotEmpty;
  TourStep get step => _steps[index];
  int get count => _steps.length;

  Future<void> startSandbox({required String country, ValueNotifier<String>? languageChoice}) async {
    if (active) return;
    navigator.currentState?.popUntil((route) => route.isFirst);
    index = 0;
    _routes = 0;
    _steps = const [];
    final books = SampleBooksApi(signedIn: true)
      ..country = country.toUpperCase()
      ..clock = _now;
    final state = AppState(
      api: TourApi(books, (_, _) {}),
      store: _TourStore(),
      pickTextFile: (_) async => null,
      now: _now,
      edition: country,
      shareText: _shareText,
      languageChoice: languageChoice,
    );
    sample = state;
    notifyListeners();
    await state.start();
  }

  Future<void> start() async {
    if (active) return;
    navigator.currentState?.popUntil((route) => route.isFirst);
    index = 0;
    _routes = 0;
    _steps = tourSteps;
    final books = SampleBooksApi(signedIn: true);
    final state = AppState(
      api: TourApi(books, _onApi),
      store: _TourStore(),
      pickTextFile: (_) async => null,
      now: _now,
      languageChoice: languageChoice,
    );
    sample = state;
    notifyListeners();
    try {
      await state.start();
    } on Object {
      await finish();
      onFailed?.call();
    }
  }

  void _onApi(String event, String name) {
    if (!coaching) return;
    if (event == 'propose' && name == 'create_invoice' && step.wait == TourWait.sale) {
      _go(tourSteps.indexWhere((s) => s.wait == TourWait.posted));
    } else if (event == 'confirm' && name == 'create_invoice' && step.wait == TourWait.posted) {
      _go(index + 1);
    }
  }

  void _routeChanged(int depth) {
    final moved = _routes != depth;
    _routes = depth;
    if (!coaching) return;
    if (index == 2 && depth > 0) {
      _go(3);
    } else if (moved) {
      notifyListeners();
    }
  }

  void _go(int to) {
    if (to < 0 || to >= count) return;
    index = to;
    notifyListeners();
  }

  Future<void> next() async {
    if (index == count - 1) return finish(startBooks: true);
    final target = step.wait == TourWait.next ? index + 1 : tourSteps.indexWhere((s) => s.open != null);
    final open = tourSteps[target].open;
    if (open != null) {
      final nav = navigator.currentState;
      nav?.popUntil((route) => route.isFirst);
      _go(target);
      unawaited(nav?.push(MaterialPageRoute<void>(builder: (_) => open())));
      return;
    }
    if (tourSteps[target].wait == TourWait.next && step.wait != TourWait.next) {
      navigator.currentState?.popUntil((route) => route.isFirst);
    }
    _go(target);
  }

  void showMe() {
    final build = step.showMe;
    if (build == null) return;
    navigator.currentState?.popUntil((route) => route.isFirst);
    unawaited(navigator.currentState?.push(MaterialPageRoute<void>(builder: (_) => build())));
  }

  void refresh() => notifyListeners();

  void hide(bool value) {
    if (hidden == value) return;
    hidden = value;
    notifyListeners();
  }

  void setLanguage(String? code) {
    if (code == language) return;
    language = code;
    mouth.stop();
    unawaited(voice.stop());
    notifyListeners();
  }

  void toggleVoice() {
    muted = !muted;
    if (muted) {
      mouth.stop();
      unawaited(voice.stop());
    }
    notifyListeners();
  }

  Future<void> speak(String text, String language) async {
    if (muted) return;
    await Future<void>.value();
    mouth.stop();
    final state = await voice.speak(text, language);
    final gone = state == TourVoiceState.unavailable;
    if (!gone && !muted) mouth.begin(text, timing: voice is VoiceTiming ? voice as VoiceTiming : null);
    if (gone != voiceUnavailable) {
      voiceUnavailable = gone;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    mouth.dispose();
    super.dispose();
  }

  Future<void> finish({bool startBooks = false}) async {
    mouth.stop();
    unawaited(voice.stop());
    language = null;
    if (!active) return;
    navigator.currentState?.popUntil((route) => route.isFirst);
    sample = null;
    _routes = 0;
    notifyListeners();
    await onFinished?.call(startBooks);
  }

  int get openScreens => _routes;
}

class _TourObserver extends NavigatorObserver {
  _TourObserver(this.tour);

  final TourController tour;
  int _depth = 0;
  int _popups = 0;

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PageRoute && previousRoute != null) _depth++;
    if (route is PopupRoute) _popups++;
    _notify();
  }

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PageRoute && _depth > 0) _depth--;
    if (route is PopupRoute && _popups > 0) _popups--;
    _notify();
  }

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PageRoute && _depth > 0) _depth--;
    if (route is PopupRoute && _popups > 0) _popups--;
    _notify();
  }

  void _notify() {
    final depth = _depth;
    final popups = _popups;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (tour.popups != popups) {
        tour.popups = popups;
        tour.refresh();
      }
      tour._routeChanged(depth);
    });
  }
}

class TourScope extends InheritedNotifier<TourController> {
  const TourScope({super.key, required TourController tour, required super.child}) : super(notifier: tour);

  static TourController? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<TourScope>()?.notifier;
}
