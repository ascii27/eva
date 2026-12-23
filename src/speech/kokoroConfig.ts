// Eva's canonical Kokoro voice. af_heart is the flagship American-English
// female voice (the best-graded of Kokoro's baked-in speakers); the constant
// bundles the standard English model, the voice embedding, and the en-us
// phonemizer sources. Swapping the constant here is the whole voice change.
//
// The same voice speaks Japanese (ASC-199): japanese/ turns it into phonemes
// that bypass the en-us phonemizer, so there is no second voice or model to
// download. A different voice would change both languages.
//
// Importing react-native-executorch executes its native JSI install — only
// require this module after kokoro.ts's availability probe (never statically).
import { KOKORO_AMERICAN_ENGLISH_FEMALE_HEART } from 'react-native-executorch';

export const EVA_TTS_CONFIG = KOKORO_AMERICAN_ENGLISH_FEMALE_HEART;
