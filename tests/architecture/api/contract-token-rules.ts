import { posix } from 'node:path';
import ts from 'typescript';
import { listDirectories, listFiles, type Violation } from '../harness';
import { exportedLater, hasExportModifier, parse, target } from './syntax';

export const CONTRACT_TOKEN_RULES = ['api-contract-tokens-have-adapters'];

/**
 * Tokens a module's `contracts/` exports that are provided by a class outside
 * `entry-points/contracts/`. A new pin is a decision of its own; each states why the token has no
 * adapter. `file` is the provider's class file, or the module file for a factory or value.
 */
export const CONTRACT_TOKEN_PINS: {
  module: string;
  token: string;
  file: string;
  reason: string;
}[] = [
  {
    module: 'projects',
    token: 'REPOSITORY_DISCONNECT_STEPS',
    file: 'src/modules/projects/application/repository-disconnect-step-list.ts',
    reason: 'The module-internal list of disconnect steps; it calls no handler, so no adapter.',
  },
];

const MODULE_FILE = /\.module\.ts$/;
const ADAPTER_FILE =
  /^src\/modules\/[^/]+\/entry-points\/contracts\/(?!(?:.*\/)?__tests__\/).+\.ts$/;

interface Provision {
  /** The `contracts/index.ts` the `provide` identifier is imported from, and its name there. */
  declaredIn: string | undefined;
  token: string;
  /** The class file of a `useClass` provider; the module file for any other kind. */
  file: string;
  useClass: boolean;
}

/**
 * Every token a module's `contracts/index.ts` exports (rule 8) has a Nest provider whose class
 * lives under `entry-points/contracts/` of some module, or is pinned. Syntax only.
 */
export function contractTokenViolations(baseDir: string): Violation[] {
  const modules = listDirectories(baseDir, 'src/modules');
  const provisions = modules.flatMap((module) =>
    listFiles(baseDir, `src/modules/${module}`)
      .filter((path) => MODULE_FILE.test(path))
      .flatMap((path) => provisionsOf(baseDir, path)),
  );
  return modules.flatMap((module) => {
    const index = `src/modules/${module}/contracts/index.ts`;
    return tokensOf(baseDir, index).flatMap((token): Violation[] => {
      const provided = provisions.filter(
        (provision) => provision.token === token && provision.declaredIn === index,
      );
      if (provided.length === 0) {
        return [{ rule: CONTRACT_TOKEN_RULES[0]!, from: index, to: `${token} has no provider` }];
      }
      return provided
        .filter((provision) => !provision.useClass || !ADAPTER_FILE.test(provision.file))
        .filter((provision) => !isPinned(module, token, provision.file))
        .map((provision) => ({
          rule: CONTRACT_TOKEN_RULES[0]!,
          from: index,
          to: `${token} is provided ${
            provision.useClass
              ? `by ${provision.file}, not under entry-points/contracts/`
              : `by ${provision.file}, which is not a named, exported class declared in its own file under entry-points/contracts/`
          }`,
        }));
    });
  });
}

function isPinned(module: string, token: string, file: string): boolean {
  return CONTRACT_TOKEN_PINS.some(
    (pin) => pin.module === module && pin.token === token && pin.file === file,
  );
}

/** The names a file exports as `const NAME = Symbol(...)` or `Symbol.for(...)`. */
function tokensOf(baseDir: string, path: string): string[] {
  let source: ts.SourceFile;
  try {
    source = parse(baseDir, path);
  } catch {
    return [];
  }
  const later = exportedLater(source);
  return source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations.map((d) => ({ statement, d })))
    .filter(
      ({ statement, d }) =>
        ts.isIdentifier(d.name) &&
        d.initializer !== undefined &&
        isSymbolCall(d.initializer) &&
        (hasExportModifier(statement) || later.has(d.name.text)),
    )
    .map(({ d }) => d.name.getText());
}

function isSymbolCall(node: ts.Expression): boolean {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  return (
    (ts.isIdentifier(callee) && callee.text === 'Symbol') ||
    (ts.isPropertyAccessExpression(callee) &&
      callee.expression.getText() === 'Symbol' &&
      callee.name.text === 'for')
  );
}

/** The `{ provide: TOKEN, … }` objects of a module file, at any depth. */
function provisionsOf(baseDir: string, path: string): Provision[] {
  const source = parse(baseDir, path);
  const imported = new Map<string, { file: string; name: string }>();
  for (const statement of source.statements.filter(ts.isImportDeclaration)) {
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    const from = ts.isStringLiteral(statement.moduleSpecifier)
      ? target(path, statement.moduleSpecifier.text)
      : undefined;
    if (from && clause?.name) imported.set(clause.name.text, { file: from, name: 'default' });
    if (!from || !bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      imported.set(element.name.text, {
        file: from,
        name: (element.propertyName ?? element.name).text,
      });
    }
  }
  const found: Provision[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const property = (name: string): ts.Expression | undefined =>
        node.properties
          .filter(ts.isPropertyAssignment)
          .find((candidate) => candidate.name.getText() === name)?.initializer;
      const provide = property('provide');
      const useClass = property('useClass');
      if (provide) {
        const token = ts.isIdentifier(provide) ? imported.get(provide.text) : undefined;
        const klass =
          useClass && ts.isIdentifier(useClass) ? imported.get(useClass.text) : undefined;
        const file = klass ? posix.normalize(klass.file) : undefined;
        found.push({
          declaredIn: token ? posix.normalize(token.file) : undefined,
          token: token?.name ?? provide.getText(),
          file: file ?? path,
          useClass:
            file !== undefined && klass !== undefined && declaresClass(baseDir, file, klass.name),
        });
      }
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

/** The file declares the class and exports that binding: a decoy or an alias does not count. */
export function declaresClass(baseDir: string, path: string, name: string): boolean {
  try {
    const source = parse(baseDir, path);
    const later = source.statements.some(
      (statement) =>
        ts.isExportDeclaration(statement) &&
        !statement.moduleSpecifier &&
        statement.exportClause !== undefined &&
        ts.isNamedExports(statement.exportClause) &&
        statement.exportClause.elements.some(
          (element) =>
            element.name.text === name && (element.propertyName ?? element.name).text === name,
        ),
    );
    return source.statements.some(
      (statement) =>
        ts.isClassDeclaration(statement) &&
        statement.name?.text === name &&
        (later ||
          (hasExportModifier(statement) &&
            !statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword))),
    );
  } catch {
    return false;
  }
}
