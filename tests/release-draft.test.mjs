import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
const sha = "a".repeat(40);
const tag = "android-v0.1.9";
const apk = "tumevaade-v0.1.9.apk";
const bytes = Buffer.from("signed Android fixture");
const asset = {
  name: apk,
  size: bytes.length,
  state: "uploaded",
  digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
};
const draft = {
  id: 12,
  tag_name: tag,
  draft: true,
  prerelease: false,
  target_commitish: sha,
  assets: [asset],
};

function fixture(release = null, publicVersion = null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tumevaade-publish-android-"));
  roots.push(root);
  for (const directory of ["release/notes", "bin", ".output/release/android"]) {
    fs.mkdirSync(path.join(root, directory), { recursive: true });
  }
  fs.copyFileSync(
    new URL("../release/android-notes.md", import.meta.url),
    path.join(root, "release/android-notes.md"),
  );
  fs.writeFileSync(
    path.join(root, "release/version.properties"),
    "extensionVersion=0.1.8\nandroidVersionName=0.1.9\nandroidVersionCode=12\n",
  );
  fs.writeFileSync(
    path.join(root, "release/prepared.json"),
    '{"target":"android","version":"0.1.9"}',
  );
  fs.writeFileSync(
    path.join(root, "release/notes/android-v0.1.9.md"),
    "- Parandatud Tera eelvaade.\n",
  );
  fs.writeFileSync(path.join(root, `.output/release/android/${apk}`), bytes);
  fs.writeFileSync(
    path.join(root, "fixture.json"),
    JSON.stringify({ release, draft, sha, publicVersion }),
  );
  fs.writeFileSync(
    path.join(root, "bin/gh"),
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync('fixture.json'));
fs.appendFileSync('calls.jsonl', JSON.stringify(args) + '\\n');
const [command, subcommand] = args;
let result;
if (command === 'api' && args.some(arg => arg.endsWith('/releases?per_page=100'))) {
  result = [[state.release, state.publicVersion].filter(Boolean)];
} else if (command === 'api' && subcommand.includes('/git/matching-refs/')) {
  result = state.release?.published_at ? [{ ref: 'refs/tags/${tag}' }] : [];
} else if (command === 'api' && subcommand.endsWith('/commits/${tag}')) {
  result = { sha: state.sha };
} else if (command === 'api' && subcommand.includes('/contents/release/version.properties')) {
  result = { content: Buffer.from('extensionVersion=0.1.8\\nandroidVersionName=0.1.8\\nandroidVersionCode=12\\n').toString('base64') };
} else if (command === 'api' && subcommand.includes('/contents/')) {
  result = { content: Buffer.from('{"versionCode":11}').toString('base64') };
} else if (command === 'release' && subcommand === 'create') {
  state.release = state.draft;
  fs.copyFileSync(args[args.indexOf('--notes-file') + 1], 'captured-notes.md');
} else if (command === 'release' && subcommand === 'edit') {
  state.release.draft = false;
  state.release.published_at = '2026-12-11T00:00:00Z';
} else { throw Error('Unexpected GitHub call: ' + args.join(' ')); }
fs.writeFileSync('fixture.json', JSON.stringify(state));
if (result) console.log(JSON.stringify(result));
`,
    { mode: 0o700 },
  );
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../scripts/release-publish-android.mjs", import.meta.url))],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${path.join(root, "bin")}${path.delimiter}${process.env.PATH}`,
        GITHUB_REPOSITORY: "rixerpixer007/Tumevaade",
        GITHUB_SHA: sha,
        GITHUB_STEP_SUMMARY: "",
        GITHUB_OUTPUT: path.join(root, "output.txt"),
      },
    },
  );
  const callLog = path.join(root, "calls.jsonl");
  const calls = fs.existsSync(callLog)
    ? fs
        .readFileSync(callLog, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
    : [];
  return { root, result, calls };
}

test("publishes a draft with the reviewed Estonian notes and supplies its ID for updater activation", () => {
  const { root, result, calls } = fixture();
  expect(result.status, result.stderr).toBe(0);
  const create = calls.find((args) => args[1] === "create");
  expect(create.slice(0, 4)).toEqual(["release", "create", tag, `.output/release/android/${apk}`]);
  expect(create).toContain("--draft");
  expect(create[create.indexOf("--title") + 1]).toBe("Android v0.1.9");
  expect(calls.find((args) => args[1] === "edit")).toContain("--draft=false");
  const notes = fs.readFileSync(path.join(root, "captured-notes.md"), "utf8");
  expect(notes).toContain("**Muudatused**\n\n- Parandatud Tera eelvaade.");
  expect(notes).toContain(`/releases/download/${tag}/${apk}`);
  expect(notes).toContain(`/${sha}/assets/readme/download.svg`);
  expect(notes).not.toContain("{{");
  expect(fs.readFileSync(path.join(root, "output.txt"), "utf8")).toContain("release_id=12");
});

test("resumes the matching draft, confirms an existing public release, and refuses a conflicting APK", () => {
  const draftRetry = fixture(draft);
  expect(draftRetry.result.status, draftRetry.result.stderr).toBe(0);
  expect(draftRetry.calls.some((args) => args[1] === "create")).toBe(false);
  const publicRetry = fixture({ ...draft, draft: false, published_at: "2026-12-11T00:00:00Z" });
  expect(publicRetry.result.status, publicRetry.result.stderr).toBe(0);
  expect(publicRetry.calls.every((args) => args[0] === "api")).toBe(true);
  const conflict = fixture({ ...draft, assets: [{ ...asset, digest: "sha256:wrong" }] });
  expect(conflict.result.status).not.toBe(0);
  expect(conflict.result.stderr).toContain("APK conflicts");
  expect(conflict.calls.every((args) => args[0] === "api")).toBe(true);
});

test("checks the newest public Android version code even if its updater activation failed", () => {
  const { result, calls } = fixture(null, {
    tag_name: "android-v0.1.8",
    draft: false,
    published_at: "2026-12-11T00:00:00Z",
  });
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("version code must exceed the public 0.1.8 APK");
  expect(calls.every((args) => args[0] === "api")).toBe(true);
});
