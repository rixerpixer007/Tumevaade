import { sign } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const itemId = "kiehioimhdfibljnljfghimnmjckdoio";
const origin = "https://chromewebstore.googleapis.com";
const tokenUrl = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/chromewebstore";

class ChromeRequestError extends Error {
  constructor(action, status) {
    super(
      `Chrome Web Store ${action} failed (HTTP ${status}). Check the Developer Dashboard for details.`,
    );
    this.status = status;
  }
}

export async function getChromeAccessToken(credentials, { readOnly = false } = {}) {
  let assertion;
  try {
    const key = JSON.parse(credentials);
    if (key.type !== "service_account" || !key.client_email || !key.private_key) throw new Error();
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: key.client_email,
      scope: readOnly ? `${scope}.readonly` : scope,
      aud: tokenUrl,
      iat: now,
      exp: now + 900,
    };
    const unsigned = `${encode({ alg: "RS256", typ: "JWT", kid: key.private_key_id })}.${encode(claims)}`;
    assertion = `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), key.private_key).toString("base64url")}`;
  } catch {
    throw new Error(
      "CWS_SERVICE_ACCOUNT_KEY must contain a valid Google service account JSON key.",
    );
  }
  const response = await fetch(tokenUrl, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok)
    throw new Error(`Google service account authentication failed (HTTP ${response.status}).`);
  const { access_token: token } = await response.json();
  if (typeof token !== "string" || !token)
    throw new Error("Google did not return an access token.");
  return token;
}

export function createChromeStore({ publisherId, token, fetch: request = fetch }) {
  if (!/^[\w-]+$/.test(publisherId ?? ""))
    throw new Error("Configure the Chrome Web Store publisher ID.");
  const name = `publishers/${publisherId}/items/${itemId}`;
  async function call(action, options = {}) {
    const upload = action === "upload";
    const reply = await request(`${origin}${upload ? "/upload" : ""}/v2/${name}:${action}`, {
      method: action === "fetchStatus" ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(upload ? 90_000 : 20_000),
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...options.headers },
    });
    if (!reply.ok) throw new ChromeRequestError(action, reply.status);
    const body = await reply.text();
    if (action === "cancelSubmission") return;
    const result = JSON.parse(body);
    if (result.name !== name || (result.itemId && result.itemId !== itemId)) {
      throw new Error("Chrome Web Store returned an unexpected publisher or item.");
    }
    return result;
  }
  return {
    status: () => call("fetchStatus"),
    cancel: () => call("cancelSubmission"),
    upload: (body) => call("upload", { body, headers: { "Content-Type": "application/zip" } }),
    publish: () =>
      call("publish", {
        body: JSON.stringify({ publishType: "DEFAULT_PUBLISH" }),
        headers: { "Content-Type": "application/json" },
      }),
  };
}

export function chromeUploadPhase(previous, version, sha256) {
  if (!previous || ["idle", "failed"].includes(previous.phase)) return;
  const order = compareChromeVersions(previous.version, version);
  if (order > 0) return "newer";
  if (order === 0) return previous.sha256 === sha256 ? previous.phase : "uploading";
}

