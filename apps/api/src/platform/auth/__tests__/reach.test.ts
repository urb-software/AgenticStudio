import { describe, expect, it } from 'vitest';
import { Reach } from '../reach.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('Reach', () => {
  it('lets "all" reach any Project, one created later included', () => {
    const reach = Reach.all();
    expect(reach.allows(A)).toBe(true);
    expect(reach.allows('33333333-3333-4333-8333-333333333333')).toBe(true);
    expect(reach.filter([A, B])).toEqual([A, B]);
  });

  it('lets a listed reach reach only the listed Projects', () => {
    const reach = Reach.listed([A]);
    expect(reach.allows(A)).toBe(true);
    expect(reach.allows(B)).toBe(false);
    expect(reach.filter([B, A])).toEqual([A]);
  });

  it('reaches nothing when none is given', () => {
    expect(Reach.none().allows(A)).toBe(false);
    expect(Reach.none().filter([A])).toEqual([]);
  });

  it('tells a query which Projects to limit itself to, none meaning no limit', () => {
    expect(Reach.all().limitToProjects()).toBeNull();
    expect(Reach.listed([A, B]).limitToProjects()).toEqual([A, B]);
    expect(Reach.listed([]).limitToProjects()).toEqual([]);
    expect(Reach.none().limitToProjects()).toEqual([]);
  });
});
