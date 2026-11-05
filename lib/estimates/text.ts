/** Standard PDF fonts only cover WinAnsi; transliterate or replace the rest. */
const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const FALLBACK: Record<string, string> = { ı: "i", İ: "I", ł: "l", Ł: "L", đ: "d", Đ: "D", ș: "s", ț: "t", Ș: "S", Ț: "T" };

export function winAnsiSafe(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const ok = (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRA.includes(ch) || ch === "\n";
    if (ok) {
      out += ch;
      continue;
    }
    const mapped = FALLBACK[ch] ?? ch.normalize("NFD").replace(/\p{M}/gu, "");
    out += [...mapped].every((c) => c.codePointAt(0)! < 0x7f) && mapped ? mapped : "?";
  }
  return out;
}

