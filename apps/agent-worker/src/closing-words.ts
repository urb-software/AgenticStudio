/**
 * A word GitHub reads as "close this Issue when the pull request merges" when a reference
 * follows it: close, fix or resolve in any of their forms.
 */
const KEYWORD = /clos(?:e[sd]?)|fix(?:e[sd]?)?|resolv(?:e[sd]?)/.source;
/** A reference that cannot be mistaken for a path: `#n`, `GH-n` or a link to an Issue or pull request. */
const SHORT = /#\d+|GH-\d+|https?:\/\/github\.com\/[^\s/]+\/[^\s/]+\/(?:issues|pull)\/\d+/.source;
/** `owner/repo` then a number sign and digits; it needs a colon or white space after the word (`fixtures/data` is a path). */
const QUALIFIED = /[A-Za-z0-9][\w.-]*\/[\w.-]+#\d+/.source;
/** Markdown that may sit around the word, the colon and the reference. */
const MARKS = /[*_`~]*/.source;
/** What separates the word from the reference when it is not glued to it: a colon, white space, or both. */
const GAP = /(?::[*_`~]*\s*|\s+)/.source;
const OPEN = /[[<(]?/.source;

const CLOSING = new RegExp(
  // Not inside a longer word, before or after; a star or an underscore may come before it.
  String.raw`(?<![\p{L}\p{N}])(${KEYWORD})(?![\p{L}\p{N}])` +
    String.raw`(?=${MARKS}(?:${GAP}${OPEN}${MARKS}(?:${SHORT}|${QUALIFIED})|${OPEN}${MARKS}(?:${SHORT})))`,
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
