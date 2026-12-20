import { existsSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { listDirectories, listFiles, type Violation } from '../harness';
import { declaresClass } from './contract-token-rules';
import {
  exportedClasses,
  exportedLater,
  hasExportModifier,
  isErrorClass,
  COMPANION_FILE,
  ENTITY_FILE,
  moduleImports,
  parse,
  repositoryContract,
  target,
} from './syntax';

/** Syntax-only checks for rules 10 to 12 of backend.md §3 (aggregates, repositories, handlers). */
export const AGGREGATE_RULES = [
  'api-entry-points-no-entity-classes',
  'api-handlers-return-plain-data',
  'api-handler-input-plain-data',
  'api-handler-result-own-types',
  'api-handler-single-execute',
  'api-contract-methods-own-handlers',
  'api-repository-refers-to-one-entity',
  'api-entities-do-not-import-entities',
];

/**
 * Child entities of an aggregate, by the file of their root: a child entity has its identity only
 * within its root and is created and bounded through it, so the root's file and its repository
 * may refer to it. Pinned here: a new child entity is a modelling decision.
 */
export const CHILD_ENTITIES: Record<string, string[]> = {
  'src/modules/executions/domain/entities/run.ts': [
    'src/modules/executions/domain/entities/run-step.ts',
  ],
};

const HANDLER_FILE = /^src\/modules\/([^/]+)\/application\/features\/[^/]+\/handler\.ts$/;
const REPOSITORY_FILE = /^src\/modules\/([^/]+)\/domain\/repositories\/[^/]+\.ts$/;
const ENTRY_POINT_FILE = /^src\/modules\/([^/]+)\/entry-points\//;
const DOMAIN_CLASS_FILE =
  /^src\/modules\/([^/]+)\/domain\/(entities|value-objects)\/(?!.*__tests__\/)[^/]+\.ts$/;
const VALUE_OBJECT_FILE = /^src\/modules\/([^/]+)\/domain\/value-objects\//;
/** An id type, the one thing an entity file may take from another entity file. */
const ID_TYPE_NAME = /Id$/;
const HANDLER_SUFFIX = /Handler$/;
const CONTRACT_ADAPTER_FILE =
  /^src\/modules\/([^/]+)\/entry-points\/contracts\/(?!(?:.*\/)?__tests__\/).+\.ts$/;

export function aggregateViolations(baseDir: string): Violation[] {
  return listDirectories(baseDir, 'src/modules').flatMap((module) => {
    const files = listFiles(baseDir, `src/modules/${module}`).filter(
      (path) => path.endsWith('.ts') && !path.endsWith('.d.ts'),
    );
    const entityClasses = entityClassNames(baseDir, files);
    const domainClasses = domainClassNames(baseDir, files);
    return [
      ...files
        .filter((path) => ENTRY_POINT_FILE.test(path))
        .flatMap((path) => entryPointViolations(baseDir, path, entityClasses)),
      ...files
        .filter((path) => HANDLER_FILE.test(path))
        .flatMap((path) => handlerViolations(baseDir, path, entityClasses)),
      ...files
        .filter((path) => HANDLER_FILE.test(path))
        .flatMap((path) => handlerInputViolations(baseDir, path, domainClasses)),
      ...files
        .filter((path) => HANDLER_FILE.test(path))
        .flatMap((path) => handlerResultContractViolations(baseDir, path, module)),
      ...files
        .filter((path) => HANDLER_FILE.test(path))
        .flatMap((path) => handlerSingleExecuteViolations(baseDir, path)),
      ...contractHandlerViolations(
        baseDir,
        files.filter((path) => CONTRACT_ADAPTER_FILE.test(path)),
      ),
      ...files
        .filter((path) => REPOSITORY_FILE.test(path))
        .flatMap((path) => repositoryViolations(baseDir, path)),
      ...files
        .filter((path) => ENTITY_FILE.test(path))
        .flatMap((path) => entityImportViolations(baseDir, path)),
    ];
  });
}

/** Classes an entity file exports, not counting error classes: the aggregate's own classes. */
function exportedEntityClasses(source: ts.SourceFile): string[] {
  return exportedClasses(source)
    .filter((exported) => !isErrorClass(exported))
    .map((exported) => exported.name);
}

/** The entity classes of each entity file of the module, by file path. */
function entityClassNames(baseDir: string, files: string[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const path of files.filter((file) => ENTITY_FILE.test(file))) {
    found.set(path, exportedEntityClasses(parse(baseDir, path)));
  }
  return found;
}

/** The classes of each file of `domain/entities/` and `domain/value-objects/`, errors excluded. */
function domainClassNames(baseDir: string, files: string[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const path of files.filter((file) => DOMAIN_CLASS_FILE.test(file))) {
    found.set(path, exportedEntityClasses(parse(baseDir, path)));
  }
  return found;
}

/**
 * A handler's input holds plain data (rule 10): it refers to no class from `domain/`, an
 * interface it extends included. Plain types, lists of allowed values and the input's own nested
 * shapes are allowed.
 */
function handlerInputViolations(
  baseDir: string,
  path: string,
  domainClasses: Map<string, string[]>,
): Violation[] {
  const source = parse(baseDir, path);
  const imported = importedNames(source);
  const handler = source.statements
    .filter(ts.isClassDeclaration)
    .find((declaration) => declaration.name && HANDLER_SUFFIX.test(declaration.name.text));
  if (!handler?.name) return [];
  const inputName = `${handler.name.text.replace(HANDLER_SUFFIX, '')}Input`;
  const declaration = source.statements.find(
    (statement): statement is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
      (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
      statement.name.text === inputName,
  );
  if (!declaration) return [];
  const aliases = importAliases(source);
  const references: TypeReference[] = [];
  const execute = handler.members.find(
    (member): member is ts.MethodDeclaration =>
      ts.isMethodDeclaration(member) && member.name.getText() === 'execute',
  );
  const parameterType = execute?.parameters[0]?.type;
  if (parameterType) references.push(...typeReferencesDeep(parameterType, source));
  if (ts.isTypeAliasDeclaration(declaration)) {
    references.push(...typeReferencesDeep(declaration.type, source));
  } else {
    for (const member of declaration.members) {
      references.push(...typeReferencesDeep(member as unknown as ts.TypeNode, source));
    }
    for (const clause of declaration.heritageClauses ?? []) {
      for (const type of clause.types) {
        references.push(entityNameParts(type.expression as ts.EntityName));
      }
    }
  }
  return references
    .filter((reference) => {
      const to = referenceTarget(reference, path, imported);
      const name =
        reference.text === reference.root
          ? (aliases.get(reference.root) ?? reference.leaf)
          : reference.leaf;
      return to !== undefined && domainClasses.get(to)?.includes(name) === true;
    })
    .filter(
      (reference, index, all) => all.findIndex((other) => other.text === reference.text) === index,
    )
    .map((reference) => ({
      rule: 'api-handler-input-plain-data',
      from: path,
      to: `${inputName} refers to the domain class ${reference.text}`,
    }));
}

/**
 * Rule 10: a result refers to nothing in its own module's `contracts/`, and does not re-shape
 * another module's contract type. Syntactic: a type declared in another file is not followed.
 */
function handlerResultContractViolations(
  baseDir: string,
  path: string,
  module: string,
): Violation[] {
  const source = parse(baseDir, path);
  const imported = importedNames(source);
  const handler = source.statements
    .filter(ts.isClassDeclaration)
    .find((declaration) => declaration.name && HANDLER_SUFFIX.test(declaration.name.text));
  const execute = handler?.members.find(
    (member): member is ts.MethodDeclaration =>
      ts.isMethodDeclaration(member) && member.name.getText() === 'execute' && !!member.type,
  );
  if (!handler?.name || !execute?.type) return [];
  const resultName = `${handler.name.text.replace(HANDLER_SUFFIX, '')}Result`;
  const declared = source.statements.find(
    (statement): statement is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
      (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
      statement.name.text === resultName,
  );
  const references = typeReferencesDeep(execute.type, source);
  if (declared && ts.isTypeAliasDeclaration(declared)) {
    references.push(...typeReferencesDeep(declared.type, source));
  }
  const contracts = `src/modules/${module}/contracts/`;
  const own = references
    .filter((reference) => referenceTarget(reference, path, imported)?.startsWith(contracts))
    .filter(
      (reference, index, all) => all.findIndex((other) => other.text === reference.text) === index,
    )
    .map((reference) => ({
      rule: 'api-handler-result-own-types',
      from: path,
      to: `${resultName} refers to ${reference.text} from the module's contracts/`,
    }));
  const roots = [execute.type, ...(declared ? [declared] : [])];
  const reshaped = foreignReshapes(roots, resultName, source, (reference) => {
    const to = referenceTarget(reference, path, imported);
    const owner = to === undefined ? undefined : FOREIGN_CONTRACT_FILE.exec(to)?.[1];
    return owner !== undefined && !to!.startsWith(contracts) ? owner : undefined;
  }).map((what) => ({
    rule: 'api-handler-result-own-types',
    from: path,
    to: `${what}; declare its own type instead`,
  }));
  return [...own, ...reshaped];
}

const FOREIGN_CONTRACT_FILE = /^src\/modules\/([^/]+)\/contracts\//;
const RESHAPING_UTILITIES = new Set(['Omit', 'Pick', 'Partial', 'Required']);

/**
 * How a result re-shapes a type from another module's `contracts/` (`foreignModule` names that
 * module): it extends it, intersects it, or wraps it in `Omit`, `Pick`, `Partial` or `Required`,
 * directly, through a local alias chain, or inside a type the file declares.
 */
function foreignReshapes(
  roots: ts.Node[],
  resultName: string,
  source: ts.SourceFile,
  foreignModule: (reference: TypeReference) => string | undefined,
): string[] {
  const local = new Map<string, ts.Node>();
  for (const statement of source.statements) {
    if (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) {
      local.set(statement.name.text, statement);
    }
  }
  const found = new Set<string>();
  const seen = new Set<string>();
  const referenceOf = (node: ts.Node): TypeReference | undefined => {
    if (ts.isTypeReferenceNode(node)) return entityNameParts(node.typeName);
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      const qualifier = node.qualifier
        ? entityNameParts(node.qualifier)
        : { text: '*', root: '*', leaf: '*' };
      return { ...qualifier, specifier: node.argument.literal.text };
    }
    return undefined;
  };
  /** The foreign contract type a reference stands for, through `type A = B` chains. */
  const foreign = (start: TypeReference | undefined): string | undefined => {
    let reference = start;
    const visited = new Set<string>();
    while (reference && reference.text === reference.root && !visited.has(reference.text)) {
      visited.add(reference.text);
      const declared = local.get(reference.text);
      if (!declared) break;
      if (!ts.isTypeAliasDeclaration(declared)) return undefined;
      reference = referenceOf(declared.type);
    }
    const module = reference ? foreignModule(reference) : undefined;
    return reference && module ? `${reference.text} (from ${module} contracts/)` : undefined;
  };
  const visit = (node: ts.Node, owner: string): void => {
    const descend = (name: string): void => {
      const declared = local.get(name);
      if (declared && !seen.has(name)) {
        seen.add(name);
        visit(declared, name);
      }
    };
    if (ts.isTypeReferenceNode(node)) {
      const name = node.typeName.getText();
      const first = node.typeArguments?.[0];
      const wrapped = first ? foreign(referenceOf(first)) : undefined;
      if (RESHAPING_UTILITIES.has(name) && wrapped) {
        found.add(`${owner} wraps ${wrapped} in ${name}`);
      }
      descend(name);
    }
    if (ts.isIntersectionTypeNode(node)) {
      for (const member of node.types) {
        const reference = foreign(referenceOf(member));
        if (reference) found.add(`${owner} intersects ${reference}`);
      }
    }
    if (ts.isInterfaceDeclaration(node)) {
      for (const clause of node.heritageClauses ?? []) {
        for (const type of clause.types) {
          const reference = entityNameParts(type.expression as ts.EntityName);
          const to = foreign(reference);
          if (to) found.add(`${owner} extends ${to}`);
          descend(reference.text);
        }
      }
    }
    node.forEachChild((child) => visit(child, owner));
  };
  for (const root of roots) visit(root, resultName);
  return [...found];
}

/**
 * Two methods of a module's contract adapters may not call one handler (rule 8a); a call is
 * `.execute` on an injected field, through an alias, destructuring or a same-class helper.
 */
function contractHandlerViolations(baseDir: string, adapters: string[]): Violation[] {
  const callers = new Map<string, { path: string; method: string }[]>();
  const misuses: Violation[] = [];
  for (const path of adapters) {
    const source = parse(baseDir, path);
    for (const declaration of source.statements.filter(ts.isClassDeclaration)) {
      const fieldTypes = fieldClassNames(declaration);
      if (!extendsOnlyAdapters(baseDir, path, source, declaration)) {
        misuses.push({
          rule: 'api-contract-methods-own-handlers',
          from: path,
          to: `${declaration.name?.text ?? 'class'} extends a class declared outside entry-points/contracts/`,
        });
      }
      misuses.push(...adapterShapeViolations(path, source, declaration));
      const units = new Map<string, { direct: Set<string>; helpers: Set<string>; open: boolean }>();
      for (const member of declaration.members) {
        const body = memberBody(member);
        if (!body || !member.name) continue;
        const direct = new Set<string>();
        const helpers = new Set<string>();
        const aliases = new Map<string, string>();
        const report = (what: string): void => {
          const to = `${declaration.name?.text ?? 'class'}.${member.name!.getText()} ${what}`;
          misuses.push({ rule: 'api-contract-methods-own-handlers', from: path, to });
        };
        const visit = (node: ts.Node): void => {
          const used = handlerUse(node, fieldTypes, aliases);
          if (used !== undefined && !isExecuteCallee(node)) {
            report(`uses ${used} other than by calling execute on it; call execute directly`);
          }
          if (ts.isVariableDeclaration(node) && node.initializer) {
            const init = node.initializer;
            const aliased = thisFieldName(init);
            if (ts.isIdentifier(node.name) && aliased !== undefined) {
              aliases.set(node.name.text, aliased);
            } else if (
              ts.isObjectBindingPattern(node.name) &&
              init.kind === ts.SyntaxKind.ThisKeyword
            ) {
              for (const element of node.name.elements) {
                const plain =
                  !element.dotDotDotToken &&
                  !element.initializer &&
                  ts.isIdentifier(element.name) &&
                  (!element.propertyName || ts.isIdentifier(element.propertyName));
                if (!plain || !ts.isIdentifier(element.name)) {
                  report('destructures this other than as { h } or { h: a }');
                  continue;
                }
                aliases.set(
                  element.name.text,
                  element.propertyName?.getText() ?? element.name.text,
                );
              }
            }
          }
          if (
            ts.isElementAccessExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ThisKeyword &&
            !ts.isStringLiteralLike(node.argumentExpression)
          ) {
            report('indexes this with a key that is not a string literal');
          }
          if (ts.isCallExpression(node)) {
            const callee = node.expression;
            if (isExecuteAccess(callee)) {
              const handler = handlerField(callee.expression, aliases);
              const type = handler === undefined ? undefined : fieldTypes.get(handler);
              if (type) direct.add(type);
            } else if (
              ts.isPropertyAccessExpression(callee) &&
              callee.expression.kind === ts.SyntaxKind.ThisKeyword
            ) {
              helpers.add(callee.name.text);
            }
          }
          node.forEachChild(visit);
        };
        visit(body);
        const isPrivate =
          ts.isPrivateIdentifier(member.name) ||
          (ts.getCombinedModifierFlags(member as ts.Declaration) &
            (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !==
            0;
        units.set(member.name.getText(), { direct, helpers, open: !isPrivate });
      }
      const reach = (name: string, seen: Set<string>): Set<string> => {
        const unit = units.get(name);
        if (!unit || seen.has(name)) return new Set();
        seen.add(name);
        const all = new Set(unit.direct);
        for (const helper of unit.helpers) for (const h of reach(helper, seen)) all.add(h);
        return all;
      };
      for (const [name, unit] of units) {
        if (!unit.open) continue;
        const method = `${declaration.name?.text ?? 'class'}.${name}`;
        for (const handler of reach(name, new Set())) {
          callers.set(handler, [...(callers.get(handler) ?? []), { path, method }]);
        }
      }
    }
  }
  const shared = [...callers.entries()]
    .filter(([, methods]) => methods.length > 1)
    .map(([handler, methods]) => ({
      rule: 'api-contract-methods-own-handlers',
      from: methods[0]!.path,
      to: `${handler} is called by ${methods.map((entry) => entry.method).join(' and ')}`,
    }));
  const unique = misuses.filter(
    (entry, index) =>
      misuses.findIndex((other) => other.from === entry.from && other.to === entry.to) === index,
  );
  return [...shared, ...unique];
}

/** The class has no `extends`, or extends a class of this file or of another adapter file. */
function extendsOnlyAdapters(
  baseDir: string,
  path: string,
  source: ts.SourceFile,
  declaration: ts.ClassDeclaration,
): boolean {
  const base = declaration.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
  if (!base) return true;
  if (!ts.isIdentifier(base)) return false;
  const local = source.statements.some(
    (statement) => ts.isClassDeclaration(statement) && statement.name?.text === base.text,
  );
  if (local) return true;
  return source.statements.filter(ts.isImportDeclaration).some((statement) => {
    const bindings = statement.importClause?.namedBindings;
    const element =
      bindings && ts.isNamedImports(bindings)
        ? bindings.elements.find((candidate) => candidate.name.text === base.text)
        : undefined;
    const from = ts.isStringLiteral(statement.moduleSpecifier)
      ? target(path, statement.moduleSpecifier.text)
      : undefined;
    return (
      element !== undefined &&
      from !== undefined &&
      CONTRACT_ADAPTER_FILE.test(from) &&
      declaresClass(baseDir, from, (element.propertyName ?? element.name).text)
    );
  });
}

/**
 * An adapter stays trivial: `this` only as a field read, a constructor of parameter properties
 * with an empty body, and no field initializer but an arrow function or `new Logger(…)`.
 */
function adapterShapeViolations(
  path: string,
  source: ts.SourceFile,
  declaration: ts.ClassDeclaration,
): Violation[] {
  const name = declaration.name?.text ?? 'class';
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.ThisKeyword && !isAllowedThis(node)) {
      found.push(
        `${name} uses this as a value; read a field as this.h, or destructure it as { h }`,
      );
    }
    node.forEachChild(visit);
  };
  declaration.members.forEach(visit);
  for (const member of declaration.members) {
    if (ts.isConstructorDeclaration(member)) {
      const plain = member.parameters.every((parameter) =>
        ts.isParameterPropertyDeclaration(parameter, member),
      );
      if (!plain || (member.body && member.body.statements.length > 0)) {
        found.push(
          `${name} constructor may hold only parameter properties and must have an empty body`,
        );
      }
    } else if (ts.isClassStaticBlockDeclaration(member)) {
      found.push(`${name} has a static block`);
    } else if (
      ts.isPropertyDeclaration(member) &&
      member.initializer &&
      !ts.isArrowFunction(member.initializer) &&
      !isNestLogger(source, member.initializer)
    ) {
      found.push(
        `${name}.${member.name.getText()} has an initializer that is not an arrow function`,
      );
    }
  }
  return found.map((to) => ({ rule: 'api-contract-methods-own-handlers', from: path, to }));
}

/** `new Logger(…)` with `Logger` imported from `@nestjs/common`: the one non-arrow initializer. */
function isNestLogger(source: ts.SourceFile, node: ts.Expression): boolean {
  if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression)) return false;
  if (node.expression.text !== 'Logger') return false;
  const plain = (node.arguments ?? []).every(
    (argument) =>
      ts.isStringLiteral(argument) ||
      (ts.isPropertyAccessExpression(argument) &&
        ts.isIdentifier(argument.expression) &&
        argument.name.text === 'name'),
  );
  if (!plain) return false;
  return source.statements.filter(ts.isImportDeclaration).some((statement) => {
    const bindings = statement.importClause?.namedBindings;
    return (
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === '@nestjs/common' &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      bindings.elements.some((element) => element.name.text === 'Logger' && !element.propertyName)
    );
  });
}

