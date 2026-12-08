import 'package:flutter/material.dart';
import 'package:myca_design/myca_design.dart' show BahiMood;

import 'business_kind.dart';
import 'explainer_ta.dart';
import 'explainer_kn.dart';
import 'explainer_ml.dart';
import 'explainer_gu.dart';
import 'explainer_mr.dart';

/// One scene of the personalised explainer. Words are templates: `{name}` is the
/// business name, `{kind}` what sort of business, `{sell}` what it sells, `{tip}` the
/// line for that sort of business. No figure is ever spoken: nothing here is computed.
class ExplainerScene {
  const ExplainerScene({required this.mood, required this.icon, required this.say, required this.marks});

  final BahiMood mood;
  final IconData icon;
  final String say;

  /// The parts lit up one by one while Bahi speaks.
  final List<String> marks;
}

class KindWords {
  const KindWords({required this.label, required this.kind, required this.sell, required this.tip, required this.marks});

  /// The chip the owner taps.
  final String label;
  final String kind;
  final String sell;
  final String tip;
  final List<String> marks;
}

class ExplainerLanguage {
  const ExplainerLanguage({required this.ask, required this.askHint, required this.kinds, required this.scenes});

  /// What Bahi says when it asks the type of business.
  final String ask;
  final String askHint;
  final Map<String, KindWords> kinds;
  final List<ExplainerScene> Function() scenes;
}

const _mood = BahiMood.happy;

const explainerLanguages = <String, ExplainerLanguage>{'en': _en, 'hi': _hi, 'te': _te, 'ta': explainerTa, 'kn': explainerKn, 'ml': explainerMl, 'gu': explainerGu, 'mr': explainerMr};

const _sceneLook = <(BahiMood, IconData)>[
  (BahiMood.wave, Icons.waving_hand_rounded),
  (BahiMood.thinking, Icons.sync_rounded),
  (BahiMood.happy, Icons.receipt_long_rounded),
  (BahiMood.thinking, Icons.balance_rounded),
  (BahiMood.happy, Icons.storefront_rounded),
  (BahiMood.thinking, Icons.groups_rounded),
  (BahiMood.happy, Icons.verified_rounded),
  (BahiMood.thinking, Icons.compare_arrows_rounded),
  (BahiMood.happy, Icons.touch_app_rounded),
  (BahiMood.wave, Icons.celebration_rounded),
];

/// The ten scenes from ten spoken lines and the labels lit in each (scene five lights the kind's own).
List<ExplainerScene> explainerScenesFrom(List<String> says, List<List<String>> marks) => [
  for (var i = 0; i < _sceneLook.length; i++) ExplainerScene(mood: _sceneLook[i].$1, icon: _sceneLook[i].$2, say: says[i], marks: i == 4 ? const ['{marks}'] : marks[i < 4 ? i : i - 1]),
];

String explainerLanguageCode(String code) => explainerLanguages.containsKey(code) ? code : 'en';

String _fill(String template, Map<String, String> slots) => slots.entries.fold(template, (text, e) => text.replaceAll('{${e.key}}', e.value));

/// The scenes for this owner, in the chosen language, with the name and kind slotted in.
List<ExplainerScene> explainerFor({required String kind, required String name, required String language}) {
  final lang = explainerLanguages[explainerLanguageCode(language)]!;
  final words = lang.kinds[isBusinessKind(kind) ? kind : 'other']!;
  final slots = {'name': name.trim().isEmpty ? '' : name.trim(), 'kind': words.kind, 'sell': words.sell, 'tip': words.tip};
  return [
    for (final scene in lang.scenes())
      ExplainerScene(
        mood: scene.mood,
        icon: scene.icon,
        say: _fill(scene.say, slots).replaceAll(' ,', ',').replaceAll('  ', ' ').trim(),
        marks: scene.marks.contains('{marks}') ? words.marks : [for (final mark in scene.marks) _fill(mark, slots)],
      ),
  ];
}

