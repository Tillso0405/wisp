# Code signing (SignPath Foundation)

Wisp's installers are built in GitHub Actions (`.github/workflows/release.yml`) and can be signed for free by the
[SignPath Foundation](https://signpath.org), which offers code signing to open source projects.

**Status: not applied yet. Until SignPath approves the project, releases are unsigned and Windows SmartScreen warns.**

## What SignPath requires (from https://signpath.org/terms, read 2026-12-15)

- OSI-approved open source license, no proprietary code (Wisp: MIT).
- No malware; the project must be actively maintained and **already released** in the form to be signed.
- The functionality is described on the download page or README.
- Build from source in CI on GitHub-hosted runners (done in `release.yml`).
- Team roles: authors, reviewers, approvers; all members use MFA on SignPath and GitHub.
- The README must contain a **Code signing policy** section with the line
  "Free code signing provided by SignPath.io, certificate by SignPath Foundation", the team roles, and a privacy statement.
  Add it **only after** the project is approved (see snippet below).
- Every release needs manual approval in SignPath.
- SignPath checks project reputation; there is no published star/age threshold.

## Steps (you, the maintainer)

1. Make the GitHub repository **public** (SignPath's open source program needs a public project).
2. Apply at https://signpath.org/apply (the form is a web app; I could not read it, follow what it asks).
3. After approval, in SignPath create the project with slug `wisp`, signing policy `release-signing`
   and artifact configuration `initial` (paste `.signpath/artifact-configuration.xml`).
4. In the GitHub repo: Settings > Secrets and variables > Actions
   - secret `SIGNPATH_API_TOKEN` (a SignPath API token)
   - variable `SIGNPATH_ORGANIZATION_ID`
5. Install the SignPath GitHub App on the repo if SignPath asks for it.
6. Push a tag such as `v1.0.0`. The workflow builds, uploads the unsigned files, asks SignPath to sign, and (after
   your approval in SignPath) attaches the signed `.msi` and `.exe` to the GitHub release.

The signing step is skipped while `SIGNPATH_ORGANIZATION_ID` is unset, so the workflow works before approval too
(it then publishes unsigned files).

## Unverified details

I wrote `release.yml` from SignPath's published docs but could not test it against a real SignPath account.
Check these when you set it up: the action version (`signpath/github-action-submit-signing-request@v3` here; the
docs example showed `@v3`; use the latest tag from the action's releases page), the exact slugs, and that the
artifact configuration matches the file names. The portable `.exe` is an installer wrapper; SignPath signs the
outer file, the app inside remains unsigned.

## README snippet to add after approval

```
## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Authors, reviewers and approvers: <list the GitHub accounts of the team members>
- Privacy: Wisp does not transfer any information to other networked systems unless specifically requested by the user.
  Optional: the update check asks GitHub for the latest release (can be turned off in Settings).
```
