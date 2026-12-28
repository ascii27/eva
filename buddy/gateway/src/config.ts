// Reads the environment once. Nothing thrown here may contain a value: it ends up in the log.

export interface Config {
  port: number;
  dataDir: string;
  openaiKey: string;
  fishKey: string | null;
  fishVoice: string | null;
  liveVoice: boolean;
  idSalt: string;
  privateWords: string[];
}

export function readConfig(env: Record<string, string | undefined>, readFile: (path: string) => string): Config {
  const optional = (name: string) => env[name]?.trim() || null;
  const needed = (name: string) => {
    const v = optional(name);
    if (!v) throw new Error(`${name} is not set`);
    return v;
  };
  const port = Number(optional('PORT') ?? 8700);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT is not a port number');
  const fishKey = optional('FISH_API_KEY');
  const fishVoice = optional('FISH_VOICE');
  return {
    port,
    dataDir: needed('DATA_DIR'),
    openaiKey: needed('OPENAI_API_KEY'),
    fishKey,
    fishVoice,
    liveVoice: optional('LIVE_VOICE') === 'on' && !!fishKey && !!fishVoice,
    idSalt: needed('ID_SALT'),
    privateWords: wordsIn(optional('PRIVATE_WORDS_FILE'), readFile),
  };
}

function wordsIn(path: string | null, readFile: (path: string) => string): string[] {
  if (!path) return [];
  let text: string;
  try {
    text = readFile(path);
  } catch {
    throw new Error('the file named by PRIVATE_WORDS_FILE cannot be read');
  }
  return text.split('\n').map((w) => w.trim()).filter(Boolean);
}
