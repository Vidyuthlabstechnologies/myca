import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/models.dart';
import '../tour/tour_voice.dart';
import 'guide_lines.dart';
import 'guide_source.dart';
import 'mouth_driver.dart';

abstract class GuideStore {
  Future<String> loadLanguage();
  Future<void> saveLanguage(String code);
}

class MemoryGuideStore implements GuideStore {
  String saved = '';

  @override
  Future<String> loadLanguage() async => saved;

  @override
  Future<void> saveLanguage(String code) async => saved = code;
}

class DeviceGuideStore implements GuideStore {
  const DeviceGuideStore();

  static const _key = 'guide.language';

  @override
  Future<String> loadLanguage() async => (await SharedPreferences.getInstance()).getString(_key) ?? '';

  @override
  Future<void> saveLanguage(String code) async => (await SharedPreferences.getInstance()).setString(_key, code);
}

const guideScreenIds = <String, String>{
  'HomeScreen': 'home',
  'CounterSaleScreen': 'counter',
  'PartyScreen': 'party',
  'RegisterScreen': 'register',
  'InvoiceScreen': 'invoice',
  'ExpensesScreen': 'expenses',
  'ExpenseScreen': 'expenses',
  'TaxesScreen': 'taxes',
  'SalesTaxScreen': 'taxes',
  'GstPortalScreen': 'filing',
  'RecordFilingScreen': 'filing',
  'GstPaymentScreen': 'filing',
  'BooksCheckScreen': 'booksCheck',
  'AskScreen': 'ask',
  'RemindersScreen': 'reminders',
  'ReportsScreen': 'reports',
  'BankScreen': 'bank',
  'StatementsScreen': 'bank',
  'PeopleScreen': 'people',
  'EmployeesScreen': 'employees',
  'PayrollScreen': 'employees',
  'PlanScreen': 'plan',
  'BusinessSetupScreen': 'setup',
  'BillCaptureScreen': 'billCapture',
  'WelcomeScreen': 'welcome',
  'PhoneSignInScreen': 'signIn',
  'SignInScreen': 'signIn',
  'PrivacyNoticeScreen': 'privacy',
  'NameScreen': 'name',
};

String guideScreenAt(Element root) {
  var found = 'other';
  void visit(Element element) {
    final widget = element.widget;
    if (widget is Offstage && widget.offstage) return;
    final id = guideScreenIds[widget.runtimeType.toString()];
    if (id != null) found = id;
    element.debugVisitOnstageChildren(visit);
  }

  root.debugVisitOnstageChildren(visit);
  return found;
}

Map<String, Object?> guideFacts(Snapshot? snapshot) {
  if (snapshot == null) return const {};
  final customers = {for (final invoice in snapshot.invoices) invoice.partyName.trim().toLowerCase()}..remove('');
  return {
    'invoices': snapshot.invoices.length,
    'purchases': snapshot.purchases.length,
    'expenses': snapshot.expenses.length,
    'customers': customers.length,
    'hasGstin': snapshot.company.gstin.trim().isNotEmpty,
  };
}

String guideNextLine(String screen, Map<String, Object?> facts) {
  final invoices = (facts['invoices'] as int?) ?? 0;
  final expenses = (facts['expenses'] as int?) ?? 0;
  final hasGstin = facts['hasGstin'] == true;
  if (screen == 'home') {
    if (facts.isEmpty) return 'screen.home';
    if (invoices == 0) return 'next.firstSale';
    if (expenses == 0) return 'next.firstExpense';
    if (!hasGstin) return 'next.setupGst';
    return 'next.seeTaxes';
  }
  return 'screen.$screen';
}

class GuideController extends ChangeNotifier {
  GuideController({
    required this.voice,
    required this.currentScreen,
    required this.currentFacts,
    required this.appLanguage,
    required this.source,
    GuideStore? store,
    this.askTimeout = const Duration(seconds: 6),
  }) : _store = store ?? MemoryGuideStore();

  final TourVoice voice;
  final String Function() currentScreen;
  final Map<String, Object?> Function() currentFacts;
  final String Function() appLanguage;
  final GuideSource? Function() source;
  final GuideStore _store;
  final Duration askTimeout;
  final mouth = MouthDriver();

  bool open = false;
  bool loading = false;
  bool muted = false;
  bool hidden = false;
  bool voiceUnavailable = false;
  bool greeted = false;
  String say = '';
  String screen = 'other';
  String languageChoice = '';
  Offset? dragged;
  int _turn = 0;

  String get language => guideLanguage(languageChoice.isNotEmpty ? languageChoice : appLanguage()).code;

  Future<void> start() async {
    String saved;
    try {
      saved = await _store.loadLanguage();
    } on Object {
      return;
    }
    if (languageChoice.isEmpty && saved.isNotEmpty) {
      languageChoice = saved;
      notifyListeners();
    }
  }

  Future<void> setLanguage(String code) async {
    languageChoice = code;
    try {
      await _store.saveLanguage(code);
    } on Object {
      languageChoice = code;
    }
    notifyListeners();
    if (open) await ask();
  }

  Future<void> toggle() => open ? close() : ask();

  Future<void> close() async {
    _turn++;
    open = false;
    loading = false;
    mouth.stop();
    unawaited(voice.stop());
    notifyListeners();
  }

  void hide(bool value) {
    if (hidden == value) return;
    hidden = value;
    notifyListeners();
  }

  void setMuted(bool value) {
    muted = value;
    if (muted) {
      mouth.stop();
      unawaited(voice.stop());
    }
    notifyListeners();
  }

  Future<void> ask({String question = ''}) async {
    final turn = ++_turn;
    final lang = language;
    screen = currentScreen();
    final facts = currentFacts();
    open = true;
    loading = true;
    mouth.stop();
    unawaited(voice.stop());
    final line = guideNextLine(screen, facts);
    final scripted = guideLine(lang, line);
    final intro = greeted ? '' : '${guideLine(lang, 'ui.greet')} ';
    greeted = true;
    say = '$intro$scripted'.trim();
    notifyListeners();
    String? model;
    final remote = source();
    if (remote != null) {
      try {
        model = await remote.guide(lang: lang, screen: screen, facts: facts, question: question).timeout(askTimeout);
      } on Object {
        model = null;
      }
    }
    if (turn != _turn) return;
    if (model != null && model.trim().isNotEmpty) say = '$intro$model'.trim();
    loading = false;
    notifyListeners();
    await speak();
  }

  Future<void> speak() async {
    if (muted || say.isEmpty) return;
    final turn = _turn;
    final text = say;
    final lang = language;
    await Future<void>.value();
    mouth.stop();
    final state = await voice.speak(text, lang);
    if (turn != _turn) return;
    final gone = state == TourVoiceState.unavailable;
    if (gone != voiceUnavailable) {
      voiceUnavailable = gone;
      notifyListeners();
    }
    if (!gone) mouth.begin(text, timing: voice is VoiceTiming ? voice as VoiceTiming : null);
  }

  void drag(Offset to) {
    dragged = to;
    notifyListeners();
  }

  @override
  void dispose() {
    mouth.dispose();
    super.dispose();
  }
}
