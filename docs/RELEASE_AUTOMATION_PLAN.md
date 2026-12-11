# Tumevaade publishing plan

Maintainer-confirmed design. The [release workflow decision](adr/0001-start-both-releases-from-one-publish-action.md) and [Chrome credential decision](adr/0002-store-chrome-publishing-credential-in-github.md) record the choices. See the [research note](RELEASE_AUTOMATION_RESEARCH.md) for alternatives and source references.

## First-time setup

1. Import **Bump version**, **Publish**, and **Publish dry run** under T3 Code’s **Settings → Projects → Actions**. The project terminal needs Node. The two publishing actions also need the workflow on GitHub’s `main` and an authenticated GitHub CLI account with permission to dispatch it.
2. Verify the [Android signing environment](MOBILE_DEVELOPMENT.md#signing-configuration) and complete the [Chrome publishing setup](EXTENSION_PUBLISHING.md#configure-chrome-publishing-in-github).
3. Use **Publish dry run** to verify commit selection, both builds, the run link, and read-only Store access. It can build the current source versions before a new release is prepared.

## Maintainer workflow

1. Run **Bump version** in T3 Code or use `npm run release:bump -- <version>`. The T3 action prompts for the platform and version, with both platforms and the next patch version selected by default. A platform-specific fix can select only Android or Chrome. Review the short Estonian notes with the version change. An agent draft should describe concrete, verified user-facing changes and use wording the maintainer is comfortable publishing. Use the existing local builds for any hands-on checks the change warrants.
2. Get the reviewed changes onto GitHub’s `main`. In T3 Code, bring the local `main` checkout up to date and click **Publish**. The click authorizes publication of the selected platforms for that commit.
3. Open the GitHub Actions run link returned by the action. The summary shows the selected versions, whether the Android APK is public and the updater is active, and whether Chrome accepted the submission. Chrome publishes automatically after approval.
4. For a failed channel, retry the failed work from the original run. If Chrome rejected the submission during policy review, read the store feedback and prepare a corrected release. The other platform can continue.

## Build the workflow in stages

### Dispatch and release selection

- Extend release preparation to record the selected platforms alongside their versions. The existing [version file](../release/version.properties) remains the version source. Explicit selection prevents an Android-only bump from also retrying an older failed Chrome release.
- Add a manual T3 project action that checks the repository and verifies local `main` matches GitHub. Include the expected commit SHA in the dispatch. The workflow compares it with the event SHA before doing release work, which catches a merge between the local check and dispatch. A retry stays tied to the original run and commit.
- Replace the automatic production Android build on a version push with the manual workflow. Keep routine checks independent of production publication. Start with a dry run through the same T3 entry point that proves the commit selection, run link, and artifact validation before enabling publishing.

### Android

- Reuse the [Android build and signing workflow](../.github/workflows/release.yml). Keep the unsigned build separate from the signing job. Check the application ID, embedded version, increasing `versionCode`, and expected signing certificate before promoting the APK.
- Prepare the GitHub draft, attach the verified APK with the existing tag and filename conventions, and publish it. Resume an existing matching draft or public release only after verifying its commit and APK. A tag or APK that conflicts with the prepared release needs manual reconciliation.
- Invoke [updater activation](../.github/workflows/publish-android.yml) explicitly after publication. The existing activation logic verifies the published APK and updates [`release/android.json`](../release/android.json) on `main`. Keep the public APK and updater status visible independently so a failed metadata write can be retried on its own. [GitHub workflow token behavior](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow)

### Chrome Web Store

- Build and validate the production package with `npm run package`. Use API v2 to submit the exact validated version to the existing store item. Use a short-lived access token minted with the service account key held in the Chrome release environment. Check the item through a read-only status call and verify the Dashboard’s Verified CRX Uploads setting during setup. [Chrome API](https://developer.chrome.com/docs/webstore/using-api) · [Verified CRX Uploads](https://developer.chrome.com/docs/webstore/update/#protect-your-package-updates)
- Serialize workflow mutations for this store item. Check the live and submitted versions after validating the package and authenticating. Cancel a lower version that is still in review when a selected newer version is ready to upload. Keep a matching submitted version in review and leave any newer revision in place. The cancellation call targets the active submission, so check the version immediately before calling it and avoid concurrent submission changes in the Dashboard. Read the resulting state before uploading. [Status API](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus) · [Cancellation API](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/cancelSubmission)
- Handle asynchronous upload before submitting for automatic publication after approval. If an earlier cancellation succeeds and the replacement upload fails, the previously published version remains available and there may be no pending review. Report that outcome in the run summary. On retry, reconcile store state before repeating an upload or submission with an uncertain result. [Upload API](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/media/upload) · [Publish API](https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish)

## Evidence before calling it ready

- A dry run from T3 Code returns its GitHub link and identifies the commit and selected versions. A stale checkout and a mismatched dispatch SHA stop before signing or publishing.
- Validate both-platform and single-platform selection, duplicate dispatches, Android updater-only recovery, a failed Chrome upload with Android proceeding, and Chrome replacement of an older pending version. An older retry must preserve a newer submission.
- Verify access to the actual Chrome item and the Android environment and updater permissions. For the first authorized public release, verify the hosted APK and updater metadata, test an update on an existing Android installation, and confirm the Chrome version from submission through public availability and installation.