function compareChromeVersions(left, right) {
  const parts = (value) => {
    if (typeof value !== "string" || !/^\d{1,5}(\.\d{1,5}){0,3}$/.test(value)) {
      throw new Error("The Store did not identify a comparable revision version.");
    }
    return value.split(".").map(Number);
  };
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < 4; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

function latestVersion(revision) {
  const versions = revision?.distributionChannels?.map(({ crxVersion }) => crxVersion) ?? [];
  if (versions.length === 0)
    throw new Error("The Store did not identify its active revision version.");
  return versions.reduce((latest, candidate) =>
    compareChromeVersions(candidate, latest) > 0 ? candidate : latest,
  );
}

function inspectStatus(status, version) {
  if (status.takenDown)
    throw new Error("The item was taken down. Check the Chrome Web Store Dashboard.");
  const live = status.publishedItemRevisionStatus;
  const submitted = status.submittedItemRevisionStatus;
  if (live) {
    const comparison = compareChromeVersions(latestVersion(live), version);
    if (comparison > 0) return { outcome: "SUPERSEDED" };
    if (comparison === 0)
      return { outcome: live.state === "PUBLISHED" ? "PUBLISHED" : "PUBLISHED_TO_TESTERS" };
  }
  if (!submitted || submitted.state === "CANCELLED") return {};
  const pendingVersion = latestVersion(submitted);
  const order = compareChromeVersions(pendingVersion, version);
  if (order > 0) return { outcome: "SUPERSEDED" };
  if (order === 0) {
    if (submitted.state === "REJECTED")
      throw new Error(
        `Chrome rejected ${version} in review. Check the Dashboard and prepare a corrected release.`,
      );
    if (
      ["PENDING_REVIEW", "STAGED", "PUBLISHED", "PUBLISHED_TO_TESTERS"].includes(submitted.state)
    ) {
      return { outcome: submitted.state };
    }
  }
  if (submitted.state === "PENDING_REVIEW") return { olderPending: pendingVersion };
  if (submitted.state === "REJECTED") return {};
  throw new Error("Resolve the existing Chrome submission in the Dashboard before publishing.");
}

export async function submitChromePackage({
  store,
  archive,
  version,
  receipt,
  save,
  report,
  wait = delay,
}) {
  let status = await store.status();
  const { outcome, olderPending } = inspectStatus(status, version);
  if (outcome) return outcome;
  if (receipt === "newer") return "SUPERSEDED";
  if (receipt === "submitted" || receipt === "submitting") {
    throw new Error(
      `Chrome has not confirmed submission of ${version}. Check the Developer Dashboard before attempting another submission.`,
    );
  }
  if (receipt === "uploading")
    throw new Error(
      "The previous Chrome upload outcome is unknown. Reconcile the draft in the Developer Dashboard before submitting.",
    );
  if (status.lastAsyncUploadState === "IN_PROGRESS" && receipt !== "processing") {
    throw new Error("A Chrome upload is still processing. Retry after it completes.");
  }
  if (olderPending) {
    if (receipt === "uploaded" || receipt === "processing") {
      throw new Error(
        "The Chrome submission changed after this upload. Reconcile it in the Developer Dashboard.",
      );
    }
    await store.cancel();
    report(
      `Chrome ${olderPending} review was cancelled. The previously published version remains available until a replacement is approved.`,
    );
    status = await store.status();
    const after = inspectStatus(status, version);
    if (after.outcome) return after.outcome;
    if (after.olderPending)
      throw new Error(
        "Chrome has not cleared the previous review yet. Retry this job after it clears.",
      );
  }

  let phase = receipt;
  if (phase !== "uploaded" && phase !== "processing") {
    if (status.lastAsyncUploadState === "IN_PROGRESS") {
      throw new Error("A Chrome upload is still processing. Retry after it completes.");
    }
    save("uploading");
    let upload;
    try {
      upload = await store.upload(archive);
    } catch (error) {
      if (error instanceof ChromeRequestError && error.status < 500 && error.status !== 408)
        save("failed");
      throw error;
    }
    if (upload.uploadState === "IN_PROGRESS") phase = "processing";
    else if (upload.uploadState === "SUCCEEDED" && upload.crxVersion === version)
      phase = "uploaded";
    else if (upload.uploadState === "FAILED") {
      save("failed");
      throw new Error("Chrome could not process the uploaded ZIP. Check the Developer Dashboard.");
    } else
      throw new Error(
        "Chrome did not confirm the intended ZIP version. Check the Developer Dashboard.",
      );
    save(phase);
  }
  if (phase === "processing") {
    for (let attempt = 0; attempt < 18; attempt += 1) {
      await wait(5_000);
      const current = await store.status();
      const state = inspectStatus(current, version);
      if (state.outcome) return state.outcome;
      if (state.olderPending) throw new Error("The Chrome submission changed during upload.");
      if (current.lastAsyncUploadState === "FAILED") {
        save("failed");
        throw new Error(
          "Chrome could not process the uploaded ZIP. Check the Developer Dashboard.",
        );
      }
      if (current.lastAsyncUploadState === "SUCCEEDED") {
        phase = "uploaded";
        save(phase);
        break;
      }
    }
    if (phase !== "uploaded")
      throw new Error("Chrome has not confirmed the upload. Retry this job to check its status.");
  }

  const beforeSubmit = inspectStatus(await store.status(), version);
  if (beforeSubmit.outcome) return beforeSubmit.outcome;
  if (beforeSubmit.olderPending)
    throw new Error("The Chrome submission changed before publishing.");
  save("submitting");
  let result;
  try {
    result = await store.publish();
  } catch (error) {
    if (error instanceof ChromeRequestError && [400, 401, 403, 429].includes(error.status))
      save("uploaded");
    throw error;
  }
  if (!["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS"].includes(result.state)) {
    throw new Error("Chrome did not confirm the review submission. Check the Developer Dashboard.");
  }
  save("submitted");
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) await wait(3_000);
    const afterSubmit = inspectStatus(await store.status(), version);
    if (afterSubmit.outcome) return afterSubmit.outcome;
  }
  throw new Error(
    `Chrome accepted the request but has not confirmed version ${version}. Retry this job to check its status.`,
  );
}
