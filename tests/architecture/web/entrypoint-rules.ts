import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { listDirectories, listFiles, type Violation } from '../harness';

export const ENTRYPOINT_RULES = ['web-module-root-files-are-entrypoints'];

const RULE = ENTRYPOINT_RULES[0]!;

/** Whether a statement is `export { … } from './…'` (or `export type`) that stays in `folder`. */
function isModuleReexport(statement: ts.Statement, folder: string): boolean {
  if (
    !ts.isExportDeclaration(statement) ||
    statement.exportClause === undefined ||
    !ts.isNamedExports(statement.exportClause) ||
    statement.moduleSpecifier === undefined ||
    !ts.isStringLiteral(statement.moduleSpecifier) ||
    !statement.moduleSpecifier.text.startsWith('./')
  ) {
    return false;
  }
  // `./../x` and `./a/../../x` start with `./` too: resolve before judging.
  const target = posix.normalize(posix.join(folder, statement.moduleSpecifier.text));
  return target.startsWith(`${folder}/`);
}

/**
 * A file directly in `src/modules/<m>/` is a public entry point, so it holds nothing private: a
 * `.ts` file of comments and named re-exports from inside its own module. Read with the
 * TypeScript parser. Whether an entry is light is left to the build's first-load numbers.
 */
export function entrypointViolations(baseDir: string): Violation[] {
  return listDirectories(baseDir, 'src/modules').flatMap((module) =>
    listFiles(baseDir, `src/modules/${module}`)
      .filter((path) => path.split('/').length === 4)
      .filter((path) => {
        if (!path.endsWith('.ts') || path.endsWith('.d.ts')) return true;
        const source = ts.createSourceFile(
          path,
          readFileSync(join(baseDir, path), 'utf8'),
          ts.ScriptTarget.Latest,
          true,
          ts.ScriptKind.TS,
        );
        return !source.statements.every((statement) =>
          isModuleReexport(statement, `src/modules/${module}`),
        );
      })
      .map((path) => ({ rule: RULE, from: path })),
  );
}
