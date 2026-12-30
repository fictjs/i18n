export {
  compileCatalog,
  compileMessage,
  analyzeMessage,
  type ArgumentKind,
  type CompileOptions,
  type MessageInfo,
} from './compiler.js'
export {
  defineConfig,
  resolveConfig,
  loadConfig,
  type Config,
  type ProjectOptions,
  type ResolvedConfig,
  type Level,
} from './config.js'
export {
  readProject,
  parseCatalog,
  validateCatalogs,
  formatDiagnostic,
  type CatalogFile,
  type Diagnostic,
  type Entry,
  type Project,
} from './catalogs.js'
export { extractSource, analyzeUsage, scanProject, type Usage, type Reference } from './extract.js'
export { generateTypes } from './types.js'
export {
  compileProject,
  createProjectCompiler,
  inspectProject,
  type BuildOptions,
  type BuildResult,
  type OutputCatalogs,
} from './generate.js'
export { messageExportName } from './modules.js'
export { pseudoLocalize, type PseudoLocale } from './pseudo.js'
export { watchProject } from './watch.js'