const _en = ExplainerLanguage(
  ask: 'What kind of business do you run? Pick the one closest to yours and I will make a short story just for you.',
  askHint: 'Pick one',
  kinds: {
    'retail': KindWords(label: 'Shop or kirana', kind: 'shop', sell: 'sell goods across the counter', tip: 'In a shop, sales happen fast at the counter. Use Counter sale for quick bills, keep stock so you know what is running low, and give regulars a loyalty reward.', marks: ['Counter sale', 'Stock alerts', 'Loyalty']),
    'fashion': KindWords(label: 'Clothing or boutique', kind: 'clothing store', sell: 'sell clothes and fashion', tip: 'In a clothing store, one design comes in many sizes and colours. Keep stock by item, bill each piece with the right GST rate, and share the bill on WhatsApp in one tap.', marks: ['Stock by item', 'GST rate', 'WhatsApp bill']),
    'food': KindWords(label: 'Food or cafe', kind: 'food business', sell: 'sell food and drinks', tip: 'In a food business, sales are small and many, and ingredients go off. Log the day\'s sales, record what you buy, and watch expiry dates so nothing is wasted.', marks: ['Daily sales', 'Purchases', 'Expiry dates']),
    'services': KindWords(label: 'Freelancer or services', kind: 'service business', sell: 'sell your time and skill', tip: 'As a service provider, you send invoices and wait to be paid. Send a clean invoice, see who owes you, and remind them politely from the app.', marks: ['Invoice', 'Who owes you', 'Reminders']),
    'wholesale': KindWords(label: 'Wholesale or trading', kind: 'trading business', sell: 'sell in bulk to other businesses', tip: 'In wholesale, you sell in bulk, often on credit, to many parties. Keep a ledger for each party, see what each owes and what you owe, and use e-invoice where the rules ask for it.', marks: ['Party ledger', 'Credit', 'E-invoice']),
    'manufacturing': KindWords(label: 'Manufacturing', kind: 'manufacturing business', sell: 'make and sell your products', tip: 'In manufacturing, you buy raw material and sell finished goods. Record both sides, so the GST you paid on inputs is counted, and keep stock of each.', marks: ['Raw material', 'Finished stock', 'Input GST']),
    'other': KindWords(label: 'Something else', kind: 'business', sell: 'sell what you offer', tip: 'Whatever your business, the same basics apply: bill every sale, record every expense, and keep your GST tidy. I will show you where each one lives.', marks: ['Bill every sale', 'Record expenses', 'Tidy GST']),
  },
  scenes: _enScenes,
);

List<ExplainerScene> _enScenes() => const [
  ExplainerScene(mood: BahiMood.wave, icon: Icons.waving_hand_rounded, say: 'Hello {name}! I am Bahi. Since you run a {kind}, I made a short story just for you. It takes about two minutes.', marks: ['{name}']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.sync_rounded, say: 'Money in a {kind} moves in a circle. You {sell}. Customers pay you. You pay suppliers, rent and staff. What is left is your profit.', marks: ['You sell', 'Customer pays', 'You pay bills', 'Profit']),
  ExplainerScene(mood: _mood, icon: Icons.receipt_long_rounded, say: 'Three words you will hear often. An invoice is the bill you give a customer. GST is tax you collect on the government\'s behalf. A return is the report you send the government on time.', marks: ['Invoice', 'GST', 'Return']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.balance_rounded, say: 'GST in one line: you collect it from customers, take off the GST you paid on your own buying, and pay only the difference. Miss the date and interest follows, so keep it tidy.', marks: ['Collected', 'Paid on buying', 'You pay the difference']),
  ExplainerScene(mood: _mood, icon: Icons.storefront_rounded, say: '{tip}', marks: ['{marks}']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.groups_rounded, say: 'If you have staff, payroll means salary, provident fund, and tax cut from pay. MyCA keeps those records too.', marks: ['Salary', 'Provident fund', 'Tax cut from pay']),
  ExplainerScene(mood: _mood, icon: Icons.verified_rounded, say: 'MyCA looks after your sales bills, your expenses, GST drafts for you and your CA to review, bank matching, payroll records and reminders. Nothing posts or files until you approve it.', marks: ['Sales bills', 'Expenses', 'GST drafts', 'Bank matching', 'Reminders']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.compare_arrows_rounded, say: 'You could use paper registers, a spreadsheet, or desktop billing software. They work, but they do not read your bills, draft your GST, or nudge you when something is due. MyCA is built for small Indian businesses, on your phone, in your language.', marks: ['Paper', 'Spreadsheet', 'Desktop software', 'MyCA']),
  ExplainerScene(mood: _mood, icon: Icons.touch_app_rounded, say: 'To begin, tap New entry, then I sold something. Pick the customer, type the amount, check the preview and confirm. Tap me any time you are stuck.', marks: ['New entry', 'Preview', 'Confirm']),
  ExplainerScene(mood: BahiMood.wave, icon: Icons.celebration_rounded, say: 'That is it, {name}. Your books are ready. Let us make your first entry.', marks: ['{name}']),
];

