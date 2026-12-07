import { defineConfig } from '@hey-api/openapi-ts';

// Typed Fetch client and the Zod schemas of the payloads (client-side form hints; the API stays
// authoritative), from the committed OpenAPI document. Operation schemas are skipped; features
// import the rest from `platform/api/schemas`. Run through `pnpm contracts:generate`.
export default defineConfig({
  input: '../api/openapi.json',
  output: { path: 'src/platform/api/generated' },
  plugins: [
    '@hey-api/typescript',
    '@hey-api/client-fetch',
    '@hey-api/sdk',
    { name: 'zod', requests: false, responses: false },
  ],
});
