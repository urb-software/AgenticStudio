import { describe, expect, it } from 'vitest';
import { IssueList } from '../issue-list.js';
import { LogRedaction } from '../log-redaction.js';

const entry = (number: number, patch: object = {}) => ({
  number,
  title: `Issue ${number}`,
  labels: ['bug'],
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...patch,
});

describe('IssueList', () => {
  it('keeps the entries in their order', () => {
    const list = IssueList.load([entry(3), entry(2)], LogRedaction.NONE);

    expect(list.issues.map((issue) => issue.number)).toEqual([3, 2]);
  });

  it('keeps at most fifty entries, twenty labels each, and cuts the titles and labels', () => {
    const many = Array.from({ length: 60 }, (_, i) => entry(i + 1));
    expect(IssueList.load(many, LogRedaction.NONE).issues).toHaveLength(IssueList.MAX);
    const [first] = IssueList.load(
      [
        entry(1, {
          title: 'T'.repeat(300),
          labels: Array.from({ length: 30 }, () => 'L'.repeat(80)),
        }),
      ],
      LogRedaction.NONE,
    ).issues;
    expect(first!.title).toHaveLength(IssueList.TITLE_MAX_LENGTH);
    expect(first!.labels).toHaveLength(IssueList.LABELS_MAX);
    expect(first!.labels.every((label) => label.length <= IssueList.LABEL_MAX_LENGTH)).toBe(true);
  });

  it('masks a token in a title or label, and drops an entry whose title is left empty', () => {
    const token = `ghp_${'a1B2'.repeat(9)}`;
    const list = IssueList.load(
      [entry(1, { title: `Rotate ${token}`, labels: [token] }), entry(2, { title: '\u0000' })],
      LogRedaction.NONE,
    );

    expect(JSON.stringify(list.issues)).not.toContain(token);
    expect(list.issues.map((issue) => issue.number)).toEqual([1]);
  });
});
