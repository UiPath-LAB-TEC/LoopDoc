import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const compilerOptions = {
  esModuleInterop: true,
  jsx: ts.JsxEmit.ReactJSX,
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022,
};
const transpilationCache = new Map();

/**
 * Transpiles source once per filename and source content for this process.
 */
function transpile(filename, source) {
  const cached = transpilationCache.get(filename);
  if (cached?.source === source) return cached.outputText;

  const { outputText } = ts.transpileModule(source, {
    compilerOptions,
    fileName: filename,
  });
  transpilationCache.set(filename, { source, outputText });
  return outputText;
}

/**
 * Loads a TypeScript module into a small CommonJS VM with explicit dependency stubs.
 */
export function loadTsModule(moduleUrl, { globals = {}, require: stubs = {} } = {}) {
  const filename = fileURLToPath(moduleUrl);
  const source = readFileSync(filename, 'utf8');
  const outputText = transpile(filename, source);

  const exports = {};
  const module = { exports };
  const context = {
    ArrayBuffer,
    Blob,
    clearTimeout,
    console,
    Date,
    Error,
    exports,
    module,
    require(specifier) {
      if (specifier in stubs) return stubs[specifier];
      throw new Error(`Unexpected test module import: ${specifier}`);
    },
    setTimeout,
    Uint8Array,
    URL,
    ...globals,
  };

  vm.runInNewContext(outputText, context, { filename });
  return module.exports;
}
