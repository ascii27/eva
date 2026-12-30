// For the scripts run by hand on Michael's Mac: a key from the home folder. It is never printed.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

export function keyFrom(file: '.buddy-openai-key' | '.fish-audio-key'): string {
  try {
    return readFileSync(`${homedir()}/${file}`, 'utf8').trim();
  } catch {
    console.error(`There is no ~/${file}.`);
    process.exit(1);
  }
}
