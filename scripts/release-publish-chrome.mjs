import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chromeUploadPhase,
  createChromeStore,
  getChromeAccessToken,
  submitChromePackage,
} from "./release-chrome-lib.mjs";
import { readPreparedRelease } from "./release-lib.mjs";

const summary = (message) => {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${message}\n\n`);
};
const readOnly = process.argv[2] === "--status";
try {
  if (
    process.env.GITHUB_REPOSITORY !== "rixerpixer007/Tumevaade" ||
    process.env.GITHUB_REF !== "refs/heads/main"
  ) {
    throw new Error("Chrome publishing must run on Tumevaade’s main branch.");
  }
  summary("## Chrome Web Store");
  const publisherId = process.env.CWS_PUBLISHER_ID;
  if (readOnly && (!publisherId || !process.env.CWS_SERVICE_ACCOUNT_KEY)) {
    throw new Error(
      "Configure the publisher ID and Chrome release environment secret to verify Store access.",
    );
  } else {
    const { extension, versions } = readPreparedRelease({ dryRun: readOnly });
    if (!extension) throw new Error("The prepared release does not select Chrome.");
    const version = versions.extensionVersion;
    const zip = `.output/tumevaade-${version}-chrome.zip`;
    const manifest = JSON.parse(
      execFileSync("unzip", ["-p", zip, "manifest.json"], { encoding: "utf8" }),
    );
    if (manifest.version !== version)
      throw new Error("The Chrome ZIP has the wrong manifest version.");
    const connect = async () =>
      createChromeStore({
        publisherId,
        token: await getChromeAccessToken(process.env.CWS_SERVICE_ACCOUNT_KEY, { readOnly }),
      });
    if (readOnly) {
      const store = await connect();
      await store.status();
      summary(`Verified read-only Store access and the Chrome ${version} package.`);
    } else {
      const directory = path.join(process.env.RUNNER_TEMP, "tumevaade-chrome");
      const readPrevious = (file) => {
        const source = path.join(directory, "previous", file);
        return fs.existsSync(source) ? JSON.parse(fs.readFileSync(source, "utf8")) : undefined;
      };
      const receiptPath = path.join(directory, "receipt.json");
      const archive = fs.readFileSync(zip);
      const sha256 = createHash("sha256").update(archive).digest("hex");
      const attemptId = process.env.CHROME_ATTEMPT_ID;
      if (!/^\d+$/.test(attemptId ?? ""))
        throw new Error("The Chrome upload attempt could not be recorded.");
      const lastAttempt = readPrevious("attempt.json");
      const lastReceipt = readPrevious("receipt.json");
      const inherited =
        lastReceipt && lastReceipt.attemptId === process.env.PREVIOUS_CHROME_ATTEMPT_ID
          ? lastReceipt
          : lastAttempt && { version: lastAttempt.version, phase: "uploading" };
      const receipt = chromeUploadPhase(inherited, version, sha256);
      const writeReceipt = (record) =>
        fs.writeFileSync(receiptPath, JSON.stringify({ ...record, attemptId }) + "\n");
      const save = (phase) =>
        writeReceipt(
          phase === "failed" && inherited?.version !== version && inherited
            ? inherited
            : { version, sha256, phase },
        );
      writeReceipt(inherited ?? { version, sha256, phase: "idle" });
      const store = await connect();
      const result = await submitChromePackage({
        store,
        archive,
        version,
        receipt,
        save,
        report: summary,
      });
      const messages = {
        PUBLISHED: "is already public.",
        PENDING_REVIEW: "is submitted and waiting for review.",
        STAGED: "is already approved and staged. Finish publication in the Dashboard.",
        PUBLISHED_TO_TESTERS:
          "is published to testers. Check the listing’s visibility in the Dashboard.",
        SUPERSEDED: "was superseded by a newer Chrome revision.",
      };
      summary(`Chrome ${version} ${messages[result]}`);
    }
  }
} catch (error) {
  summary(`Chrome release failed. ${error.message}`);
  summary("Retry the Chrome job from this run after resolving the reported issue.");
  process.exitCode = 1;
}
