import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { createPublishedAndroidMetadata } from "../scripts/release-published-lib.mjs";

const versions = { extensionVersion: "0.1.7", androidVersionName: "0.1.7", androidVersionCode: 11 };
const apkBytes = Buffer.from("published APK bytes");
const sha256 = createHash("sha256").update(apkBytes).digest("hex");
const candidate = {
  schemaVersion: 1,
  published: true,
  versionCode: 11,
  versionName: "0.1.7",
  releaseUrl: "https://github.com/rixerpixer007/Tumevaade/releases/tag/android-v0.1.7",
  sha256,
};
const args = {
  tag: "android-v0.1.7",
  versions,
  apkBytes,
  assetDigest: `sha256:${sha256}`,
  current: { versionCode: 10 },
};

test("activation generates metadata from the APK and never downgrades active releases", () => {
  expect(createPublishedAndroidMetadata(args)).toEqual(candidate);
  expect(createPublishedAndroidMetadata({ ...args, current: candidate })).toBeNull();
  expect(createPublishedAndroidMetadata({ ...args, current: { versionCode: 12 } })).toBeNull();
});

test("activation rejects mismatched downloads, invalid tag/source, and conflicting active releases", () => {
  const cases = [
    { apkBytes: Buffer.from("modified APK") },
    { assetDigest: "wrong" },
    { assetDigest: null },
    { tag: "android-v0.1.8" },
    { versions: { ...versions, androidVersionCode: 0 } },
    { versions: { ...versions, androidVersionName: "0.1.8" } },
    { current: { ...candidate, sha256: "b".repeat(64) } },
  ];
  for (const change of cases)
    expect(() => createPublishedAndroidMetadata({ ...args, ...change })).toThrow();
});
