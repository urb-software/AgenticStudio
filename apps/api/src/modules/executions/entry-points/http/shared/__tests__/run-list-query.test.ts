import { describe, expect, it } from 'vitest';
import { FieldProblemException } from '../../../../../../platform/http/problem-details.js';
import { parseRunListQuery } from '../run-list-query.js';

describe('parseRunListQuery', () => {
  it('has no filter without a query', () => {
    expect(parseRunListQuery({})).toEqual({});
  });

  it.each([
    ['1', 1],
    ['12', 12],
    ['2147483647', 2_147_483_647],
  ])('takes the Issue number %s', (text, number) => {
    expect(parseRunListQuery({ issue: text })).toEqual({ issue: number });
  });

  it.each([
    '0',
    '-1',
    '01',
    '1.5',
    '1e3',
    ' 7',
    '7 ',
    '',
    'abc',
    '2147483648',
    '99999999999',
    '+7',
  ])('refuses the Issue number %j with a 422', (text) => {
    try {
      parseRunListQuery({ issue: text });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(FieldProblemException);
      expect((error as FieldProblemException).getStatus()).toBe(422);
    }
  });

  it('refuses a repeated Issue number and ignores another parameter, as the lists always did', () => {
    expect(() => parseRunListQuery({ issue: ['1', '2'] })).toThrow(FieldProblemException);
    expect(parseRunListQuery({ state: 'failed' })).toEqual({});
  });
});