const _hi = ExplainerLanguage(
  ask: 'आप किस तरह का व्यापार करते हैं? जो आपके सबसे पास हो उसे चुनिए, मैं आपके लिए एक छोटी कहानी बनाऊँगा।',
  askHint: 'एक चुनिए',
  kinds: {
    'retail': KindWords(label: 'दुकान या किराना', kind: 'दुकान', sell: 'काउंटर पर सामान बेचते हैं', tip: 'दुकान में बिक्री काउंटर पर तेज़ी से होती है। जल्दी बिल के लिए काउंटर सेल इस्तेमाल कीजिए, स्टॉक देखते रहिए कि क्या कम हो रहा है, और पक्के ग्राहकों को इनाम दीजिए।', marks: ['काउंटर सेल', 'स्टॉक अलर्ट', 'लॉयल्टी']),
    'fashion': KindWords(label: 'कपड़े या बुटीक', kind: 'कपड़ों की दुकान', sell: 'कपड़े और फ़ैशन बेचते हैं', tip: 'कपड़ों की दुकान में एक डिज़ाइन कई साइज़ और रंगों में आता है। स्टॉक आइटम के हिसाब से रखिए, हर पीस पर सही जीएसटी दर लगाइए, और बिल एक टैप में व्हाट्सऐप पर भेजिए।', marks: ['आइटम का स्टॉक', 'जीएसटी दर', 'व्हाट्सऐप बिल']),
    'food': KindWords(label: 'खाना या कैफ़े', kind: 'खाने का व्यापार', sell: 'खाना और पेय बेचते हैं', tip: 'खाने के व्यापार में बिक्री छोटी और बहुत होती है, और सामान खराब भी होता है। दिन की बिक्री लिखिए, खरीद दर्ज कीजिए, और एक्सपायरी की तारीख देखिए ताकि कुछ बर्बाद न हो।', marks: ['रोज़ की बिक्री', 'खरीद', 'एक्सपायरी']),
    'services': KindWords(label: 'फ्रीलांसर या सेवाएँ', kind: 'सेवा का काम', sell: 'अपना समय और हुनर बेचते हैं', tip: 'सेवा के काम में आप इनवॉइस भेजते हैं और भुगतान का इंतज़ार करते हैं। साफ़ इनवॉइस भेजिए, देखिए किसे कितना देना है, और ऐप से प्यार से याद दिलाइए।', marks: ['इनवॉइस', 'किसका बकाया', 'रिमाइंडर']),
    'wholesale': KindWords(label: 'थोक या ट्रेडिंग', kind: 'थोक का व्यापार', sell: 'दूसरे व्यापारियों को थोक में बेचते हैं', tip: 'थोक में आप कई पार्टियों को, अक्सर उधार, भारी मात्रा में बेचते हैं। हर पार्टी का अलग खाता रखिए, देखिए किसका कितना बाकी है और आपको कितना देना है, और जहाँ नियम कहे वहाँ ई-इनवॉइस बनाइए।', marks: ['पार्टी खाता', 'उधार', 'ई-इनवॉइस']),
    'manufacturing': KindWords(label: 'निर्माण', kind: 'निर्माण का काम', sell: 'अपना माल बनाकर बेचते हैं', tip: 'निर्माण में आप कच्चा माल खरीदते हैं और तैयार माल बेचते हैं। दोनों तरफ़ दर्ज कीजिए ताकि खरीद पर दिया जीएसटी गिना जाए, और दोनों का स्टॉक रखिए।', marks: ['कच्चा माल', 'तैयार माल', 'इनपुट जीएसटी']),
    'other': KindWords(label: 'कुछ और', kind: 'व्यापार', sell: 'जो आपका काम है वह बेचते हैं', tip: 'आपका व्यापार कोई भी हो, बुनियादी बातें वही हैं: हर बिक्री का बिल, हर खर्च का हिसाब, और जीएसटी साफ़ रखना। मैं दिखाऊँगा कि हर चीज़ कहाँ है।', marks: ['हर बिक्री का बिल', 'खर्च दर्ज करें', 'जीएसटी साफ़']),
  },
  scenes: _hiScenes,
);

