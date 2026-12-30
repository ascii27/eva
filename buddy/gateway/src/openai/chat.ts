// One request to the small model: summaries, and judging the scenarios.
import { SMALL_MODEL, type Usage } from './prices.ts';

const TIMEOUT_MS = 60_000;

interface Answer {
  choices: { message: { content: string | null }; finish_reason: string }[];
  usage: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number } };
}

/** What it throws never contains what was asked or answered. */
export async function chat(key: string, o: { system: string; user: string; schema?: object; safetyId?: string }): Promise<{ text: string; usage: Usage }> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: SMALL_MODEL,
      store: false,
      safety_identifier: o.safetyId,
      messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.user }],
      response_format: o.schema && { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: o.schema } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`OpenAI: ${res.status}`);
  }
  const { choices, usage } = await (res.json() as Promise<Answer>).catch(() => {
    throw new Error('OpenAI: not JSON');
  });
  const text = choices[0]?.message.content;
  if (!text || choices[0].finish_reason !== 'stop') throw new Error('OpenAI: no whole answer');
  return { text, usage: { input: usage.prompt_tokens, cached: usage.prompt_tokens_details?.cached_tokens ?? 0, output: usage.completion_tokens } };
}
