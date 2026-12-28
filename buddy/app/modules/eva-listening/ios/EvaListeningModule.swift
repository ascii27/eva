// Copied from Eva's modules/eva-listening/ios/EvaListeningModule.swift at 9e6a14f.
// Whether a language can be recognized without the network (ASC-204).
//
// expo-speech-recognition can't answer this: its supportsOnDeviceRecognition()
// asks about the phone's own language only, and when the language being started
// has no on-device model it silently drops requiresOnDeviceRecognition, which
// would send the room's audio to Apple. So the desk asks here first and
// refuses to listen on a no.

import ExpoModulesCore
import Speech

public class EvaListeningModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EvaListening")

    Function("supportsOnDevice") { (locale: String) -> Bool in
      SFSpeechRecognizer(locale: Locale(identifier: locale))?.supportsOnDeviceRecognition ?? false
    }
  }
}