List<ExplainerScene> _hiScenes() => const [
  ExplainerScene(mood: BahiMood.wave, icon: Icons.waving_hand_rounded, say: 'नमस्ते {name}! मैं बही हूँ। आपका {kind} है, इसलिए मैंने आपके लिए एक छोटी कहानी बनाई है। इसमें बस दो मिनट लगेंगे।', marks: ['{name}']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.sync_rounded, say: '{kind} में पैसा एक चक्कर में घूमता है। आप {sell}। ग्राहक पैसे देते हैं। आप सप्लायर, किराया और स्टाफ़ को देते हैं। जो बचता है वही आपका मुनाफ़ा है।', marks: ['आप बेचते हैं', 'ग्राहक भुगतान करता है', 'आप खर्च चुकाते हैं', 'मुनाफ़ा']),
  ExplainerScene(mood: _mood, icon: Icons.receipt_long_rounded, say: 'तीन शब्द आप बार-बार सुनेंगे। इनवॉइस वह बिल है जो आप ग्राहक को देते हैं। जीएसटी वह टैक्स है जो आप सरकार की तरफ़ से लेते हैं। रिटर्न वह रिपोर्ट है जो आप समय पर सरकार को भेजते हैं।', marks: ['इनवॉइस', 'जीएसटी', 'रिटर्न']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.balance_rounded, say: 'जीएसटी एक लाइन में: ग्राहकों से लीजिए, अपनी खरीद पर दिया जीएसटी घटाइए, और सिर्फ़ फ़र्क़ जमा कीजिए। तारीख चूकी तो ब्याज लगता है, इसलिए हिसाब साफ़ रखिए।', marks: ['वसूला', 'खरीद पर दिया', 'फ़र्क़ आप भरते हैं']),
  ExplainerScene(mood: _mood, icon: Icons.storefront_rounded, say: '{tip}', marks: ['{marks}']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.groups_rounded, say: 'अगर आपके यहाँ स्टाफ़ है तो पेरोल का मतलब है वेतन, भविष्य निधि और वेतन से कटने वाला टैक्स। MyCA ये रिकॉर्ड भी रखता है।', marks: ['वेतन', 'भविष्य निधि', 'वेतन से टैक्स']),
  ExplainerScene(mood: _mood, icon: Icons.verified_rounded, say: 'MyCA आपके बिक्री बिल, खर्च, आपके और आपके सीए के देखने के लिए जीएसटी ड्राफ़्ट, बैंक मिलान, पेरोल रिकॉर्ड और रिमाइंडर संभालता है। आपकी मंज़ूरी के बिना कुछ भी पोस्ट या फ़ाइल नहीं होता।', marks: ['बिक्री बिल', 'खर्च', 'जीएसटी ड्राफ़्ट', 'बैंक मिलान', 'रिमाइंडर']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.compare_arrows_rounded, say: 'आप कागज़ के रजिस्टर, स्प्रेडशीट या कंप्यूटर वाला बिलिंग सॉफ़्टवेयर इस्तेमाल कर सकते हैं। वे चलते हैं, पर वे आपके बिल नहीं पढ़ते, जीएसटी का ड्राफ़्ट नहीं बनाते, और तारीख आने पर याद नहीं दिलाते। MyCA छोटे भारतीय व्यापारों के लिए बना है, आपके फ़ोन पर, आपकी भाषा में।', marks: ['कागज़', 'स्प्रेडशीट', 'कंप्यूटर सॉफ़्टवेयर', 'MyCA']),
  ExplainerScene(mood: _mood, icon: Icons.touch_app_rounded, say: 'शुरू करने के लिए नई एंट्री दबाइए, फिर मैंने कुछ बेचा। ग्राहक चुनिए, रकम लिखिए, प्रीव्यू देखिए और पक्का कीजिए। अटक जाएँ तो मुझे दबाइए।', marks: ['नई एंट्री', 'प्रीव्यू', 'पक्का करें']),
  ExplainerScene(mood: BahiMood.wave, icon: Icons.celebration_rounded, say: 'बस इतना ही, {name}। आपकी बही तैयार है। चलिए पहली एंट्री करें।', marks: ['{name}']),
];

