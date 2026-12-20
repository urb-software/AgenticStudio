import { describe, expect, it } from 'vitest';
import { type ReachMark, recordReachDenial, trackReachDenials } from '../reach-denials.js';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';

describe('reach denials', () => {
  it('records the first denied Project in the tracked request, across awaits', async () => {
    const mark: ReachMark = {};
    await trackReachDenials(mark, async () => {
      await Promise.resolve();
      recordReachDenial(U1);
      await new Promise((resolve) => setTimeout(resolve, 1));
      recordReachDenial(U2);
    });
    expect(mark).toEqual({ denied: true, projectId: U1 });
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
        recordReachDenial(U1);
      }),
      trackReachDenials(two, async () => {
        recordReachDenial(U2);
      }),
    ]);
    expect(one.projectId).toBe(U1);
    expect(two.projectId).toBe(U2);
  });

  it('marks the denial but keeps no id that is not a canonical lower-case UUID', () => {
    for (const odd of [
      'not-a-uuid',
      'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
      `${U1}
forged`,
      '',
    ]) {
      const mark: ReachMark = {};
      trackReachDenials(mark, () => recordReachDenial(odd));
      expect(mark).toEqual({ denied: true });
    }
  });
});
