// The recordings that were on the computer that made this bundle, which may be none (assets/spoken/README.md). By
// itself, because Metro reads this call and jest cannot.
export const spoken = (
  require as unknown as { context(dir: string, deep: boolean, files: RegExp): { (key: string): unknown; keys(): string[] } }
).context('../../assets/spoken', false, /\.(wav|json)$/);
