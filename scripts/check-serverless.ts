import { $, file as open } from "bun";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { together } from "./together";
import { ends } from "./until.mjs";

const javascript = new Bun.Transpiler({ loader: "js" });

/** Static imports must resolve even on unused paths. A dynamic import can wait for a server. */
function serverImport(code: string) {
  return javascript
    .scanImports(code)
    .find(
      ({ kind, path }) =>
        kind === "import-statement" && (path.startsWith("node:") || path.startsWith("bun:")),
    )?.path;
}

// A page can lack Node APIs and a Worker can expose stubs that throw. The
// installed package is loaded there as it is. A bundler would replace an import of `node:fs` with an
// empty object and hide that the package cannot load.
export async function checkServerless(
  dir: string,
  installed: string,
  serviceModule: string,
  bloodModule: string,
) {
  const own = join(dir, "serverless");
  await mkdir(own);
  const built = await Bun.build({
    entrypoints: [join(dir, "browser-client.mts")],
    target: "browser",
    external: ["@anizoptera/pantala/*"],
  });
  const [bundle] = built.outputs;
  if (!built.success || !bundle) throw new AggregateError(built.logs, "No client was built.");
  const parts = {
    "client.js": await bundle.text(),
    "service.wasm": open(serviceModule),
    "blood.wasm": open(bloodModule),
  };
  for (const [name, content] of Object.entries(parts)) await Bun.write(join(own, name), content);
  const library = join(installed, "dist");
  const modules = (await readdir(library)).filter((name) => name.endsWith(".js"));
  await Promise.all(modules.map((name) => copyFile(join(library, name), join(own, name))));
  // The browser would only say that it failed to fetch the client.
  for (const name of modules) {
    const needed = serverImport(await open(join(own, name)).text());
    if (needed)
      throw new Error(
        name +
          " imports " +
          needed +
          " by name, so no browser or Worker can load the package. In src/, call process.getBuiltinModule where the module is used.",
      );
  }
  await together([worker(own, modules), browsers(own, dir)]);
}

async function worker(own: string, modules: string[]) {
  await Bun.write(
    join(own, "worker.js"),
    `import { checkWithoutServer } from "client.js";
import service from "service.wasm";
import blood from "blood.wasm";
// Local workerd can advance during a burst. Require timer progress even
// when elapsed time is hidden until I/O. Leave the host's timers intact.
Object.defineProperty(performance, "now", { value: () => 0 });
export default { test: () => checkWithoutServer(service, blood) };`,
  );
  const files = ["worker.js", "client.js", "service.wasm", "blood.wasm", ...modules];
  const listed = files.map((name) => {
    const wasm = name.endsWith(".wasm");
    // The package's own files keep their place next to each other.
    const called = modules.includes(name)
      ? "@anizoptera/pantala/" + name.replace(/^(binding|blood|c)\.js$/, "$1")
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

// Missing optional browsers can skip. A configured executable must run or fail visibly.
const installedBrowser = (file: string) => (existsSync(file) ? file : undefined);

async function browsers(own: string, dir: string) {
  const jobs: Promise<void>[] = [];
  if (process.platform === "darwin") jobs.push(inBrowser(own, "webkit"));
  else console.log("Not run: WebKit. This driver selects WebKit only on macOS.");
  const chrome =
    process.env.BUN_CHROME_PATH ??
    installedBrowser("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") ??
    Bun.which("google-chrome") ??
    undefined;
  if (chrome !== undefined)
    jobs.push(
      inBrowser(own, "chrome", [
        chrome,
        "--headless",
        "--remote-debugging-pipe",
        "--no-first-run",
        "--no-default-browser-check",
        "--user-data-dir=" + join(dir, "chrome"),
      ]),
    );
  else console.log("Not run: Chrome. Set BUN_CHROME_PATH to an installed executable.");
  const firefox =
    process.env.FIREFOX ??
    installedBrowser("/Applications/Firefox.app/Contents/MacOS/firefox") ??
    Bun.which("firefox") ??
    undefined;
  if (firefox !== undefined) {
    const profile = join(dir, "firefox");
    jobs.push(
      mkdir(profile).then(() =>
        inBrowser(own, "firefox", [firefox, "--headless", "--no-remote", "--profile", profile]),
      ),
    );
  } else console.log("Not run: Firefox. Set FIREFOX to an installed executable.");
  await together(jobs);
}

// Separate loopback ports prevent one engine's result from satisfying another.
async function inBrowser(own: string, ...target: ["webkit"] | ["chrome" | "firefox", string[]]) {
  const [engine, command] = target;
  const reported = Promise.withResolvers<string>();
  using server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (command && pathname === "/outcome" && request.method === "POST") {
        reported.resolve(await request.text());
        return new Response();
      }
      if (pathname === "/")
        return new Response(
          `<script type="importmap">{"imports":{"@anizoptera/pantala/binding":"/binding.js","@anizoptera/pantala/blood":"/blood.js","@anizoptera/pantala/c":"/c.js"}}</script>` +
            (!command
              ? ""
              : `<script type="module">fetch("/outcome", { method: "POST", body: await ${visit} })</script>`),
          { headers: { "content-type": "text/html" } },
        );
      return new Response(open(join(own, pathname)));
    },
  });
  const page = server.url.href;
  if (!command) {
    await using view = new Bun.WebView({ backend: "webkit" });
    await view.navigate(page);
    const outcome = await view.evaluate<string>(visit);
    if (outcome !== "passed") throw new Error(engine + ": " + outcome);
    return;
  }

  // Closing a WebView leaves Chrome running. Wait for the process before removing its profile.
  await using browser = Bun.spawn([...command, page], {
    // Chrome exits on EOF on fd 3 even when the runner dies before its finally block.
    stdio:
      engine === "chrome"
        ? ["ignore", "ignore", "ignore", "pipe", "pipe"]
        : ["ignore", "ignore", "ignore"],
  });
  const ended = browser.exited.then(
    (code) => "it ended with " + code + " before the page answered",
  );
  const answered = Promise.race([reported.promise, ended]);
  // A browser that never ran on this machine needs over a minute beside all other clients. This only names a freeze.
  const outcome = await ends(() => engine + " answered", answered, 600_000);
  browser.kill();
  await browser.exited;
  if (outcome !== "passed") throw new Error(engine + ": " + outcome);
}
