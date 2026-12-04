import { describe, expect, it } from 'vitest';
import { IssueText } from '../issue-text.js';
import { LogRedaction } from '../log-redaction.js';

describe('IssueText', () => {
  it('keeps a text that fits, with line breaks normalised and control characters gone', () => {
    const text = IssueText.of('a\r\nb\rc\u0000d\te', 100, LogRedaction.NONE);

    expect(text).toMatchObject({ text: 'a\nb\ncd\te', cut: false });
  });

  it('masks what the log rules mask, a token for one', () => {
    const token = `ghp_${'a1B2'.repeat(9)}`;
    const text = IssueText.of(`Use ${token} here`, 100, LogRedaction.NONE);

    expect(text.text).not.toContain(token);
  });

  it('cuts at a line break near the end, and says so', () => {
    const text = IssueText.of('one\ntwo\nthree\nfour', 12, LogRedaction.NONE);

    expect(text).toMatchObject({ text: 'one\ntwo', cut: true });
  });

  it('cuts in the middle of a long line when no line break is near', () => {
    expect(IssueText.of('abcdefghij', 4, LogRedaction.NONE)).toMatchObject({
      text: 'abcd',
      cut: true,
    });
  });

  it('never leaves half of a surrogate pair', () => {
    const text = IssueText.of('ab\u{1F600}cd', 3, LogRedaction.NONE);

    expect(text).toMatchObject({ text: 'ab', cut: true });
  });

  it('cuts again after redaction made the text longer than the limit', () => {
    const known = LogRedaction.of(['super-secret-value']);
    const text = IssueText.of('super-secret-value', 5, known);

    expect(text.text.length).toBeLessThanOrEqual(5);
    expect(text.text).not.toContain('super');
  });
});
