import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkGate, listDirectories, ruleNames, type Gate } from './harness';

export const REPO_ROOT = join(import.meta.dirname, '..', '..');

/** The fixture table of docs/engineering/quality.md §5, with the gate that proves each row. */
export const QUALITY_TABLE = [
  { row: 'Handler imports a port from its own module', expected: 'PASS', gate: 'api' },
  { row: "Handler imports another module's private repository", expected: 'FAIL', gate: 'api' },
  { row: 'Domain imports ORM/NestJS', expected: 'FAIL', gate: 'api' },
  { row: 'Consumer imports publisher-owned public versioned event', expected: 'PASS', gate: 'api' },
  { row: 'Module publishes an unversioned integration event', expected: 'FAIL', gate: 'api' },
  { row: 'Two modules define the same integration event', expected: 'FAIL', gate: 'api' },
  {
    row: 'Integration event re-exported by another module or under another name',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'Repository contract declared outside `domain/repositories/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`domain/`, `application/ports/` or `contracts/` reaches the ORM, a concrete client or (`domain/`) a framework, runtime module or `platform/` through a re-export chain',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `contracts/` file imports `shared/` or `platform/`, or the `contracts/` of another module',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `contracts/` file imports the `contracts/` of another module',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'An event file imports only `zod`',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'An event file imports a module other than `zod` (import, export from, require)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A module uses the `secret` model or runs raw SQL on `secrets` (any statement, quoted or qualified)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A module reads `secretsKey` outside `platform/config` and `platform/secrets` (property, destructuring, element access)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`packages/contracts` exports no name shaped like an event version',
    expected: 'PASS',
    gate: 'monorepo',
  },
  {
    row: '`packages/contracts` exports a `<Name>V<n>` or `<Name>V<n>Schema` name',
    expected: 'FAIL',
    gate: 'monorepo',
  },
  { row: 'Web imports `@/modules/agents` public entrypoint', expected: 'PASS', gate: 'web' },
  { row: "Web deep-imports another module's private Zustand store", expected: 'FAIL', gate: 'web' },
  {
    row: "A file directly in a module's folder holds code, is `.tsx`, uses `export *`, or re-exports from outside its module",
    expected: 'FAIL',
    gate: 'web',
  },
  {
    row: "A module's folder has a `shell.ts` of re-exports from inside the module",
    expected: 'PASS',
    gate: 'web',
  },
  {
    row: 'The Studio layout, the root layout or page, `_shell/` or `/login` reaches the generated Zod schemas (`platform/api/schemas`)',
    expected: 'FAIL',
    gate: 'web',
  },
  { row: 'Two modules introduce a dependency cycle', expected: 'FAIL', gate: 'api' },
  {
    row: '`application/` imports an HTTP, schema, OpenAPI, queue or scheduler API',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`application/` imports only domain, ports and its own files',
    expected: 'PASS',
    gate: 'api',
  },
  { row: '`entry-points/` imports a handler', expected: 'PASS', gate: 'api' },
  {
    row: '`entry-points/` imports a repository interface, port or infrastructure file',
    expected: 'FAIL',
    gate: 'api',
  },
  { row: '`contracts/` holds `index.ts` and `events/` only', expected: 'PASS', gate: 'api' },
  { row: '`contracts/` holds another file', expected: 'FAIL', gate: 'api' },
  { row: '`contracts/` holds another directory', expected: 'FAIL', gate: 'api' },
  { row: 'A production file of a module imports a test file', expected: 'FAIL', gate: 'api' },
  { row: 'A test file imports a test helper', expected: 'PASS', gate: 'api' },
  { row: 'A feature imports another feature of its module', expected: 'FAIL', gate: 'api' },
  { row: 'A feature imports a port, the domain or its own files', expected: 'PASS', gate: 'api' },
  {
    row: 'A test of `application/` imports `platform/queue/` (tests are not checked)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A test of a feature imports another feature (tests are not checked)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A subdirectory of `entry-points/http/shared/` is named `shared`, `common`, `utils` or `helpers`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A module has `entry-points/http/shared/` (the one exemption)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A module has a `shared`, `common`, `utils` or `helpers` directory, e.g. `application/shared/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`domain/entities/` file exports a class with a non-public constructor',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: '`domain/entities/` file exports a class with a public constructor, or no class',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`entry-points/` imports a type from `domain/entities/`',
    expected: 'PASS',
    gate: 'api',
  },
  { row: '`entry-points/` imports a class from `domain/entities/`', expected: 'FAIL', gate: 'api' },
  {
    row: '`entry-points/` imports an error class from an errors file in `domain/errors/`',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A handler returns ids, values or a view type of its own, and exports its input and result types',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A handler returns an entity class, does not export its result type, or has a public method with no declared return type',
    expected: 'FAIL',
    gate: 'api',
  },
  { row: 'A repository interface refers to one entity file', expected: 'PASS', gate: 'api' },
  {
    row: 'A repository interface refers to two entity files, or its main type is under `domain/value-objects/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A repository interface returns its entity, its pinned child entity, or a value object its entity holds as a readonly field',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A repository interface returns an `…Data` type, a facts type, or a value object its entity does not hold as a readonly field',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'An entity restores from its data and a value object offers `restore` and `toData`',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A class under `domain/` declares `snapshot` or `toSnapshot`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `-snapshot.ts` file in `domain/entities/` (only `-data.ts` and `-facts.ts` are companions)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'An entity file imports another entity file for an id type',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'An entity file imports another entity file for anything else',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'Nothing under `domain/value-objects/` or `domain/errors/` imports from `domain/entities/`',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A file under `domain/value-objects/` or `domain/errors/` imports (or re-exports from) `domain/entities/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: "A module's `domain/` has no import cycle",
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: "A module's `domain/` has an import cycle, type-only imports and `export … from` included",
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A type-only companion of an entity (`-data`, `-facts`) exports types only',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A companion file exports a class, a function, a value or `export *`',
    expected: 'FAIL',
    gate: 'api',
  },
  { row: 'A module has no `domain/services/` directory', expected: 'PASS', gate: 'api' },
  { row: 'A module has a `domain/services/` directory', expected: 'FAIL', gate: 'api' },
  {
    row: 'A `domain/value-objects/` file exports one class or one record, with the lists and guards that describe it',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A `domain/value-objects/` file exports a constant that is not a list of allowed values and no class',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `domain/value-objects/` file exports two classes, two records, or a record not named after its class',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A module has no `factories` directory under `domain/` or `application/` (tests are not checked)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A `domain/value-objects/` file exports a constant that is not a list beside a class',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A module has a `factories` directory under `domain/` or `application/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `domain/` class only has methods returning another class',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `domain/` class has state, or methods returning its own class',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A public static method of an entity or value object returns its own class',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A public static method of an entity or value object returns something else, or declares no return type',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `domain/` top-level function is an exported type guard, or a short unexported helper without domain types',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A `domain/` unexported function is over ten lines or names a domain type',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `domain/` class has an instance member, or is an error class',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A `domain/` class has no instance member',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`domain/` imports no runtime module (tests are not checked)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: '`domain/` imports `node:crypto`, `fs`, `dns`, `timers` or another runtime module',
    expected: 'FAIL',
    gate: 'api',
  },
  { row: '`domain/` imports only `domain/` and plain libraries', expected: 'PASS', gate: 'api' },
  { row: '`domain/` imports from `application/ports/`', expected: 'FAIL', gate: 'api' },
  {
    row: 'A domain test imports only the domain and test helpers',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A domain test imports a database client or container tooling',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `domain/entities/` file exports exactly one class and no function',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A `domain/entities/` file exports a second class or any function',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: '`domain/` exports only classes, types, constants and type guards',
    expected: 'PASS',
    gate: 'api',
  },
  { row: '`domain/` exports a function other than a type guard', expected: 'FAIL', gate: 'api' },
  {
    row: 'An application collaborator imports ports and the domain',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'An application collaborator imports `application/features/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A structure rule is broken in a module the app does not have (`billing`)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'The reference module fixture (the complete approved layout)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'An entry point imports a repository interface or port file by any route (nested, side-effect, dynamic, re-exported by a handler)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'An entry point imports an error class through a handler, or a test imports a fake from `ports/__tests__/`',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'Repository methods and application collaborators match the pinned lists',
    expected: 'PASS',
    gate: 'pinned',
  },
  {
    row: 'A repository method or application collaborator is added, renamed or removed without updating its pinned list',
    expected: 'FAIL',
    gate: 'pinned',
  },
  {
    row: 'The aggregate roots match the pinned record',
    expected: 'PASS',
    gate: 'pinned',
  },
  {
    row: 'An aggregate root is added or removed without updating its pinned record',
    expected: 'FAIL',
    gate: 'pinned',
  },
  {
    row: 'A `*-data.ts` file is imported only by its own entity and by `infrastructure/repositories/` of the same module',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A handler, port, collaborator, entry point, repository interface or `contracts/` file imports a `*-data.ts` file',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `*-data.ts` file is imported by a file of `domain/entities/` other than its own entity (a facts file or another entity)',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A repository adapter imports the `*-data.ts` file of another module',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A file under `application/` imports the worker protocol package or an entry point',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A test under `application/` imports an entry point (tests are not checked)',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A handler input holds plain data: primitives, lists of allowed values and nested shapes it declares',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A handler input refers to a class from `domain/`, directly or by extending it',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A handler declares its result type itself, even where a `contracts/` type has the same shape',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: "A handler result type is, aliases, extends or refers to a type (or a value, by `typeof`) from its own module's `contracts/`",
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: "A handler result carries a type from another module's `contracts/` as it is: a property type, a list element, a union member or the whole result",
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: "A handler result type extends, intersects or wraps in `Omit`, `Pick`, `Partial` or `Required` a type from another module's `contracts/`",
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'Each contract method of a module calls its own handler',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'Two contract methods of one module call the same handler',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A contract adapter passes, returns or stores an injected handler instead of calling `execute` on it',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A contract adapter destructures `this` other than as `{ h }` or `{ h: a }`, indexes it with a non-literal key, or extends a class declared outside `entry-points/contracts/`',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: "A contract adapter's constructor has a body or a parameter that is not a parameter property, a field has an initializer that is not an arrow function or `new Logger(…)` with string-literal or `X.name` arguments, or it has a static block",
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A `contracts/` token is provided by a class under `entry-points/contracts/` (any depth) or by a pinned collaborator',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A `contracts/` token has no provider, or only a factory, value, class outside `entry-points/contracts/` or adapter that is not a named, exported class of its own file, and is not pinned',
    expected: 'FAIL',
    gate: 'api',
  },
  {
    row: 'A handler has one public method, `execute`',
    expected: 'PASS',
    gate: 'api',
  },
  {
    row: 'A handler has a second public method, or its one public method is not named `execute`',
    expected: 'FAIL',
    gate: 'api',
  },
] as const;

