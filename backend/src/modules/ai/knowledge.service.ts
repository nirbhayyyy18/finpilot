/** Split a source document into bounded, overlapping RAG chunks without losing text. */
export function splitKnowledgeText(
  input: string,
  maxChars = 1_600,
  overlapChars = 200,
): string[] {
  const text = input.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  if (!Number.isInteger(maxChars) || maxChars < 200) throw new Error("INVALID_CHUNK_SIZE");
  if (!Number.isInteger(overlapChars) || overlapChars < 0 || overlapChars >= maxChars) throw new Error("INVALID_CHUNK_OVERLAP");

  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      const paragraphBreak = window.lastIndexOf("\n\n");
      const lineBreak = window.lastIndexOf("\n");
      const sentenceBreak = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
      const spaceBreak = window.lastIndexOf(" ");
      const preferred = [paragraphBreak, lineBreak, sentenceBreak, spaceBreak].find((position) => position >= Math.floor(maxChars * 0.6));
      if (preferred !== undefined) end = start + preferred + (preferred === sentenceBreak ? 1 : 0);
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;
    const nextStart = Math.max(start + 1, end - overlapChars);
    start = nextStart;
  }
  return chunks;
}
