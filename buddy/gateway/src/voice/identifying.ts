// May this sentence leave for Fish? Decides only which voice speaks, so it leans towards holding back. It cannot catch
// everything: a name nobody put on the list goes through.

const PATTERNS = [
  /\S@\S+\.\S/,
  /https?:|www\.|[\w-]\.(?:com|net|org|jp|io|dev|app|info)\b/i,
  // A telephone number or a postcode, however it is spaced. Commas do not join numbers: "7, 14, 21".
  /\d(?:[\s().・‐‑–—−ー-]*\d){6}/,
  /〒/,
  /[\d〇一二三四五六七八九十百]\s*(?:丁目|番地|号室)/,
  /[\p{L}\p{N}](?:小学校|中学校)/u,
  /\b(?!(?:The|A|An|Is|Was|Does|Did|My|Our|Your|Her|His|Their|This|That|In|At|To|From|For|And|But|So|After|Before|New|Old)\b)\p{Lu}[\p{L}'’.-]*\s+(?:[Ee]lementary|[Pp]rimary|[Mm]iddle|[Jj]unior [Hh]igh|[Hh]igh)\s+[Ss]chool/u,
];

export function identifying(text: string, privateWords: string[]): boolean {
  const plain = text.normalize('NFKC');
  if (PATTERNS.some((p) => p.test(plain))) return true;
  const said = fold(plain);
  const joined = said.replace(/\s/g, '');
  return privateWords.map(fold).some((word) => {
    if (!word) return false;
    // English letters are only a match as a word of their own; Japanese has no spaces to tell by.
    if (/[a-z]/.test(word)) return new RegExp(`(?<![a-z])${word.split(/[\s-]+/).map(literal).join('[\\s-]*')}(?![a-z])`).test(said);
    return joined.includes(word.replace(/\s/g, ''));
  });
}

/** One way of writing it: half-width letters, small, hiragana. */
function fold(s: string): string {
  return s.normalize('NFKC').toLowerCase().trim().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
