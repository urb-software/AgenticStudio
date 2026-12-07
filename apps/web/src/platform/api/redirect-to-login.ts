// Private to platform/api: shared by the client (index.ts) and the schema checks (schemas.ts).

/** Where the UI goes when the API answers 401. */
export const LOGIN_PATH = '/login';

export function redirectToLogin(): void {
  if (typeof window !== 'undefined' && window.location.pathname !== LOGIN_PATH) {
    // A full page load, not a client-side push: no protected UI state survives.
    window.location.replace(LOGIN_PATH);
  }
}