/** `this.x`, `this['x']`, or the initializer of `const { … } = this`: the only uses of `this`. */
function isAllowedThis(node: ts.Node): boolean {
  const parent = node.parent;
  return (
    ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
      parent.expression === node) ||
    (ts.isVariableDeclaration(parent) &&
      parent.initializer === node &&
      ts.isObjectBindingPattern(parent.name))
  );
}

/** `x.execute` or `x['execute']`, the access a handler call is made through. */
function isExecuteAccess(
  node: ts.Node,
): node is ts.PropertyAccessExpression | ts.ElementAccessExpression {
  if (ts.isPropertyAccessExpression(node)) return node.name.text === 'execute';
  return (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression) &&
    node.argumentExpression.text === 'execute'
  );
}

/** The injected field a handler expression reads: `this.h`, or an alias of it. */
function handlerField(node: ts.Node, aliases: Map<string, string>): string | undefined {
  const field = thisFieldName(node);
  if (field !== undefined) return field;
  return ts.isIdentifier(node) ? aliases.get(node.text) : undefined;
}

/**
 * The handler class a node reads when it is `this.h` or an alias of an injected handler field
 * (a field typed `…Handler`), other than where the alias or the field is declared.
 */
function handlerUse(
  node: ts.Node,
  fieldTypes: Map<string, string>,
  aliases: Map<string, string>,
): string | undefined {
  const parent = node.parent;
  if (ts.isIdentifier(node) && parent) {
    const isName =
      (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
      ((ts.isVariableDeclaration(parent) ||
        ts.isBindingElement(parent) ||
        ts.isPropertyAssignment(parent)) &&
        parent.name === node) ||
      (ts.isBindingElement(parent) && parent.propertyName === node);
    if (isName) return undefined;
  } else if (thisFieldName(node) === undefined) return undefined;
  const isAliasDeclaration =
    ts.isVariableDeclaration(parent) &&
    parent.initializer === node &&
    ts.isIdentifier(parent.name) &&
    thisFieldName(node) !== undefined;
  if (isAliasDeclaration) return undefined;
  const type = fieldTypes.get(handlerField(node, aliases) ?? '');
  return type !== undefined && HANDLER_SUFFIX.test(type) ? type : undefined;
}

/** The node is the object of `.execute(…)` or `['execute'](…)`: the only use a handler has. */
function isExecuteCallee(node: ts.Node): boolean {
  const access = node.parent;
  return (
    isExecuteAccess(access) &&
    access.expression === node &&
    ts.isCallExpression(access.parent) &&
    access.parent.expression === access
  );
}

/** `h` for `this.h` and `this['h']`; none for any other expression. */
function thisFieldName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword) {
    return node.name.text;
  }
  if (
    ts.isElementAccessExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ThisKeyword &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

/** The body of a method, getter or arrow-function member; none for any other member. */
function memberBody(member: ts.ClassElement): ts.Node | undefined {
  if (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member)) return member.body;
  if (ts.isPropertyDeclaration(member) && member.initializer) {
    const init = member.initializer;
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return init.body;
  }
  return undefined;
}

