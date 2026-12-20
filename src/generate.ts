import { dirname, resolve } from "node:path";
import { API, formatDiagnostics, SymbolFlags, TypeFlags } from "typescript/async";
import type { Checker, Symbol, Type } from "typescript/async";

// The client's declared surface is independent of every candidate binary.
// Keep the compiler process and its project off the runtime import path.
export async function emitHostCapture(
  tsconfig: string,
  sourceFile: string,
  exportName: string,
): Promise<string> {
  const config = resolve(tsconfig),
    source = resolve(sourceFile);
  const api = new API({ cwd: dirname(config) });
  try {
    const parsed = await api.parseConfigFile(config);
    if (parsed.errors.length) throw new Error(formatDiagnostics(parsed.errors, api));
    const program = await api.createProgram(
      parsed.fileNames,
      { ...parsed.options, skipLibCheck: false, skipDefaultLibCheck: false, noCheck: false },
      { projectReferences: parsed.projectReferences },
    );
    const checker = program.getProject().checker;
    const module = await checker.getSymbolOfSourceFile(source);
    const root =
      module && (await checker.getExportsOfModule(module)).find((s) => s.name === exportName);
    if (!root) throw new Error("Export " + exportName + " from a module included by " + config);
    const declaration =
      root.flags & SymbolFlags.Alias ? await checker.getAliasedSymbol(root) : root;
    const contract = await checker.getDeclaredTypeOfSymbol(declaration);
    // Importer diagnostics alone miss an unresolved base in a .d.ts. A whole
    // dependency tree can also fail on declarations unrelated to the binding.
    const files = new Set([source]);
    const body = await captureMembers(checker, contract, files);
    const targets = [...files];
    const diagnostics = (
      await Promise.all([
        program.getSyntacticDiagnostics(targets),
        program.getSemanticDiagnostics(targets),
      ])
    ).flat();
    if (diagnostics.length) throw new Error(formatDiagnostics(diagnostics, api));
    return body;
  } finally {
    await api.close();
  }
}

async function captureMembers(checker: Checker, contract: Type, files: Set<string>) {
  function include(symbol: Symbol | undefined) {
    if (symbol) for (const d of symbol.declarations) files.add(d.path);
  }
  const visited = new Set<number>();
  async function bases(type: Type): Promise<void> {
    if (visited.has(type.id)) return;
    visited.add(type.id);
    include(await type.getSymbol());
    include(await type.getAliasSymbol());
    await Promise.all(((await type.getBaseTypes()) ?? []).map(bases));
  }
  const roles = new Set<string>();
  async function members(type: Type, path: string, parents: Set<number>): Promise<string> {
    if (parents.has(type.id) || type.isUnionType() || (await type.getIndexInfos()).length)
      throw new TypeError("Use a finite interface of named host members at " + path);
    const chain = new Set(parents).add(type.id);
    const props = (await type.getProperties()).filter((p) => !(p.flags & SymbolFlags.Prototype));
    if (type === contract || type.isClassOrInterface() || props.length) await bases(type);
    if (!props.length) return "";
    const types = await checker.getTypeOfSymbol(props);
    const captures = await Promise.all(
      props.map(async (property, i) => {
        include(property);
        const full = path + "." + property.name;
        const slot = types[i];
        if (
          !slot ||
          slot.flags & (TypeFlags.Any | TypeFlags.Unknown) ||
          property.escapedName.startsWith("__@")
        )
          throw new TypeError("Declare the callable host member " + full);
        const optional = !!(property.flags & SymbolFlags.Optional);
        const value = optional ? await slot.getNonNullableType() : slot;
        if (!(value.flags & TypeFlags.Object))
          throw new TypeError("Expected a callable or namespace at " + full);
        const [calls, constructs, nested] = await Promise.all([
          value.getCallSignatures(),
          value.getConstructSignatures(),
          members(value, full, chain),
        ]);
        const callable = calls.length || constructs.length;
        if (!callable && !nested) throw new TypeError("Empty host member " + full);
        const key = JSON.stringify(property.name);
        const role = constructs.length ? "constructible" : callable ? "method" : "namespace";
        roles.add(role);
        const children = nested ? ",(source,target,path)=>{\n" + nested + "\n}" : "";
        const guard = optional ? "if (" + key + " in source) " : "";
        return guard + role + "(source,target,path," + key + children + ");";
      }),
    );
    return captures.join("\n");
  }
  const body = await members(contract, "host", new Set());
  if (!body) throw new TypeError("Declare at least one host operation.");
  // A construct trap avoids reading the candidate's prototype. The host
  // constructor itself is never invoked during discovery.
  return [
    `function capture(target,path,key,value,bound,children){
      if(children)children(value,bound,path+"."+key);
      Object.defineProperty(target,key,{value:bound,enumerable:true});
    }`,
    roles.has("method") || roles.has("constructible")
      ? `function method(source,target,path,key,children,probe){
      const fn=source[key];
      if(typeof fn!=="function")throw new TypeError("Expected method "+path+"."+key);
      if(probe)try{Reflect.construct(probe,[],fn)}catch(cause){
        throw new TypeError("Expected constructor "+path+"."+key,{cause});
      }
      capture(target,path,key,fn,Function.prototype.bind.call(fn,source),children);
    }`
      : "",
    roles.has("constructible")
      ? `const probe=new Proxy(function(){},{construct(){return probe}});
    function constructible(source,target,path,key,children){method(source,target,path,key,children,probe)}`
      : "",
    roles.has("namespace")
      ? `function namespace(source,target,path,key,children){
      const value=source[key];
      if(value===null || (typeof value!=="object" && typeof value!=="function"))
        throw new TypeError("Expected namespace "+path+"."+key);
      capture(target,path,key,value,Object.create(null),children);
    }`
      : "",
    'export function captureHost(source){const target=Object.create(null),path="host";',
    body,
    "return target;}",
    "",
  ].join("\n");
}
