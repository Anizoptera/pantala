// Run beside the generated table and packed package. Pass native, Wasm and addon
// paths, then auto, FFI, Wasm or Node-API. Use a fresh process for each route.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  type Binding,
  nativeCalls,
  wasmCalls,
  addonCalls,
  offerBuilds,
  openService,
} from "@anizoptera/pantala/binding";
import { cLibrary } from "@anizoptera/pantala/c";
import { textSearch, type TextSearch } from "./textSearch.ts";

process.exitCode = 1;
const [, , native, wasm, addon, route] = process.argv;
assert(
  native &&
    wasm &&
    addon &&
    (route === "auto" || route === "FFI" || route === "Wasm" || route === "Node-API"),
);
const now = () => performance.now();
// Keep the full comparison even if an early job misses the frame. Reserve
// exit 1 for a missing answer or incomplete run so the two cannot be confused.
const blocks: string[] = [];
// A late timer can include descheduling. Compare it with the CPU charged
// to this thread in that very interval, including the cost of the probe.
function cpuMs() {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}
// macOS counts how long the threads of a process were ready, running or not. Whatever their CPU time
// leaves was spent waiting for a core, which no code in this process can shorten. Other threads
// count too, so this is the most the caller can have waited.
async function coreWaits() {
  if (process.platform !== "darwin") return () => undefined;
  const system = await openService(
    cLibrary("/usr/lib/libSystem.B.dylib", {
      proc_pid_rusage: { args: ["i32", "i32", "bytes"], returns: "i32" },
      mach_timebase_info: { args: ["bytes"], returns: "i32" },
    } as const),
  );
  if (!system.ok) throw system.error;
  const { proc_pid_rusage, mach_timebase_info } = system.value;
  const scale = new Uint32Array(2);
  mach_timebase_info(new Uint8Array(scale.buffer));
  const toMs = scale[0]! / scale[1]! / 1e6;
  // rusage_info_v4: 16 bytes of identity, user and system time, then ready time at byte 288.
  const usage = new BigUint64Array(37);
  const bytes = new Uint8Array(usage.buffer);
  return () => {
    assert.equal(proc_pid_rusage(process.pid, 4, bytes), 0);
    return Number(usage[36]! - usage[2]! - usage[3]!) * toMs;
  };
}
// Bound after the first open, which it would otherwise warm up.
let waitedMs: () => number | undefined = () => undefined;
const host = "Deno" in globalThis ? "deno" : "Bun" in globalThis ? "bun" : "node";
// A caller choosing Wasm knows it needs the file. Keep its I/O inside
// opening, but leave the automatic route's unused fallback untouched.
const open = async (reuse?: Binding<TextSearch>) => {
  const build =
    reuse ??
    (route === "auto"
      ? offerBuilds(textSearch, {
          native,
          addon: { file: addon, serve: "callTextSearch" },
          wasm: () => readFileSync(wasm),
        })
      : route === "FFI"
        ? nativeCalls(native, textSearch)
        : route === "Wasm"
          ? wasmCalls(await readFile(wasm), textSearch)
          : addonCalls(addon, "callTextSearch", textSearch));
  const result = await openService(build);
  if (!result.ok) throw result.error;
  // With full grants, Document.keepLines requires synchronous callbacks.
  // The addon is a control for the subset below, never a full replacement.
  assert.equal(result.route, route === "auto" ? "FFI" : route);
  return { build, service: result.value };
};

// Include both edges. A timer alone misses a stall that ends with the promise.
async function measure<T>(job: string, start: (first: () => void) => Promise<T>) {
  let gap = 0,
    gapStart = 0,
    last: number,
    cpuAtGap = 0,
    waited = waitedMs(),
    waitAtGap: number | undefined,
    maxCpu = 0,
    cpu = cpuMs(),
    first: number | undefined;
  const tick = () => {
    const end = now();
    const used = cpuMs();
    const waiting = waitedMs();
    maxCpu = Math.max(maxCpu, used - cpu);
    if (end - last > gap) {
      gapStart = last;
      gap = end - last;
      cpuAtGap = used - cpu;
      if (waiting !== undefined) waitAtGap = waiting - waited!;
    }
    waited = waiting;
    cpu = used;
    last = end;
  };
  const timer = setInterval(tick, 1);
  const began = now();
  last = began;
  try {
    // The first timer interval can include both capture and delivery.
    // Charge synchronous work before the caller gets its promise separately.
    const entering = cpuMs();
    const pending = start(() => {
      first ??= now();
    });
    const submit = now() - began;
    const submitCpu = cpuMs() - entering;
    const answer = await pending;
    tick();
    const level = gap > 32 ? "error" : gap > 8 ? "warning" : gap >= 4 ? "over" : "ok";
    if (level === "error") blocks.push(job);
    console.log(
      JSON.stringify({
        host,
        route,
        job,
        submit,
        submitCpu,
        first: (first ?? last) - began,
        total: last - began,
        // Correlate this exact interval with the host scheduling trace.
        gapStartEpochMs: performance.timeOrigin + gapStart,
        gap,
        cpuAtGap,
        waitAtGap,
        maxCpu,
        level,
      }),
    );
    return answer;
  } finally {
    clearInterval(timer);
  }
}

