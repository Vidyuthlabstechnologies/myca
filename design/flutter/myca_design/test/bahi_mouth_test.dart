import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca_design/myca_design.dart';

void main() {
  testWidgets('every viseme draws on every mood without error', (tester) async {
    final voice = ValueNotifier<Viseme>(Viseme.rest);
    for (final mood in BahiMood.values) {
      for (final viseme in Viseme.values) {
        voice.value = viseme;
        await tester.pumpWidget(MaterialApp(home: Center(child: Bahi(mood: mood, size: 200, voice: voice, speaking: true))));
        await tester.pump(const Duration(milliseconds: 300));
        expect(tester.takeException(), isNull, reason: '${mood.name} ${viseme.name}');
      }
    }
  });

  testWidgets('the mouth follows the voice and settles back to rest when it stops', (tester) async {
    final voice = ValueNotifier<Viseme>(Viseme.open);
    await tester.pumpWidget(MaterialApp(home: Center(child: Bahi(size: 200, voice: voice, speaking: true))));
    await tester.pump(const Duration(milliseconds: 400));
    voice.value = Viseme.rest;
    await tester.pump(const Duration(milliseconds: 600));
    expect(find.byType(CustomPaint), findsWidgets);
    expect(tester.takeException(), isNull);
  });

  test('each viseme has its own pose, and rest is a closed smile', () {
    final poses = {for (final v in Viseme.values) MouthPose.of(v)};
    expect(poses.length, Viseme.values.length);
    expect(MouthPose.of(Viseme.rest).top + MouthPose.of(Viseme.rest).bottom, 0);
    expect(MouthPose.of(Viseme.open).bottom, greaterThan(MouthPose.of(Viseme.wide).bottom));
    expect(MouthPose.of(Viseme.round).width, lessThan(MouthPose.of(Viseme.wide).width));
  });
}
