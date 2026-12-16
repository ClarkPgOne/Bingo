# BingoX browser performance and frame rates (historical Bingo data)

This report covers the December 14, 2026 run on an Apple M2 Pro with macOS 15.7.7 (arm64) and Playwright 1.55.1. The browsers were Chrome 158.0.8127.108, Firefox 141.0 and WebKit 26.0. Playwright uses an automated WebKit build, so these results cannot stand in for release Safari. All implementations used production builds in a 1,280 × 800 viewport. The comparisons were native JS, React 19.3.1, Vue 3.5.47 and Solid 1.9.21.

The baseline is the [previous build, 632a4f8](https://github.com/ClarkPgOne/bingox/commit/632a4f86165e8ac6302a2f6fee04b99736e09269). The two Bingo builds in the main tests use identical JSX, form validation strings, data generators and update sequences. The older report and its samples remain available [at that commit](https://github.com/ClarkPgOne/bingox/blob/632a4f86165e8ac6302a2f6fee04b99736e09269/docs/browser-performance.md).

## Findings

- **First mount.** The six-level tree took 1.99× native JS time in Chrome, 2.48× in Firefox and 2.00× in WebKit. All missed the 1.5× goal. The main run took 3.9% longer in Chrome, 5.8% longer in Firefox and the same time in WebKit relative to the previous Bingo build. Bingo mounted faster than React and Vue in each browser. Bingo and Solid both measured 2.00 ms in WebKit.
- **One leaf.** Chrome improved from 0.349 to 0.284 µs and Firefox from 5.781 to 5.479 µs. WebKit recorded 0.384 µs for both builds. Per-frame work for 128 sequential commits increased from 0.24 to 0.38 ms in Chrome and 1.64 to 1.82 ms in Firefox. A short warm update loop and a full frame measure different conditions.
- **Deep writes.** Firefox improved from 65.61 to 62.23 µs per batch in the main run and from 58.83 to 57.41 µs in the longer test. The latter is still 5.1% above the pre-regression control. The longer test was nearly flat in Chrome and 6.3% slower in WebKit versus the previous build.
- **Memory.** With five trees mounted, Bingo used less additional renderer RSS than the React, Vue and Solid implementations in all three engines. Native JS used less than Bingo. The same ranking did not hold for every workload. React used less RSS for deep state and Solid used less for the WebKit form.
- **Changing the tree shape.** Rebuilding the groups under one live branch took 25.74 µs in Firefox, down 16.5%. The same operation took 4.3% longer in Chrome and tied the baseline in WebKit. No siblings outside the edited branch were replaced.
- **Setup.** Isolated component calls took 22.9%, 8.3% and 25.0% less time in Chrome, Firefox and WebKit respectively. Creating an effect and subscribing to one signal took 8.8% more time in Chrome and 14.3% more in Firefox, with no measured change in WebKit. Retained heap for 10,000 active subscriptions changed by at most 0.1% across the four Node workloads.
- **WebKit input.** The short test went from 3.57 to 3.13 µs, while the three-sweep test rose from 4.67 to 4.83 µs. Balancing fill and clear phases against build order gave 4.83 µs for both builds. These results do not establish a consistent speedup. The loaded form ran at 46.9 FPS against 47.6 FPS for native JS.
- **Firefox frame intervals.** In six additional tree runs, both Bingo builds reached a median of 60.0 FPS. The worst run rose from 59.3 to 59.8 FPS and the longest interval fell from 39.80 to 25.58 ms. Both recorded 10 slow intervals out of 540. The main test and the separate repeat still showed occasional long intervals. The idle callback rate in this run was near 60 Hz, so these numbers cannot establish performance at 120 Hz.

## First mount versus the 1.5× target

The target uses time through DOM commit in a fresh document. For a private recursive component that reads a single prop, checks a leaf condition and maps children back into itself, the [compiler](../packages/compiler/src/props.ts) can isolate the list reader in a branch function so leaves no longer capture the input. The generated branch calls the original map method with its receiver and a fresh callback. Eligible parameterless components skip the empty props object. The [runtime](../packages/runtime-dom/src/children.ts) keeps a direct string binding subscribed across text changes. It falls back to the general update path for other values. The collection and its structure are dynamic, so the renderer still sets up subscriptions, observes changes to the child list and tears down removed branches. Layout-inclusive times, warm mounts and the separate card workload do not count toward this target.

| Browser | Native JS (ms) | Before → after (ms) | Change | Bingo / native | 1.5× limit (ms) | Over limit (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome | 0.869 | 1.663 → 1.727 | +3.9% | 1.99× | 1.304 | 0.423 |
| Firefox | 1.114 | 2.609 → 2.760 | +5.8% | 2.48× | 1.671 | 1.089 |
| WebKit | 1.000 | 2.000 → 2.000 | 0.0% | 2.00× | 1.500 | 0.500 |

### Order-balanced first mount check

The full run samples each implementation in a block. A [second run](../scripts/bench-tree.mjs) uses the same model, code, viewport and mount timer in 270 new documents. Native JS and both Bingo builds appear in each of the six possible orders five times per browser. We ran 30 rounds per build and checked tree shape, element identity, updates and disposal after the timed mount. These are **medians**, while the main run reports trimmed means. Both results are retained. [Raw trials](../benchmarks/results/tree.json) include the order and bundle hashes.

| Browser | Native ms | Before ms | After ms | Change | After / native |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 0.820 | 1.683 | 1.715 | 1.9% | 2.09× |
| Firefox | 1.180 | 2.540 | 2.520 | -0.8% | 2.14× |
| WebKit | 1.000 | 2.000 | 2.000 | 0.0% | 2.00× |

## Replacing a branch of the recursive tree

The main tree benchmark changes one leaf. A [second workload](../benchmarks/branches/harness.js) replaces a nested child list, including its shape, on every operation. A six-level tree starts with 1,024 leaves. Each of 64 editable branches initially has four groups of four leaves. An edit generates 16 fresh leaf values in either three groups of 3, 5 and 8 leaves or five groups of 2, 5, 1, 5 and 3. A stride of 37 visits every editable branch once per sweep and the next sweep reverses the shapes. The leaf count stays fixed.

Each [trial](../scripts/bench-branches.mjs) runs in a fresh document. After 128 warmup edits and a remount, the timer covers data creation and 256 updates through DOM commit. It excludes mount, verification, forced layout and paint. Native JS replaces the group nodes directly. Bingo and Solid subscribe to the child list, React stores state on each editable branch and Vue uses a shallow ref. Each implementation can reuse nodes in the edited region. The harness checks the final structure, text and stable ancestors, then edits a branch twice more and checks the identity of unaffected nodes. It also verifies teardown.

The table shows the median of six per-trial means in **µs per replacement**. Each implementation occupies every position once. Bingo took 4.3% longer in Chrome and 16.5% less time in Firefox. WebKit timings were equal at the available precision. This comparison is independent of the first-mount target. See the [samples and production bundle hashes](../benchmarks/results/branches.json).

| Implementation | Chrome | Firefox | WebKit |
| --- | ---: | ---: | ---: |
| Vanilla JS | 7.00 | 13.28 | 15.63 |
| **Bingo** | 11.48 | 25.74 | 23.44 |
| Bingo baseline | 11.02 | 30.82 | 23.44 |
| React | 22.72 | 56.29 | 31.25 |
| Vue | 34.51 | 80.00 | 54.69 |
| Solid | 12.71 | 29.26 | 19.53 |

## Checking the nested update regression

The main comparison below measures single batches of 50 writes through the general-purpose proxy. A [separate longer test](../scripts/bench-deep-updates.mjs) also runs the compiler and runtime from before the regression, preserved as a separate legacy snapshot. All three versions use the same mounted DOM, 1,000 records and eight-level property path. The driver rotates their order across 12 rounds. Each fresh document warms up for 1,920 batches and times the next 640, then validates every final value and disposes the view. The table reports the median of the 12 per-batch means. Changes below a few percent are sensitive to machine load and timer granularity. Negative changes mean less time. See the [individual rounds and build hashes](../benchmarks/results/deep-updates.json).

| Browser | Pre-regression (µs) | Baseline (µs) | Current (µs) | vs. baseline | vs. pre-regression |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 38.75 | 39.02 | 38.79 | -0.6% | +0.1% |
| Firefox | 54.61 | 58.83 | 57.41 | -2.4% | +5.1% |
| WebKit | 26.56 | 25.00 | 26.56 | +6.3% | 0.0% |

## Template cloning in a repeated layout

A [separate workload](../scripts/bench-templates.mjs) mounts 1,000 inventory cards with two live text fields and three local components for the category, warehouse and location. Both builds run the same source. This version of the workload splits the static labels into separate components, so the absolute timings are specific to this test. The [inlining pass](../packages/compiler/src/inline.ts) merges eligible components into one parent template. A deep clone creates the entire article and the runtime attaches the two live bindings at known paths. Both builds use this optimization. A bare leaf still creates its text node directly. This test verifies 1,000 independent card clones, six isolated updates, and 2,000 writes after disposal. Instrumentation runs in a separate document. The two builds alternate over 11 fresh documents each. The table shows median DOM commit times for the first mount and for a subsequent mount after three additional warmups. [Raw samples](../benchmarks/results/templates.json) include bundle hashes.

| Browser | First, before → after (ms) | Change | Warm, before → after (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 3.550 → 3.530 | -0.6% | 2.425 → 2.310 | -4.7% |
| Firefox | 6.060 → 6.000 | -1.0% | 4.220 → 4.140 | -1.9% |
| WebKit | 5.000 → 5.000 | 0.0% | 4.000 → 4.000 | 0.0% |

## General-purpose proxy initialization

The [store](../packages/store/src/deep.ts) uses the handler itself for the first subscription. It caches the wrapped child on the first tracked read of a configurable data property. A second field or a single membership check uses a small subscription slot. Maps appear only when several active keys require them. This release shortens scalar reads and writes and separates the less frequent proxy paths. Observers keep their first two dependencies inline and release additional entries on reset. Stale computed values drop their cached result and inputs immediately. Cleanup callbacks still run on the next read or disposal. The [retention checks](../scripts/retention.mjs) found zero old payloads reachable in 1,000 lazy computations and zero of 5,000 objects reachable in the shared-computation test. A separate effect stopped reading a thousand signals. None remained reachable after collection with the effect still mounted. The test retained another 1,000 stale computed values and verified that all their old object results could be collected. All 1,000 previous results from stopped computations were also collectible, even when disposal happened during the read. These checks cover specific retention paths.

This table isolates Bingo's general-purpose `reactive` API. Each round starts with 8 fresh sets of 1,000 records. Timing excludes data generation and DOM work. The first stage wraps only root objects. The second creates an effect per row and reads to depth 8 for the first time, creating nested proxies and subscriptions on demand. After timing, the harness changes one row and checks the subscription. It runs 3 warmups and 9 measured rounds, divides each round by 8 and reports medians per 1,000 records. The total uses the start and end times of the same round, so individual column medians may not add up to it. Arrows run from the baseline to the current build. Changes use unrounded summary values.

| Browser | Root proxies (ms) | First read and subscription (ms) | Total (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 0.175 → 0.132 | 1.776 → 1.319 | 2.693 → 1.489 | -44.7% |
| Firefox | 0.245 → 0.268 | 2.290 → 2.320 | 2.605 → 2.703 | +3.7% |
| WebKit | 0.125 → 0.125 | 1.000 → 0.875 | 1.250 → 1.125 | -10.0% |

### Sample variability

The ranges below are the 25th to 75th percentiles of individual rounds in milliseconds, using nearest ranks. They describe one local run. They are not confidence intervals. Allocation, garbage collection and coarse timers can affect short measurements.

| Browser | Proxy total before | Proxy total after | First tree mount before | First tree mount after |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 1.636–3.041 | 1.442–2.853 | 1.615–1.700 | 1.675–1.780 |
| Firefox | 2.367–4.090 | 2.453–3.590 | 2.420–2.780 | 2.520–3.300 |
| WebKit | 1.000–1.375 | 1.000–1.500 | 2.000–2.000 | 2.000–2.000 |

## Paired check for form input and proxy setup

A [second experiment](../scripts/bench-inputs.mjs) alternates the baseline and current builds after three warmups. Each build has a separate document. Each row reports medians from 12 measured rounds per build. Negative changes mean less time. See the [raw measurements, versions and bundle hashes](../benchmarks/results/inputs.json).

- **Input** uses a single mounted form with 1,000 fields per build. Each round sends 3,000 bubbling input events in three full sweeps. Every event changes the validation result. The timer includes the native setter, dispatch, state change, validation and flush. After each round the test checks all fields, their messages and node identities. The shorter main suite alternates filling and clearing one field before moving to another. Treat the paired timings as a separate workload.
- **Setup** uses eight fresh groups of 1,000 objects per round, including the first read and subscription at depth eight. The result is normalized to 1,000 objects. The two runs can disagree because of allocation and collection timing. Compare the direction and scale before interpreting a small change.

| Browser | Input before → after (µs) | Change | Setup before → after (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 1.57 → 1.48 | −5.7% | 1.851 → 1.860 | +0.5% |
| Firefox | 11.11 → 10.52 | −5.3% | 2.912 → 2.691 | −7.6% |
| WebKit | 4.67 → 4.83 | +3.6% | 1.250 → 1.250 | 0.0% |

### Variation across paired rounds

The table above compares two medians. The table below compares each round with its counterpart, then takes the median of the 12 percentage changes. The two calculations can differ. A faster round means the current build took less time. Sub-microsecond differences can fall below useful precision. The counts describe these samples only.

| Browser | Faster input rounds | Median input change | Faster setup rounds | Median setup change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 8 / 12 | -1.6% | 6 / 12 | +1.1% |
| Firefox | 9 / 12 | -5.2% | 9 / 12 | -5.7% |
| WebKit | 5 / 12 | +7.1% | 6 / 12 | 0.0% |

### Firefox form repeat at the original workload

A separate [Firefox repeat](../benchmarks/results/firefox-form-repeat.json) used the main workload with all six implementations. The numbers below compare the baseline with the current build. Each input includes dispatch and validation. The layout measurement also forces the browser to recalculate the page layout.

| Measurement | Main run | Isolated repeat |
| --- | ---: | ---: |
| First mount (ms) | 7.889 → 7.903 | 8.163 → 7.926 |
| One input (µs) | 14.55 → 14.83 | 15.15 → 15.21 |
| One input with layout (ms) | 1.760 → 1.733 | 1.746 → 1.720 |

### WebKit input phase and order check

The three full sweeps in a round leave all fields in the opposite state. In the original 12 rounds, alternating the build order every round also tied it to which sweep came first. The current build ran faster in five of six fill-first rounds and slower in all six clear-first rounds. To separate those factors, the [follow-up](../scripts/bench-inputs.mjs) keeps one build order for two consecutive rounds, then swaps it for the next two. Each build therefore runs first six times in each phase. The same scripts and validation checks cover **144,000 additional events**.

Each phase reports its median time per committed input across 12 rounds. The final row uses the median of 12 adjacent two-round averages, giving equal weight to filling and clearing. The [raw measurements](../benchmarks/results/webkit-input-order.json) include all 24 orders. Differences below a single timer tick per 3,000 events warrant caution.

| Sweep sequence | Before µs | After µs | Change |
| --- | ---: | ---: | ---: |
| Clear, fill, clear | 5.33 | 5.33 | 0.0% |
| Fill, clear, fill | 4.33 | 4.33 | 0.0% |
| Both phases per pair | 4.83 | 4.83 | 0.0% |

## Component calls and subscription creation

The [isolated workload](../benchmarks/browsers/setup-bingo.jsx) starts with 32,768 signals. One trial calls a parameterless local JSX component 524,288 times inside a parent effect. Each call reads one signal and adds the result to a typed array. A separate trial creates one effect per signal, including its first read, subscription and output write. The harness checks every result, changes a signal to verify tracking boundaries and checks disposal outside the timer. Neither test creates DOM nodes or proxies. These figures include loop and output costs. They cannot be subtracted from a tree mount to attribute the rest of its cost.

The [runner](../scripts/bench-setup.mjs) warms each build four times and alternates their order over 12 measured rounds per engine. Entries show the median trial time normalized to **µs per 1,000 operations**. Short loops are sensitive to timer resolution, garbage collection and compiler warmup. See [samples and bundle hashes](../benchmarks/results/setup.json).

| Browser | Component calls before → after | Change | Effect creation before → after | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 9.88 → 7.62 | -22.9% | 43.41 → 47.23 | 8.8% |
| Firefox | 17.20 → 15.77 | -8.3% | 225.83 → 258.18 | 14.3% |
| WebKit | 7.63 → 5.72 | -25.0% | 61.04 → 61.04 | 0.0% |

## Retained subscription memory

This [standalone memory check](../scripts/bench-subscriptions.mjs) uses Node v24.16.0 with garbage collection exposed. Each build observes 10,000 records and holds one effect per record. Data creation precedes the baseline measurement. The test collects twice before each heap reading, verifies a live update, then disposes the root. Two warmups precede six alternating samples per build. The [recorded medians](../benchmarks/results/subscriptions.json) include live proxies, dependencies and effects. This is a JS heap test without a DOM. Browser process RSS and Chrome's mounted-page heap appear separately below.

| Pattern | Before MiB | After MiB | Change |
| --- | ---: | ---: | ---: |
| Two values | 3.93 | 3.93 | 0.0% |
| Two values and a membership check | 6.45 | 6.45 | 0.0% |
| Three values | 8.13 | 8.14 | 0.1% |
| One eight-level path | 9.50 | 9.50 | 0.0% |

## Frame scheduling

The optional [frame entry point](frame.md) splits an explicit, interruptible loop into slices with a default budget of 4 ms. A slice can overrun when a work item or the final flush takes a long time. The [browser smoke test](../scripts/frame-smoke.mjs) checks intermediate visible state, the final DOM against a synchronous reference, abort and disposal in all three engines. The comparative FPS tests below keep the synchronous workload identical for all implementations. They never defer a portion of Bingo's work to improve the reported frame rate.

The [scheduler](../packages/scheduler/src/index.ts) reuses a pending microtask across synchronous flushes and shares its promise with all callers waiting for the next tick. It allocates an error list only when a job fails. Each explicit flush still commits immediately. Direct string inputs inspect the current value without subscribing an enclosing effect. They notify validation and peer controls while skipping the control that already displays the exact value. Previously queued writes, numeric conversion and custom setters retain their respective update paths.

The default core bundle is 5,103 bytes gzipped, down from 5,105 bytes at the baseline. The optional frame entry and store are separate.

## Reading the tables

| Scenario | Initial mount | One local update | Work per loaded frame |
| --- | --- | --- | --- |
| Component tree | Six levels, four children per branch, 341 branches and 1,024 leaves | Change 1 leaf at a fixed stride | 128 independent updates |
| Deep reactivity | 1,000 records and their text nodes | Change a value at depth 8 in 50 records | 12 batches, 600 changes total |
| Large form | 1,000 inputs and validation messages | Write one field with the native setter, dispatch a bubbling input event and validate | 12 input events |

- **First and warm mounts** both end at DOM commit. The layout column extends the first mount through layout. Updates are mean times for a single warm operation in microseconds. Lower times are better.
- **RSS** is the total increase in page process memory with **5 copies** mounted at once. The JS heap figure is the increase after collection with **one copy** mounted in Chrome only. Both use MiB. They cover different memory and use different baselines, so subtracting one from the other is invalid.
- **Loaded and idle FPS** measure animation frame callback frequency. P95 is the frame interval under load, and slow frames are a percentage. Compare loaded FPS with the idle reference in the same row before interpreting slow frames and P95.

**Work ms** is the median elapsed time from the animation frame callback to the end of that frame's updates, including each framework's flush. Layout and paint after the updates fall outside this timer. When the callback rate is already near the idle rate, work time can still differ substantially. WebKit sometimes reports 0 ms because the work finishes within one clock tick.

## Component tree

### Chrome - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.869 | 2.268 | 0.449 | 0.17 | 15.84 | 0.05 | 60.0 | 59.8 | 0.09 | 17.98 | 0.0 |
| **Bingo** | 1.727 | 3.146 | 0.601 | 0.28 | 17.94 | 0.18 | 60.0 | 60.0 | 0.38 | 18.02 | 1.1 |
| Bingo baseline | 1.663 | 3.071 | 0.604 | 0.35 | 17.89 | 0.18 | 60.0 | 59.9 | 0.24 | 18.05 | 0.0 |
| React | 4.494 | 5.917 | 0.701 | 4.56 | 23.00 | 0.50 | 60.0 | 59.9 | 1.46 | 18.21 | 0.0 |
| Vue | 6.399 | 7.851 | 1.537 | 0.60 | 42.55 | 1.97 | 60.0 | 60.1 | 0.34 | 18.21 | 0.0 |
| Solid | 2.144 | 3.567 | 0.658 | 0.50 | 22.16 | 0.55 | 59.9 | 60.0 | 0.24 | 18.17 | 0.0 |

### Firefox - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.114 | 2.903 | 0.669 | 0.33 | 8.25 | 59.9 | 60.2 | 0.37 | 24.20 | 1.1 |
| **Bingo** | 2.760 | 4.617 | 0.826 | 5.48 | 11.84 | 60.1 | 60.2 | 1.82 | 24.04 | 1.1 |
| Bingo baseline | 2.609 | 4.380 | 0.829 | 5.78 | 12.05 | 60.0 | 60.5 | 1.64 | 24.06 | 0.0 |
| React | 5.766 | 7.703 | 1.580 | 15.73 | 18.19 | 59.9 | 60.1 | 3.15 | 24.10 | 1.1 |
| Vue | 13.337 | 15.211 | 5.037 | 6.94 | 40.89 | 59.9 | 60.6 | 2.13 | 24.04 | 8.9 |
| Solid | 3.586 | 5.380 | 1.140 | 0.81 | 17.06 | 59.9 | 60.5 | 0.60 | 24.22 | 3.3 |

### WebKit - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.000 | 4.000 | 1.000 | 0.31 | 16.58 | 60.0 | 59.9 | 0.00 | 17.00 | 0.0 |
| **Bingo** | 2.000 | 5.429 | 1.000 | 0.38 | 23.69 | 60.0 | 60.0 | 0.00 | 18.00 | 0.0 |
| Bingo baseline | 2.000 | 5.143 | 1.429 | 0.38 | 24.05 | 60.0 | 60.0 | 0.00 | 18.00 | 0.0 |
| React | 3.000 | 7.000 | 1.000 | 4.19 | 35.33 | 60.0 | 60.0 | 1.00 | 18.00 | 0.0 |
| Vue | 7.000 | 10.571 | 3.143 | 1.26 | 61.73 | 60.0 | 60.0 | 1.00 | 17.00 | 0.0 |
| Solid | 2.000 | 5.286 | 1.000 | 0.56 | 30.02 | 60.0 | 60.0 | 0.00 | 18.00 | 0.0 |

## Deep reactivity

### Chrome - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.641 | 1.727 | 0.358 | 7.47 | 17.19 | 0.16 | 60.0 | 60.0 | 0.20 | 17.84 | 0.0 |
| **Bingo** | 2.887 | 4.013 | 2.265 | 43.57 | 26.16 | 0.66 | 60.0 | 59.9 | 0.80 | 18.14 | 0.0 |
| Bingo baseline | 2.937 | 4.061 | 2.273 | 41.59 | 25.89 | 0.66 | 60.0 | 60.0 | 1.01 | 18.22 | 0.0 |
| React | 4.425 | 5.541 | 0.525 | 133.33 | 23.41 | 0.48 | 60.0 | 60.1 | 2.57 | 17.98 | 0.0 |
| Vue | 9.300 | 10.495 | 4.146 | 98.64 | 54.73 | 3.15 | 60.1 | 60.0 | 2.04 | 18.09 | 0.0 |
| Solid | 9.284 | 10.410 | 6.166 | 92.85 | 52.44 | 3.21 | 60.0 | 59.7 | 1.95 | 18.09 | 0.0 |

### Firefox - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.723 | 1.980 | 0.469 | 7.64 | 9.75 | 60.0 | 60.1 | 0.35 | 22.62 | 1.1 |
| **Bingo** | 7.186 | 8.497 | 3.620 | 62.23 | 23.89 | 60.2 | 60.1 | 1.50 | 24.04 | 0.0 |
| Bingo baseline | 7.340 | 8.623 | 3.880 | 65.61 | 23.61 | 60.1 | 60.4 | 1.77 | 23.86 | 0.0 |
| React | 4.566 | 5.900 | 1.291 | 272.68 | 20.16 | 60.0 | 59.9 | 4.41 | 22.62 | 2.2 |
| Vue | 17.177 | 18.483 | 10.477 | 165.84 | 60.53 | 60.0 | 60.5 | 4.32 | 22.56 | 3.3 |
| Solid | 15.157 | 16.483 | 10.643 | 92.64 | 58.63 | 59.9 | 59.8 | 2.36 | 24.04 | 3.3 |

### WebKit - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.000 | 3.000 | 0.857 | 6.25 | 11.86 | 60.0 | 60.2 | 0.00 | 17.00 | 0.0 |
| **Bingo** | 3.000 | 5.429 | 2.143 | 28.57 | 37.20 | 60.0 | 60.2 | 0.00 | 17.00 | 0.0 |
| Bingo baseline | 3.429 | 5.571 | 2.429 | 26.79 | 36.81 | 60.0 | 59.9 | 0.00 | 17.00 | 0.0 |
| React | 2.857 | 5.000 | 1.286 | 142.86 | 28.47 | 60.0 | 59.9 | 1.00 | 18.00 | 0.0 |
| Vue | 8.429 | 10.571 | 5.714 | 106.25 | 76.44 | 60.0 | 60.0 | 2.00 | 18.00 | 0.0 |
| Solid | 8.571 | 10.714 | 6.286 | 98.21 | 67.19 | 60.0 | 60.0 | 1.00 | 17.00 | 0.0 |

## Large form

### Chrome - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.100 | 6.381 | 0.924 | 2.17 | 35.94 | 0.05 | 60.0 | 60.0 | 0.06 | 18.14 | 0.0 |
| **Bingo** | 3.006 | 8.121 | 1.482 | 1.75 | 41.91 | 0.27 | 60.0 | 59.7 | 0.09 | 18.14 | 0.0 |
| Bingo baseline | 2.983 | 8.169 | 1.435 | 1.81 | 41.80 | 0.27 | 60.0 | 60.0 | 0.07 | 18.30 | 0.0 |
| React | 17.587 | 22.801 | 14.101 | 59.28 | 53.02 | 1.32 | 60.1 | 59.8 | 1.05 | 18.23 | 0.0 |
| Vue | 18.801 | 23.841 | 15.531 | 2.76 | 61.72 | 1.92 | 60.0 | 60.0 | 0.11 | 17.98 | 0.0 |
| Solid | 12.957 | 18.045 | 13.099 | 3.42 | 43.20 | 0.77 | 60.0 | 60.0 | 0.12 | 18.17 | 0.0 |

### Firefox - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 3.237 | 18.137 | 2.963 | 8.28 | 65.59 | 60.1 | 59.8 | 0.28 | 24.08 | 4.4 |
| **Bingo** | 7.903 | 22.800 | 5.457 | 14.83 | 72.97 | 60.0 | 59.5 | 0.38 | 24.12 | 3.3 |
| Bingo baseline | 7.889 | 22.783 | 5.534 | 14.55 | 72.91 | 60.1 | 60.2 | 0.40 | 22.50 | 1.1 |
| React | 15.597 | 30.874 | 10.611 | 121.14 | 87.84 | 60.1 | 60.0 | 1.86 | 24.08 | 1.1 |
| Vue | 22.826 | 38.123 | 17.089 | 21.49 | 99.08 | 59.5 | 59.9 | 0.50 | 25.76 | 5.6 |
| Solid | 5.986 | 21.460 | 3.283 | 11.56 | 74.28 | 60.0 | 60.0 | 0.34 | 24.10 | 3.3 |

### WebKit - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 8.143 | 20.429 | 8.000 | 3.13 | 50.39 | 47.6 | 60.0 | 0.00 | 23.00 | 0.0 |
| **Bingo** | 10.571 | 22.571 | 9.429 | 3.13 | 70.39 | 46.9 | 60.2 | 0.00 | 25.00 | 3.3 |
| Bingo baseline | 10.857 | 22.571 | 9.286 | 3.57 | 70.47 | 46.2 | 60.0 | 0.00 | 24.00 | 1.1 |
| React | 15.571 | 27.429 | 13.000 | 64.73 | 84.17 | 43.5 | 60.0 | 1.00 | 26.00 | 8.9 |
| Vue | 22.714 | 34.143 | 18.000 | 8.04 | 104.22 | 47.1 | 60.0 | 0.00 | 24.00 | 0.0 |
| Solid | 13.714 | 25.571 | 11.857 | 5.80 | 64.05 | 46.6 | 60.0 | 0.00 | 24.00 | 2.2 |

## Firefox tree repeat

We repeated all six implementations with the same workload to check the variation in Firefox frame intervals. The main table keeps the first run. The longest interval in the first run was 25.74 ms for Vanilla JS. An individual delay cannot be attributed to a framework from these measurements alone.

| Implementation | First FPS | First P95 ms | First slow % | Repeat FPS | Repeat P95 ms | Repeat slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 59.9 | 24.20 | 1.1 | 59.9 | 24.20 | 6.7 |
| **Bingo** | 60.1 | 24.04 | 1.1 | 59.9 | 25.32 | 5.6 |
| Bingo baseline | 60.0 | 24.06 | 0.0 | 60.1 | 24.06 | 3.3 |
| React | 59.9 | 24.10 | 1.1 | 57.8 | 24.06 | 1.1 |
| Vue | 59.9 | 24.04 | 8.9 | 59.9 | 24.08 | 3.3 |
| Solid | 59.9 | 24.22 | 3.3 | 60.0 | 24.00 | 1.1 |

Run `npm run bench:firefox-tree` after the full benchmark to save a separate [summary](../benchmarks/results/firefox-tree-repeat.json) and [raw observations](../benchmarks/results/firefox-tree-repeat-samples.json). The playground displays a repeat only when it matches the main run.

## Firefox form repeat

We repeated all six implementations with the same workload to check the variation in Firefox frame intervals. The main table keeps the first run. The longest interval in the first run was 31.72 ms for Vue. An individual delay cannot be attributed to a framework from these measurements alone.

| Implementation | First FPS | First P95 ms | First slow % | Repeat FPS | Repeat P95 ms | Repeat slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 60.1 | 24.08 | 4.4 | 59.9 | 24.06 | 1.1 |
| **Bingo** | 60.0 | 24.12 | 3.3 | 60.1 | 24.08 | 2.2 |
| Bingo baseline | 60.1 | 22.50 | 1.1 | 57.5 | 24.04 | 2.2 |
| React | 60.1 | 24.08 | 1.1 | 59.8 | 24.08 | 1.1 |
| Vue | 59.5 | 25.76 | 5.6 | 56.8 | 25.56 | 6.7 |
| Solid | 60.0 | 24.10 | 3.3 | 60.0 | 20.98 | 3.3 |

Run `npm run bench:firefox-form` after the full benchmark to save a separate [summary](../benchmarks/results/firefox-form-repeat.json) and [raw observations](../benchmarks/results/firefox-form-repeat-samples.json). The playground displays a repeat only when it matches the main run.

## Firefox frame stability over six runs

An [independent repeatability study](../scripts/bench-frame-jitter.mjs) uses the production tree bundles and the same foreground frame loop as the main test. Six orders balance both position and adjacent pairs of implementations. Each trial starts on a fresh page, checks the tree, warms the application, records 24 idle intervals and then measures 90 loaded intervals with 128 committed updates each. These **3,240 additional loaded intervals** are separate from the main run and its single Firefox repeat.

Median FPS is the median of the six trial rates. Worst FPS is the lowest trial rate. P95 and work columns also summarize individual trials, so their worst values can come from different rounds. Work is the time to run the updates and flush them. Slow intervals exceed 1.5 times the trial’s median idle interval. A stall can also reflect browser scheduling, garbage collection or other machine activity. See the [raw intervals and workload timings](../benchmarks/results/frame-jitter.json).

| Implementation | Idle FPS | Median FPS | Worst FPS | Work ms | Median P95 ms | Worst P95 ms | Longest ms | Slow intervals | Runs with slow intervals |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 60.0 | 59.9 | 57.1 | 0.36 | 24.13 | 24.74 | 98.56 | 16 / 540 | 6 / 6 |
| **Bingo** | 60.2 | 60.0 | 59.8 | 1.73 | 24.06 | 24.08 | 25.58 | 10 / 540 | 4 / 6 |
| Bingo baseline | 60.1 | 60.0 | 59.3 | 1.81 | 24.05 | 24.06 | 39.80 | 10 / 540 | 5 / 6 |
| React | 60.0 | 60.0 | 59.8 | 3.32 | 24.07 | 25.56 | 25.66 | 15 / 540 | 6 / 6 |
| Vue | 60.2 | 60.0 | 59.8 | 2.07 | 24.02 | 24.08 | 25.58 | 12 / 540 | 5 / 6 |
| Solid | 59.7 | 59.9 | 59.8 | 0.78 | 24.19 | 24.36 | 26.60 | 29 / 540 | 5 / 6 |

## Reproducing the results

Run these commands from the project root. For a fresh setup, follow the [README](../README.md) to install dependencies and install browsers matching your Playwright version.

```sh
pnpm exec playwright install chromium firefox webkit
npm run bench:browsers
npm run bench:deep-updates
npm run bench:templates
npm run bench:inputs
npm run bench:webkit-input
npm run bench:tree
npm run bench:setup
npm run bench:subscriptions
npm run bench:firefox-form
npm run bench:firefox-tree
npm run bench:frames
npm run bench:branches
npm run verify:frames
npm run verify:branches
npm run verify:browsers
npm run verify:optimizations
npm run verify:inputs
npm run verify:webkit-input
npm run verify:tree
npm run verify:setup
npm run verify:subscriptions
npm run test:frames
npm run dev
```

Open the local URL printed by Vite and select **Benchmarks → Browsers**. The page reads the [summary](../benchmarks/results/browsers.json). The verifier recomputes timings, memory, frame rates and P95 from the [raw samples](../benchmarks/results/browsers-samples.json) and checks versions, sample counts and values. This document records the historical run. Rerunning the benchmark refreshes the JSON files and the page.

- `npm run bench:browsers -- --quick` checks the environment with fewer samples.
- `npm run bench:browsers -- --browser=chrome --scene=tree --only=before,bingo` runs only the specified combinations. Browser options are `chrome,firefox,webkit`, scenarios are `tree,deep,form`, and implementations are `native,before,bingo,react,vue,solid`. Filtered and quick runs write only to `test-results/browsers/`.
- `npm run bench:browsers -- --resume` continues from a full-run checkpoint when the configuration, build, browser versions and measurement code match. The runner saves a checkpoint only after completing each group. Avoid running other benchmarks at the same time.
- `npm run test:retention` checks release paths in Node. `npm run check` also covers types, unit tests, core size, data consistency, the production build and interactions at desktop and mobile widths.

### How the metrics are calculated

1. **First mount.** Each group navigates to 11 fresh documents. Timing starts after the production script loads and includes application data creation, state initialization, component execution and DOM commit. The layout column extends to reading the container height. Both exclude script download, browser startup and paint. For each column, discard the 2 smallest and 2 largest samples and average the middle 7. The result covers only part of the time from opening a page to being able to use it.
2. **Warm performance.** Each group runs 3 warmups and 9 measured rounds. A round commits 4,096 tree updates, 160 deep update batches or 320 form inputs in sequence. Divide elapsed time by the operation count. Separate loops include layout for 160, 24 and 24 updates respectively. Discard each metric's highest and lowest round, then average the rest. If the trimmed mean is zero, use the mean of all samples. The interactive page also lists updates with layout and unmount times. Microsecond averages can fall below one clock tick. Treat small differences cautiously, especially in WebKit.
3. **Frame rates.** A visible foreground page in a headless browser records 24 idle frame intervals. After mount it warms up for 8 frames and records 90 consecutive intervals under load. `performance.now()` timestamps successive `requestAnimationFrame` callbacks. Every update waits for the implementation to commit, and the last iteration waits for the next callback too. FPS equals 1,000 divided by the mean interval in milliseconds. P95 is the 86th sorted interval. Slow frames exceed 1.5 times the group's median idle interval. Browser scheduling and the environment affect callback frequency. It cannot establish how many frames reached the display. Near the idle ceiling, similar frame rates can hide differences in CPU time.
4. **Page process RSS.** On macOS, the runner opens a separate page and uses a brief burst of CPU activity to identify its renderer. It excludes pre-existing processes and rechecks the PID after measurement. After the production script loads, it takes 3 baseline readings, mounts 5 copies of the same workload, triggers layout and takes 3 more readings. It subtracts the two medians and reports the median difference across 3 rounds. Collection is never forced. The combined increase for 5 copies reflects DOM memory, the runtime, caches and shared pages. It cannot establish the net cost per copy, peak usage or total browser memory. Other operating systems skip this measurement by default.
5. **Single-copy JS heap.** Only Chrome supplies this measurement via CDP. The runner warms up a separate page, unmounts it, forces collection and takes a baseline. It then mounts 1 copy, triggers layout and collection, and reads `Runtime.getHeapUsage().usedSize`. The result is the median difference across 3 rounds. Firefox and WebKit lack comparable figures, shown as dashes on the interactive page. This run measures the increase on mount. See the [previous report](complex-performance.md) for repeated mounts and sustained updates.
6. **Correctness.** Each group separately checks 24 steps with the same data and operation sequence, validating tree shape, all values, element identity and unmount behavior. Frame tests also check the last batch of outputs. The starting implementation rotates across scenarios and engines. These samples come from one run on a single machine, with no statistical significance test. Compare implementations within the same engine and scenario. Avoid ranking them by absolute values across browsers.

### Implementations and baseline

The [runner](../scripts/browsers.mjs) uses the [production build configuration](../scripts/bench-browser.mjs). Each implementation loads only its own runtime code. The [workload measurements](../benchmarks/browsers/harness.js), [proxy microbenchmark](../benchmarks/browsers/proxy.js) and [memory sampling](../scripts/renderer-memory.mjs) run independently. Page requests are intercepted locally and load no remote resources.

- [Native JS](../benchmarks/complex/native.js) keeps node references, writes text directly and uses event delegation for the form.
- [Bingo](../benchmarks/complex/bingo.jsx) commits with JSX, signals, general-purpose `reactive` and `flushSync`. The baseline freezes the [compiler](../benchmarks/browsers/baseline-compiler.js) and [runtime](../benchmarks/browsers/baseline-runtime.js) from the start of this round. Both versions run the same test application and track full property paths. Neither switches to whole-record subscriptions with `mutable`.
- [React](../benchmarks/complex/react.jsx) uses `memo`, immutable path copying, field-local state and `flushSync`.
- [Vue](../benchmarks/complex/vue.js) uses render functions, `ref`, `reactive` and `nextTick`.
- [Solid](../benchmarks/complex/solid.jsx) uses the official Babel preset, `createSignal`, `createStore` and `batch`.

The tables compare the resources these specific implementations used for the same visible work. The tests exclude routing, asynchronous requests, server-side rendering, physical keyboard input, input methods and complex styling.
