/** Decode the HTML entities returned in text from upstream catalogues.
 *
 * Keep this as a text-only transform: callers still render the result as React text,
 * never as HTML. A single pass is intentional so `&amp;#...;` is not recursively decoded.
 */
export function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  };

  return value.replace(/&(#(?:x[\da-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (entity, token: string) => {
    if (token[0] !== '#') return named[token.toLowerCase()] ?? entity;

    const isHex = token[1]?.toLowerCase() === 'x';
    const codePoint = Number.parseInt(token.slice(isHex ? 2 : 1), isHex ? 16 : 10);
    if (
      !Number.isFinite(codePoint) ||
      codePoint === 0 ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)
    ) {
      return '\uFFFD';
    }
    return String.fromCodePoint(codePoint);
  });
}
