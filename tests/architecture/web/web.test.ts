import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listDirectories } from '../harness';
import { describeGate, REPO_ROOT } from '../suite';
import { webGate } from './gate';
import { designSystemImportViolations } from './styling-rules';

describeGate('web', webGate, 'apps/web', [
  {
    fixture: 'app-imports-module-public-entrypoint',
    expected: [],
    qualityRow: 'Web imports `@/modules/agents` public entrypoint',
  },
  {
    fixture: 'module-deep-imports-private-store',
    expected: ['web-cross-module-public-entrypoints-only'],
    qualityRow: "Web deep-imports another module's private Zustand store",
  },
  {
    fixture: 'app-imports-module-shell-entrypoint',
    expected: [],
    qualityRow: "A module's folder has a `shell.ts` of re-exports from inside the module",
  },
  {
    fixture: 'module-root-file-with-code',
    qualityRow:
      "A file directly in a module's folder holds code, is `.tsx`, uses `export *`, or re-exports from outside its module",
    expected: ['web-module-root-files-are-entrypoints'],
  },
  {
    fixture: 'module-root-tsx-file',
    qualityRow:
      "A file directly in a module's folder holds code, is `.tsx`, uses `export *`, or re-exports from outside its module",
    expected: ['web-cross-module-public-entrypoints-only', 'web-module-root-files-are-entrypoints'],
  },
  {
    fixture: 'module-root-file-reexports-other-module',
    qualityRow:
      "A file directly in a module's folder holds code, is `.tsx`, uses `export *`, or re-exports from outside its module",
    expected: ['web-module-root-files-are-entrypoints'],
  },
  {
    fixture: 'module-root-export-star',
    qualityRow:
      "A file directly in a module's folder holds code, is `.tsx`, uses `export *`, or re-exports from outside its module",
    expected: ['web-module-root-files-are-entrypoints'],
  },
  { fixture: 'modules-and-app-import-platform', expected: [] },
  { fixture: 'generated-client-internal-cycle', expected: [] },
  {
    fixture: 'root-layout-reaches-api-schemas',
    expected: ['web-shell-does-not-reach-api-schemas'],
    qualityRow:
      'The Studio layout, the root layout or page, `_shell/` or `/login` reaches the generated Zod schemas (`platform/api/schemas`)',
  },
  {
    fixture: 'shell-reaches-api-schemas',
    expected: ['web-shell-does-not-reach-api-schemas'],
    qualityRow:
      'The Studio layout, the root layout or page, `_shell/` or `/login` reaches the generated Zod schemas (`platform/api/schemas`)',
  },
  {
    fixture: 'app-deep-imports-module-internals',
    expected: ['web-app-imports-public-entrypoints-only'],
  },
  { fixture: 'shared-imports-module', expected: ['web-shared-no-upward-imports'] },
  { fixture: 'shared-imports-platform', expected: ['web-shared-no-upward-imports'] },
  { fixture: 'module-imports-app', expected: ['web-modules-no-app'] },
  { fixture: 'unresolved-alias-import', expected: ['web-local-imports-resolve'] },
  { fixture: 'unresolved-workspace-import', expected: ['web-local-imports-resolve'] },
  { fixture: 'platform-imports-module', expected: ['web-platform-no-business-modules'] },
  { fixture: 'imports-server-code', expected: ['web-no-server-code'] },
  { fixture: 'imports-agent-definitions-package', expected: [] },
  { fixture: 'imports-node-only-module', expected: ['web-no-server-code'] },
  { fixture: 'modules-cycle-through-entrypoints', expected: ['web-no-module-cycle'] },
  { fixture: 'file-cycle', expected: ['web-no-circular'] },
  {
    fixture: 'generated-client-imports-server-code',
    expected: ['web-no-server-code', 'web-platform-no-business-modules'],
  },
  {
    fixture: 'module-imports-generated-client',
    expected: ['web-generated-client-only-via-platform-api'],
  },
  {
    fixture: 'app-deep-imports-platform-auth',
    expected: ['web-platform-auth-public-entrypoint-only'],
  },
  {
    fixture: 'module-deep-imports-platform-auth',
    expected: ['web-platform-auth-public-entrypoint-only'],
  },
  {
    fixture: 'database-package-unresolved-import',
    expected: ['web-no-server-code', 'web-database-package-imports-resolve'],
  },
  { fixture: 'styling-uses-tokens', expected: [] },
  { fixture: 'module-imports-design-system', expected: ['web-no-design-system-imports'] },
  { fixture: 'css-imports-design-system', expected: ['web-no-design-system-imports'] },
  { fixture: 'alias-to-design-system', expected: ['web-no-design-system-imports'] },
  { fixture: 'next-config-aliases-design-system', expected: ['web-no-design-system-imports'] },
  { fixture: 'colour-literal-in-class-name', expected: ['web-no-colour-literals'] },
  { fixture: 'colour-function-in-css', expected: ['web-no-colour-literals'] },
  { fixture: 'colour-literal-in-scss', expected: ['web-no-colour-literals'] },
  { fixture: 'nested-colour-function-in-css', expected: ['web-no-colour-literals'] },
  { fixture: 'nested-colour-function-in-script', expected: ['web-no-colour-literals'] },
  { fixture: 'digits-hex-in-script-string', expected: ['web-no-colour-literals'] },
  { fixture: 'colour-in-data-uri', expected: ['web-no-colour-literals'] },
  { fixture: 'colour-in-scss-include', expected: ['web-no-colour-literals'] },
  { fixture: 'tailwind-config-aliases-design-system', expected: ['web-no-design-system-imports'] },
  { fixture: 'vitest-config-aliases-design-system', expected: ['web-no-design-system-imports'] },
  { fixture: 'style-prop-carries-colour', expected: ['web-no-style-colours'] },
  { fixture: 'style-prop-colour-in-value', expected: ['web-no-style-colours'] },
  { fixture: 'palette-utility-in-class-name', expected: ['web-no-palette-utilities'] },
  { fixture: 'scrim-outside-shared-ui', expected: ['web-no-palette-utilities'] },
  { fixture: 'scrim-colour-not-background', expected: ['web-no-palette-utilities'] },
  { fixture: 'palette-variable-in-css', expected: ['web-no-palette-utilities'] },
]);

// The gate above proves the design-system import ban on fixtures; this applies it to every app.
describe('architecture:web design-system imports in apps/*', () => {
  const apps = listDirectories(REPO_ROOT, 'apps');

  it('finds the apps', () => {
    expect(apps).toContain('web');
  });

  it.each(apps)('apps/%s does not import design-system/', (app) => {
    expect(designSystemImportViolations(join(REPO_ROOT, 'apps', app))).toEqual([]);
  });
});
