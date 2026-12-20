import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Create a token for one of two Projects, use it against the API, revoke it. The value stays in
// a variable: never logged or put in a title, step name or message. Its project records nothing
// (playwright.config.ts), and a failed request is rethrown without Playwright's call log.
test('an API token created on the Tokens screen reads its Project, then is revoked', async ({
  page,
  request,
}) => {
  const password = process.env.E2E_OPERATOR_PASSWORD;
  if (!password) {
    throw new Error('E2E_OPERATOR_PASSWORD is not set; run the smoke test with `pnpm e2e:smoke`');
  }
  const suffix = randomBytes(4).toString('hex');
  const inReachName = `Token in reach ${suffix}`;
  const outsideName = `Token outside ${suffix}`;
  const tokenName = `smoke-${suffix}`;

  await page.goto('/login');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  const main = page.getByRole('main', { name: 'Page content' });
  for (const name of [inReachName, outsideName]) {
    await main.getByRole('button', { name: 'New project' }).click();
    const newProject = page.getByRole('dialog', { name: 'New project' });
    await newProject.getByLabel('Project name').fill(name);
    await newProject.getByRole('button', { name: 'Create project' }).click();
    await expect(newProject).toHaveCount(0);
    await expect(
      main.getByRole('list', { name: 'Projects' }).getByRole('link', { name }),
    ).toBeVisible();
  }
  const projects = await page.request.get('/api/projects');
  expect(projects.ok()).toBe(true);
  const items = ((await projects.json()) as { items: { id: string; name: string }[] }).items;
  const inReachId = items.find((project) => project.name === inReachName)?.id;
  const outsideId = items.find((project) => project.name === outsideName)?.id;
  if (!inReachId || !outsideId) throw new Error('the two Projects were not listed');

  await page.goto('/settings/tokens');
  await main.getByRole('button', { name: 'Create token' }).first().click();
  const create = page.getByRole('dialog', { name: 'Create API token' });
  await create.getByLabel('Name').fill(tokenName);
  await create.getByRole('radio', { name: 'Selected Projects' }).check();
  await create.getByRole('checkbox', { name: inReachName }).check();
  await create.getByRole('button', { name: 'Create token' }).click();
  const shown = page.getByRole('dialog', { name: 'Token created' });
  const value = ((await shown.getByTestId('api-token-value').textContent()) ?? '').trim();
  expect(value.startsWith('sat_')).toBe(true);
  await shown.getByRole('button', { name: 'Done' }).click();
  await expect(shown).toHaveCount(0);

  // `request` is a context of its own: no session cookie, only the bearer token authenticates.
  const statusWithToken = async (id: string, step: string) => {
    try {
      const response = await request.get(`/api/projects/${id}`, {
        headers: { Authorization: `Bearer ${value}` },
      });
      return response.status();
    } catch {
      // The original message carries the request headers, so only the step is named.
      throw new Error(`token read of ${step} failed`);
    }
  };
  expect(await statusWithToken(inReachId, 'the in-reach Project')).toBe(200);
  expect(await statusWithToken(outsideId, 'the outside Project')).toBe(404);

  await page.getByRole('button', { name: `Revoke ${tokenName}` }).click();
  const revoke = page.getByRole('alertdialog', { name: 'Revoke this token?' });
  await revoke.getByRole('button', { name: 'Revoke token' }).click();
  await expect(revoke).toHaveCount(0);
  await expect(page.getByRole('row', { name: new RegExp(tokenName) })).toContainText('Revoked');
  expect(await statusWithToken(inReachId, 'the revoked token')).toBe(401);
});
