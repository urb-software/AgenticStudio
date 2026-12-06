import { describe, expect, it } from 'vitest';
import { neutralizeClosingWords } from '../closing-words.js';

const KEYWORDS = [
  'close',
  'closes',
  'closed',
  'fix',
  'fixes',
  'fixed',
  'resolve',
  'resolves',
  'resolved',
];
const REFERENCES = [
  '#7',
  '#2147483647',
  'octo/hello-world#7',
  'Octo.Org/hello_world.js#7',
  'GH-7',
  'gh-7',
  'https://github.com/octo/hello-world/issues/7',
  'https://github.com/octo/hello-world/pull/7',
];

describe('neutralizeClosingWords', () => {
  describe.each(KEYWORDS)('the keyword %s', (keyword) => {
    it.each(REFERENCES)('becomes Refs before %s, in any case', (reference) => {
      for (const word of [
        keyword,
        keyword.toUpperCase(),
        keyword[0]!.toUpperCase() + keyword.slice(1),
      ]) {
        expect(neutralizeClosingWords(`${word} ${reference}`)).toBe(`Refs ${reference}`);
      }
    });
  });

  it.each([
    ['Fixes: #7', 'Refs: #7'],
    ['Fixes:#7', 'Refs:#7'],
    ['Fixes   #7', 'Refs   #7'],
    ['Fixes\t#7', 'Refs\t#7'],
    ['Fixes\n#7', 'Refs\n#7'],
    ['Fixes #7', 'Refs #7'],
    ['**Fixes** #7', '**Refs** #7'],
    ['**Fixes #7**', '**Refs #7**'],
    ['**Fixes:** #7', '**Refs:** #7'],
    ['_closes_ #7', '_Refs_ #7'],
    ['`resolves` #7', '`Refs` #7'],
    ['~~Fixed~~ #7', '~~Refs~~ #7'],
    ['Fixes [#7]', 'Refs [#7]'],
    ['Fixes **#7**', 'Refs **#7**'],
    ['Fixes _#7_', 'Refs _#7_'],
    ['Fixes __#7__', 'Refs __#7__'],
    ['Fixes ~~#7~~', 'Refs ~~#7~~'],
    ['Fixes `#7`', 'Refs `#7`'],
    ['Fixes: **#7**', 'Refs: **#7**'],
    ['**Fixes:** **#7**', '**Refs:** **#7**'],
    ['**Fixes** _octo/hello#7_', '**Refs** _octo/hello#7_'],
    ['Fixes#7', 'Refs#7'],
    ['Fixes#7 and closes**GH-8**', 'Refs#7 and Refs**GH-8**'],
    ['Fixes [**#7**]', 'Refs [**#7**]'],
    [
      'Fixes <https://github.com/octo/hello/issues/7>',
      'Refs <https://github.com/octo/hello/issues/7>',
    ],
    ['Closes #1, closes #2 and resolves #3', 'Refs #1, Refs #2 and Refs #3'],
    ['Fixes #1 fixes #2', 'Refs #1 Refs #2'],
    ['Fixes #7', 'Refs #7'],
    ['Summary\n\nFixes #7\nCloses #8\n- resolves #9', 'Summary\n\nRefs #7\nRefs #8\n- Refs #9'],
    ['> Fixes #7', '> Refs #7'],
  ])('rewrites %j', (text, expected) => {
    expect(neutralizeClosingWords(text)).toBe(expected);
  });

  it('turns the numbers of other Issues and repositories as well', () => {
    expect(neutralizeClosingWords('Fixes #1 and fixes other/repo#99')).toBe(
      'Refs #1 and Refs other/repo#99',
    );
  });

  it.each([
    'fixed the bug',
    'This fixes the login and closes the loop.',
    'Closes the window #7',
    'Refs #7',
    'See #7',
    '#7',
    'Issue #7 is related',
    'The prefix #7 and a suffix',
    'unfixed #7',
    'disclosed #7',
    'prefixes #7',
    'fixer #7',
    'closest #7',
    'fixes # 7',
    'fixtures/data#3',
    'resolver/pkg#4',
    'closed-loop/x#1',
    'fixed_point/y#2',
    'closest/z#5',
    'fixing #7',
    'fixes #',
    'fixes #abc',
    'fixes GH-',
    'closes https://example.com/octo/hello/issues/7',
    'fixes the https://github.com/octo/hello/issues/7 link',
    '',
  ])('leaves %j alone', (text) => {
    expect(neutralizeClosingWords(text)).toBe(text);
  });

  it('keeps the rest of the text byte for byte', () => {
    const text = 'Line one\r\n\r\n```ts\nconst fixes = 1;\n```\n\nFixes #7 — done.\r\nTrailing  ';

    expect(neutralizeClosingWords(text)).toBe(text.replace('Fixes #7', 'Refs #7'));
  });
});