/** The class a field of `declaration` is typed as, by field name: parameter properties and fields. */
function fieldClassNames(declaration: ts.ClassDeclaration): Map<string, string> {
  const fields = new Map<string, string>();
  const add = (name: ts.Node, type: ts.TypeNode | undefined): void => {
    if (type && ts.isTypeReferenceNode(type)) fields.set(name.getText(), type.typeName.getText());
  };
  for (const member of declaration.members) {
    if (ts.isPropertyDeclaration(member)) add(member.name, member.type);
    if (ts.isConstructorDeclaration(member)) {
      for (const parameter of member.parameters) {
        if (ts.isParameterPropertyDeclaration(parameter, member)) {
          add(parameter.name, parameter.type);
        }
      }
    }
  }
  return fields;
}

/**
 * An entry point takes no class from `domain/entities/` (rule 10: an entity class never leaves
 * the application layer); types and errors are allowed. A namespace import of an entity file
 * that exports a class is refused too, since its members cannot be checked.
 */
function entryPointViolations(
  baseDir: string,
  path: string,
  entityClasses: Map<string, string[]>,
): Violation[] {
  return moduleImports(baseDir, path).flatMap((entry) => {
    const to = target(path, entry.specifier);
    const classes = to ? entityClasses.get(to) : undefined;
    if (!to || !classes) return [];
    return entry.names
      .filter((name) => (name === '*' ? classes.length > 0 : classes.includes(name)))
      .map((name) => ({
        rule: 'api-entry-points-no-entity-classes',
        from: path,
        to: `${to} ${name}`,
      }));
  });
}

