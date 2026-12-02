import { screen } from '@testing-library/react';

/** The Run page's title, once the lazy Details have loaded too. */
export const heading = async () => {
  const title = await screen.findByRole('heading', { level: 1 });
  await screen.findByRole('heading', { level: 2, name: 'Details' }, { timeout: 10_000 });
  return title;
};
