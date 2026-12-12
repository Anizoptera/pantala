// Runs every route × mode × runtime of async.ts, each in a fresh process, 3 repeats for lat/thr/batch, 1 for stress.
const dir = Bun.argv[2]!;
const run = async (rt: string, env: Record<string, string>) => {
  const cmd = rt === "node" ? ["node", "--expose-gc", `${dir}/async.ts`, dir] : ["bun", `${dir}/async.ts`, dir];
  const p = Bun.spawn(["timeout", "120", ...cmd], { env: { ...process.env, ...env, ...(env.ROUTE?.startsWith("spinning") ? { ASYNCX_SPIN: "1" } : {}) }, stdout: "pipe", stderr: "pipe" });
  const [o, e, c] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return c === 0 ? o.trim().split("\n").at(-1)! : JSON.stringify({ ...env, rt, exit: c, err: e.slice(-300) });
};
for (const rt of ["bun", "node"]) {
  const routes: string[] = JSON.parse(await run(rt, { ROUTE: "list" }));
  for (const mode of ["lat", "thr", "batch", "stress"]) for (const route of routes)
    for (let k = 0; k < (mode === "stress" ? 1 : 3); k++) console.log(await run(rt, { ROUTE: route, MODE: mode }));
}
