/**
 * The generator: what an app's code says of its scenes' types, as JSON Schema, read with TypeScript's checker
 * (TypeScript 6, whose checker can be called from a program; it reads code written for TypeScript 7 alike).
 *
 * For each `scene(name, handler)` call in the app's files:
 * - `context`: the schema of the handler's parameter, where it has one;
 * - `inputs`: the schema of each action's parameter, where the action is a function that takes one, written short
 *   (`increment: ({step = 1}) => …`) or with `action(fn)` and no `input`; by its key, rows under `[]`. A parameter
 *   whose type says nothing (`_`, of type `any`) gives no input.
 *
 * A property's type comes from its annotation, or else from its default. A property with a default may be left out:
 * its schema says the default, and it is not required.
 */
import ts from 'typescript-6';
import type { SceneTypes, Types } from '../src/scenes.ts';
import type { Json, JsonGroup } from '../src/types.ts';

export type { SceneTypes, Types };

/** The types of the scenes in `file` and the app's files it imports, by scene name. */
export function typesOf(file: string): Types {
  const program = ts.createProgram([file], {
    allowJs: true,
    noEmit: true,
    strict: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const found: { [name: string]: SceneTypes } = {};

  const schemaOfType = (type: ts.Type, depth = 0): JsonGroup => {
    if (depth > 8) return {};
    const flags = type.flags;
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
    if (flags & ts.TypeFlags.StringLiteral) return { type: 'string', const: (type as ts.StringLiteralType).value };
    if (flags & ts.TypeFlags.NumberLiteral) return { type: 'number', const: (type as ts.NumberLiteralType).value };
    if (flags & ts.TypeFlags.BooleanLiteral) return { type: 'boolean', const: checker.typeToString(type) === 'true' };
    if (flags & ts.TypeFlags.String) return { type: 'string' };
    if (flags & ts.TypeFlags.Number) return { type: 'number' };
    if (flags & ts.TypeFlags.Boolean) return { type: 'boolean' };
    if (flags & ts.TypeFlags.Null) return { type: 'null' };
    if (type.isUnion()) {
      const members = type.types.filter(each => !(each.flags & ts.TypeFlags.Undefined));
      if (members.length > 0 && members.every(each => each.flags & ts.TypeFlags.BooleanLiteral)) return { type: 'boolean' };
      if (members.length > 0 && members.every(each => each.isStringLiteral())) return { type: 'string', enum: members.map(each => (each as ts.StringLiteralType).value) };
      if (members.length > 0 && members.every(each => each.isNumberLiteral())) return { type: 'number', enum: members.map(each => (each as ts.NumberLiteralType).value) };
      if (members.length === 1) return schemaOfType(members[0] as ts.Type, depth);
      return { anyOf: members.map(each => schemaOfType(each, depth + 1)) };
    }
    if (checker.isArrayType(type)) return { type: 'array', items: schemaOfType(checker.getTypeArguments(type as ts.TypeReference)[0] as ts.Type, depth + 1) };
    if (flags & ts.TypeFlags.Object) {
      if (type.getCallSignatures().length > 0) return {};
      const properties: { [name: string]: JsonGroup } = {};
      const required: string[] = [];
      for (const property of checker.getPropertiesOfType(type)) {
        properties[property.name] = schemaOfType(checker.getTypeOfSymbol(property), depth + 1);
        if (!(property.flags & ts.SymbolFlags.Optional)) required.push(property.name);
      }
      return { type: 'object', properties, ...(required.length === 0 ? {} : { required }) };
    }
    return {};
  };

  /** A literal default as JSON, where it is one. */
  const literal = (node: ts.Expression): Json | undefined => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) return -Number(node.operand.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    return undefined;
  };

  /** A parameter's schema: from its annotation, and from the defaults of its destructured properties. */
  const schemaOfParameter = (parameter: ts.ParameterDeclaration): JsonGroup => {
    const annotated = parameter.type === undefined ? undefined : schemaOfType(checker.getTypeFromTypeNode(parameter.type));
    if (!ts.isObjectBindingPattern(parameter.name)) return annotated ?? schemaOfType(checker.getTypeAtLocation(parameter));
    const properties: { [name: string]: JsonGroup } = { ...((annotated?.properties ?? {}) as { [name: string]: JsonGroup }) };
    const required = new Set<string>((annotated?.required ?? []) as string[]);
    for (const element of parameter.name.elements) {
      const name = (element.propertyName ?? element.name).getText();
      if (element.initializer === undefined) {
        if (!(name in properties)) {
          properties[name] = {};
          required.add(name);
        }
        continue;
      }
      const value = literal(element.initializer);
      const typed = properties[name] ?? schemaOfType(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(element.initializer)));
      properties[name] = { ...typed, ...(value === undefined ? {} : { default: value }) };
      required.delete(name);
    }
    return { type: 'object', properties, ...(required.size === 0 ? {} : { required: [...required] }) };
  };

  const strip = (node: ts.Expression): ts.Expression =>
    ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ? strip(node.expression) : node;

  /** What a function returns: its expression body, or each `return` of its own. */
  const returned = (fn: ts.ArrowFunction | ts.FunctionExpression): ts.Expression[] => {
    if (!ts.isBlock(fn.body)) return [fn.body];
    const found: ts.Expression[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node)) return;
      if (ts.isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(fn.body, visit);
    return found;
  };

  const isFunction = (node: ts.Expression): node is ts.ArrowFunction | ts.FunctionExpression => ts.isArrowFunction(node) || ts.isFunctionExpression(node);
  const called = (node: ts.CallExpression, name: string): boolean =>
    (ts.isIdentifier(node.expression) && node.expression.text === name) || (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name);

  /** The inputs of the actions in a tree's expression, by key. */
  const inputsIn = (node: ts.Expression, key: string, inputs: { [key: string]: JsonGroup }): void => {
    const value = strip(node);
    if (isFunction(value)) {
      // A parameter with no type, such as `_` in `(_, {go}) => …`, says nothing of an input: none is given.
      const first = value.parameters[0];
      const schema = first === undefined ? undefined : schemaOfParameter(first);
      if (schema !== undefined && Object.keys(schema).length > 0) inputs[key] = schema;
      return;
    }
    if (ts.isConditionalExpression(value)) {
      inputsIn(value.whenTrue, key, inputs);
      inputsIn(value.whenFalse, key, inputs);
      return;
    }
    if (ts.isArrayLiteralExpression(value)) {
      for (const each of value.elements) inputsIn(each, `${key}[]`, inputs);
      return;
    }
    if (ts.isCallExpression(value)) {
      const [first, second] = value.arguments;
      if (called(value, 'action') && first !== undefined && isFunction(strip(first))) {
        const given = second !== undefined && ts.isObjectLiteralExpression(strip(second)) && (strip(second) as ts.ObjectLiteralExpression).properties.some(each => each.name?.getText() === 'input');
        if (!given) inputsIn(first, key, inputs);
      } else if (called(value, 'map') && first !== undefined && isFunction(strip(first))) {
        for (const each of returned(strip(first) as ts.ArrowFunction)) inputsIn(each, `${key}[]`, inputs);
      }
      return;
    }
    if (ts.isObjectLiteralExpression(value)) {
      for (const property of value.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : property.name.getText();
        inputsIn(property.initializer, key === '' ? name : `${key}.${name}`, inputs);
      }
    }
  };

  for (const source of program.getSourceFiles()) {
    if (source.isDeclarationFile || source.fileName.includes('/node_modules/')) continue;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && called(node, 'scene')) {
        const [name, handler] = node.arguments;
        if (name !== undefined && ts.isStringLiteral(name) && handler !== undefined && isFunction(strip(handler))) {
          const fn = strip(handler) as ts.ArrowFunction;
          const parameter = fn.parameters[0];
          const inputs: { [key: string]: JsonGroup } = {};
          for (const each of returned(fn)) inputsIn(each, '', inputs);
          found[name.text] = { ...(parameter === undefined ? {} : { context: schemaOfParameter(parameter) }), inputs };
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}
