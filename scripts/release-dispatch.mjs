import { execFileSync } from "node:child_process";
import { readPreparedRelease } from "./release-lib.mjs";

const args = process.argv.slice(2);
const dryRun = args[0] === "--dry-run";
if (args.length > Number(dryRun)) throw new Error("Usage: release-dispatch.mjs [--dry-run]");

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const repo = "rixerpixer007/Tumevaade";
if (git("symbolic-ref", "--quiet", "--short", "HEAD") !== "main") {
  throw new Error("Run Publish from the main checkout.");
}
if (
  !/^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)rixerpixer007\/Tumevaade(?:\.git)?$/i.test(
    git("remote", "get-url", "origin"),
  )
) {
  throw new Error("The origin remote must be github.com/rixerpixer007/Tumevaade.");
}
if (git("status", "--porcelain"))
  throw new Error("Commit or set aside local changes before publishing.");
const sha = git("rev-parse", "HEAD");
const remote = git("ls-remote", "--exit-code", "origin", "refs/heads/main").split(/\s/)[0];
if (sha !== remote) throw new Error("Update local main to match GitHub before publishing.");

const { versions, android, extension } = readPreparedRelease({ dryRun });
console.log(`${dryRun ? "Dry run" : "Publish"} ${sha}`);
if (android) console.log(`Android ${versions.androidVersionName} (${versions.androidVersionCode})`);
if (extension) console.log(`Chrome ${versions.extensionVersion}`);
const result = JSON.parse(
  execFileSync(
    "gh",
    [
      "api",
      "--hostname",
      "github.com",
      "--method",
      "POST",
      `repos/${repo}/actions/workflows/release.yml/dispatches`,
      "-H",
      "X-GitHub-Api-Version: 2026-03-10",
      "--input",
      "-",
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({ ref: "main", inputs: { expected_sha: sha, dry_run: dryRun } }),
    },
  ),
);
if (
  !Number.isSafeInteger(result.workflow_run_id) ||
  result.workflow_run_id < 1 ||
  result.html_url !== `https://github.com/${repo}/actions/runs/${result.workflow_run_id}`
) {
  throw new Error(
    `GitHub did not return the run link. Check https://github.com/${repo}/actions before retrying.`,
  );
}
console.log(result.html_url);