/** A type a type node refers to: `Foo`, `ns.Foo` or `import('./x.js').Foo`. */
interface TypeReference {
  /** As written: `Foo`, `ns.Foo`, or the qualifier of an import type (`*` when it has none). */
  text: string;
  /** The first identifier: the local name the reference starts from. */
  root: string;
  /** The last identifier: the name of the type itself. */
  leaf: string;
  /** The module specifier of an import type. */
  specifier?: string;
}

function entityNameParts(name: ts.EntityName): { text: string; root: string; leaf: string } {
  const text = name.getText();
  const parts = text.split('.');
  return { text, root: parts[0]!, leaf: parts[parts.length - 1]! };
}

/**
 * The types a type node refers to, through unions, arrays, type arguments and function types,
 * the `extends` of an interface it reaches, and `typeof` queries.
 */
function typeReferences(node: ts.TypeNode, local?: Map<string, ts.Node>): TypeReference[] {
  const found: TypeReference[] = [];
  const seen = new Set<string>();
  const visit = (current: ts.Node): void => {
    if (ts.isTypeReferenceNode(current)) {
      const reference = entityNameParts(current.typeName);
      found.push(reference);
      const declared = reference.text === reference.root ? local?.get(reference.text) : undefined;
      if (declared && !seen.has(reference.text)) {
        seen.add(reference.text);
        visit(declared);
      }
    } else if (ts.isTypeQueryNode(current)) {
      found.push(entityNameParts(current.exprName));
    } else if (
      ts.isExpressionWithTypeArguments(current) &&
      ts.isHeritageClause(current.parent) &&
      ts.isInterfaceDeclaration(current.parent.parent)
    ) {
      const reference = entityNameParts(current.expression as ts.EntityName);
      found.push(reference);
      const declared = reference.text === reference.root ? local?.get(reference.text) : undefined;
      if (declared && !seen.has(reference.text)) {
        seen.add(reference.text);
        visit(declared);
      }
    } else if (
      ts.isImportTypeNode(current) &&
      ts.isLiteralTypeNode(current.argument) &&
      ts.isStringLiteral(current.argument.literal)
    ) {
      const reference = current.qualifier
        ? entityNameParts(current.qualifier)
        : { text: '*', root: '*', leaf: '*' };
      found.push({ ...reference, specifier: current.argument.literal.text });
    }
    current.forEachChild(visit);
  };
  visit(node);
  return found;
}

