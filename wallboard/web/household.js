// Who lives here. From DESIGN.md: always shown with name or initials, never
// colour alone. `id` is what chores and schedule entries carry in `who`.
// `sign` is each person's zodiac sign (干支, by calendar year as in Japan) for
// the New Year fortunes; `toshi` is what they are called in a year of their own
// sign (年男 / 年女).

export const PEOPLE = {
  mariko: { name: 'Mariko', ini: 'Ma', bg: 'var(--ma-bg)', fg: 'var(--ma-fg)', kid: true, sign: 'Sheep', toshi: '年女' },
  sarina: { name: 'Sarina', ini: 'Sa', bg: 'var(--sa-bg)', fg: 'var(--sa-fg)', kid: true, sign: 'Rooster', toshi: '年女' },
  nozomi: { name: 'Nozomi', ini: 'No', bg: 'var(--warm)', fg: 'var(--on-warm)', kid: false, sign: 'Rooster', toshi: '年女' },
  michael: { name: 'Michael', ini: 'Mi', bg: 'var(--cool)', fg: 'var(--on-cool)', kid: false, sign: 'Horse', toshi: '年男' },
};

export const ORDER = ['mariko', 'sarina', 'nozomi', 'michael'];

/** Someone the board doesn't know yet still gets a readable chip. */
export function person(id) {
  if (id && PEOPLE[id]) return PEOPLE[id];
  const name = id ? id[0].toUpperCase() + id.slice(1) : 'Anyone';
  return { name, ini: name.slice(0, 2), bg: 'var(--surface-300)', fg: 'var(--ink)', kid: false };
}
