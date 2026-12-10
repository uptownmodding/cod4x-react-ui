import {readFile, stat} from 'node:fs/promises';
import {dirname, join} from 'node:path';

const typescriptFile = /\.[cm]?tsx?$/;

async function readsTypes(entry, config, inputs) {
  if (typescriptFile.test(entry) || Object.keys(inputs).some(file => typescriptFile.test(file))) return true;
  try {
    if ((await stat(config)).isFile()) return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return /^\s*\/\/\s*@ts-check\b/m.test(await readFile(entry, 'utf8'));
}

export function typeCheckScene({entry, directory = dirname(entry)}) {
  const config = join(directory, 'tsconfig.json');
  let previous;
  return async function check(inputs = {}) {
    if (!await readsTypes(entry, config, inputs)) return;
    const {default: ts} = await import('typescript');
    const diagnostics = [];
    const host = {...ts.sys, onUnRecoverableConfigFileDiagnostic: error => diagnostics.push(error)};
    const parsed = ts.sys.fileExists(config) ? ts.getParsedCommandLineOfConfigFile(config, undefined, host) : undefined;
    if (parsed) diagnostics.push(...parsed.errors.filter(error => error.code !== 18003));
    const options = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      strict: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: true,
      ...parsed?.options,
      allowJs: true,
      noEmit: true,
    };
    if (!diagnostics.length) {
      const roots = [...new Set([entry, ...(parsed?.fileNames ?? [])])];
      previous = ts.createProgram({rootNames: roots, options, oldProgram: previous});
      diagnostics.push(...ts.getPreEmitDiagnostics(previous).filter(error => error.category === ts.DiagnosticCategory.Error));
    }
    if (diagnostics.length) {
      const format = {getCanonicalFileName: file => file, getCurrentDirectory: () => directory, getNewLine: () => '\n'};
      const message = ts.formatDiagnostics(diagnostics.slice(0, 12), format).trimEnd();
      throw new Error(message + (diagnostics.length > 12 ? '\nAdditional type errors omitted.' : ''));
    }
  };
}