/** The names of the types a type node refers to, as written. */
function referencedTypeNames(node: ts.TypeNode): string[] {
  return typeReferences(node).map((reference) => reference.text);
}

/**
 * Like {@link typeReferences}, and also the references inside the interfaces and type aliases
 * the file declares itself, so a result type that wraps an entity class is seen through.
 */
function typeReferencesDeep(node: ts.TypeNode, source: ts.SourceFile): TypeReference[] {
  const local = new Map<string, ts.Node>();
  for (const statement of source.statements) {
    if (ts.isTypeAliasDeclaration(statement)) local.set(statement.name.text, statement.type);
    else if (ts.isInterfaceDeclaration(statement)) local.set(statement.name.text, statement);
  }
  return typeReferences(node, local);
}

/** `Promise<T>` → `T`; any other type is returned as it is. */
function unwrapPromise(node: ts.TypeNode): ts.TypeNode {
  if (
    ts.isTypeReferenceNode(node) &&
    node.typeName.getText() === 'Promise' &&
    node.typeArguments?.length === 1
  ) {
    return node.typeArguments[0]!;
  }
  return node;
}

function isNothing(node: ts.TypeNode): boolean {
  return [
    ts.SyntaxKind.VoidKeyword,
    ts.SyntaxKind.UndefinedKeyword,
    ts.SyntaxKind.NeverKeyword,
  ].includes(node.kind);
}

