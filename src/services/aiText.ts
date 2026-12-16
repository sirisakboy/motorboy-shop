/** Remove internal response tags and hide incomplete comment/tag suffixes from chat bubbles. */
export function stripHiddenTags(text: string, streaming = false): string {
  let out = text || '';
  const hiddenTagStart = /<!--\s*(?:SUGGESTIONS|RECOMMENDED_PARTS|LEARN_MEMORY)\s*:/i;
  while (true) {
    const match = hiddenTagStart.exec(out);
    if (!match) break;
    const close = out.indexOf('-->', match.index + match[0].length);
    if (close < 0) {
      // An incomplete internal tag is never user-facing, even after the stream has ended.
      out = out.slice(0, match.index);
      break;
    }
    out = `${out.slice(0, match.index)}${out.slice(close + 3)}`;
  }
  if (streaming) {
    // Hide any unfinished comment suffix while chunks are still arriving.
    const openComment = out.lastIndexOf('<!--');
    if (openComment >= 0 && out.indexOf('-->', openComment) < 0) out = out.slice(0, openComment);
    out = out.replace(/<(?:!-?)?$/, '');
  }
  return out;
}
