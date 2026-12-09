export function normalizePrizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** New prize codes carry the `OKG` prefix (OK + type letter G). */
export function isPrizeCode(code: string): boolean {
  return /^OKG[0-9A-Z]{10}$/.test(normalizePrizeCode(code));
}

/** 13 characters become `OKG-XXXXX-XXXXX`; other shapes are shown as given. */
export function formatPrizeCode(code: string): string {
  const c = normalizePrizeCode(code);
  if (c.length !== 13) return code;
  return `${c.slice(0, 3)}-${c.slice(3, 8)}-${c.slice(8)}`;
}
