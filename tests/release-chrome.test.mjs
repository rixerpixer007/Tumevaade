import { expect, test } from "vitest";
import {
  chromeUploadPhase,
  createChromeStore,
  submitChromePackage,
} from "../scripts/release-chrome-lib.mjs";

const itemId = "kiehioimhdfibljnljfghimnmjckdoio";
const name = `publishers/12345/items/${itemId}`;
const archive = Buffer.from("validated ZIP bytes");
const revision = (version, state) => ({ state, distributionChannels: [{ crxVersion: version }] });
const status = (pending, uploadState) => ({
  name,
  itemId,
  publishedItemRevisionStatus: revision("0.1.8", "PUBLISHED"),
  submittedItemRevisionStatus: pending,
  lastAsyncUploadState: uploadState,
});

function fixture(replies, receipt) {
  const calls = [];
  const saved = [];
  const store = createChromeStore({
    publisherId: "12345",
    token: "fixture-token",
    async fetch(url, options) {
      calls.push({ url, ...options });
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      if (reply === undefined) throw Error(`Unexpected Chrome call ${url}`);
      if (reply === null) return new Response(null, { status: 204 });
      if (typeof reply === "number") return new Response(null, { status: reply });
      return Response.json(reply);
    },
  });
  return {
    calls,
    saved,
    submit: () =>
      submitChromePackage({
        store,
        archive,
        version: "0.1.10",
        receipt,
        save: (phase) => saved.push(phase),
        wait: async () => {},
        report: () => {},
      }),
  };
}
const operation = ({ url }) => url.split(":").at(-1);
const published = { name, itemId, state: "PENDING_REVIEW" };

test("replaces an older pending Chrome revision, waits for upload processing, and submits for review", async () => {
  const f = fixture([
    status(revision("0.1.9", "PENDING_REVIEW")),
    null,
    status(),
    { name, itemId, uploadState: "IN_PROGRESS" },
    status(undefined, "IN_PROGRESS"),
    status(undefined, "SUCCEEDED"),
    status(),
    published,
    status(revision("0.1.10", "PENDING_REVIEW")),
  ]);
  expect(await f.submit()).toBe("PENDING_REVIEW");
  expect(f.calls.map(operation)).toEqual([
    "fetchStatus",
    "cancelSubmission",
    "fetchStatus",
    "upload",
    "fetchStatus",
    "fetchStatus",
    "fetchStatus",
    "publish",
    "fetchStatus",
  ]);
  expect(f.calls[3].url).toBe(`https://chromewebstore.googleapis.com/upload/v2/${name}:upload`);
  expect(f.calls[3].body).toBe(archive);
  expect(JSON.parse(f.calls[7].body)).toEqual({ publishType: "DEFAULT_PUBLISH" });
  expect(f.saved).toEqual(["uploading", "processing", "uploaded", "submitting", "submitted"]);
});

test("a repeated or older run never cancels a matching or newer pending submission", async () => {
  for (const [version, outcome] of [
    ["0.1.10", "PENDING_REVIEW"],
    ["0.1.11", "SUPERSEDED"],
  ]) {
    const f = fixture([status(revision(version, "PENDING_REVIEW"))]);
    expect(await f.submit()).toBe(outcome);
    expect(f.calls.map(operation)).toEqual(["fetchStatus"]);
  }
});

test("resumes a confirmed upload and withholds submission when upload ownership is uncertain", async () => {
  const resumed = fixture(
    [status(), status(), published, status(revision("0.1.10", "PENDING_REVIEW"))],
    "uploaded",
  );
  expect(await resumed.submit()).toBe("PENDING_REVIEW");
  expect(resumed.calls.map(operation)).toEqual([
    "fetchStatus",
    "fetchStatus",
    "publish",
    "fetchStatus",
  ]);
  const unknown = fixture([status()], "uploading");
  await expect(unknown.submit()).rejects.toThrow("upload outcome is unknown");
  expect(unknown.calls.map(operation)).toEqual(["fetchStatus"]);
});

test("reports a failed replacement upload without submitting an unknown package", async () => {
  const f = fixture([status(revision("0.1.9", "PENDING_REVIEW")), null, status(), 400]);
  await expect(f.submit()).rejects.toThrow("HTTP 400");
  expect(f.calls.map(operation)).toEqual([
    "fetchStatus",
    "cancelSubmission",
    "fetchStatus",
    "upload",
  ]);
  expect(f.saved).toEqual(["uploading", "failed"]);
});

test("a duplicate dispatch preserves uncertainty even when a rebuilt ZIP differs", async () => {
  const previous = { version: "0.1.10", sha256: "old ZIP", phase: "uploading" };
  const f = fixture(
    [status(undefined, "SUCCEEDED")],
    chromeUploadPhase(previous, "0.1.10", "rebuilt ZIP"),
  );
  await expect(f.submit()).rejects.toThrow("upload outcome is unknown");
  expect(f.calls.map(operation)).toEqual(["fetchStatus"]);
  expect(chromeUploadPhase(previous, "0.1.9", "earlier ZIP")).toBe("newer");
  expect(chromeUploadPhase(previous, "0.1.11", "new version")).toBeUndefined();
});

test("an accepted request without a version read-back is unconfirmed and retries never repeat it", async () => {
  const f = fixture(
    [status(), status(), published, ...Array.from({ length: 5 }, () => status())],
    "uploaded",
  );
  await expect(f.submit()).rejects.toThrow("has not confirmed version 0.1.10");
  expect(f.saved).toEqual(["submitting", "submitted"]);
  const retry = fixture([status()], "submitting");
  await expect(retry.submit()).rejects.toThrow("has not confirmed submission");
  expect(retry.calls.map(operation)).toEqual(["fetchStatus"]);
});