const _te = ExplainerLanguage(
  ask: 'మీరు ఎలాంటి వ్యాపారం చేస్తున్నారు? మీ వ్యాపారానికి దగ్గరగా ఉన్నది ఎంచుకోండి, నేను మీ కోసం చిన్న కథ తయారు చేస్తాను.',
  askHint: 'ఒకటి ఎంచుకోండి',
  kinds: {
    'retail': KindWords(label: 'దుకాణం లేదా కిరాణా', kind: 'దుకాణం', sell: 'కౌంటర్ మీద సరుకులు అమ్ముతారు', tip: 'దుకాణంలో అమ్మకాలు కౌంటర్ దగ్గర వేగంగా జరుగుతాయి. త్వరగా బిల్లు కోసం కౌంటర్ సేల్ వాడండి, ఏది తగ్గుతోందో తెలుసుకోవడానికి స్టాక్ చూసుకోండి, రెగ్యులర్ కస్టమర్లకు బహుమతి ఇవ్వండి.', marks: ['కౌంటర్ సేల్', 'స్టాక్ హెచ్చరిక', 'లాయల్టీ']),
    'fashion': KindWords(label: 'బట్టలు లేదా బొటిక్', kind: 'బట్టల దుకాణం', sell: 'బట్టలు, ఫ్యాషన్ అమ్ముతారు', tip: 'బట్టల దుకాణంలో ఒకే డిజైన్ చాలా సైజులు, రంగుల్లో వస్తుంది. స్టాక్‌ను ఐటెమ్ వారీగా ఉంచండి, ప్రతి దానికి సరైన జీఎస్టీ రేటు వేయండి, బిల్లును ఒక్క టచ్‌తో వాట్సాప్‌లో పంపండి.', marks: ['ఐటెమ్ స్టాక్', 'జీఎస్టీ రేటు', 'వాట్సాప్ బిల్లు']),
    'food': KindWords(label: 'ఆహారం లేదా కేఫ్', kind: 'ఆహార వ్యాపారం', sell: 'ఆహారం, పానీయాలు అమ్ముతారు', tip: 'ఆహార వ్యాపారంలో అమ్మకాలు చిన్నవి, చాలా ఉంటాయి, సరుకులు పాడవుతాయి. రోజు అమ్మకాలు రాయండి, కొనుగోళ్లు నమోదు చేయండి, ఏదీ వృథా కాకుండా గడువు తేదీలు చూడండి.', marks: ['రోజువారీ అమ్మకాలు', 'కొనుగోళ్లు', 'గడువు తేదీలు']),
    'services': KindWords(label: 'ఫ్రీలాన్సర్ లేదా సేవలు', kind: 'సేవల వ్యాపారం', sell: 'మీ సమయం, నైపుణ్యం అమ్ముతారు', tip: 'సేవల వ్యాపారంలో మీరు ఇన్‌వాయిస్ పంపి చెల్లింపు కోసం ఎదురు చూస్తారు. శుభ్రమైన ఇన్‌వాయిస్ పంపండి, ఎవరు ఎంత ఇవ్వాలో చూడండి, యాప్ నుంచి మర్యాదగా గుర్తు చేయండి.', marks: ['ఇన్‌వాయిస్', 'ఎవరు బాకీ', 'రిమైండర్లు']),
    'wholesale': KindWords(label: 'హోల్‌సేల్ లేదా ట్రేడింగ్', kind: 'హోల్‌సేల్ వ్యాపారం', sell: 'ఇతర వ్యాపారులకు ఎక్కువ మొత్తంలో అమ్ముతారు', tip: 'హోల్‌సేల్‌లో మీరు చాలా పార్టీలకు ఎక్కువ మొత్తంలో, తరచుగా అప్పుపై అమ్ముతారు. ప్రతి పార్టీకి ఖాతా పెట్టండి, ఎవరు ఎంత ఇవ్వాలో, మీరు ఎంత ఇవ్వాలో చూడండి, నియమాలు అడిగిన చోట ఈ-ఇన్‌వాయిస్ వాడండి.', marks: ['పార్టీ ఖాతా', 'అప్పు', 'ఈ-ఇన్‌వాయిస్']),
    'manufacturing': KindWords(label: 'తయారీ', kind: 'తయారీ వ్యాపారం', sell: 'మీ ఉత్పత్తులు తయారు చేసి అమ్ముతారు', tip: 'తయారీలో ముడి సరుకు కొని తయారైన వస్తువులు అమ్ముతారు. రెండు వైపులా నమోదు చేయండి, అప్పుడు కొనుగోలుపై చెల్లించిన జీఎస్టీ లెక్కలోకి వస్తుంది, రెండింటి స్టాక్ ఉంచండి.', marks: ['ముడి సరుకు', 'తయారైన స్టాక్', 'ఇన్‌పుట్ జీఎస్టీ']),
    'other': KindWords(label: 'ఇంకేదైనా', kind: 'వ్యాపారం', sell: 'మీ సరుకు లేదా సేవ అమ్ముతారు', tip: 'మీ వ్యాపారం ఏదైనా, ప్రాథమికాలు ఒకటే: ప్రతి అమ్మకానికి బిల్లు, ప్రతి ఖర్చుకు లెక్క, జీఎస్టీ శుభ్రంగా ఉంచడం. ఏది ఎక్కడ ఉందో నేను చూపిస్తాను.', marks: ['ప్రతి అమ్మకానికి బిల్లు', 'ఖర్చులు నమోదు', 'జీఎస్టీ శుభ్రం']),
  },
  scenes: _teScenes,
);

