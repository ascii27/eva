// Copied from Eva's modules/eva-reading/ios/JapaneseReader.swift at 51e56a7.
// Kana readings for Japanese text (ASC-199), from the tokenizer iOS already
// ships: CFStringTokenizer with the ja locale does morphological analysis, and
// its Latin transcription attribute is the dictionary reading of each word.
// Transliterating that back to hiragana gives Kokoro's Japanese path
// (src/speech/japanese/) the one thing it cannot do in JS — read kanji —
// with no dictionary to download.
//
// No Expo import, so it typechecks on its own:
//   xcrun swiftc -typecheck -sdk $(xcrun --sdk iphoneos --show-sdk-path) \
//     -target arm64-apple-ios17.0 modules/eva-reading/ios/JapaneseReader.swift

import CoreFoundation
import Foundation

enum JapaneseReader {
  /// Every character of `text`, in order, as tokens: `["text": String]`, plus
  /// `"reading"` (hiragana) on a token that contains kanji and could be read.
  /// Text between words (spaces, punctuation the tokenizer skips) comes back
  /// as tokens of its own, so the JS side never loses a character.
  static func read(_ text: String) -> [[String: String]] {
    let ns = text as NSString
    let length = ns.length
    guard length > 0 else { return [] }

    let locale = Locale(identifier: "ja") as NSLocale as CFLocale
    guard let tokenizer = CFStringTokenizerCreate(
      kCFAllocatorDefault, ns as CFString, CFRangeMake(0, length), kCFStringTokenizerUnitWord, locale
    ) else {
      return [["text": text]]
    }

    var out: [[String: String]] = []
    var cursor = 0
    while CFStringTokenizerAdvanceToNextToken(tokenizer).rawValue != 0 {
      let range = CFStringTokenizerGetCurrentTokenRange(tokenizer)
      if range.location == kCFNotFound || range.length <= 0 { continue }
      if range.location > cursor {
        out.append(["text": ns.substring(with: NSRange(location: cursor, length: range.location - cursor))])
      }
      let surface = ns.substring(with: NSRange(location: range.location, length: range.length))
      var token = ["text": surface]
      if containsKanji(surface), let reading = hiragana(tokenizer) {
        token["reading"] = reading
      }
      out.append(token)
      cursor = range.location + range.length
    }
    if cursor < length {
      out.append(["text": ns.substring(from: cursor)])
    }
    return out
  }

  private static func hiragana(_ tokenizer: CFStringTokenizer) -> String? {
    guard
      let attribute = CFStringTokenizerCopyCurrentTokenAttribute(
        tokenizer, kCFStringTokenizerAttributeLatinTranscription),
      let latin = attribute as? String,
      !latin.isEmpty
    else { return nil }
    // Long vowels, if the transcription marks them, as the kana spelling
    // (ō → ou → おう); the JS side decides which of those are said long.
    var spelled = latin
    for (macron, pair) in [("ā", "aa"), ("ī", "ii"), ("ū", "uu"), ("ē", "ei"), ("ō", "ou"), ("â", "aa"), ("î", "ii"), ("û", "uu"), ("ê", "ei"), ("ô", "ou")] {
      spelled = spelled.replacingOccurrences(of: macron, with: pair)
    }
    let mutable = NSMutableString(string: spelled)
    guard CFStringTransform(mutable as CFMutableString, nil, kCFStringTransformLatinHiragana, false) else {
      return nil
    }
    let reading = mutable as String
    // A transliteration that left Latin letters behind is not a reading.
    return reading.unicodeScalars.contains { $0.isASCII && CharacterSet.letters.contains($0) } ? nil : reading
  }

  private static func containsKanji(_ text: String) -> Bool {
    text.unicodeScalars.contains { (0x3400...0x9FFF).contains($0.value) || (0xF900...0xFAFF).contains($0.value) }
  }
}
