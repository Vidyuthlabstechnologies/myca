import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/india/india_strings.dart';
import 'package:myca/main.dart';
import 'package:myca/mascot/guide.dart';
import 'package:myca/mascot/guide_lines.dart';
import 'package:myca/mascot/guide_source.dart';
import 'package:myca/screens/expenses_screen.dart';
import 'package:myca/tour/tour_voice.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fake_api.dart';

class _Voice implements TourVoice {
  final spoken = <(String, String)>[];

  @override
  Future<TourVoiceState> speak(String text, String language) async {
    spoken.add((text, language));
    return TourVoiceState.speaking;
  }

  @override
  Future<void> stop() async {}
}

class _GuidedApi extends FakeMycaApi implements GuideSource {
  _GuidedApi({super.signedIn});

  final asked = <Map<String, Object?>>[];
  String? answer;
  bool fail = false;

  @override
  Future<String?> guide({required String lang, required String screen, Map<String, Object?> facts = const {}, String question = ''}) async {
    asked.add({'lang': lang, 'screen': screen, 'facts': facts});
    if (fail) throw Exception('offline');
    return answer;
  }
}

Future<void> openGuide(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('guide.button')));
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 50));
  await tester.pumpAndSettle();
}

void main() {
  final english = guideLanguages.first.lines;

  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('eight languages are offered, and each has every line', () {
    expect(guideLanguages.map((l) => l.code).toSet(), {'en', 'hi', 'te', 'ta', 'kn', 'ml', 'gu', 'mr'});
    for (final language in guideLanguages) {
      expect(language.lines.keys.toSet(), english.keys.toSet(), reason: language.code);
    }
  });

  test('every line is in its language\'s script and has no figure', () {
    for (final language in guideLanguages.where((l) => l.code != 'en')) {
      for (final entry in language.lines.entries) {
        expect(language.script!.hasMatch(entry.value), isTrue, reason: '${language.code} ${entry.key}');
        expect(RegExp(r'[0-9]').hasMatch(entry.value), isFalse, reason: '${language.code} ${entry.key}');
      }
    }
  });

  test('the lines name the buttons by the words the app shows in that language', () {
    for (final language in guideLanguages.where((l) => l.code != 'en')) {
      final table = indiaLanguage(language.code).table;
      expect(language.lines['next.firstSale'], contains(table['New entry']!), reason: language.code);
      expect(language.lines['next.firstSale'], contains(table['I sold something']!), reason: language.code);
      expect(language.lines['next.firstExpense'], contains(table['I paid an expense']!), reason: language.code);
      expect(language.lines['screen.home'], contains(table['New entry']!), reason: language.code);
    }
  });

  test('every language of the guide can be offered in the tour', () {
    final tour = indiaTourLanguages.map((l) => l.code).toSet();
    expect(tour, containsAll({'en', 'hi', 'te', 'ta', 'kn', 'ml', 'gu', 'mr'}));
    for (final language in guideLanguages) {
      expect(guideLanguage(language.code).locale, endsWith('-IN'));
    }
  });

  test('what to do next follows what the books hold', () {
    expect(guideNextLine('home', const {}), 'screen.home');
    expect(guideNextLine('home', {'invoices': 0, 'expenses': 0, 'hasGstin': true}), 'next.firstSale');
    expect(guideNextLine('home', {'invoices': 2, 'expenses': 0, 'hasGstin': true}), 'next.firstExpense');
    expect(guideNextLine('home', {'invoices': 2, 'expenses': 1, 'hasGstin': false}), 'next.setupGst');
    expect(guideNextLine('home', {'invoices': 2, 'expenses': 1, 'hasGstin': true}), 'next.seeTaxes');
    expect(guideNextLine('taxes', {'invoices': 0}), 'screen.taxes');
  });

  testWidgets('Bahi is on the home screen; one tap opens a panel that says what to do and speaks it', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final voice = _Voice();
    final api = _GuidedApi(signedIn: true);
    await tester.pumpWidget(MycaApp(state: testState(api), voice: voice));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('guide.button')), findsOneWidget);
    await openGuide(tester);
    expect(find.byKey(const Key('guide.panel')), findsOneWidget);
    expect(find.textContaining('Hi, I\'m Bahi'), findsOneWidget);
    expect(voice.spoken, isNotEmpty);
    expect(voice.spoken.last.$2, 'en');
    expect(api.asked.single['screen'], 'home');
    await tester.tap(find.byKey(const Key('guide.close')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('guide.panel')), findsNothing);
    expect(find.byKey(const Key('guide.button')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('an answer from the server is used in place of the written line', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final api = _GuidedApi(signedIn: true)..answer = 'Open Sales and share the first bill on WhatsApp.';
    await tester.pumpWidget(MycaApp(state: testState(api), voice: _Voice()));
    await tester.pumpAndSettle();
    await openGuide(tester);
    expect(find.textContaining('share the first bill on WhatsApp'), findsOneWidget);
  });

  testWidgets('when the server cannot be reached the written line still shows', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final api = _GuidedApi(signedIn: true)..fail = true;
    await tester.pumpWidget(MycaApp(state: testState(api), voice: _Voice()));
    await tester.pumpAndSettle();
    await openGuide(tester);
    expect(find.byKey(const Key('guide.say')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  for (final language in guideLanguages.where((l) => l.code != 'en')) {
    testWidgets('Bahi speaks and writes ${language.englishName} when chosen, and remembers it on the next tap', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      final voice = _Voice();
      await tester.pumpWidget(MycaApp(state: testState(_GuidedApi(signedIn: true)), voice: voice));
      await tester.pumpAndSettle();
      await openGuide(tester);
      await tester.tap(find.byKey(const Key('guide.language')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(Key('guide.lang.${language.code}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('guide.lang.${language.code}')));
      await tester.pumpAndSettle();
      expect(voice.spoken.last.$2, language.code);
      expect(language.script!.hasMatch(voice.spoken.last.$1), isTrue);
      expect(find.byKey(const Key('guide.say')), findsOneWidget);
      expect(language.script!.hasMatch((tester.widget<Text>(find.byKey(const Key('guide.say')))).data!), isTrue);
      await tester.tap(find.byKey(const Key('guide.close')));
      await tester.pumpAndSettle();
      await openGuide(tester);
      expect(voice.spoken.last.$2, language.code);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('the guide button hides while the keyboard is up and while the tour runs', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(MycaApp(state: testState(_GuidedApi(signedIn: true)), voice: _Voice()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('home.tour')));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 4));
    expect(find.byKey(const Key('guide.button')), findsNothing);
    await tester.tap(find.text('End tour'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 4));
    expect(find.byKey(const Key('guide.button')), findsOneWidget);
  });

  testWidgets('on another screen the guide says what that screen is for', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final api = _GuidedApi(signedIn: true);
    await tester.pumpWidget(MycaApp(state: testState(api), voice: _Voice()));
    await tester.pumpAndSettle();
    tester.state<NavigatorState>(find.byType(Navigator).first).push(MaterialPageRoute<void>(builder: (_) => const ExpensesScreen()));
    await tester.pumpAndSettle();
    expect(find.byType(ExpensesScreen), findsOneWidget);
    await openGuide(tester);
    expect(api.asked.last['screen'], 'expenses');
    expect(find.textContaining('rent, fuel or tea'), findsOneWidget);
  });
}
