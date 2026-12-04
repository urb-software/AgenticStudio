import { describe, expect, it } from 'vitest';
import { isGitHubIssueUrl, isGitHubRepositoryUrl } from '../components/github-links';

describe('isGitHubRepositoryUrl', () => {
  it.each([
    'https://github.com/acme/shop.git',
    'https://github.com/acme/shop',
    'https://github.com/acme/shop/',
    'git@github.com:acme/shop.git',
    'ssh://git@github.com/acme/shop.git',
    'https://GitHub.com/Acme/Shop.git',
  ])('accepts %s', (url) => {
    expect(isGitHubRepositoryUrl(url)).toBe(true);
  });

  it.each([
    'https://gitlab.com/acme/shop.git',
    'https://github.com.evil.test/acme/shop.git',
    'https://evil.test/github.com/acme/shop.git',
    'git@gitlab.com:acme/shop.git',
    'file:///srv/git/acme/shop.git',
    'http://github.com/acme/shop.git',
    'https://github.com/acme',
    'https://github.com/acme/shop/extra',
    'https://user:pw@github.com/acme/shop.git',
    'github.com/acme/shop',
    '',
  ])('refuses %s', (url) => {
    expect(isGitHubRepositoryUrl(url)).toBe(false);
  });
});

describe('isGitHubIssueUrl', () => {
  it('accepts the page of an Issue on github.com over https', () => {
    expect(isGitHubIssueUrl('https://github.com/acme/shop/issues/12')).toBe(true);
  });

  it.each([
    'https://github.com/acme/shop/pull/12',
    'https://github.com/acme/shop/issues/0',
    'https://github.com/acme/shop/issues/12/comments',
    'https://github.com/acme/shop/issues/12?x=1',
    'http://github.com/acme/shop/issues/12',
    'https://evil.test/acme/shop/issues/12',
    'https://u:p@github.com/acme/shop/issues/12',
    'javascript:alert(1)',
  ])('refuses %s', (url) => {
    expect(isGitHubIssueUrl(url)).toBe(false);
  });
});
