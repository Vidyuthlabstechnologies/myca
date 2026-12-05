import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myca/api/models.dart';
import 'package:myca/app_state.dart';
import 'package:myca/india/india_strings.dart' show inLine;
import 'package:myca/main.dart';
import 'package:myca/notifications.dart';
import 'package:myca/registers.dart';
import 'package:myca/screens/ask_screen.dart';
import 'package:myca/screens/books_check_screen.dart';
import 'package:myca/theme.dart';
import 'package:myca_design/myca_design.dart' show MycaDesign;

import 'fake_api.dart';

Invoice sale(String id, String date, String party, {String status = 'posted'}) =>
    Invoice.fromJson({'id': id, 'date': date, 'partyName': party, 'total': 100, 'status': status});

Expense spent(String id, String date, String head) =>
    Expense.fromJson({'id': id, 'date': date, 'head': head, 'headName': head, 'amount': 100});

Future<void> tall(WidgetTester tester, Widget app) async {
  tester.view.physicalSize = const Size(800, 4000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(app);
  await tester.pumpAndSettle();
}

void main() {
  test('a backdated invoice does not become a customer\'s latest entry', () {
    final parties = partiesOf([
      sale('INV-0001', '2026-10-24', 'Kiran Stores'),
      sale('INV-0002', '2026-11-21', 'Meena Textiles'),
      sale('INV-0003', '2026-12-03', 'Kiran Stores'),
      sale('INV-0004', '2026-10-15', 'Kiran Stores'),
    ]);
    expect(parties.map((party) => party.name), ['Kiran Stores', 'Meena Textiles']);
    expect(parties.first.latest!.id, 'INV-0003');
  });

  test('entries on the same day keep the one posted last as latest', () {
    final party = partiesOf([sale('INV-0001', '2026-12-03', 'Kiran Stores'), sale('INV-0002', '2026-12-03', 'Kiran Stores')]).single;
    expect(party.latest!.id, 'INV-0002');
  });

  test('unpaid invoices are offered oldest first, whenever they were posted', () {
    final party = partiesOf([sale('INV-0001', '2026-11-20', 'Kiran Stores'), sale('INV-0002', '2026-10-15', 'Kiran Stores')]).single;
    expect(party.unpaid.map((doc) => doc.id), ['INV-0002', 'INV-0001']);
  });

  test('a backdated expense does not become a head\'s latest entry', () {
    final threads = headThreadsOf([
      spent('EXP-0001', '2026-11-28', 'rent'),
      spent('EXP-0002', '2026-11-01', 'fuel'),
      spent('EXP-0003', '2026-09-28', 'rent'),
    ]);
    expect(threads.map((thread) => thread.code), ['rent', 'fuel']);
    expect(threads.first.latest.id, 'EXP-0001');
  });

  testWidgets('Home shows this week\'s periods and dates the way the rest of the app does', (tester) async {
    await tall(tester, MycaApp(state: testState(FakeMycaApi(signedIn: true))));
    expect(find.text('GSTR-1 (monthly) for September 2026'), findsOneWidget);
    expect(find.text('Due 11 Oct 2026'), findsOneWidget);
    expect(find.textContaining('2026-09'), findsNothing);
  });

  test('a due date reminder names its period in words', () {
    final due = DueItem.fromJson({'kind': 'filing', 'when': '2026-10-11', 'title': 'GSTR-1 (monthly) for 2026-09', 'detail': 'Due 2026-10-11'})!;
    expect(due.title, 'GSTR-1 (monthly) for September 2026');
    expect(due.detail, 'Due 11 Oct 2026');
    expect(due.key, 'filing:GSTR-1 (monthly) for 2026-09:2026-10-11');
  });

  testWidgets('Books check shows each explanation in full', (tester) async {
    final state = testState(FakeMycaApi(signedIn: true));
    await state.refresh();
    await tall(tester, MaterialApp(home: AppScope(state: state, child: const BooksCheckScreen())));
    final detail = tester.widget<Text>(find.text('Tax of ₹100.00 on INV-0009.'));
    expect(detail.maxLines, isNull);
    expect(detail.overflow, isNull);
  });

  testWidgets('coming back from the chat does not reopen the keyboard over Home', (tester) async {
    await tall(tester, MycaApp(state: testState(FakeMycaApi(signedIn: true))));
    await tester.tap(find.byType(TextField));
    await tester.enterText(find.byType(TextField), 'who owes me');
    await tester.pump();
    await tester.tap(find.byTooltip('Send'));
    await tester.pumpAndSettle();
    expect(find.byType(AskScreen), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.byType(AskScreen), findsNothing);
    expect(tester.testTextInput.isVisible, isFalse);
    expect(tester.widget<EditableText>(find.byType(EditableText)).focusNode.hasFocus, isFalse);
  });

  testWidgets('a long field hint or error wraps instead of being cut off', (tester) async {
    tester.view.physicalSize = const Size(420, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    const rule = 'Lower case English letters, numbers and hyphens, from 3 to 40 of them';
    const problem = 'That link name is already taken by another shop, so choose a different one';
    for (final theme in [mycaTheme(), mycaTheme(Brightness.dark), MycaDesign.forFlavor('uk').light]) {
      await tester.pumpWidget(MaterialApp(theme: theme, home: const Scaffold(body: Column(children: [
        TextField(maxLength: 40, decoration: InputDecoration(helperText: rule)),
        TextField(decoration: InputDecoration(errorText: problem)),
      ]))));
      await tester.pumpAndSettle();
      for (final words in const [rule, problem]) {
        expect(tester.renderObject<RenderParagraph>(find.text(words)).didExceedMaxLines, isFalse, reason: words);
      }
    }
  });

  test('Hindi names the buttons it points to the way they are labelled', () {
    const none = 'No open questions. Use "Ask my CA" on an invoice, a flagged item or a month\'s review; MyCA attaches the details.';
    const seen = 'Your CA sees these in MyCA once you have invited them from People.';
    expect(inLine('hi', none), contains('"${inLine('hi', 'Ask my CA')}"'));
    expect(inLine('hi', seen), contains('"${inLine('hi', 'People')}"'));
  });
}
