// US dollars for a million tokens (checked for the plan, 28 December 2026).
export interface Usage {
  /** All of the input, the cached part included. */
  input: number;
  cached: number;
  output: number;
}

export const TALK_MODEL = 'gpt-realtime-2.1-mini';
export const SMALL_MODEL = 'gpt-5.4-mini';

const PRICES: Record<string, Usage> = {
  [TALK_MODEL]: { input: 0.6, cached: 0.06, output: 2.4 },
  [SMALL_MODEL]: { input: 0.75, cached: 0.075, output: 4.5 },
};

export function costOf(model: string, u: Usage): number {
  const p = PRICES[model];
  if (!p) throw new Error(`no price for ${model}`);
  return ((u.input - u.cached) * p.input + u.cached * p.cached + u.output * p.output) / 1e6;
}
