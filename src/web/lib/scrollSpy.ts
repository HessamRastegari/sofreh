/** The section the reader is in: the last one whose top has passed the line `y` (page px), or null. */
export function activeSection(sections: { id: string; top: number }[], y: number): string | null {
  let best: { id: string; top: number } | null = null;
  for (const s of sections) if (s.top <= y && (!best || s.top > best.top)) best = s;
  return best?.id ?? null;
}
