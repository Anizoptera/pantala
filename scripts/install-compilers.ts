import { $ } from "bun";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// For a machine that has neither. Puts the Blood and, on Linux, the Zig of .tool-versions into a folder
// and prints what belongs on PATH. No action installs either by the version in that file.
const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Use bun scripts/install-compilers.ts <new folder>.");
function pinned(tool: string, versions: string) {
  const version = new RegExp(`^${tool} (.+)$`, "m").exec(versions)?.[1];
  if (!version) throw new Error(`.tool-versions names no ${tool}.`);
  return version;
}

async function unpack(url: string, ...options: string[]) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}.`);
  const archive = join(folder!, "archive");
  await Bun.write(archive, answer);
  // The tar of Windows and macOS reads a zip too. Git brings another one to Windows that does not.
  const tar = process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "tar";
  await $`${tar} -xf ${archive} -C ${folder} ${options}`.quiet();
}

const versions = await Bun.file(".tool-versions").text();
const arm = process.arch === "arm64";
await mkdir(folder, { recursive: true });
const blood = pinned("blood", versions);
const build = {
  darwin: "macos-arm64.tar.gz",
  linux: `linux-${arm ? "arm64" : "x86_64"}.tar.gz`,
  win32: "windows-x86_64.zip",
}[process.platform as string];
await unpack(
  `https://github.com/anomalyco/blood/releases/download/v${blood}/blood-${blood}-${build}`,
);
console.log(process.platform === "win32" ? join(folder, "bin") : folder);
if (process.platform === "linux") {
  const zig = pinned("zig", versions);
  const name = `zig-${arm ? "aarch64" : "x86_64"}-linux-${zig}`;
  await unpack(`https://ziglang.org/download/${zig}/${name}.tar.xz`);
  console.log(join(folder, name));
}
