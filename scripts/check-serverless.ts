import { $, file as open } from "bun";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Browsers and Cloudflare Workers have none of Node's modules, and a Worker compiles no bytes. The
// installed package is loaded there as it is. A bundler would replace an import of `node:fs` with an
// empty object and hide that the package cannot load.
export async function checkServerless(dir: string, installed: string, serviceWasm: string) {
  const own = join(dir, "serverless");
  await mkdir(own);
  const built = await Bun.build({
    entrypoints: [join(dir, "browser-client.mts")],
    target: "browser",
    external: ["native-boundary/*"],
  });
  const [bundle] = built.outputs;
  if (!built.success || !bundle) throw new AggregateError(built.logs, "No client was built.");
  const parts = {
    "client.js": await bundle.text(),
    "service.wasm": open(serviceWasm),
    "blood.wasm": open("scripts/crash.wasm"),
  };
  for (const [name, content] of Object.entries(parts)) await Bun.write(join(own, name), content);
  const library = join(installed, "dist");
  const modules = (await readdir(library)).filter((name) => name.endsWith(".js"));
  await Promise.all(modules.map((name) => copyFile(join(library, name), join(own, name))));
  // These entries are for a server. The browser would only say that it failed to fetch the client.
  const forServers = ["bun.js", "node.js", "generate.js"];
  for (const name of modules.filter((entry) => !forServers.includes(entry))) {
    const [, needed] =
      /\bfrom\s*"((?:node|bun):[^"]+)"/.exec(await open(join(own, name)).text()) ?? [];
    if (needed)
      throw new Error(
        name +
          " imports " +
          needed +
          " by name, so no browser or Worker can load the package. In src/, call process.getBuiltinModule where the module is used.",
      );
  }
  await Promise.all([worker(own, modules), browsers(own)]);
}

async function worker(own: string, modules: string[]) {
  await Bun.write(
    join(own, "worker.js"),
    `import { checkWithoutServer } from "client.js";
import service from "service.wasm";
import blood from "blood.wasm";
export default { test: () => checkWithoutServer(service, blood) };`,
  );
  const files = ["worker.js", "client.js", "service.wasm", "blood.wasm", ...modules];
  const listed = files.map((name) => {
    const wasm = name.endsWith(".wasm");
    // The package's own files keep their place next to each other.
    const called = modules.includes(name)
      ? "native-boundary/" + name.replace(/^(binding|blood)\.js$/, "$1")
      : name;
    return `(name = "${called}", ${wasm ? "wasm" : "esModule"} = embed "${name}")`;
  });
  const config = `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services = [(name = "main", worker = (
  compatibilityDate = "2026-10-01", modules = [${listed.join(", ")}]))]);`;
  await Bun.write(join(own, "config.capnp"), config);
  await $`workerd test ${join(own, "config.capnp")}`.quiet();
}

async function browsers(own: string) {
  using server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch({ url }) {
      const { pathname } = new URL(url);
      if (pathname === "/")
        return new Response(
          `<script type="importmap">{"imports":{"native-boundary/binding":"/binding.js","native-boundary/blood":"/blood.js"}}</script>`,
          { headers: { "content-type": "text/html" } },
        );
      return new Response(open(join(own, pathname)));
    },
  });
  const page = server.url.href;
  const chrome = "/Applications/Google Chrome.app";
  const engines = [
    ...(process.platform === "darwin" ? (["webkit"] as const) : []),
    ...(existsSync(chrome) ? (["chrome"] as const) : []),
  ];
  for (const engine of ["webkit", "chrome"] as const)
    if (!engines.includes(engine as never))
      console.log("Not run: this machine has no " + engine + ".");
  await Promise.all(
    engines.map(async (backend) => {
      await using view = new Bun.WebView({ backend });
      await view.navigate(page);
      const outcome = await view.evaluate<string>(`import("/client.js").then(async (client) => {
        const compiled = (name) => WebAssembly.compileStreaming(fetch(name));
        return client.checkWithoutServer(await compiled("/service.wasm"), await compiled("/blood.wasm"));
      }).catch((error) => String(error) + "\\n" + error.stack)`);
      if (outcome !== "passed") throw new Error(backend + ": " + outcome);
    }),
  );
}
