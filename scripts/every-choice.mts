// The laws of choosing a build, whatever is there:
//   1. The first usable build in this host's order answers.
//   2. A library that is not there is passed over. One that is there and does not load ends the
//      search: some of its code may have run. So does a module whose bytes cannot be had: the
//      function that brings them belongs to the caller, who has to hear what it threw.
//   3. Where nothing answers, the error names a reason for every build that was tried. Its message
//      alone names every route and says what this library knows, never a path.
//   4. A stateless service answers whenever any build could. What was loaded keeps answering, a
//      module that stopped starts again, and a build that was missing is found once it is needed.
// The order and these rules are written down here again, so the selector cannot excuse itself.
import { strict as assert } from "node:assert";
import { copyFileSync, linkSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { dirname } from "node:path";
import { createRequire } from "node:module";
import {
  addonCalls,
  nativeCalls,
  offerBuilds,
  openService,
  statelessService,
} from "@anizoptera/pantala/binding";
import type { Binding, CallForm, ServiceBuilds } from "@anizoptera/pantala/binding";
// @ts-ignore The import exists only there.
import { wordTools } from "./wordTools.ts";
// @ts-ignore The import exists only there.
import type { WordTools } from "./wordTools.ts";
// @ts-ignore Generated beside the installed client.
import { shapes } from "./shapes.ts";

const deno = "Deno" in globalThis;
const node = !deno && !("Bun" in globalThis);
const windows = process.platform === "win32";

/** What a native build answers. A Wasm build says "wasm" or nothing. */
export const family = windows ? "windows" : "unix";

/** Windows keeps the file of a loaded library until the process ends. */
function remove(file: string) {
  try {
    rmSync(file, { force: true });
  } catch (error) {
    if (!windows) throw error;
  }
}

const states = ["left out", "missing", "broken", "good"] as const;
type State = (typeof states)[number];
type Build = "native" | "addon" | "wasm";
/** Every host can load the library itself as an addon too, unless the caller names another. */
type Way = Build | "own";
type Files = { native: string; addon: string | undefined; wasm: string; noAddon: string };

const routes = { native: "FFI", addon: "Node-API", own: "Node-API", wasm: "Wasm" } as const;
/** Node warns about its FFI, so an addon goes first there. Nothing in this table needs a callback at once. */
const order: Way[] = node ? ["addon", "own", "native", "wasm"] : ["native", "own", "addon", "wasm"];

/** Whether the launch forbids or lacks a build. Node.js needs a worker to hear from all but its own addon. */
function passedOver(build: Way, withheld: readonly string[]) {
  if (withheld.includes(routes[build])) return true;
  return withheld.includes("worker") && (build === "native" || build === "addon");
}

function offered(files: Files, state: Record<Build, State>): ServiceBuilds {
  const path = (build: Build) => {
    const good = files[build];
    if (good === undefined || state[build] === "left out") return undefined;
    if (state[build] === "good") return good;
    // A module is no library, and a library is no module.
    if (state[build] === "broken")
      return { native: files.wasm, addon: files.noAddon, wasm: files.native }[build];
    return good.replace(/(?=\.\w+$)/, ".missing");
  };
  const [addon, wasm] = [path("addon"), path("wasm")];
  return {
    native: path("native"),
    addon: addon === undefined ? undefined : { file: addon, serve: "callTextSearch" },
    wasm: wasm === undefined ? undefined : () => readFileSync(wasm),
  };
}

/** A caller may show nothing but the message, and to anybody. */
function checkMessage({ message }: Error, tried: readonly { route: string }[], files: Files) {
  for (const { route } of tried) assert(message.includes(route), message);
  assert(!message.includes(dirname(files.native)), message);
}

async function checkEveryCombination(files: Files, withheld: readonly string[]) {
  for (const native of states)
    for (const addon of files.addon ? states : (["left out"] as const))
      for (const wasm of states) {
        const own = addon === "left out" ? native : addon && "left out";
        const state = { native, addon, own, wasm };
        const said = JSON.stringify(state);
        const there = order.filter((build) => state[build] !== "left out");
        if (!there.length) {
          assert.throws(() => offerBuilds(wordTools, offered(files, state)), TypeError);
          continue;
        }
        // What the launch withholds is passed over, whatever lies at its path.
        const ends = there.findIndex(
          (build) =>
            build === "wasm" || (state[build] !== "missing" && !passedOver(build, withheld)),
        );
        const last = there[ends];
        const opened = await openService(offerBuilds(wordTools, offered(files, state)));
        const tried = opened.steps;
        assert.deepEqual(
          tried.map(({ route }) => route),
          there.slice(0, ends < 0 ? undefined : ends + 1).map((build) => routes[build]),
          said,
        );
        if (last && state[last] === "good") {
          assert(opened.ok, said);
          assert.equal(opened.route, routes[last], said);
          assert.equal(opened.value.countWords("a b"), 2);
          opened.value.close();
          continue;
        }
        assert(!opened.ok, said);
        assert.equal(opened.error.kind, last ? "failed" : "refused", said);
        assert.equal(opened.error.effect, last && last !== "wasm" ? "uncertain" : "none", said);
        assert.equal(opened.error.causes.length, tried.length, said);
        checkMessage(opened.error, tried, files);
        if (last === "native" || last === "own")
          assert.match(opened.error.message, /Rebuild it/, said);
      }
}

/** The same draws on every host. */
function dice(seed: number) {
  let state = seed;
  return (sides: number) => (state = (state * 48_271) % 0x7fff_ffff) % sides;
}

/** For names in the shared folder. Programs in different containers have the same process number. */
const unshared = crypto.randomUUID();

/** Builds come and go between the calls of one service. */
function checkEveryChange(files: Files, seed: number) {
  const draw = dice(seed);
  const here = { native: false, wasm: false };
  let loaded = false;
  const copy = `${files.native}.${unshared}.${seed}`;
  // Deno may read here, not write.
  const moves = deno ? (["wasm"] as const) : (["native", "wasm"] as const);
  const words = statelessService(
    wordTools,
    offerBuilds(wordTools, {
      native: copy,
      wasm: () => readFileSync(here.wasm ? files.wasm : files.wasm + ".missing"),
    }),
  );
  let module = false;
  let missed = false;
  try {
    for (let step = 0; step < 30; step++) {
      const build = moves[draw(moves.length)]!;
      if (draw(3) === 0 && !(windows && loaded && build === "native")) {
        here[build] = !here[build];
        if (build === "native") {
          if (here.native) copyFileSync(files.native, copy);
          else rmSync(copy);
        }
      }
      const said: string = `seed ${seed}, step ${step}: ${JSON.stringify({ ...here, loaded, module })}`;
      // What was loaded keeps answering without its file.
      if (!loaded && !here.native && !module && !here.wasm) {
        missed = true;
        assert.throws(
          () => words.countWords("a"),
          (error: AggregateError & { effect?: string }) => {
            const tried = [{ route: "FFI" }, { route: "Node-API" }, { route: "Wasm" }];
            checkMessage(error, tried, files);
            return error.effect === "none" && error.errors.length === tried.length;
          },
          said,
        );
        continue;
      }
      const native = words.build() === family;
      assert(native ? loaded || here.native : !loaded && (module || here.wasm), said);
      // Only a library that was missing before may be passed over now.
      assert(native || missed || !here.native, said);
      loaded ||= native;
      module ||= !native;
      missed ||= !native && !here.native;
      // This stops the module. The next call starts a new one, and needs no bytes for it.
      if (draw(4) === 0) assert.throws(() => words.countWords("stop"), said);
    }
  } finally {
    if (here.native) remove(copy);
  }
}

const forwarded = (path: string) => addonCalls(path, "callTextSearch", wordTools);
type Replaceable = [file: string, bind: (path: string) => Binding<WordTools>];

/** `withheld` names the routes that the command which started this host forbids or lacks, or `worker`. */
export async function checkEveryChoice(
  native: string,
  wasm: string,
  addon?: string,
  withheld: readonly string[] = [],
) {
  const noAddon = `${native}.${unshared}.node`;
  const files = { native, addon, wasm, noAddon };
  const replaceable = [
    ...(node
      ? ([
          [native, (path) => nativeCalls(path, wordTools)],
          [native, (path) => offerBuilds(wordTools, { native: path })],
        ] satisfies Replaceable[])
      : []),
    ...((node || deno) && addon ? ([[addon, forwarded]] satisfies Replaceable[]) : []),
  ];
  for (const [at, [file, bind]] of (withheld.length ? [] : replaceable).entries()) {
    // Both fresh copies own port one. A waiter following the changed
    // path would wait forever on the idle copy, even during shutdown.
    // Loaders can retain a mapping by path after unlink. Never reuse
    // the path for the broken addon in the route comparison.
    const link = `${file}.${unshared}.${at}.replacement.node`;
    const first = link + ".first.node";
    const second = link + ".second.node";
    try {
      copyFileSync(file, first);
      copyFileSync(file, second);
      // Deno forbids symlinks with a directory-only write grant. Both
      // links let a replacement name a second, already live library.
      const linkFile = deno ? linkSync : symlinkSync;
      linkFile(first, link);
      const owner = await openService(bind(link));
      const other = await openService(bind(second));
      assert(owner.ok && other.ok);
      rmSync(link);
      linkFile(second, link);
      // Some loaders retain the original mapping for this path.
      await owner.value.longestWord("a bb").then(
        (word) => assert.equal(word, "bb"),
        (error) => {
          // A synchronous identity check can refuse before submission, and then speaks for itself.
          assert.equal(error.effect, deno ? "none" : "uncertain");
          assert.match((error.cause ?? error).message, /native library changed/);
        },
      );
      owner.value.close();
      assert.equal(await other.value.longestWord("ccc d"), "ccc");
      other.value.close();
    } finally {
      for (const path of [link, first, second]) remove(path);
    }
  }
  // A supplier can consume a one-shot resource. Only a later public call
  // may ask again after a failed read, even if the same offer occurs twice.
  let reads = 0;
  let reenter: () => number;
  let nestedRefused = false;
  const supplied = offerBuilds(wordTools, {
    wasm: () => {
      if (++reads === 1) {
        assert.throws(reenter, { effect: "none" });
        nestedRefused = true;
        throw Error("module not ready");
      }
      return readFileSync(wasm);
    },
  });
  const reader = statelessService(wordTools, supplied, supplied);
  reenter = () => reader.countWords("nested");
  assert.throws(() => reader.countWords("one"), { effect: "none" });
  assert.equal(reads, 1);
  assert(nestedRefused, "A nested call must not start another search.");
  assert.equal(reader.countWords("one two"), 2);
  assert.equal(reads, 2);
  // Loading an addon succeeds even when the job will fail. Exercise delivery with FFI
  // withheld by the host and with FFI omitted by the application.
  if (addon || withheld.includes("FFI")) {
    const builds: ServiceBuilds = {
      native: withheld.includes("FFI") ? native : undefined,
      addon: addon ? { file: addon, serve: "callTextSearch" } : undefined,
      wasm: () => readFileSync(wasm),
    };
    const opened = await openService(offerBuilds(shapes, builds));
    if (!opened.ok) throw opened.error;
    try {
      assert.deepEqual(
        opened.value.askJson(() => 42),
        { ok: true, value: 42 },
      );
    } finally {
      opened.value.close();
    }
    // An object with a function that answers at once needs the same build, even where no call takes
    // such a function by itself.
    const calls = shapes.calls.map((call: CallForm) =>
      call.later
        ? call
        : { ...call, takes: call.takes.map((it) => (it === "function" ? "json" : it)) },
    );
    const keeps = await openService(offerBuilds({ ...shapes, calls } as typeof shapes, builds));
    if (!keeps.ok) throw keeps.error;
    const fine = { ok: true } as const;
    const shelf = {
      load: () => ({ ...fine, value: null }),
      store: () => fine,
      opened() {},
      label: () => "novels",
    };
    const library = keeps.value.openLibrary(shelf);
    assert(library.ok);
    assert.deepEqual(library.value.label(), { ok: true, value: "novels" });
    keeps.value.close();
  }
  if (addon) copyFileSync(wasm, noAddon);
  try {
    // The main thread still has the addon after its file was replaced.
    // Only the fresh waiter sees the broken file. Never replay its work.
    if (addon && !withheld.length) {
      const held = createRequire(addon)(addon);
      const binding = addonCalls(noAddon, "callTextSearch", { ...wordTools, limit: 1 }, () => held);
      const opened = await openService(binding);
      if (!opened.ok) throw opened.error;
      const words = opened.value;
      try {
        await Promise.all([
          assert.rejects(words.longestWord("sent"), { effect: "uncertain" }),
          assert.rejects(words.longestWord("queued"), { effect: "none" }),
        ]);
        assert.throws(() => words.countWords("after exit"), { effect: "none" });
      } finally {
        words.close();
      }
    }
    await checkEveryCombination(files, withheld);
  } finally {
    if (addon) remove(noAddon);
  }
  if (!withheld.length) for (let seed = 1; seed <= 20; seed++) checkEveryChange(files, seed);
}
