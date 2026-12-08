import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/mascot/business_kind.dart';
import 'package:myca/mascot/business_kind_picker.dart';
import 'package:myca/mascot/explainer.dart';
import 'package:myca/mascot/explainer_launch.dart';
import 'package:myca/mascot/explainer_text.dart';
import 'package:myca/tour/tour_voice.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _Voice implements TourVoice {
  final spoken = <String>[];

  @override
  Future<TourVoiceState> speak(String text, String language) async {
    spoken.add(text);
    return TourVoiceState.speaking;
  }

  @override
  Future<void> stop() async {}
}

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('every language has every business kind and the same number of scenes', () {
    final counts = {for (final e in explainerLanguages.entries) e.key: e.value.scenes().length};
    expect(counts.values.toSet().length, 1, reason: '$counts');
    for (final e in explainerLanguages.entries) {
      expect(e.value.kinds.keys.toSet(), businessKinds.toSet(), reason: e.key);
    }
  });

  test('no scene states a figure, and the name and kind are slotted in', () {
    for (final code in explainerLanguages.keys) {
      for (final kind in businessKinds) {
        final scenes = explainerFor(kind: kind, name: 'Nalanda Textiles', language: code);
        final all = scenes.map((s) => '${s.say} ${s.marks.join(' ')}').join(' ');
        expect(RegExp(r'[0-9०-९౦-౯௦-௯೦-೯൦-൯૦-૯]').hasMatch(all), isFalse, reason: '$code/$kind');
        expect(all.contains('{'), isFalse, reason: '$code/$kind');
        expect(scenes.first.say.contains('Nalanda Textiles'), isTrue);
        expect(scenes.last.say.contains('Nalanda Textiles'), isTrue);
        expect(scenes.every((s) => s.marks.isNotEmpty), isTrue);
      }
    }
  });

  test('every story language has its button words', () {
    expect(explainerButtonLabels.keys.toSet(), explainerLanguages.keys.toSet());
    for (final labels in explainerButtonLabels.values) {
      expect(labels.length, 5);
    }
  });

  test('the kind changes the story, and an unknown language falls back to English', () {
    final shop = explainerFor(kind: 'retail', name: 'A', language: 'en');
    final food = explainerFor(kind: 'food', name: 'A', language: 'en');
    expect(shop[4].say, isNot(food[4].say));
    expect(explainerFor(kind: 'retail', name: 'A', language: 'bn')[0].say, shop[0].say);
    expect(explainerFor(kind: 'bogus', name: 'A', language: 'en')[4].say, explainerFor(kind: 'other', name: 'A', language: 'en')[4].say);
  });

  test('every India guide language has its own story, in its own script', () {
    final scripts = {'hi': r'[ऀ-ॿ]', 'mr': r'[ऀ-ॿ]', 'te': r'[ఀ-౿]', 'ta': r'[஀-௿]', 'kn': r'[ಀ-೿]', 'ml': r'[ഀ-ൿ]', 'gu': r'[઀-૿]'};
    for (final e in scripts.entries) {
      final scenes = explainerFor(kind: 'services', name: 'A', language: e.key);
      expect(scenes.length, 10);
      for (final scene in scenes) {
        expect(scene.say, matches(RegExp(e.value)), reason: '${e.key}: ${scene.say}');
      }
      expect(scenes.first.say, isNot(explainerFor(kind: 'services', name: 'A', language: 'en').first.say));
    }
    expect(explainerLanguages.keys.toSet(), {'en', 'hi', 'te', 'ta', 'kn', 'ml', 'gu', 'mr'});
  });

  test('the telugu and hindi stories are in their own script', () {
    expect(explainerFor(kind: 'food', name: 'A', language: 'te')[1].say, matches(RegExp(r'[ఀ-౿]')));
    expect(explainerFor(kind: 'food', name: 'A', language: 'hi')[1].say, matches(RegExp(r'[ऀ-ॿ]')));
  });

  test('the picked kind is kept and replayed once', () async {
    await const DeviceBusinessKindStore().save(const BusinessProfile(kind: 'food', name: 'Chai Point'));
    final back = await const DeviceBusinessKindStore().load();
    expect(back?.kind, 'food');
    expect(back?.played, isFalse);
    await const DeviceBusinessKindStore().save(back!.copyWith(played: true));
    expect((await const DeviceBusinessKindStore().load())?.played, isTrue);
  });

  testWidgets('bahi asks the kind and each chip reports its id', (tester) async {
    String? chosen;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(child: BusinessKindPicker(value: chosen, onChanged: (id) => chosen = id)))));
    expect(find.text(explainerLanguages['en']!.ask), findsOneWidget);
    await tester.ensureVisible(find.byKey(const Key('setup.kind.food')));
    await tester.tap(find.byKey(const Key('setup.kind.food')));
    expect(chosen, 'food');
  });

  testWidgets('the explainer speaks each scene, lights the parts, and finishes', (tester) async {
    final voice = _Voice();
    final scenes = explainerFor(kind: 'retail', name: 'Nalanda Textiles', language: 'en');
    await tester.pumpWidget(MaterialApp(home: ExplainerScreen(scenes: scenes, voice: voice, language: 'en')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(voice.spoken.first, scenes.first.say);
    expect(find.text('Nalanda Textiles'), findsWidgets);
    await tester.tap(find.byKey(const Key('explainer.next')));
    await tester.pump(const Duration(milliseconds: 400));
    expect(voice.spoken.length, 2);
    for (var i = 0; i < 5; i++) {
      await tester.tap(find.byKey(const Key('explainer.next')));
      await tester.pump(const Duration(milliseconds: 400));
    }
    expect(find.byKey(const Key('explainer.rows.6')), findsOneWidget);
    for (var i = 0; i < scenes.length; i++) {
      await tester.pump(const Duration(seconds: 30));
    }
    expect(find.text('Start my books'), findsOneWidget);
    expect(find.byKey(const Key('explainer.replay')), findsOneWidget);
    await tester.tap(find.byKey(const Key('explainer.replay')));
    await tester.pump(const Duration(milliseconds: 100));
    expect(voice.spoken.last, scenes.first.say);
    await tester.pumpWidget(const SizedBox());
  });
}
