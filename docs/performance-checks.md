# Performance checks

## Compare production builds

Measure both versions during one browser session. A snapshot contains the compiled production code, so only use snapshots from trusted checkouts. No historical machine-specific timings are needed.

The runner gives the JSX compiler paths relative to the benchmark fixtures. This keeps temporary directory names out of generated draft identifiers. It does not change paths or draft identity in applications. `npm run test:performance` checks Windows and POSIX paths and compares all four compiled workloads across temporary folders, including a parent named `src`. When the script hashes match, any difference in that workload reflects measurement variation. Optional APIs outside the fixture need their own checks.

From an installed checkout, save the reference before editing the runtime or compiler.

```sh
npm run bench:performance -- --snapshot=test-results/base.json
```

After the change, run the comparison from the same checkout.

```sh
npm run bench:performance -- --baseline=test-results/base.json
```

To use a different checkout as the reference, install its own locked dependencies and run `npm run build:lib` there first. Then run the following commands in the current checkout.

```sh
npm run bench:performance -- --snapshot=test-results/base.json --source=../bingox-base
npm run bench:performance -- --baseline=test-results/base.json
```

The runner verifies workspace package paths, the fixture fingerprint and bundle hashes. **Regenerate older snapshots** using the current checkout’s fixtures for both builds. The longer list batches change the workload. Compare results only for matching batch lengths.

CI builds the base revision of a pull request or the previous branch tip after functional checks pass. The initial push has no base and skips the comparison. Both builds use the current fixtures on the same runner, each with its own compiler, runtime and locked dependencies. CI adds the Markdown report to the job summary and retains the report and raw JSON for 14 days, including when the comparison flags a slowdown.

## What the check measures

By default each scenario runs 16 trials per browser. Each trial takes four independent measurements in fresh documents.

- The **A/B comparison** runs the baseline and the current build once each.
- The **A/A control** runs the same baseline snapshot twice. Any difference between these two slots shows how much the measurement can vary with identical code.

Slot order alternates each trial. The runner rotates the starting scenario and balances which pair runs first over blocks of four trials. Set `--trials` to an even number from 12 to 200. Choose a multiple of four for full balance. Otherwise the final two trials form an incomplete block.

Playwright 1.55.1 pins the Chromium headless shell 140.0.7339.186 (1193), Firefox 141.0 (1490) and WebKit 26.0 (2203). Run `node scripts/pinned-browsers.mjs` after installation. The runner stops on a version mismatch and records the engine version, executable type, revision, platform, architecture and OS release. The optional `--browser=chrome` diagnostic explicitly selects installed Chrome and writes `test-results/performance-chrome.json`. Keep its samples separate from the pinned runs.

To isolate first mount, compare with a snapshot built from the 1.0.0 checkout using the same fixtures. Run the command twice, saving each output separately. The focused check writes `test-results/performance-tree.json` and leaves the full check intact.

```sh
node scripts/performance.mjs --baseline=test-results/base.json --browser=chromium --tree-only --trials=48
```

| Scenario | Work per measurement | Validation |
| --- | --- | --- |
| Recursive JSX | One cold mount of 341 branches and 1,024 leaves | Check the tree, leaf edits and disposal |
| Equal-width labels | 120 edits of 1,000 labels in a 10,000-row list, separately for numeric and string keys | Check labels, row and text node identity, height and disposal |
| Growing labels | Same batch, appending one character per edit | Same checks |
| String-key swaps | 205 synchronous swaps of the first and last of 10,000 rows | Check order, identity, labels, restoration and disposal |

List batches start after eight warmups. The runner measures each batch through synchronous commit and divides the elapsed time by the operation count. Layout reads and validation stay outside the timer. The first trial also checks the opposite equal-width label after 121 edits in a separate run. An odd swap count leaves the endpoints reversed for validation. No trial is discarded based on speed.

## Read the results