/** Names a file declares and exports: interfaces, type aliases, classes and enums. */
function exportedDeclarations(source: ts.SourceFile): Set<string> {
  const later = exportedLater(source);
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (
      (ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name &&
      (hasExportModifier(statement) || later.has(statement.name.text))
    ) {
      names.add(statement.name.text);
    }
  }
  return names;
}

function isPublicMethod(member: ts.ClassElement): member is ts.MethodDeclaration {
  return (
    ts.isMethodDeclaration(member) &&
    !(ts.getModifiers(member) ?? []).some(
      (modifier) =>
        modifier.kind === ts.SyntaxKind.PrivateKeyword ||
        modifier.kind === ts.SyntaxKind.ProtectedKeyword,
    ) &&
    !member.name.getText().startsWith('#')
  );
}

/**
 * A handler's `execute` takes at most one input object and declares its return type; the file
 * exports `<Name>Input` and `<Name>Result` and no public method returns an entity class.
 */
function handlerViolations(
  baseDir: string,
  path: string,
  entityClasses: Map<string, string[]>,
): Violation[] {
  const source = parse(baseDir, path);
  const exported = exportedDeclarations(source);
  const imported = importedNames(source);
  const handlers = source.statements
    .filter(ts.isClassDeclaration)
    .filter(
      (declaration) =>
        declaration.name !== undefined &&
        HANDLER_SUFFIX.test(declaration.name.text) &&
        (hasExportModifier(declaration) || exportedLater(source).has(declaration.name.text)),
    );
  const violation = (to: string): Violation => ({
    rule: 'api-handlers-return-plain-data',
    from: path,
    to,
  });
  if (handlers.length === 0) return [violation('no exported <Name>Handler class')];
  return handlers.flatMap((handler) => {
    const base = handler.name!.text.replace(HANDLER_SUFFIX, '');
    const methods = handler.members.filter(isPublicMethod);
    const found: Violation[] = [];
    for (const method of methods) {
      const name = method.name.getText();
      const declared = methods.some((other) => other.name.getText() === name && other.type);
      if (!declared) found.push(violation(`${name} does not declare its return type`));
      for (const reference of method.type ? typeReferencesDeep(method.type, source) : []) {
        if (isEntityClass(reference, path, imported, entityClasses)) {
          found.push(violation(`${name} returns the entity class ${reference.text}`));
        }
      }
    }
    const execute = methods.find((method) => method.name.getText() === 'execute');
    if (!execute) return [...found, violation(`${handler.name!.text} has no execute method`)];
    if (execute.parameters.length > 1) {
      found.push(violation('execute takes more than one input object'));
    }
    const inputName = `${base}Input`;
    const [parameter] = execute.parameters;
    if (parameter) {
      const typed = parameter.type ? referencedTypeNames(parameter.type) : [];
      if (!exported.has(inputName)) found.push(violation(`${inputName} is not exported`));
      else if (!typed.includes(inputName))
        found.push(violation(`execute does not take ${inputName}`));
    }
    if (!execute.type) return found;
    const resultName = `${base}Result`;
    if (!isNothing(unwrapPromise(execute.type))) {
      if (!exported.has(resultName)) found.push(violation(`${resultName} is not exported`));
      else if (!referencedTypeNames(execute.type).includes(resultName)) {
        found.push(violation(`execute does not return ${resultName}`));
      }
    }
    return found;
  });
}

