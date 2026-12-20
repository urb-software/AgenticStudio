import { describe, expect, it } from 'vitest';
import { type ReachMark, trackReachDenials } from '../../../../platform/auth/reach-denials.js';
import { admitWithinReach } from '../within-reach.js';

const B = '22222222-2222-4222-8222-222222222222';

describe('admitWithinReach', () => {
  it('allows a Project in the reach and records nothing', () => {
    const mark: ReachMark = {};
    expect(trackReachDenials(mark, () => admitWithinReach(['a'], 'a'))).toBe(true);
    expect(trackReachDenials(mark, () => admitWithinReach(null, 'b'))).toBe(true);
    expect(mark.denied).toBeUndefined();
  });

  it('refuses a Project outside the reach and records its id for the request', () => {
    const mark: ReachMark = {};
    expect(trackReachDenials(mark, () => admitWithinReach(['a'], B))).toBe(false);
    expect(mark.projectId).toBe(B);
  });

  it('refuses quietly when no request is tracked', () => {
    expect(admitWithinReach([], 'a')).toBe(false);
  });
});
