// Opening a library that needs Bun's compiler must leave the caller's thread free. On macOS the first
// compilation of a process waits for `xcrun`. The one this client puts in its place ends only after
// the caller's thread had a turn, so a thread that waits for it itself can never let it end.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openService } from "@anizoptera/pantala/binding";
import { cLibrary } from "@anizoptera/pantala/c";

const [file, folder, started] = process.argv.slice(2);
assert(file && folder);
const asked = join(folder, "asked");
const turned = join(folder, "turned");
const froze = join(folder, "froze");
if (!started) {
  const stand = join(folder, "xcrun");
  // The limit only ends a frozen run.
  writeFileSync(
    stand,
    `#!/bin/sh
touch '${asked}'
i=0
while [ ! -e '${turned}' ]; do
  i=$((i + 1)); [ $i -gt 200 ] && { touch '${froze}'; exit 1; }
  /bin/sleep 0.05
done
exec /usr/bin/xcrun "$@"
`,
  );
  chmodSync(stand, 0o755);
  const env = { ...process.env, PATH: folder + ":" + process.env.PATH };
  execFileSync(process.execPath, [process.argv[1]!, file, folder, "started"], {
    env,
    stdio: "inherit",
  });
} else {
  const timer = setInterval(() => {
    if (existsSync(asked)) writeFileSync(turned, "");
  }, 1);
  const opened = await openService(
    cLibrary(file, { echo_u32: { args: ["u32"], returns: "u32", errno: true } }),
  );
  clearInterval(timer);
  assert(opened.ok);
  assert.deepEqual(opened.value.echo_u32(7), { value: 7, errno: 0 });
  assert(existsSync(asked), "Bun no longer asks xcrun. Remove readyCompiler and this client");
  assert(!existsSync(froze), "the caller's thread waited for the compiler");
}
