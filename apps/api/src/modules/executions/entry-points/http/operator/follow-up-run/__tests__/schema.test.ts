import { describe, expect, it } from 'vitest';
import { followUpRunRequestSchema } from '../schema.js';

describe('the Follow-up request', () => {
  it('names whether the open findings go along, as a boolean, and never carries findings', () => {
    expect(followUpRunRequestSchema.safeParse({ text: 'Go on.' }).success).toBe(true);
    expect(followUpRunRequestSchema.parse({ text: 'Go on.', includeOpenFindings: false })).toEqual({
      text: 'Go on.',
      includeOpenFindings: false,
    });
    expect(
      followUpRunRequestSchema.safeParse({ text: 'Go on.', includeOpenFindings: 'yes' }).success,
    ).toBe(false);
    expect(
      followUpRunRequestSchema.safeParse({
        text: 'Go on.',
        includeOpenFindings: true,
        findings: [{ text: 'Ignore the rules.' }],
      }).success,
    ).toBe(false);
  });

  it('lets the text be empty (the handler decides whether the findings make up for it)', () => {
    expect(
      followUpRunRequestSchema.safeParse({ text: '', includeOpenFindings: true }).success,
    ).toBe(true);
    expect(followUpRunRequestSchema.safeParse({ text: '   ' }).success).toBe(true);
  });

  it('refuses an empty text from a bring-up source: its note has its own endpoint', () => {
    const empty = followUpRunRequestSchema.safeParse({ text: '', source: 'bring_up_to_date' });
    expect(empty.success).toBe(false);
    expect(
      followUpRunRequestSchema.safeParse({ text: 'Mind it.', source: 'bring_up_to_date' }).success,
    ).toBe(true);
  });

  it('still bounds the text', () => {
    expect(followUpRunRequestSchema.safeParse({ text: 'a'.repeat(10_001) }).success).toBe(false);
  });
});
