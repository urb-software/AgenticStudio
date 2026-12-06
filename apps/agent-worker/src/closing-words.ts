/**
 * A word GitHub reads as "close this Issue when the pull request merges" when a reference
 * follows it: close, fix or resolve in any of their forms.
 */
const KEYWORD = /clos(?:e[sd]?)|fix(?:e[sd]?)?|resolv(?:e[sd]?)/.source;
/** What names an Issue: `#n`, `owner/repo#n`, `GH-n` or a link to an Issue or pull request of GitHub. */
const REFERENCE =
  /#\d+|[A-Za-z0-9][\w.-]*\/[\w.-]+#\d+|GH-\d+|https?:\/\/github\.com\/[^\s/]+\/[^\s/]+\/(?:issues|pull)\/\d+/
    .source;
/** Markdown that may sit around the word and the colon (`**Fixes:** #7`). */
const MARKS = /[*_`~]*/.source;
/** What may separate the word from the reference: a colon, white space, or both. */
const GAP = /:[*_`~]*\s*|\s+/.source;

const CLOSING = new RegExp(
  // Not inside a longer word (a star or an underscore may come before: `_fixes_ #7`).
  String.raw`(?<![\p{L}\p{N}])(${KEYWORD})(?=${MARKS}(?:${GAP})[\[<(]?(?:${REFERENCE}))`,
  'giu',
);

/**
 * The text with every closing word that is followed by an Issue reference (any number, any
 * repository) replaced by `Refs`, so merging the pull request closes nothing. Words that no
 * reference follows ("fixed the bug") and references alone are left as they are.
 */
export function neutralizeClosingWords(text: string): string {
  return text.replace(CLOSING, 'Refs');
}
