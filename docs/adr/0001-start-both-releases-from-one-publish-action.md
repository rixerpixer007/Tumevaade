# Start both releases from one Publish action

The T3 Code **Publish** action starts a GitHub Actions run for a reviewed release commit already on GitHub’s `main` branch. The same run starts Android publication and Chrome Web Store submission. Android continues to use its existing dedicated GitHub Actions signing job, and Chrome publishes automatically after approval. This gives the maintainer one release action while allowing each channel’s update to reach users on its own schedule.

A routine release targets both platforms. A platform-specific fix can release just the platform whose version was prepared. Each selected channel must pass its automated package checks, and Android must pass signing verification. Hands-on testing is available for changes that warrant it. If one channel fails, the other can proceed and the run reports which channel needs a retry.

Prepare the version with the existing release version command. The maintainer reviews short Estonian notes that describe actual user-facing changes. An agent can help draft them from the changes, and the Publish action reads the reviewed text from the release commit.

Publish starts the production Android build and signing. This replaces automatic draft preparation on a routine version bump. A failed channel is retried in the original GitHub Actions run to keep the retry tied to the same commit.

Run Publish from an up-to-date `main` checkout and return the GitHub Actions run link immediately. The maintainer can use the existing local build commands for hands-on testing. A release targeting a newer Chrome version replaces an older submission in review after the new package passes checks. The workflow preserves any submission for the same or a newer version.