Start with `test-results/performance.md`. Each JSON output has a Markdown companion with the same filename stem. The full run writes `test-results/performance.json`. It records `batchSizes` by scenario. Each entry in `browsers` includes the execution `schedule`, A/B `samples` and `summary`, plus the control’s `source`, `samples` and `summary` under `control`.

- **Medians** describe the typical time per operation for each slot. A coarse clock can move a median by a whole tick even when many pairs tie.
- **Paired median difference** subtracts the baseline time from the current time within each trial, then takes the median of those differences. Positive values indicate slower execution. The faster, tied and slower counts show how consistently the pairs agree. Changes within 0.000000001 ms count as ties to ignore floating point noise.
- **Means** include every observation and can reveal the effect of occasional slow trials.

The report marks **Mixed estimates** when the median change, paired median difference and mean change fall into different groups. Each can indicate an increase above both thresholds, a decrease above both thresholds or a change within the margins. Inspect the raw pairs by execution order. A control drift warning means at least one of the median, mean or paired median changes exceeds both the relative and absolute thresholds in either direction. The median and paired shifts use the baseline median as the reference. The mean shift uses the baseline mean. For the A/A control, use the smaller of the two medians or means so exchanging the copies preserves the warning. Mixed estimates and control warnings are diagnostic. They leave the A/B regression decision unchanged.

Run `npm run test:performance` to check the decision logic without launching a browser. It also runs as part of `npm run check`.

## When the comparison fails

For a slowdown to count, the candidate must exceed the reference by both 10% and 0.02 ms per operation. WebKit must also exceed one millisecond per timed batch to account for coarse clocks. These are project review thresholds. A regression requires both of the following.

- The increase in the median clears the thresholds.
- Enough matched pairs clear the same thresholds to reach a one-sided binomial tail probability of at most 0.0025 against a 50% reference. This takes 14 of the default 16 pairs. Ties count against flagging a slowdown.

These conservative thresholds limit false alarms across 18 comparisons. They do not rule out smaller real changes. Inspect the samples and check application impact before removing a fast path or making the code more complex. Shared runners can experience sustained load shifts. Recheck an unexpected result on a quiet machine in both orders.

## Chromium first mount investigation

**The 1.1.0 tree costs about 0.10 ms more to mount on the test Mac.** The largest repeatable opportunity is the first string read in each leaf. The recursive compiler still emits a shared branch reader and direct leaf input. The cold timer includes building 1,024 signals and 341 branch records, then mounting the DOM. It ends before the forced layout, checks and disposal.

| Engine on the same Mac | 1.0.0 | 1.1.0 stable | Diagnostic prototype | Stable vs 1.0.0 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 159.0.8154.59 | 1.5675 ms | 1.680 ms | 1.585 ms | +7.2% |
| Chromium headless shell 140.0.7339.186 | 1.595 ms | 1.695 ms | 1.605 ms | +6.3% |

These are medians over 96 rounds per engine on macOS arm64. Each round loaded each variant into a fresh document. A randomized order was reversed in the next round. The test used the release fixtures and verified leaf edits and teardown after timing. The stable build excludes workspace preview code. Ratios use unrounded samples.

Separate timing around `tree(signal)` and `mount` found median paired differences of −0.005 and +0.080 ms in Chrome (48 pairs), and 0.000 and +0.090 ms in Chromium (64 pairs). This places the extra time in mounting. The instrumented and original measurements are separate runs.

- In `Binding.execute`, 1.1.0 sends a first tracked string through `renderValue` before `insert` creates its text node. Returning that string directly when no text or region exists saved a median 0.055 ms per tree in Chrome and 0.040 ms in Chromium. Changing only the string conversion gave no consistent improvement.
- In `append`, each of the 1,364 child elements reaches the DOM node check after other child types. Testing nodes first saved a smaller 0.025 and 0.015 ms respectively. The size of this effect varied across runs.
- The prototype combines the original first-string branch and node-first dispatch while retaining the 1.1 disposal guards. Its median paired savings were 0.080 and 0.085 ms. The individual effects overlap. Restoring first-reader linking alone did not reliably recover the gap.

