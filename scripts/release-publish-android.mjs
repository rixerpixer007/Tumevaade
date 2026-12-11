import fs from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { compareVersions, parseVersions, readPreparedRelease } from "./release-lib.mjs";

const repo = "rixerpixer007/Tumevaade";
const sha = process.env.GITHUB_SHA;
if (process.env.GITHUB_REPOSITORY !== repo || !/^[a-f0-9]{40}$/.test(sha ?? "")) {
  throw new Error("Unexpected Android release repository or commit.");
}
const { android, versions, notes } = readPreparedRelease();
if (!android) throw new Error("The prepared release does not select Android.");
const version = versions.androidVersionName;
const tag = `android-v${version}`;
const apk = `tumevaade-v${version}.apk`;
const apkPath = `.output/release/android/${apk}`;
const bytes = fs.readFileSync(apkPath);
if (!bytes.length) throw new Error("Verified APK is empty.");
const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const releaseUrl = `https://github.com/${repo}/releases/tag/${tag}`;
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" });
const api = (path, ...args) => JSON.parse(gh("api", `repos/${repo}/${path}`, ...args));
const releases = () => api("releases?per_page=100", "--paginate", "--slurp").flat();
const findRelease = (items) => {
  const matching = items.filter((release) => release.tag_name === tag);
  if (matching.length > 1) throw new Error(`More than one GitHub release matches ${tag}.`);
  return matching[0];
};

function verifyTarget(release) {
  if (release?.prerelease) throw new Error(`${tag} already exists as a prerelease.`);
  const refs = api(`git/matching-refs/tags/${tag}`);
  const tagged = refs.some(({ ref }) => ref === `refs/tags/${tag}`);
  const target = tagged ? api(`commits/${tag}`).sha : release?.target_commitish;
  if ((tagged || release) && target !== sha) {
    throw new Error(`${tag} targets a different commit. Reconcile it before publishing.`);
  }
  if (release && !release.draft && !tagged) throw new Error(`${tag} has no public Git tag.`);
}

function verifyAsset(release) {
  if (
    release.assets.length !== 1 ||
    release.assets[0].name !== apk ||
    release.assets[0].state !== "uploaded" ||
    release.assets[0].digest !== digest ||
    release.assets[0].size !== bytes.length
  ) {
    throw new Error(`The existing ${tag} APK conflicts with the verified build.`);
  }
}

const items = releases();
let release = findRelease(items);
verifyTarget(release);
if (!release || release.draft) {
  const published = api("contents/release/android.json?ref=main");
  const active = JSON.parse(Buffer.from(published.content, "base64").toString("utf8"));
  const latest = items
    .filter(
      ({ tag_name: name, published_at: date, draft, prerelease }) =>
        !draft && !prerelease && date && /^android-v\d+\.\d+\.\d+$/.test(name),
    )
    .map(({ tag_name: name }) => name.slice("android-v".length))
    .sort(compareVersions)
    .at(-1);
  if (
    !Number.isSafeInteger(active.versionCode) ||
    versions.androidVersionCode <= active.versionCode ||
    (latest && compareVersions(latest, version) >= 0)
  ) {
    throw new Error("Android already has this version or a newer release.");
  }
  if (latest && latest !== active.versionName) {
    const source = api(`contents/release/version.properties?ref=refs/tags/android-v${latest}`);
    const publicVersions = parseVersions(Buffer.from(source.content, "base64").toString("utf8"));
    if (
      publicVersions.androidVersionName !== latest ||
      versions.androidVersionCode <= publicVersions.androidVersionCode
    ) {
      throw new Error(
        `The Android version code must exceed the public ${latest} APK even when updater activation is pending.`,
      );
    }
  }
  const notesPath = ".output/release/android/notes.md";
  const values = {
    changes: notes,
    downloadUrl: `https://github.com/${repo}/releases/download/${tag}/${apk}`,
    downloadButtonUrl: `https://raw.githubusercontent.com/${repo}/${sha}/assets/readme/download.svg`,
  };
  const template = fs.readFileSync("release/android-notes.md", "utf8");
  fs.writeFileSync(
    notesPath,
    template.replace(/\{\{(changes|downloadUrl|downloadButtonUrl)\}\}/g, (_, key) => values[key]),
  );
  if (!release) {
    gh(
      "release",
      "create",
      tag,
      apkPath,
      "--repo",
      repo,
      "--target",
      sha,
      "--draft",
      "--title",
      `Android v${version}`,
      "--notes-file",
      notesPath,
    );
  } else if (release.assets.length === 0) {
    gh("release", "upload", tag, apkPath, "--repo", repo);
  }
  release = findRelease(releases());
  if (!release?.draft) throw new Error(`Expected a GitHub draft for ${tag}.`);
  verifyTarget(release);
  verifyAsset(release);
  gh("release", "edit", tag, "--repo", repo, "--draft=false", "--notes-file", notesPath);
  release = findRelease(releases());
}
if (
  !release ||
  release.draft ||
  !release.published_at ||
  !Number.isSafeInteger(release.id) ||
  release.id < 1
) {
  throw new Error(`GitHub did not confirm publication of ${tag}.`);
}
verifyTarget(release);
verifyAsset(release);
fs.appendFileSync(process.env.GITHUB_OUTPUT, `release_id=${release.id}\n`);
console.log(`Android ${version} published: ${releaseUrl}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `## Android APK\n\n[Android ${version}](${releaseUrl}) is public.\n`,
  );
}
