import { describe, expect, it } from 'vitest';
import { type ReachMark, trackReachDenials } from '../../../../platform/auth/reach-denials.js';
import { isWithinReach } from '../within-reach.js';

describe('isWithinReach', () => {
  it('allows a Project in the reach and records nothing', () => {
    const mark: ReachMark = {};
    expect(trackReachDenials(mark, () => isWithinReach(['a'], 'a'))).toBe(true);
    expect(trackReachDenials(mark, () => isWithinReach(null, 'b'))).toBe(true);
    expect(mark.deniedProjectId).toBeUndefined();
  });

  it('refuses a Project outside the reach and records its id for the request', () => {
    const mark: ReachMark = {};
    expect(trackReachDenials(mark, () => isWithinReach(['a'], 'b'))).toBe(false);
    expect(mark.deniedProjectId).toBe('b');
  });

  it('refuses quietly when no request is tracked', () => {
    expect(isWithinReach([], 'a')).toBe(false);
  });
});
