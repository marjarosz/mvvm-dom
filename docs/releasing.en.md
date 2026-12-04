# Releasing

A release is one commit on `main`, one annotated or lightweight tag `vX.Y.Z`, one
GitHub Release and one npm version. The package name is `mvvm-dom`; the registry
account and the GitHub repository are both `marjarosz`.

Command examples use placeholders: `X.Y.Z` is the version you are publishing and
`vPREV` is the previous release. Substitute real numbers, for example `v1.2.0`
published after `v1.0.2`. Version numbers are numeric, not text: `1.10.0` follows
`1.9.0`, and `1.0.10` follows `1.0.9`.

## Version and files to update

Choose the version by semantic versioning:

- **patch** - fixes with an unchanged public API and unchanged documented
  contracts;
- **minor** - additive public API, existing behaviour preserved;
- **major** - breaking public API, or a documented contract that changes
  behaviour for existing code. The `radio` null handling changed in the 1.0.1
  patch release; that is the kind of change that needs an explicit note in the
  changelog, and a minor or major version if it can break existing pages.

Update these files in one commit:

1. `package.json` - `version`;
2. `package-lock.json` - the root `"version"` and `packages[""].version` must be
   equal to the manifest version;
3. `CHANGELOG.md` - a section header in the exact form
   `## X.Y.Z - YYYY-MM-DD`. The publish workflow matches this line with an
   anchored regular expression, so extra text on that line fails the release.

## Checks before tagging

Run on the commit that will become the release, with a clean working tree:

```sh
git switch main
git pull
npm run check
```

`check` runs the type checks, unit tests, the build, the browser tests and the
package test. It needs Chromium and a free port `127.0.0.1:4179`. Green tests
prove nothing about code that was removed, so also look for unintended removals:

```sh
git diff --stat vPREV..HEAD
```

Read the removal column. If sources or test files disappear that this release did
not plan to delete, stop and inspect the history. To confirm such a removal, run
the previous tag's tests against the current sources:

```sh
git worktree add ../rel-check HEAD
cd ../rel-check
git checkout vPREV -- tests/
npx vitest run
```

Failures in suites you never intended to change are regressions from a merge, not
broken tests. Remove the worktree afterwards with
`git worktree remove ../rel-check`.

Create and push the tag only after that:

```sh
git tag vX.Y.Z
git push origin main vX.Y.Z
```

The tag name must be exactly `v` plus the manifest version, and the tagged commit
must be an ancestor of `origin/main`. The workflow checks both.

## Publishing with GitHub Actions

This is the preferred path because the version gets npm provenance.

1. Configure the npm side once: on npmjs.com open the package, then
   **Publishing → Trusted Publishing**, and add a GitHub Actions publisher for
   owner `marjarosz`, repository `mvvm-dom`, workflow name
   `Publish npm package`, environment `npm`, branch `main`.
2. On GitHub create a release from the existing tag `vX.Y.Z`, target `main`, and
   **not** a prerelease: the publish job skips prereleases.
3. The job runs in the `npm` environment. If that environment has required
   reviewers, the run waits until someone approves the deployment.
4. The workflow validates the manifest, lock file, tag name and changelog header,
   installs dependencies and browsers, runs `npm run test:demo`, and then
   `npm publish --access public --tag latest`. `npm publish` triggers
   `prepublishOnly`, so the whole `npm run check` runs again before upload.

A release event only runs a workflow file that exists on the default branch. If
the release was published while `.github/workflows/publish-npm.yml` was missing
from `main`, nothing runs and no version reaches npm. Deleting and re-creating the
release (keeping the tag) re-triggers it.

## Publishing from a workstation

Use this only when the workflow is not available; the version has no provenance.

```sh
npm whoami
npm publish --access public --tag latest
```

`npm whoami` must print the owner account. A `401 Unauthorized` there means an
expired or revoked token: create a Granular Access Token with **Read and Write**
for `mvvm-dom`, or sign in again with `npm login`. On an existing package npm
answers `404 Not Found - PUT https://registry.npmjs.org/mvvm-dom` when the token
has no write permission, which looks like a missing package but is an
authorization failure. Run the command on the tagged commit; `prepublishOnly`
re-runs `npm run check`. On Windows, when PowerShell blocks `npm.ps1`, use
`npm.cmd` and `npx.cmd`.

## After publishing

```sh
npm view mvvm-dom version
npm view mvvm-dom dist-tags
```

Then verify the published artifact rather than the working tree:

```sh
mkdir rel-verify && cd rel-verify
npm pack mvvm-dom@X.Y.Z
tar -xzf mvvm-dom-X.Y.Z.tgz
```

Check `package/package.json`, the file count and a few representative files under
`package/dist/`. Finally merge `main` into the branch under continued development,
so the released commit is the base for new work.

A tag may still be moved while the version is not on npm:

```sh
git tag -f vX.Y.Z
git push -f origin vX.Y.Z
```

Once a version is on npm it is immutable. Correct it by publishing the next
version, and mark the bad one with `npm deprecate mvvm-dom@X.Y.Z "reason"`
instead of `npm unpublish`.

## Guardrails for branch history

`git revert` on a merge commit does not remove the merge. It creates an ordinary
commit that deletes everything the merge brought in, and that commit stays on the
branch. A later merge of that branch into `main` applies the deletions, so
released fixes and even workflow files disappear without conflict or warning.
Prefer rebasing or resetting your own branch over reverting a merge.

The same deletions take the tests with them, so `npm run check` stays green. This
is why the removal diff and the previous tag's test run above are part of the
release procedure.

Build and test commands are described in the [development guide](testing.en.md).
