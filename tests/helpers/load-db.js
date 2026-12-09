import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
export function load(name, proxy, cache = new Map(), imports = {}) {
  if (cache.has(name)) return cache.get(name);
  const source = readFileSync(new URL(`../../src/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  cache.set(name, module.exports);
  new Function("require", "module", "exports", js)(
    (id) => id in imports ? imports[id] : id.startsWith("./") ? load(id.slice(2), proxy, cache, imports)
      : id === "@opennextjs/cloudflare" ? { getCloudflareContext: async () => proxy }
      : require(id), module, module.exports,
  );
  return module.exports;
}

