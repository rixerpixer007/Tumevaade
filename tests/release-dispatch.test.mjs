import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const sha = "a".repeat(40);
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tumevaade-dispatch-"));
  roots.push(root);
  fs.mkdirSync(path.join(root, "release"));
  fs.writeFileSync(
    path.join(root, "release/version.properties"),
    "extensionVersion=0.1.9\nandroidVersionName=0.1.8\nandroidVersionCode=11\n",
  );
  fs.writeFileSync(
    path.join(root, "git"),
    `#!/bin/sh
case "$*" in
  'symbolic-ref --quiet --short HEAD') echo "\${BRANCH:-main}" ;;
  'remote get-url origin') echo 'https://github.com/rixerpixer007/Tumevaade.git' ;;
  'status --porcelain') ;;
  'rev-parse HEAD') echo '${sha}' ;;
  'ls-remote --exit-code origin refs/heads/main') printf '%s\\trefs/heads/main\\n' "\${REMOTE_SHA:-${sha}}" ;;
  *) exit 99 ;;
esac
`,
    { mode: 0o700 },
  );
  fs.writeFileSync(
    path.join(root, "gh"),
    `#!/bin/sh
cat > dispatched.json
printf '%s\\n' '{"workflow_run_id":15,"html_url":"https://github.com/rixerpixer007/Tumevaade/actions/runs/15"}'
`,
    { mode: 0o700 },
  );
  fs.writeFileSync(path.join(root, "output.txt"), "");
  function run(script, args, env) {
    return spawnSync(
      process.execPath,
      [fileURLToPath(new URL(`../scripts/${script}`, import.meta.url)), ...args],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${root}${path.delimiter}${process.env.PATH}`,
          GITHUB_STEP_SUMMARY: "",
          ...env,
        },
      },
    );
  }
  return { root, run };
}

test("the T3 dry run dispatches the checked-out main commit and returns its exact run link", () => {
  const { root, run } = fixture();
  const result = run("release-dispatch.mjs", ["--dry-run"], {});
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(fs.readFileSync(path.join(root, "dispatched.json")))).toEqual({
    ref: "main",
    inputs: { expected_sha: sha, dry_run: true },
  });
  expect(result.stdout).toContain("https://github.com/rixerpixer007/Tumevaade/actions/runs/15");
});

test("stale main and worktree branches stop before dispatch", () => {
  const { root, run } = fixture();
  for (const env of [{ REMOTE_SHA: "b".repeat(40) }, { BRANCH: "fix/homework" }]) {
    expect(run("release-dispatch.mjs", ["--dry-run"], env).status).not.toBe(0);
    expect(fs.existsSync(path.join(root, "dispatched.json"))).toBe(false);
  }
});

test("GitHub rejects a changed dispatch SHA and builds only the prepared platform", () => {
  const { root, run } = fixture();
  fs.writeFileSync(
    path.join(root, "release/prepared.json"),
    '{"target":"extension","version":"0.1.9"}',
  );
  const env = {
    GITHUB_REPOSITORY: "rixerpixer007/Tumevaade",
    GITHUB_REF: "refs/heads/main",
    GITHUB_SHA: sha,
    RELEASE_EXPECTED_SHA: sha,
    RELEASE_DRY_RUN: "true",
    GITHUB_OUTPUT: path.join(root, "output.txt"),
  };
  const mismatch = run("release-preflight.mjs", [], {
    ...env,
    RELEASE_EXPECTED_SHA: "b".repeat(40),
  });
  expect(mismatch.status).not.toBe(0);
  expect(mismatch.stderr).toContain("commit changed");
  expect(fs.readFileSync(env.GITHUB_OUTPUT, "utf8")).toBe("");
  const result = run("release-preflight.mjs", [], env);
  expect(result.status, result.stderr).toBe(0);
  expect(fs.readFileSync(env.GITHUB_OUTPUT, "utf8")).toMatch(/android=false\nextension=true/);
});