List<ExplainerScene> _teScenes() => const [
  ExplainerScene(mood: BahiMood.wave, icon: Icons.waving_hand_rounded, say: 'నమస్తే {name}! నేను బహి. మీది {kind} కాబట్టి మీ కోసం ఒక చిన్న కథ తయారు చేశాను. రెండు నిమిషాలే పడుతుంది.', marks: ['{name}']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.sync_rounded, say: '{kind}లో డబ్బు ఒక చక్రంలా తిరుగుతుంది. మీరు {sell}. కస్టమర్లు చెల్లిస్తారు. మీరు సప్లయర్లకు, అద్దెకు, సిబ్బందికి ఇస్తారు. మిగిలినదే మీ లాభం.', marks: ['మీరు అమ్ముతారు', 'కస్టమర్ చెల్లిస్తారు', 'మీరు ఖర్చులు చెల్లిస్తారు', 'లాభం']),
  ExplainerScene(mood: _mood, icon: Icons.receipt_long_rounded, say: 'ఈ మూడు మాటలు తరచూ వింటారు. ఇన్‌వాయిస్ అంటే కస్టమర్‌కు ఇచ్చే బిల్లు. జీఎస్టీ అంటే ప్రభుత్వం తరఫున మీరు వసూలు చేసే పన్ను. రిటర్న్ అంటే ప్రభుత్వానికి సమయానికి పంపే నివేదిక.', marks: ['ఇన్‌వాయిస్', 'జీఎస్టీ', 'రిటర్న్']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.balance_rounded, say: 'జీఎస్టీ ఒక్క మాటలో: కస్టమర్ల నుంచి వసూలు చేయండి, మీ కొనుగోళ్లపై చెల్లించిన జీఎస్టీ తీసివేయండి, తేడా మాత్రమే కట్టండి. తేదీ దాటితే వడ్డీ పడుతుంది, కాబట్టి లెక్కలు శుభ్రంగా ఉంచండి.', marks: ['వసూలు చేసింది', 'కొనుగోళ్లపై చెల్లించింది', 'తేడా మీరు కడతారు']),
  ExplainerScene(mood: _mood, icon: Icons.storefront_rounded, say: '{tip}', marks: ['{marks}']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.groups_rounded, say: 'సిబ్బంది ఉంటే పేరోల్ అంటే జీతం, భవిష్య నిధి, జీతంలో కోసే పన్ను. MyCA ఆ రికార్డులు కూడా ఉంచుతుంది.', marks: ['జీతం', 'భవిష్య నిధి', 'జీతంలో పన్ను']),
  ExplainerScene(mood: _mood, icon: Icons.verified_rounded, say: 'MyCA మీ అమ్మకాల బిల్లులు, ఖర్చులు, మీరు మీ సీఏ చూడడానికి జీఎస్టీ డ్రాఫ్ట్‌లు, బ్యాంక్ మ్యాచింగ్, పేరోల్ రికార్డులు, రిమైండర్లు చూసుకుంటుంది. మీరు అనుమతించే వరకు ఏదీ పోస్ట్ కాదు, ఫైల్ కాదు.', marks: ['అమ్మకాల బిల్లులు', 'ఖర్చులు', 'జీఎస్టీ డ్రాఫ్ట్', 'బ్యాంక్ మ్యాచింగ్', 'రిమైండర్లు']),
  ExplainerScene(mood: BahiMood.thinking, icon: Icons.compare_arrows_rounded, say: 'మీరు కాగితం రిజిస్టర్లు, స్ప్రెడ్‌షీట్ లేదా కంప్యూటర్ బిల్లింగ్ సాఫ్ట్‌వేర్ వాడవచ్చు. అవి పని చేస్తాయి, కానీ మీ బిల్లులు చదవవు, జీఎస్టీ డ్రాఫ్ట్ చేయవు, గడువు వస్తే గుర్తు చేయవు. MyCA చిన్న భారతీయ వ్యాపారాల కోసం, మీ ఫోన్‌లో, మీ భాషలో తయారైంది.', marks: ['కాగితం', 'స్ప్రెడ్‌షీట్', 'కంప్యూటర్ సాఫ్ట్‌వేర్', 'MyCA']),
  ExplainerScene(mood: _mood, icon: Icons.touch_app_rounded, say: 'మొదలు పెట్టడానికి కొత్త ఎంట్రీ నొక్కండి, తర్వాత నేను ఏదో అమ్మాను. కస్టమర్‌ను ఎంచుకోండి, మొత్తం రాయండి, ప్రివ్యూ చూసి ధృవీకరించండి. ఎక్కడైనా ఇరుక్కుంటే నన్ను నొక్కండి.', marks: ['కొత్త ఎంట్రీ', 'ప్రివ్యూ', 'ధృవీకరించు']),
  ExplainerScene(mood: BahiMood.wave, icon: Icons.celebration_rounded, say: 'అంతే {name}. మీ బహి సిద్ధం. మొదటి ఎంట్రీ చేద్దాం.', marks: ['{name}']),
];
