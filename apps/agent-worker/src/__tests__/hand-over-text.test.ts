import { describe, expect, it } from 'vitest';
import { bytesOf, findingText, reportText, shareRoom } from '../hand-over-text.js';

const ROOM = 1000;
const FOUND_SHARE = 666;
const NOTE_FINDINGS = "\n[... cut: the findings reached Studio's limit of 8 KiB]";
const text = (bytes: number) => 'a'.repeat(bytes);

describe('sharing a room between the findings and the report', () => {
  it('gives the findings exactly two thirds and the report the rest when both are over', () => {
    const shared = shareRoom({ findings: text(2000), report: text(2000) }, ROOM);

    expect(bytesOf(shared.findings!.text)).toBe(FOUND_SHARE);
    expect(bytesOf(shared.report!.text)).toBe(ROOM - FOUND_SHARE);
    expect([shared.findings!.cut, shared.report!.cut]).toEqual([true, true]);
  });

  it('keeps findings of exactly two thirds whole and gives a report the rest', () => {
    const shared = shareRoom({ findings: text(FOUND_SHARE), report: text(2000) }, ROOM);

    expect(shared.findings).toEqual({ text: text(FOUND_SHARE), cut: false });
    expect(bytesOf(shared.report!.text)).toBe(ROOM - FOUND_SHARE);
  });

  it('cuts findings one byte over two thirds back to two thirds', () => {
    const shared = shareRoom({ findings: text(FOUND_SHARE + 1), report: text(2000) }, ROOM);

    expect(bytesOf(shared.findings!.text)).toBe(FOUND_SHARE);
    expect(shared.findings!.text.endsWith(NOTE_FINDINGS)).toBe(true);
  });

  it('gives the findings all a small report leaves', () => {
    const shared = shareRoom({ findings: text(2000), report: text(100) }, ROOM);

    expect(shared.report).toEqual({ text: text(100), cut: false });
    expect(bytesOf(shared.findings!.text)).toBe(ROOM - 100);
  });

  it('gives the report all small findings leave', () => {
    const shared = shareRoom({ findings: text(100), report: text(2000) }, ROOM);

    expect(shared.findings).toEqual({ text: text(100), cut: false });
    expect(bytesOf(shared.report!.text)).toBe(ROOM - 100);
  });

  it('gives one part alone the whole room', () => {
    expect(bytesOf(shareRoom({ findings: text(2000) }, ROOM).findings!.text)).toBe(ROOM);
    expect(bytesOf(shareRoom({ report: text(2000) }, ROOM).report!.text)).toBe(ROOM);
  });
});

describe('the untrusted lines of a hand-over', () => {
  const controls = [11, 12, 0, 1, 27, 127, 133, 0x2028, 0x2029, 13].map((code) =>
    String.fromCharCode(code),
  );

  it('reads vertical tab, form feed and other control characters as line breaks, in a report', () => {
    for (const control of controls) {
      const lines = reportText(`one${control}=====`).split('\n');

      expect(lines).toEqual(['  one', '  =====']);
    }
  });

  it('reads them as line breaks in a finding and flattens them in its file', () => {
    for (const control of controls) {
      const finding = { text: `one${control}two`, file: `a${control}b.ts`, line: 3 };

      expect(findingText(finding)).toBe('- a b.ts:3: one\n  two');
    }
  });

  it('keeps a tab inside its line', () => {
    expect(reportText('a\tb')).toBe('  a\tb');
  });
});
