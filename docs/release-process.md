# Release process

Build the final packages from a clean checkout. Keep prerelease work on the development branch. Release checks run without a publisher credential and never change Git refs or npm distribution tags.

## Prepare the release

1. Use the same version (`1.1.0` for this release) for the root, each private workspace package, playground and snippets extension. The Chromium manifest uses a numeric `version`. If present, `version_name` must match the full package version. Update the [release guide](release.md), [changelog](../CHANGELOG.md), migration instructions and both package READMEs.
2. Check the [API reference](api.md) against the public surface. Keep the 1.0.0 table intact. The distribution build excludes experimental modules and code between `// @preview-start` and `// @preview-end` markers, then type-checks the remaining source. Keep the markers on separate lines. Never edit built declarations to hide an API.
3. Install the locked dependencies with `npx pnpm@11.25.0 install --frozen-lockfile`. Use Node.js 24 to match CI, plus Python 3 and tar. Install the Playwright browsers with `./node_modules/.bin/playwright install chromium firefox webkit`.
4. Run `npm run test:candidate`. Review test failures, the three-engine [upgrade](migration.md), [production application](application-checks.md) report and the paired [performance checks](performance-checks.md) in CI. Check `test-results/release.json` for the version, intended tag and verified hashes.
5. Inspect `dist/development/npm/<version>/`. Only `bingox` and `create-bingox` are public npm packages. The nine archives in `dist/development/release/<version>/` belong to the offline distribution. Keep those sets separate.

## Promote an approved build

Review the final version numbers and release notes on the development branch, then integrate the approved revision into `main`. Rebuild and repeat the checks on the exact commit to be released.

Before creating an annotated tag, confirm a clean checkout, matching local and remote main commits and an unused tag on both sides. Run `npm run verify:release -- --final` on the verified final build. The command refuses a prerelease version, a dirty checkout, an existing local tag or a mismatched main revision. It does not contact the remote.

For an authorized final 1.1.0 release, run `git ls-remote origin refs/heads/main refs/tags/v1.1.0`. Confirm the head matches the verified commit and that the tag is absent. Create `git tag -a v1.1.0 -m "Release BingoX 1.1.0" HEAD` and push only `refs/tags/v1.1.0`. Never move a released tag. Use the same commit for the GitHub release notes, the full delivery and checksum, and the two npm archives with their own `SHA256SUMS`.

The [1.1.0 workflow](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/.github/workflows/release.yml) runs only when the new tag is pushed. It checks the main commit and CI result, verifies the delivery checksum and pinned npm digests, and publishes the five assets from that CI run. Check the GitHub Release before publishing to npm.

Publish only the two verified public tarballs after approval. Verify the registry version and integrity of each package and install the published starter in a clean directory. If a step fails, inspect the registry and Git refs before retrying. Preserve successful publications and issue a new patch for corrections.
