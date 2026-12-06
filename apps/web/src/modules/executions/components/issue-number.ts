/** The largest number the API accepts (a PostgreSQL integer). */
const NUMBER_MAX = 2_147_483_647;

/** The number typed (a leading # is allowed), or `null` when it is not a whole number from 1 the API accepts. */
export function issueNumberOf(text: string): number | null {
  const trimmed = text.trim().replace(/^#/, '');
  if (!/^[1-9][0-9]{0,9}$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return number <= NUMBER_MAX ? number : null;
}
