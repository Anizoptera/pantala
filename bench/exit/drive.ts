// Runs exit.mjs for every runtime × ending in fresh processes and prints which cleanup markers appeared.
// Usage: bun drive.ts <exit dir>. Signal endings get their signal 200 ms after "MARK ready"; a process still alive
// 3 s later is SIGKILLed and reported as survived, because a swallowed SIGTERM is itself the finding.
const dir = Bun.argv[2]!, lib = `${dir}/target/release/libexitx.dylib`;
const endings = ["natural", "exit", "throw", "unhandled-rejection", "abort", "worker-terminate", "sigterm", "sigint", "sighup", "sigkill", "sigterm-js", "sigint-js", "sigterm-native", "sighup-js", "exit-calls-shutdown", "rust-segv", "rust-thread-exit", "sigpipe", "sigusr1", "throw-handled", "rust-panic-js-thread", "rust-panic-worker-thread", "js-throw-in-tsfn", "js-throw-in-jscallback", "sigusr1-js", "sigterm-async", "rejection-handled"];
const only = Bun.env.ONLY?.split(",");
const sig: Record<string, NodeJS.Signals> = { sigterm: "SIGTERM", sigint: "SIGINT", sighup: "SIGHUP", sigkill: "SIGKILL", "sigterm-js": "SIGTERM", "sigint-js": "SIGINT", "sigterm-native": "SIGTERM", "sighup-js": "SIGHUP", sigusr1: "SIGUSR1", "sigusr1-js": "SIGUSR1", "sigterm-async": "SIGTERM" };
for (const rt of ["bun", "node"]) for (const end of endings.filter(e => !only || only.includes(e))) for (let rep = 0; rep < 3; rep++) {
  const p = Bun.spawn([rt, `${dir}/exit.mjs`, lib, end], { stderr: "pipe", stdout: "ignore" });
  let err = "", survived = false; const rd = p.stderr.getReader(), dec = new TextDecoder();
  const reading = (async () => { for (;;) { const { value, done } = await rd.read(); if (done) return; err += dec.decode(value); } })();
  if (sig[end]) { while (!err.includes("MARK ready") && p.exitCode === null) await Bun.sleep(10); await Bun.sleep(200); p.kill(sig[end]); }
  const t = setTimeout(() => { survived = true; p.kill("SIGKILL"); }, 3000);
  await p.exited; clearTimeout(t); await reading;
  const marks = [...err.matchAll(/^MARK (\S+)$/gm)].map(m => m[1]).filter(m => m !== "ready");
  console.log(JSON.stringify({ rt, end, rep, code: p.exitCode, signal: p.signalCode, survived, marks, other: err.split("\n").filter(l => l.trim() && !l.startsWith("MARK ")).slice(0, 3).map(l => l.slice(0, 120)) }));
}
