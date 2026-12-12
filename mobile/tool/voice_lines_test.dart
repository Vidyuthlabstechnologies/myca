import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/main.dart';
import 'package:myca/mascot/guide_lines.dart';
import 'package:myca/tour/tour.dart';

import '../test/fake_api.dart';

void main() {
  testWidgets('export every fixed line Bahi speaks', (tester) async {
    final out = <String, List<String>>{};
    for (final language in guideLanguages) {
      final lines = <String>{...language.lines.values.where((line) => line.isNotEmpty)};
      final state = testState(FakeMycaApi(signedIn: true), onboarded: false);
      await state.setLanguage(language.code);
      await tester.pumpWidget(MycaApp(state: state));
      await tester.pumpAndSettle();
      final context = tester.element(find.byType(Scaffold).first);
      for (final step in tourSteps) {
        lines.add(step.say(context));
      }
      out[language.code] = lines.toList();
    }
    File('build/voice_lines.json')
      ..createSync(recursive: true)
      ..writeAsStringSync(const JsonEncoder.withIndent(' ').convert(out));
  });
}
