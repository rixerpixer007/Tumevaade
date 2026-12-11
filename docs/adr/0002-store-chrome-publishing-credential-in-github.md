# Store the Chrome publishing credential in GitHub Actions

Use the Google service account linked to Tumevaade’s Chrome Web Store publisher. Store its JSON key as a secret in a Chrome release environment restricted to `main`, and expose it only to the Chrome publishing step. The maintainer selected this approach for simpler setup. This is a long-lived credential, and authorized code in the publishing job can access it.

[Chrome Web Store service accounts](https://developer.chrome.com/docs/webstore/service-accounts) · [GitHub environment secrets](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
