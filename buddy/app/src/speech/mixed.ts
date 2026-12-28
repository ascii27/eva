// A made voice as a file Kokoro can load. The files are in the app; nothing is downloaded for them.
import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import { blend, type Recipe, type VoiceFile } from './voices';

/* eslint-disable @typescript-eslint/no-require-imports */
const FILES: Record<VoiceFile, number> = {
  af_heart: require('../../assets/voices/af_heart.bin'),
  af_bella: require('../../assets/voices/af_bella.bin'),
  af_sky: require('../../assets/voices/af_sky.bin'),
  jf_nezumi: require('../../assets/voices/jf_nezumi.bin'),
};
/* eslint-enable @typescript-eslint/no-require-imports */

async function numbers(name: VoiceFile): Promise<Float32Array> {
  const asset = await Asset.fromModule(FILES[name]).downloadAsync();
  if (!asset.localUri) throw new Error(`no file for ${name}`);
  const bytes = await new File(asset.localUri).bytes();
  // A copy: the bytes may not start where a float may.
  return new Float32Array(bytes.slice().buffer);
}

/** The path of this mix, written afresh. */
export async function mixedVoice({ a, b }: Recipe, share: number): Promise<string> {
  const first = await numbers(a);
  const mix = b ? blend(first, await numbers(b), share) : first;
  const file = new File(Paths.cache, 'voice.bin');
  file.create({ overwrite: true });
  file.write(new Uint8Array(mix.buffer));
  return file.uri;
}