export interface FixtureCase {
  /** Directory under `fixtures/<gate>/`. */
  fixture: string;
  /** Rules the fixture must break; `[]` means the fixture must PASS. */
  expected: string[];
  /** The `docs/engineering/quality.md` §5 row this fixture proves, if any. */
  qualityRow?: (typeof QUALITY_TABLE)[number]['row'];
}

/** The real tree has no violations and each fixture gives exactly its expected result. */
export function describeGate(
  name: string,
  gate: Gate,
  realTree: string,
  cases: FixtureCase[],
): void {
  const fixturesDir = join(import.meta.dirname, 'fixtures', name);

  describe(`architecture:${name}`, () => {
    it(`${realTree} has no violations`, async () => {
      const { violations, filesCruised, npmDependencies } = await checkGate(
        gate,
        join(REPO_ROOT, realTree),
        REPO_ROOT,
      );
      expect(violations).toEqual([]);
      // Guard against a vacuous pass: the cruised directories moved, or npm imports
      // fell out of the graph (fixtures use unresolved package names, the real tree does not).
      expect(filesCruised).toBeGreaterThan(0);
      expect(npmDependencies).toBeGreaterThan(0);
    });

    describe('fixtures', () => {
      it.each(cases)('$fixture → $expected', async ({ fixture, expected }) => {
        const { violations } = await checkGate(gate, join(fixturesDir, fixture));
        const broken = [...new Set(violations.map((violation) => violation.rule))].sort();
        expect(broken, JSON.stringify(violations, null, 2)).toEqual([...expected].sort());
      });

      it('every fixture directory has a case and every case has a directory', () => {
        expect(listDirectories(fixturesDir, '.')).toEqual(cases.map((c) => c.fixture).sort());
      });

      it('every rule is proven by a PASS fixture and at least one FAIL fixture', () => {
        expect(cases.some((c) => c.expected.length === 0)).toBe(true);
        const proven = new Set(cases.flatMap((c) => c.expected));
        expect(ruleNames(gate).filter((rule) => !proven.has(rule))).toEqual([]);
        expect([...proven].filter((rule) => !ruleNames(gate).includes(rule))).toEqual([]);
      });

      it('every quality.md §5 row of this gate has a fixture with the expected outcome', () => {
        for (const { row, expected } of QUALITY_TABLE.filter((r) => r.gate === name)) {
          const outcomes = cases
            .filter((c) => c.qualityRow === row)
            .map((c) => (c.expected.length === 0 ? 'PASS' : 'FAIL'));
          expect(outcomes, row).not.toHaveLength(0);
          expect(
            outcomes.every((outcome) => outcome === expected),
            row,
          ).toBe(true);
        }
      });

      it('every dependency rule is a blocking error', () => {
        expect(gate.forbidden.filter((rule) => rule.severity !== 'error')).toEqual([]);
      });
    });
  });
}
