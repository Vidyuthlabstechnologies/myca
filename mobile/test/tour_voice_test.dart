import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/india/india_strings.dart';
import 'package:myca/main.dart';
import 'package:myca/tour/tour_voice.dart';

import 'fake_api.dart';

class FakeVoice implements TourVoice {
  FakeVoice({this.state = TourVoiceState.speaking});

  final TourVoiceState state;
  final spoken = <(String, String)>[];
  int stops = 0;

  @override
  Future<TourVoiceState> speak(String text, String language) async {
    spoken.add((text, language));
    return state;
  }

  @override
  Future<void> stop() async => stops += 1;
}

Future<void> startTour(WidgetTester tester, FakeVoice voice, {String language = ''}) async {
  final state = testState(FakeMycaApi(signedIn: true), onboarded: false);
  if (language.isNotEmpty) await state.setLanguage(language);
  await tester.pumpWidget(MycaApp(state: state, voice: voice));
  await tester.pumpAndSettle();
  final start = find.text(inLine(language.isEmpty ? 'en' : language, 'Take a 2-minute tour first'));
  await tester.ensureVisible(start);
  await tester.pumpAndSettle();
  await tester.tap(start);
  await tester.pumpAndSettle();
  await tester.pump(const Duration(seconds: 4));
}

void main() {
  testWidgets('the mascot reads each step aloud in English when the app is in English', (tester) async {
    final voice = FakeVoice();
    await startTour(tester, voice);
    expect(voice.spoken, isNotEmpty);
    expect(voice.spoken.first.$1, contains('Namaste!'));
    expect(voice.spoken.first.$2, 'en');
    await tester.tap(find.text('Show me around'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 4));
    expect(voice.spoken.last.$1, contains('day at a glance'));
  });

  testWidgets('in Hindi the voice speaks the Hindi line, with the English words the screen shows', (tester) async {
    final voice = FakeVoice();
    await startTour(tester, voice, language: 'hi');
    expect(voice.spoken.first.$2, 'hi');
    expect(RegExp(r'[ऀ-ॿ]').hasMatch(voice.spoken.first.$1), isTrue);
    expect(find.textContaining(voice.spoken.first.$1.substring(0, 10)), findsWidgets, reason: 'what is heard is what is written');
  });

  testWidgets('muting stops the voice at once and unmuting reads the step again', (tester) async {
    final voice = FakeVoice();
    await startTour(tester, voice);
    final before = voice.spoken.length;
    await tester.tap(find.byKey(const Key('tour.voice')));
    await tester.pumpAndSettle();
    expect(voice.stops, greaterThan(0));
    await tester.tap(find.byKey(const Key('tour.voice')));
    await tester.pumpAndSettle();
    expect(voice.spoken.length, before + 1);
  });

  testWidgets('with no voice on the phone the tour says so and carries on with captions', (tester) async {
    final voice = FakeVoice(state: TourVoiceState.unavailable);
    await startTour(tester, voice);
    expect(find.byKey(const Key('tour.voice.none')), findsOneWidget);
    expect(find.textContaining('Namaste!'), findsOneWidget);
  });

  testWidgets('on a small phone with large text nothing overflows and the buttons stay reachable', (tester) async {
    tester.view.physicalSize = const Size(320 * 3, 568 * 3);
    tester.view.devicePixelRatio = 3;
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
      tester.platformDispatcher.clearTextScaleFactorTestValue();
    });
    final voice = FakeVoice();
    await startTour(tester, voice, language: 'hi');
    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('tour.voice')), findsOneWidget);
  });

  for (final code in ['hi', 'mr', 'ta', 'te', 'kn', 'ml']) {
    testWidgets('choosing $code in the tour makes the mascot write and speak it, without changing the app language', (tester) async {
      final voice = FakeVoice();
      await startTour(tester, voice);
      await tester.tap(find.byKey(const Key('tour.language')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(Key('tour.lang.$code')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('tour.lang.$code')));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 4));
      expect(voice.spoken.last.$2, code);
      expect(voice.spoken.last.$1, isNot(contains('Namaste')));
      expect(indiaLanguage(code).script!.hasMatch(voice.spoken.last.$1), isTrue);
      expect(find.textContaining(voice.spoken.last.$1.substring(0, 8)), findsWidgets);
      expect(tester.takeException(), isNull);
    });
  }
}
