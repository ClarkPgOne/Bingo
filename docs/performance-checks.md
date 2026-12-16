# Performance checks

## Compare production builds

Measure both versions during one browser session. A snapshot contains the compiled production code, so only use snapshots from trusted checkouts. No historical machine-specific timings are needed.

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

The runner checks workspace package paths, the benchmark fixture fingerprint and bundle hashes. Changes to a fixture require matching fixtures on both sides before a result is comparable. The output in `test-results/performance.json` contains per-pair timings, browser versions, medians, thresholds and decisions. `npm run test:performance` checks the decision logic without launching a browser and also runs as part of `npm run check`.

CI builds a pull request’s base revision or the previous tip of `main` independently after the candidate passes functional checks. The initial push has no base and skips the comparison. The check uses the current fixture sources for both builds, with each build resolving its own compiler, runtime and dependencies. Both versions run on the same runner with read-only repository access. CI uploads the paired samples for 14 days, including when the comparison flags a slowdown.

## What the check measures

Each trial opens a fresh document, alternates build order across pairs and rotates which scenario runs first. The default is 16 pairs on each Playwright engine. The Chromium option uses installed Google Chrome on macOS when present. To investigate one engine, pass `--browser=firefox --trials=32` after the baseline argument. A trial count must be even and between 12 and 200.

| Scenario           | Work per trial                                                                     | Validation                                                              |
| ------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Recursive JSX      | Mount 341 branches and 1,024 leaves in a new document                              | Verify the tree, leaf edits and disposal                                |
| Equal-width labels | 24 edits of 1,000 labels in a mounted 10,000-row list, for numeric and string keys | Check each label, row identity, text node identity, height and disposal |
| Growing labels     | Same batch, appending one character per edit                                       | Same checks                                                             |
| String-key swaps   | 41 synchronous swaps of the first and last of 10,000 rows                          | Check order, identity, labels, restoration and disposal                 |

List batches start after eight warmups. The timers measure time through synchronous commit. The driver reads layout and checks the results outside the commit timer. No trial is discarded based on speed.

## When the comparison fails

For a slowdown to count, the candidate must exceed the reference by both 10% and 0.02 ms per operation. WebKit must also exceed one millisecond per timed batch to account for coarse clocks. These are project review thresholds. A regression requires both of the following.

- The increase in the median clears the thresholds.
- Enough matched pairs clear the same thresholds to reach a one-sided binomial tail probability of at most 0.0025 against a 50% reference. This takes 14 of the default 16 pairs. Ties count against flagging a slowdown.

These conservative thresholds limit false alarms across 18 comparisons. They do not rule out smaller real changes. Inspect the samples and check application impact before removing a fast path or making the code more complex. Shared runners can experience sustained load shifts. Recheck an unexpected result on a quiet machine in both orders.

## Production interactions

Run `npm run bench:playground` to build the application and exercise the real cart, inventory search and 1,000-field bin editor. Each browser and case gets eight warmups and 40 measured inputs. Each input is dispatched at a frame boundary. The runner checks the edited value, focus and derived state, including shipping thresholds, search results, validation and totals.

`test-results/playground-interactions.json` records time from synthetic input dispatch through the reactive microtask and a synchronous layout read, and time to the next animation frame callback. Physical input latency and display presentation require separate measurement. These results are diagnostic. Use `npm run bench:current` to compare the shared tree, deep data and form workloads with native JS, React, Vue and Solid.

## Size and architectural changes

`npm run size` measures all public core exports as minified ES2022 ESM compressed with level-9 gzip. A result over 4,608 bytes calls for review. A result over 5,120 bytes fails the check. Keep the compiler and optional packages out of this measurement and keep all core exports in it.

The workspace includes experimental exports. `npm run pack:npm` reruns the same measurement on the isolated 1.1 source and builds both public archives. Run [application checks](application-checks.md) for tree shaking, lazy routing and post-disposal heap samples. Compare figures from the same build profile.

A 1.5× native mount ratio remains a research goal. Explore larger changes one at a time. Keep dynamic branch membership, accessor receivers, cancellation and cleanup observable in the standard workload. Compare sustained editing, memory after disposal and real interactions before adopting a specialization.
