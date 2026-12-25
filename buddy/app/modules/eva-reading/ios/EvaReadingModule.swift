// Copied from Eva's modules/eva-reading/ios/EvaReadingModule.swift at 51e56a7.
// The Expo face of JapaneseReader (ASC-199): one synchronous call, because
// it runs inside kokoro.ts's push() on text the speaker is already waiting
// for, and a sentence takes well under a millisecond to tokenize.

import ExpoModulesCore

public class EvaReadingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EvaReading")

    /// [{text, reading?}] covering every character of `text` in order.
    Function("read") { (text: String) -> [[String: String]] in
      JapaneseReader.read(text)
    }
  }
}
