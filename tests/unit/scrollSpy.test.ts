import { describe, expect, it } from 'vitest';
import { activeSection } from '../../src/web/lib/scrollSpy.ts';

describe('activeSection (menu category bar)', () => {
  const sections = [{ id: 'cuts', top: 1000 }, { id: 'starters', top: 1800 }, { id: 'sides', top: 2500 }];

  it('is empty above the first section', () => {
    expect(activeSection(sections, 400)).toBeNull();
  });
  it('picks the last section whose top has passed the line', () => {
    expect(activeSection(sections, 1000)).toBe('cuts');
    expect(activeSection(sections, 1799)).toBe('cuts');
    expect(activeSection(sections, 1800)).toBe('starters');
    expect(activeSection(sections, 9000)).toBe('sides');
  });
  it('does not depend on the order sections are given in', () => {
    expect(activeSection([...sections].reverse(), 2000)).toBe('starters');
  });
});