/**
 * A handler class has one public method, `execute` (rule 2): a second entry would make the
 * handler a service, and a call from another module goes through an entry point's own class.
 * The constructor, accessors and static members are not counted.
 */
function handlerSingleExecuteViolations(baseDir: string, path: string): Violation[] {
  const source = parse(baseDir, path);
  return source.statements
    .filter(ts.isClassDeclaration)
    .filter((declaration) => declaration.name && HANDLER_SUFFIX.test(declaration.name.text))
    .flatMap((handler) => {
      const isPublic = (member: ts.ClassElement): boolean =>
        !(ts.getModifiers(member as ts.HasModifiers) ?? []).some(
          (modifier) =>
            modifier.kind === ts.SyntaxKind.PrivateKeyword ||
            modifier.kind === ts.SyntaxKind.ProtectedKeyword ||
            modifier.kind === ts.SyntaxKind.StaticKeyword,
        ) && !member.name?.getText().startsWith('#');
      const members = handler.members.filter(
        (member) =>
          isPublic(member) &&
          ((ts.isMethodDeclaration(member) && member.body !== undefined) ||
            (ts.isPropertyDeclaration(member) &&
              member.initializer !== undefined &&
              (ts.isArrowFunction(member.initializer) ||
                ts.isFunctionExpression(member.initializer)))),
      );
      const methods = members as (ts.MethodDeclaration | ts.PropertyDeclaration)[];
      const names = methods.map((method) => method.name.getText());
      if (names.length === 1 && names[0] === 'execute') return [];
      return [
        {
          rule: 'api-handler-single-execute',
          from: path,
          to: `${handler.name!.text} has the public methods ${names.length ? names.join(', ') : '(none)'}, not only execute`,
        },
      ];
    });
}

/** `import { X as N }` → `N → X`, for the names a file renames on import. */
function importAliases(source: ts.SourceFile): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const statement of source.statements) {
    const bindings = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      if (element.propertyName) aliases.set(element.name.text, element.propertyName.text);
    }
  }
  return aliases;
}

/** What a file imports by local name (named, default and namespace): `local name → specifier`. */
function importedNames(source: ts.SourceFile): Map<string, string> {
  const names = new Map<string, string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.importClause
    ) {
      continue;
    }
    const { name, namedBindings } = statement.importClause;
    if (name) names.set(name.text, statement.moduleSpecifier.text);
    if (namedBindings && ts.isNamespaceImport(namedBindings)) {
      names.set(namedBindings.name.text, statement.moduleSpecifier.text);
    } else if (namedBindings) {
      for (const element of namedBindings.elements) {
        names.set(element.name.text, statement.moduleSpecifier.text);
      }
    }
  }
  return names;
}

