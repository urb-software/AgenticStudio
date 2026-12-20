import { describe, expect, it } from 'vitest';
import { type ReachMark, recordReachDenial, trackReachDenials } from '../reach-denials.js';

describe('reach denials', () => {
  it('records the first denied Project in the tracked request, across awaits', async () => {
    const mark: ReachMark = {};
    await trackReachDenials(mark, async () => {
      await Promise.resolve();
      recordReachDenial('a');
      await new Promise((resolve) => setTimeout(resolve, 1));
      recordReachDenial('b');
    });
    expect(mark.deniedProjectId).toBe('a');
  });

  it('does nothing when no request is tracked', () => {
    expect(() => recordReachDenial('a')).not.toThrow();
  });

  it('keeps requests apart', async () => {
    const one: ReachMark = {};
    const two: ReachMark = {};
    await Promise.all([
      trackReachDenials(one, async () => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        recordReachDenial('a');
      }),
      trackReachDenials(two, async () => {
        recordReachDenial('b');
      }),
    ]);
    expect(one.deniedProjectId).toBe('a');
    expect(two.deniedProjectId).toBe('b');
  });
});
