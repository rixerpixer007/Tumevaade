import fs from "node:fs";
import { readPreparedRelease } from "./release-lib.mjs";

const { GITHUB_REPOSITORY, GITHUB_REF, GITHUB_SHA, RELEASE_EXPECTED_SHA, RELEASE_DRY_RUN } =
  process.env;
if (GITHUB_REPOSITORY !== "rixerpixer007/Tumevaade" || GITHUB_REF !== "refs/heads/main") {
  throw new Error("Release dispatch must target main in rixerpixer007/Tumevaade.");
}
if (!/^[a-f0-9]{40}$/.test(RELEASE_EXPECTED_SHA ?? "") || RELEASE_EXPECTED_SHA !== GITHUB_SHA) {
  throw new Error("The release commit changed or is missing. Update main and dispatch again.");
}
if (!["true", "false"].includes(RELEASE_DRY_RUN)) throw new Error("Invalid release mode.");
const dryRun = RELEASE_DRY_RUN === "true";
const { versions, android, extension } = readPreparedRelease({ dryRun });
fs.appendFileSync(
  process.env.GITHUB_OUTPUT,
  `android=${android}\nextension=${extension}\nextension_version=${versions.extensionVersion}\n`,
);
const summary = [
  `## ${dryRun ? "Release dry run" : "Release"}`,
  `Commit \`${GITHUB_SHA}\``,
  ...(android ? [`- Android ${versions.androidVersionName} (${versions.androidVersionCode})`] : []),
  ...(extension ? [`- Chrome ${versions.extensionVersion}`] : []),
].join("\n\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
