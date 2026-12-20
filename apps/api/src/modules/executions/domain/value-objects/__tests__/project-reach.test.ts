import { describe, expect, it } from 'vitest';
import { ProjectReach } from '../project-reach.js';

describe('ProjectReach', () => {
  it('reaches every Project for null', () => {
    expect(ProjectReach.of(null).allows('a')).toBe(true);
  });

  it('reaches only the listed Projects', () => {
    expect(ProjectReach.of(['a', 'b']).allows('b')).toBe(true);
    expect(ProjectReach.of(['a', 'b']).allows('c')).toBe(false);
  });

  it('reaches none for an empty list', () => {
    expect(ProjectReach.of([]).allows('a')).toBe(false);
  });
});
