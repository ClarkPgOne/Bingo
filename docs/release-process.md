# Release process

Build the final packages from a clean checkout. Keep prerelease work on the development branch. Release checks run without a publisher credential and never change Git refs or npm distribution tags.

## Prepare the candidate

1. Select one version for the root, each private workspace package, playground and snippets extension. For a candidate, use `1.1.0-rc.0`. The Chromium manifest uses a numeric `version` and shows the full candidate in `version_name`. Update the [release guide](release.md), [changelog](../CHANGELOG.md), migration instructions and both package READMEs.
2. Check the [API reference](api.md) against the public surface. Keep the 1.0.0 table intact. The private workspace supports the Quote preview. The distribution build excludes the three preview modules and the paired `// @preview-start` and `// @preview-end` sections, then type-checks the remaining source. Keep the markers on separate lines. Never edit built declarations to hide an API.
3. Install the locked dependencies with `npx pnpm@11.25.0 install --frozen-lockfile`. Use Node 22.18 or later, Python 3 and tar. Install the Playwright browsers with `./node_modules/.bin/playwright install chromium firefox webkit`.
4. Run `npm run test:candidate`. Review test failures, the three-engine [upgrade](migration.md), [production application](application-checks.md) report and the paired [performance checks](performance-checks.md) in CI. Check `test-results/release.json` for the version, intended tag and verified hashes.
5. Inspect `dist/development/npm/<version>/`. Only `bingox` and `create-bingox` are public npm packages. The nine archives in `dist/development/release/<version>/` belong to the offline distribution. Keep those sets separate.

## Promote an approved build

After review, change the candidate version to the final version everywhere, remove the candidate wording and update the release notes. Rebuild and repeat every check with the final version. Review the changes on the development branch, then integrate the approved revision into `main`. Require a passing run for the exact revision being released.

Before creating an annotated tag, confirm a clean checkout, matching local and remote main commits and an unused tag on both sides. Run `npm run verify:release -- --final` on the verified final build. The command refuses a prerelease version, a dirty checkout, an existing local tag or a mismatched main revision. It does not contact the remote.

For an authorized final 1.1.0 release, run `git ls-remote origin refs/heads/main refs/tags/v1.1.0`. Confirm the head matches the verified commit and that the tag is absent. Create `git tag -a v1.1.0 -m "Release BingoX 1.1.0" HEAD` and push only `refs/tags/v1.1.0`. Never move a released tag. Use the same commit for the GitHub release notes, the full delivery and checksum, and the two npm archives with their own `SHA256SUMS`.

Publish only the two verified public tarballs after approval. Verify the registry version and integrity of each package and install the published starter in a clean directory. If a step fails, inspect the registry and Git refs before retrying. Preserve successful publications and issue a new patch for corrections.