/** The file a type reference comes from, when it is imported (named, qualified or import type). */
function referenceTarget(
  reference: TypeReference,
  path: string,
  imported: Map<string, string>,
): string | undefined {
  const specifier = reference.specifier ?? imported.get(reference.root);
  return specifier ? target(path, specifier) : undefined;
}

/**
 * Whether a reference names an entity class of the module: a plain name of one of its entity
 * classes, `ns.Entity` through a namespace import of an entity file, or an import type of one.
 */
function isEntityClass(
  reference: TypeReference,
  path: string,
  imported: Map<string, string>,
  entityClasses: Map<string, string[]>,
): boolean {
  if (reference.specifier !== undefined || reference.text !== reference.root) {
    const to = referenceTarget(reference, path, imported);
    return (to !== undefined && entityClasses.get(to)?.includes(reference.leaf)) === true;
  }
  return [...entityClasses.values()].some((classes) => classes.includes(reference.text));
}

/**
 * A repository interface serves one aggregate root (rule 11): it refers to one entity file and
 * returns no companion type (`-data`, `-facts`) and no value object its entity does not hold as a
 * readonly field.
 */
function repositoryViolations(baseDir: string, path: string): Violation[] {
  const source = parse(baseDir, path);
  const violation = (to: string): Violation => ({
    rule: 'api-repository-refers-to-one-entity',
    from: path,
    to,
  });
  const referenced = moduleImports(baseDir, path)
    .map((entry) => target(path, entry.specifier))
    .filter((to): to is string => to !== undefined && ENTITY_FILE.test(to));
  const children = new Set(referenced.flatMap((to) => CHILD_ENTITIES[to] ?? []));
  // The child entities of a root are part of its aggregate: they do not count as another root.
  const entityFiles = new Set(referenced.filter((to) => !children.has(to)));
  const found: Violation[] = [];
  if (entityFiles.size !== 1) {
    found.push(violation(`refers to ${entityFiles.size} entity files, not exactly one`));
  }
  // A repository may return a value object the entity it serves holds as a readonly field.
  const ownValueObjects = new Set(
    [...referenced, ...children]
      .filter((entity) => existsSync(join(baseDir, entity)))
      .flatMap((entity) => heldValueObjects(baseDir, entity)),
  );
  const imported = importedNames(source);
  for (const statement of source.statements) {
    for (const member of repositoryContract(statement)?.members ?? []) {
      // A method, or a property whose type is a function (`find: (id: string) => Promise<Run>`).
      const returned = ts.isMethodSignature(member)
        ? member.type
        : ts.isPropertySignature(member) && member.type && ts.isFunctionTypeNode(member.type)
          ? member.type.type
          : undefined;
      if (!returned) continue;
      for (const reference of typeReferences(returned)) {
        const to = referenceTarget(reference, path, imported);
        if (
          to &&
          ((VALUE_OBJECT_FILE.test(to) && !ownValueObjects.has(to)) || COMPANION_FILE.test(to))
        ) {
          found.push(
            violation(
              `${member.name?.getText() ?? 'a member'} returns ${reference.text} from ${to}`,
            ),
          );
        }
      }
    }
  }
  return found;
}

/** The value object files an entity class declares as the type of a readonly field. */
function heldValueObjects(baseDir: string, entityPath: string): string[] {
  const source = parse(baseDir, entityPath);
  const imported = importedNames(source);
  const isReadonly = (node: ts.Node): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword,
    );
  const fieldTypes = source.statements.filter(ts.isClassDeclaration).flatMap((declaration) =>
    declaration.members.flatMap((member) => {
      const declared = ts.isPropertyDeclaration(member) && isReadonly(member) ? [member.type] : [];
      const parameters = ts.isConstructorDeclaration(member)
        ? member.parameters.filter(isReadonly).map((parameter) => parameter.type)
        : [];
      return [...declared, ...parameters].filter((type): type is ts.TypeNode => type !== undefined);
    }),
  );
  return fieldTypes
    .flatMap((type) => typeReferences(type))
    .map((reference) => referenceTarget(reference, entityPath, imported))
    .filter((to): to is string => to !== undefined && VALUE_OBJECT_FILE.test(to));
}

/** An entity file imports another entity file only for an id type (rule 12). */
function entityImportViolations(baseDir: string, path: string): Violation[] {
  return moduleImports(baseDir, path).flatMap((entry) => {
    const to = target(path, entry.specifier);
    if (!to || to === path || !ENTITY_FILE.test(to) || !existsSync(join(baseDir, to))) return [];
    // A root creates its own child entity: the one other thing an entity file may import.
    if ((CHILD_ENTITIES[path] ?? []).includes(to)) return [];
    return entry.names
      .filter((name) => !ID_TYPE_NAME.test(name))
      .map((name) => ({
        rule: 'api-entities-do-not-import-entities',
        from: path,
        to: `${to} ${name}`,
      }));
  });
}
