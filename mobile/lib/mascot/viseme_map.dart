import 'package:myca_design/myca_design.dart' show Viseme;

class VisemeCue {
  const VisemeCue(this.viseme, this.weight);

  final Viseme viseme;
  final double weight;
}

const _vowelFor = <int, Viseme>{
  0x05: Viseme.open,
  0x06: Viseme.open,
  0x07: Viseme.narrow,
  0x08: Viseme.narrow,
  0x09: Viseme.small,
  0x0A: Viseme.small,
  0x0B: Viseme.narrow,
  0x0E: Viseme.wide,
  0x0F: Viseme.wide,
  0x10: Viseme.wide,
  0x11: Viseme.round,
  0x12: Viseme.round,
  0x13: Viseme.round,
  0x14: Viseme.round,
};

const _matraFor = <int, Viseme>{
  0x3E: Viseme.open,
  0x3F: Viseme.narrow,
  0x40: Viseme.narrow,
  0x41: Viseme.small,
  0x42: Viseme.small,
  0x43: Viseme.narrow,
  0x45: Viseme.wide,
  0x46: Viseme.wide,
  0x47: Viseme.wide,
  0x48: Viseme.wide,
  0x49: Viseme.round,
  0x4A: Viseme.round,
  0x4B: Viseme.round,
  0x4C: Viseme.round,
};

const _tamilVowels = <int, Viseme>{
  0x0B85: Viseme.open,
  0x0B86: Viseme.open,
  0x0B87: Viseme.narrow,
  0x0B88: Viseme.narrow,
  0x0B89: Viseme.small,
  0x0B8A: Viseme.small,
  0x0B8E: Viseme.wide,
  0x0B8F: Viseme.wide,
  0x0B90: Viseme.wide,
  0x0B92: Viseme.round,
  0x0B93: Viseme.round,
  0x0B94: Viseme.round,
  0x0BBE: Viseme.open,
  0x0BBF: Viseme.narrow,
  0x0BC0: Viseme.narrow,
  0x0BC1: Viseme.small,
  0x0BC2: Viseme.small,
  0x0BC6: Viseme.wide,
  0x0BC7: Viseme.wide,
  0x0BC8: Viseme.wide,
  0x0BCA: Viseme.round,
  0x0BCB: Viseme.round,
  0x0BCC: Viseme.round,
};

const _longVowels = {0x06, 0x08, 0x0A, 0x0F, 0x11, 0x13, 0x14, 0x3E, 0x40, 0x42, 0x47, 0x48, 0x49, 0x4B, 0x4C};
const _tamilLong = {0x0B86, 0x0B88, 0x0B8A, 0x0B8F, 0x0B90, 0x0B93, 0x0B94, 0x0BBE, 0x0BC0, 0x0BC2, 0x0BC7, 0x0BC8, 0x0BCB, 0x0BCC};

const _blocks = [0x0900, 0x0A80, 0x0C00, 0x0C80, 0x0D00];

const _letters = <String, Viseme>{
  'a': Viseme.open,
  'e': Viseme.wide,
  'i': Viseme.narrow,
  'y': Viseme.narrow,
  'o': Viseme.round,
  'u': Viseme.small,
  'w': Viseme.small,
  'b': Viseme.closed,
  'm': Viseme.closed,
  'p': Viseme.closed,
  'f': Viseme.teeth,
  'v': Viseme.teeth,
};

int? _blockOf(int rune) {
  for (final base in _blocks) {
    if (rune >= base && rune < base + 0x80) return base;
  }
  return null;
}

bool _isTamil(int rune) => rune >= 0x0B80 && rune < 0x0C00;

List<VisemeCue> visemeCues(String text) {
  final cues = <VisemeCue>[];
  final runes = text.runes.toList();
  var pendingConsonant = false;

  void closeConsonant() {
    if (pendingConsonant) {
      cues.add(const VisemeCue(Viseme.open, 0.7));
      pendingConsonant = false;
    }
  }

  for (final rune in runes) {
    final ch = String.fromCharCode(rune).toLowerCase();
    final base = _blockOf(rune);
    if (base != null) {
      final rel = rune - base;
      if (rel == 0x4D) {
        pendingConsonant = false;
      } else if (rel >= 0x15 && rel <= 0x39) {
        closeConsonant();
        final labial = rel >= 0x2A && rel <= 0x2E;
        final va = rel == 0x35;
        cues.add(VisemeCue(labial ? Viseme.closed : (va ? Viseme.teeth : Viseme.soft), 0.5));
        pendingConsonant = true;
      } else if (rel >= 0x3E && rel <= 0x4C) {
        pendingConsonant = false;
        final shape = _matraFor[rel];
        if (shape != null) cues.add(VisemeCue(shape, _longVowels.contains(rel) ? 1.5 : 0.95));
      } else if (rel >= 0x05 && rel <= 0x14) {
        closeConsonant();
        final shape = _vowelFor[rel];
        if (shape != null) cues.add(VisemeCue(shape, _longVowels.contains(rel) ? 1.5 : 0.95));
      } else if (rel == 0x02 || rel == 0x01 || rel == 0x03) {
        closeConsonant();
        cues.add(const VisemeCue(Viseme.closed, 0.5));
      }
      continue;
    }
    if (_isTamil(rune)) {
      if (rune == 0x0BCD) {
        pendingConsonant = false;
      } else if (_tamilVowels.containsKey(rune)) {
        final matra = rune >= 0x0BBE;
        if (!matra) closeConsonant();
        pendingConsonant = false;
        cues.add(VisemeCue(_tamilVowels[rune]!, _tamilLong.contains(rune) ? 1.5 : 0.95));
      } else if (rune >= 0x0B95 && rune <= 0x0BB9) {
        closeConsonant();
        final labial = rune == 0x0BAA || rune == 0x0BAE;
        cues.add(VisemeCue(labial ? Viseme.closed : (rune == 0x0BB5 ? Viseme.teeth : Viseme.soft), 0.5));
        pendingConsonant = true;
      } else if (rune == 0x0B82 || rune == 0x0B83) {
        closeConsonant();
        cues.add(const VisemeCue(Viseme.closed, 0.4));
      }
      continue;
    }
    closeConsonant();
    final letter = _letters[ch];
    if (letter != null) {
      cues.add(VisemeCue(letter, letter == Viseme.closed || letter == Viseme.teeth ? 0.55 : 1.0));
    } else if (RegExp(r'[a-z]').hasMatch(ch)) {
      cues.add(const VisemeCue(Viseme.soft, 0.5));
    }
  }
  closeConsonant();
  return _merged(cues);
}

List<VisemeCue> _merged(List<VisemeCue> cues) {
  final out = <VisemeCue>[];
  for (final cue in cues) {
    if (out.isNotEmpty && out.last.viseme == cue.viseme) {
      out[out.length - 1] = VisemeCue(cue.viseme, out.last.weight + cue.weight * 0.7);
    } else {
      out.add(cue);
    }
  }
  return out;
}

class SpeechWord {
  const SpeechWord(this.start, this.end, this.cues);

  final int start;
  final int end;
  final List<VisemeCue> cues;

  double get weight => cues.fold(0.0, (sum, cue) => sum + cue.weight);
}

List<SpeechWord> speechWords(String text) {
  final words = <SpeechWord>[];
  for (final match in RegExp(r'\S+').allMatches(text)) {
    final cues = visemeCues(match.group(0)!);
    if (cues.isNotEmpty) words.add(SpeechWord(match.start, match.end, cues));
  }
  return words;
}
