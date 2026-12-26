import { $, file as open } from "bun";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const javascript = new Bun.Transpiler({ loader: "js" });

/** Static imports must resolve even on unused paths. A dynamic import can wait for a server. */
export function serverImport(code: string) {
  return javascript
    .scanImports(code)
    .find(
      ({ kind, path }) =>
        kind === "import-statement" && (path.startsWith("node:") || path.startsWith("bun:")),
    )?.path;
}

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
    const needed = serverImport(await open(join(own, name)).text());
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

// Runs in the page. Its outcome is "passed" or the error.
const visit = `import("/client.js").then(async (client) => {
  const compiled = (name) => WebAssembly.compileStreaming(fetch(name));
  return client.checkWithoutServer(await compiled("/service.wasm"), await compiled("/blood.wasm"));
}).catch((error) => String(error) + "\\n" + error.stack)`;

async function browsers(own: string) {
  const reported = Promise.withResolvers<string>();
  using server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/outcome") {
        reported.resolve(await request.text());
        return new Response();
      }
      if (pathname === "/" || pathname === "/firefox")
        return new Response(
          `<script type="importmap">{"imports":{"native-boundary/binding":"/binding.js","native-boundary/blood":"/blood.js"}}</script>` +
            // Bun cannot drive Firefox, so there the page itself starts and reports.
            (pathname === "/"
              ? ""
              : `<script type="module">fetch("/outcome", { method: "POST", body: await ${visit} })</script>`),
          { headers: { "content-type": "text/html" } },
        );
      return new Response(open(join(own, pathname)));
    },
  });
  const page = server.url.href;
  const engines: ("webkit" | "chrome")[] = [];
  if (process.platform === "darwin") engines.push("webkit");
  else console.log("Not run: WebKit. This driver selects WebKit only on macOS.");
  if (existsSync("/Applications/Google Chrome.app")) engines.push("chrome");
  else console.log("Not run: Chrome. No app at /Applications/Google Chrome.app.");
  const firefox = process.env.FIREFOX ?? "/Applications/Firefox.app/Contents/MacOS/firefox";
  const hasFirefox = existsSync(firefox);
  if (!hasFirefox)
    console.log(
      "Not run: Firefox. Set FIREFOX to an existing executable. The configured or default path was not found.",
    );
  await Promise.all([
    hasFirefox && inFirefox(firefox, own, page + "firefox", reported.promise),
    ...engines.map(async (backend) => {
      await using view = new Bun.WebView({ backend });
      await view.navigate(page);
      const outcome = await view.evaluate<string>(visit);
      if (outcome !== "passed") throw new Error(backend + ": " + outcome);
    }),
  ]);
}

async function inFirefox(file: string, own: string, page: string, reported: Promise<string>) {
  const profile = join(own, "firefox");
  await mkdir(profile);
  await using browser = Bun.spawn([file, "--headless", "--no-remote", "--profile", profile, page], {
    stdout: "ignore",
    stderr: "ignore",
  });
  const ended = browser.exited.then(
    (code) => "it ended with " + code + " before the page answered",
  );
  // Only a page that hangs takes this long.
  const hung = Promise.withResolvers<string>();
  const guard = setTimeout(() => hung.resolve("the page never answered"), 60_000);
  const outcome = await Promise.race([reported, ended, hung.promise]);
  clearTimeout(guard);
  browser.kill();
  await browser.exited;
  if (outcome !== "passed") throw new Error("firefox: " + outcome);
}
