/** What may be logged about an error. Never its message: that can hold what someone said. */
export function nameOf(e: unknown): string {
  if (!(e instanceof Error)) return 'unknown';
  // Ours, from openai/: a status or a code, nothing else.
  if (/^OpenAI: [\w .-]{1,64}$/.test(e.message)) return e.message;
  return (e as NodeJS.ErrnoException).code ?? e.name;
}