The initial isolated prototype passed 708 tests and three-engine regression checks. None of the 18 standard comparisons against stable 1.1.0 triggered a performance alert. It measured 4,580 bytes gzip for stable core and 4,623 for the workspace, exceeding the latter's 4,608-byte limit. The published 1.1.0 packages retain the original code.

### Development follow-up

The [phase 1 implementation](roadmap.md#release-checks) returns the first tracked string directly for insertion, reconciles subsequent text and region changes even when the reader drops its dependencies, and checks DOM nodes before compiler blocks without probing the prototypes of callable or array children. Preview field restoration uses the existing provider frame. Full production gzip sizes are 4,600 bytes in the workspace and 4,578 bytes with preview features removed.

Two independent runs on the same arm64 Mac used pinned Chromium 140 and a fresh document per build. Each round mounted the same dynamic tree with 341 branches and 1,024 leaves. The timed interval includes signal creation through DOM commit and excludes forced layout. Each row shows the median of 48 samples per build.

| Run | 1.0.0 | 1.1.0 distribution | Development distribution | 1.1.0 workspace | Development workspace |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 1.5650 ms | 1.6575 ms | 1.5650 ms | 1.6975 ms | 1.6075 ms |
| 2 | 1.5825 ms | 1.6900 ms | 1.6150 ms | 1.6750 ms | 1.6225 ms |

The phase 1 distribution build, which excluded the four interactive features, reduced first-mount time by 5.58% and 4.44% versus 1.1.0. Both development profiles stayed within 3% of 1.0.0 in both runs. Two direct 48-pair comparisons between the workspace and 1.0.0 measured gaps of +1.72% and +2.02%. The small absolute differences are sensitive to the host and run order. These are local development results, separate from published builds and Linux CI.

Both build profiles passed all 18 local comparisons with their respective 1.1.0 baselines. WebKit rounded most mounts to 1 or 2 ms. In a separate 96-round run, 1.0.0, 1.1.0 and the development distribution build each had a 2 ms median.

### Linux results for 1.1.0

The Linux runner used Chromium 140. [Attempt 1](https://github.com/ClarkPgOne/bingox/actions/runs/50025452909/attempts/1) measured +19.4% and [attempt 2](https://github.com/ClarkPgOne/bingox/actions/runs/50025452909/attempts/2) measured +11.5% on the same commit. Both showed slower mounts, though only the first crossed the consistency threshold. Matching the Chromium version locally did not reproduce the full Linux difference. The contribution of runner load, hardware and OS remains unresolved.

## Production interactions

Run `npm run bench:playground` to build the application and exercise the real cart, inventory search and 1,000-field bin editor. Each browser and case gets eight warmups and 40 measured inputs. Each input is dispatched at a frame boundary. The runner checks the edited value, focus and derived state, including shipping thresholds, search results, validation and totals.

`test-results/playground-interactions.json` records time from synthetic input dispatch through the reactive microtask and a synchronous layout read, and time to the next animation frame callback. Physical input latency and display presentation require separate measurement. These results are diagnostic. Use `npm run bench:current` to compare the shared tree, deep data and form workloads with native JS, React, Vue and Solid.

## Size and architectural changes

`npm run size` measures all public core exports as minified ES2022 ESM compressed with level-9 gzip. A result over 4,608 bytes fails the check. Keep the compiler and optional packages out of this measurement and keep all core exports in it.

`npm run pack:npm` reruns the same measurement on an isolated copy of the distribution source and builds both package archives. BingoX 1.2 includes interactive state through optional entries. Compare their bundled cost separately from the root entry. Run [application checks](application-checks.md) for tree shaking, lazy routing and post-disposal heap samples. Compare figures from the same build profile.

A 1.5× native mount ratio remains a research goal. Explore larger changes one at a time. Keep dynamic branch membership, accessor receivers, cancellation and cleanup observable in the standard workload. Compare sustained editing, memory after disposal and real interactions before adopting a specialization.
