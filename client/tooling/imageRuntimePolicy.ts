import fs from "node:fs";
import path from "node:path";
import * as ts from "typescript";

export const IMAGE_RUNTIME_EXCLUDES = [
  "**/node_modules/sharp/**/*",
  "**/node_modules/@img/**/*",
];

function unsupportedModule(name: string): boolean {
  return ["next/image", "next/legacy/image", "next/og", "sharp"].some(
    base => name === base || name.startsWith(base + "/"),
  ) || name.startsWith("@img/") || name.startsWith("next/dist/server/image-optimizer") ||
    name.startsWith("next/dist/compiled/@vercel/og");
}

/** Static module-load guard, not alias-flow analysis or a sandbox for evaluated code. */
export function assertImageRuntimeSource(file: string, text: string): void {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const namespaces = new Set<string>();
  const fail = (reason: string): never => { throw new Error(`Standalone image policy: ${file}: ${reason}`); };
  const importedName = (node: ts.ImportSpecifier | ts.ExportSpecifier | ts.BindingElement) => {
    const name = node.propertyName ?? node.name;
    return ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : name.getText(source);
  };
  const checkNamed = (nodes: readonly (ts.ImportSpecifier | ts.ExportSpecifier | ts.BindingElement)[]) => {
    if (nodes.some(node => !("isTypeOnly" in node && node.isTypeOnly) && importedName(node) === "ImageResponse")) {
      fail("ImageResponse requires a reviewed image runtime");
    }
  };
  function checkModule(name: string): void {
    if (unsupportedModule(name)) fail(`unsupported module ${name}`);
  }
  function moduleCall(node: ts.CallExpression): boolean {
    return node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require") ||
      (ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) &&
        ((node.expression.expression.text === "require" && node.expression.name.text === "resolve") ||
          (node.expression.expression.text === "module" && node.expression.name.text === "require")));
  }
  function collect(node: ts.Node): void {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier &&
        ts.isStringLiteralLike(node.moduleSpecifier)) {
      // Type-only declarations are erased and cannot load an image processor.
      if ((ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) ||
          (ts.isExportDeclaration(node) && node.isTypeOnly)) return;
      const name = node.moduleSpecifier.text; checkModule(name);
      if (name === "next/server") {
        if (ts.isImportDeclaration(node)) {
          const bindings = node.importClause?.namedBindings;
          if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
          else if (bindings && ts.isNamedImports(bindings)) checkNamed(bindings.elements);
        } else if (!node.exportClause) fail("wildcard next/server re-export requires review");
        else if (ts.isNamedExports(node.exportClause)) checkNamed(node.exportClause.elements);
        else fail("namespace next/server re-export requires review");
      }
    }
    if (ts.isCallExpression(node) && moduleCall(node)) {
      const argument = node.arguments[0];
      if (node.arguments.length !== 1 || !argument || !ts.isStringLiteralLike(argument)) {
        fail("computed module loading requires review");
      }
      const name = (argument as ts.StringLiteralLike).text; checkModule(name);
      if (name === "next/server") {
        let result: ts.Node = node;
        while (ts.isAwaitExpression(result.parent) || ts.isParenthesizedExpression(result.parent)) result = result.parent;
        const parent = result.parent;
        if (ts.isVariableDeclaration(parent)) {
          if (ts.isIdentifier(parent.name)) namespaces.add(parent.name.text);
          else if (ts.isObjectBindingPattern(parent.name)) checkNamed(parent.name.elements);
        }
        if (ts.isPropertyAccessExpression(parent) && parent.name.text === "ImageResponse") {
          fail("ImageResponse requires a reviewed image runtime");
        }
        if (ts.isElementAccessExpression(parent) && parent.argumentExpression &&
            ts.isStringLiteralLike(parent.argumentExpression) && parent.argumentExpression.text === "ImageResponse") {
          fail("ImageResponse requires a reviewed image runtime");
        }
      }
    }
    ts.forEachChild(node, collect);
  }
  collect(source);
  function inspect(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.initializer) &&
        namespaces.has(node.initializer.text) && ts.isObjectBindingPattern(node.name)) checkNamed(node.name.elements);
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        namespaces.has(node.expression.text) && node.name.text === "ImageResponse") {
      fail("ImageResponse requires a reviewed image runtime");
    }
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && namespaces.has(node.expression.text)) {
      if (!node.argumentExpression || !ts.isStringLiteralLike(node.argumentExpression) || node.argumentExpression.text === "ImageResponse") {
        fail("computed/ImageResponse next/server access requires review");
      }
    }
    ts.forEachChild(node, inspect);
  }
  inspect(source);
}

export function assertImageRuntimeSources(directory: string): void {
  function walk(file: string): void {
    const info = fs.lstatSync(file);
    if (info.isSymbolicLink()) throw new Error("Standalone image policy: symlinked source is unsupported");
    if (info.isDirectory()) for (const name of fs.readdirSync(file).sort()) walk(path.join(file, name));
    else if (info.isFile() && /\.(?:[cm]?[jt]sx?)$/.test(file) && !file.endsWith(".d.ts")) {
      assertImageRuntimeSource(path.relative(directory, file), fs.readFileSync(file, "utf8"));
    }
  }
  walk(directory);
}