function sample<T>(name: string, call: () => T, expected: T) {
  assert.deepEqual(call(), expected);
  // Fastest-only results hide GC and scheduling.
  let count = 1;
  const batch = () => {
    const start = now();
    for (let i = 0; i < count; i++) call();
    return now() - start;
  };
  while (batch() < 0.2) count *= 2;
  const ns = Array.from({ length: 21 }, () => (batch() * 1e6) / count).toSorted((a, b) => a - b);
  console.log(host, route, name, "ns median/max", ns[10], ns.at(-1));
}
function direct(s: TextSearch) {
  sample("number", () => s.powerOfTwo(5), 32);
  for (const n of [10, 1000, 100000]) {
    const text = "a".repeat(n - 1) + "b";
    sample("text " + n, () => s.reverse(text), "b" + text.slice(0, -1));
  }
  for (const n of [100, 10000, 1000000]) {
    const bytes = new Uint8Array(n).fill(7);
    sample("mask " + n, () => s.mask(1, bytes), new Uint8Array(n).fill(6));
    sample("checksum " + n, () => s.checksum(bytes), 7 * n);
  }
  for (const n of [100, 100000]) {
    const values = new Float64Array(n).fill(1.5);
    sample("scale " + n, () => s.scale(values, 2), new Float64Array(n).fill(3));
  }
  for (const n of [10, 1000])
    sample("rows " + n, () => s.listRows(n, null), JSON.parse(s.listRowsJson(n, null)));
}

// A file check can yield before synchronous loading and setup. Total
// opening time alone cannot tell whether the host could serve another job.
const { build, service } = await measure("open", () => open());
waitedMs = await coreWaits();
try {
  assert.deepEqual(
    await measure("first call", () => service.runningTotal([1, 2])),
    Float32Array.of(1, 3),
  );
  direct(service);
  const { service: sibling } = await measure("second open", () => open());
  try {
    const n = 10000;
    const expected = JSON.parse(service.listRowsJson(n, null));
    function check(rows: Awaited<ReturnType<TextSearch["listRowsLater"]>>) {
      assert.equal(rows.length, n);
      for (let i = 0; i < n; i++) assert.deepEqual(rows[i], expected[i]);
    }
    check(await measure("rows", () => service.listRowsLater(n)));
    for (const rows of await measure("two ports", (first) =>
      Promise.all(
        [service, sibling].map(async (s) => {
          const result = await s.listRowsLater(n);
          first();
          return result;
        }),
      ),
    ))
      check(rows);
    check(
      await measure("stream", async (first) => {
        const rows = [];
        for await (const row of await service.streamRows(n)) {
          if (!rows.length) first();
          rows.push(row);
        }
        return rows;
      }),
    );
    // Count and sum alone survive a permutation of the questions.
    const questions = Uint32Array.from({ length: 20000 }, (_, i) => i + 1);
    let answers = 0;
    assert.deepEqual(
      await measure("callbacks", (first) =>
        service.sumAnswers(questions, (number) => {
          if (!answers) first();
          assert.equal(number, ++answers);
          return number;
        }),
      ),
      { ok: true, value: (questions.length * (questions.length + 1)) / 2 },
    );
    assert.equal(answers, questions.length);
    // Aborting only requests cleanup. Time through the producer's answer
    // and release, then exercise the same service with the numeric calls.
    await measure("cancel", async (first) => {
      const stop = new AbortController();
      const result = await service.readUntilStopped(
        "a\nb",
        () => {
          first();
          stop.abort();
        },
        stop.signal,
      );
      assert(stop.signal.aborted && result.ok);
      assert.equal(service.lineCount(result.value), 2);
      result.value.close();
    });
    assert.equal(service.openDocuments(), 0);
    // Distinct neighbours expose skipped or repeated reads. Keep every
    // partial sum exact in f32, including the final mutation check.
    const floats = new Float32Array(1000000);
    for (let i = 0; i < floats.length; i++) floats[i] = 1 + (i % 7);
    const list = Array.from(floats);
    for (const input of [list, floats]) {
      const totals = await measure(input === list ? "plain" : "typed", () => {
        const answer = service.runningTotal(input);
        // Moving capture past submission can buy a better time with the wrong answer.
        input[0] = input[input.length - 1] = 0;
        return answer;
      });
      assert.equal(totals.length, input.length);
      let sum = 0;
      for (let i = 0; i < totals.length; i++) {
        sum += 1 + (i % 7);
        assert.equal(totals[i], sum);
      }
    }
  } finally {
    await measure("second close request", () => Promise.resolve(sibling.close()));
  }
  // Reusing a binding can skip loader work. It must still give the caller a separate owner.
  const { service: reopened } = await measure("same binding", () => open(build));
  try {
    assert.equal(reopened.reverse("ab"), "ba");
  } finally {
    reopened.close();
  }
  assert.equal(service.reverse("cd"), "dc");
} finally {
  // A close request can precede worker exit. Let the host prove natural shutdown.
  await measure("close request", () => Promise.resolve(service.close()));
}
if (blocks.length)
  console.error(
    host,
    route,
    "timer gaps above 32 ms in",
    blocks.join(", "),
    "— inspect cpuAtGap and maxCpu before attributing the delay.",
  );
process.exitCode = blocks.length ? 2 : 0;
