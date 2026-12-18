import { MAX_EXPIRY_DAYS } from './api-token-expiry.js';

/** The most tokens that can be active (not revoked, not expired) at once. */
export const MAX_ACTIVE_TOKENS = 20;

export const API_TOKEN_NAME_MAX = 100;

/** The most Projects one token can list. */
export const MAX_TOKEN_PROJECTS = 100;

export const NAME_REQUIRED = 'Enter a name for the token.';
export const NAME_TOO_LONG = `Use at most ${API_TOKEN_NAME_MAX} characters.`;
export const PROJECTS_REQUIRED = 'Choose at least one Project, or all Projects.';
export const PROJECTS_TOO_MANY = `Choose at most ${MAX_TOKEN_PROJECTS} Projects, or all Projects.`;
export const PROJECT_INVALID = 'A chosen Project is not valid.';
export const PROJECT_MISSING = 'A chosen Project does not exist.';
export const EXPIRY_REQUIRED = 'Choose when the token expires.';
export const EXPIRY_RANGE = `In the future and at most ${MAX_EXPIRY_DAYS} days from now.`;
export const NAME_TAKEN = 'An active token already has this name.';

/** Requests one token may make per fixed window; the next one in the window is a 429. */
export const API_TOKEN_RATE_LIMIT = { maxRequests: 120, windowMs: 60_000 } as const;
