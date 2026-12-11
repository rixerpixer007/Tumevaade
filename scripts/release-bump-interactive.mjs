import { spawnSync } from "node:child_process";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { compareVersions, readVersions, selectedPlatforms } from "./release-lib.mjs";

const current = readVersions(new URL("../release/version.properties", import.meta.url));
console.log(
  `Chrome ${current.extensionVersion} · Android ${current.androidVersionName} (${current.androidVersionCode})`,
);

const terminal = createInterface({ input: stdin, output: stdout });
let target;
let version;
try {
  target = (await terminal.question("Platforms (all, extension, android) [all]: ")).trim() || "all";
  const { android, extension } = selectedPlatforms(target);
  const currentVersions = [
    ...(android ? [current.androidVersionName] : []),
    ...(extension ? [current.extensionVersion] : []),
  ];
  const parts = currentVersions.sort(compareVersions).at(-1).split(".").map(Number);
  const changedPart = parts.findLastIndex((part) => part < 65535);
  if (changedPart === -1) throw new Error("The selected platform version has reached its limit.");
  parts[changedPart] += 1;
  const suggested = parts.map((part, index) => (index > changedPart ? 0 : part)).join(".");
  version = (await terminal.question(`New version [${suggested}]: `)).trim() || suggested;
} finally {
  terminal.close();
}

const bump = fileURLToPath(new URL("release-version.mjs", import.meta.url));
const result = spawnSync(process.execPath, [bump, "bump", version, target], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
