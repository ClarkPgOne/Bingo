# Bingo performance, memory and frame rates across browsers

This report covers the December 14, 2026 run on an Apple M2 Pro with macOS 15.7.7 (arm64) and Playwright 1.55.1. The browsers were Chrome 158.0.8127.108, Firefox 141.0 and WebKit 26.0. Playwright uses an automated WebKit build, so these results cannot stand in for release Safari. All implementations used production builds in a 1,280 × 800 viewport. The comparisons were native JS, React 19.3.1, Vue 3.5.47 and Solid 1.9.21.

The baseline is the [previous build, c1d7eca](https://github.com/ClarkPgOne/Bingo/commit/c1d7ecaf24477710e2d2b3aca14c461d4a0352c5). The main tests use identical JSX, form validation strings, data generators and update sequences for both builds. The older report and its samples remain available [at that commit](https://github.com/ClarkPgOne/Bingo/blob/c1d7ecaf24477710e2d2b3aca14c461d4a0352c5/docs/browser-performance.md).

## Findings

- **Component tree.** First mount took 1.90× the native time in Chrome, 2.45× in Firefox and 2.00× in WebKit. All three missed the 1.5× target. Compared with the previous build, Chrome took 4.9% less time, Firefox changed by less than 1% and WebKit was unchanged. Bingo finished ahead of React and Vue in all three engines. It was faster than Solid in Chrome and Firefox and tied it at WebKit’s timer resolution.
- **Cloning.** Inlining three small local components made a single clone per card possible. First mount of 1,000 cards took 19.4%, 26.6% and 28.6% less time in Chrome, Firefox and WebKit. The dynamic recursive tree above cannot use a single clone for its data-dependent branches.
- **Proxy setup.** In Firefox, wrapping 1,000 records and subscribing to an eight-level path took 3.20 → 2.98 ms in the main test and 3.96 → 3.15 ms in the alternating test. The first read and subscription account for the main improvement. Creating root proxies alone took longer in the main test. The Chrome total fell 35.2% in the main run but rose 7.5% in the alternating test. WebKit took about 8% longer in both.
- **Form input.** In Firefox, the short test improved from 17.30 to 16.00 µs per event. The longer sweeps were nearly unchanged at 11.90 → 11.91 µs. Repeating the main workload gave 16.82 → 16.87 µs. The results do not establish a consistent input speedup. Chrome took 1.9% longer in the short test and 3.0% less time on the longer sweeps. WebKit took 25.0% longer in the short test and 3.6% longer on the sweeps. First mount of the form was 1.4–2.2% slower across browsers.
- **Nested writes.** Bingo completed a 50-write batch faster than React, Vue and Solid in every browser. Compared with the previous Bingo build, Firefox took 13.0% longer in the main test and 5.7% longer in the 12-round test. Chrome was within 2% in either direction and WebKit was unchanged in both. WebKit also took 14.3% longer to mount the deep workload.
- **Memory.** The five-copy RSS increase for the tree fell by 1.5–4.2%. It stayed above native JS and below the other three frameworks in each engine. For deep reactivity, RSS fell 10.0% in Chrome and 8.6% in Firefox but rose 1.6% in WebKit. In a separate Node.js heap test with 10,000 live rows, memory fell 7.0–38.6% across four access patterns.
- **Frame rates.** The tree ran near 60 FPS in Chrome and WebKit. Firefox recorded 103.5 FPS for Bingo and 120.0 FPS at idle. The repeat reached 120.0 FPS. Of the eight slow intervals for Bingo, the longest took 46.78 ms, including 0.84 ms of timed updates. Another took 38.68 ms, including 22.62 ms of updates. The measurements do not isolate the cause of either delay. On the WebKit form, Bingo recorded 46.0 FPS and native JS 45.5 FPS.

## First mount versus the 1.5× target

The target uses time through DOM commit in a fresh document. The [compiler](../packages/compiler/src/props.ts) can now pass a stable value directly into a private component when its first statement copies the only prop. This avoids allocating a props object on each recursive call. The collection and its structure are dynamic, so the renderer still sets up subscriptions, observes changes to the child list and tears down removed branches. Layout-inclusive times, warm mounts and the separate card workload do not count toward this target.

| Browser | Native JS (ms) | Before → after (ms) | Change | Bingo / native | 1.5× limit (ms) | Over limit (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome | 0.880 | 1.761 → 1.676 | -4.9% | 1.90× | 1.320 | 0.356 |
| Firefox | 1.174 | 2.883 → 2.874 | -0.3% | 2.45× | 1.761 | 1.113 |
| WebKit | 1.000 | 2.000 → 2.000 | 0.0% | 2.00× | 1.500 | 0.500 |

### Order-balanced first mount check

The full run samples each implementation in a block. A [second run](../scripts/bench-tree.mjs) uses the same model, code, viewport and mount timer in 270 new documents. Native JS and both Bingo builds appear in each of the six possible orders five times per browser. We ran 30 rounds per build and checked tree shape, element identity, updates and disposal after the timed mount. These are **medians**, while the main run reports trimmed means. Both results are retained. [Raw trials](../benchmarks/results/tree.json) include the order and bundle hashes.

| Browser | Native ms | Before ms | After ms | Change | After / native |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 0.852 | 1.790 | 1.737 | -2.9% | 2.04× |
| Firefox | 1.240 | 2.670 | 2.690 | 0.7% | 2.17× |
| WebKit | 1.000 | 2.000 | 2.000 | 0.0% | 2.00× |

## Checking the nested update regression

The main comparison below measures single batches of 50 writes through the general-purpose proxy. A [separate longer test](../scripts/bench-deep-updates.mjs) also runs the compiler and runtime from before the regression, preserved in the first commit as the previous benchmark baseline. All three versions use the same mounted DOM, 1,000 records and eight-level property path. The driver rotates their order across 12 rounds. Each fresh document warms up for 1,920 batches and times the next 640, then validates every final value and disposes the view. The table reports the median of the 12 per-batch means. Changes below a few percent are sensitive to machine load and timer granularity. Negative changes mean less time. See the [individual rounds and build hashes](../benchmarks/results/deep-updates.json).

| Browser | Pre-regression (µs) | Baseline (µs) | Current (µs) | vs. baseline | vs. pre-regression |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 40.97 | 40.63 | 39.88 | -1.9% | -2.7% |
| Firefox | 68.77 | 64.91 | 68.61 | +5.7% | -0.2% |
| WebKit | 26.56 | 26.56 | 26.56 | 0.0% | 0.0% |

## Template cloning in a repeated layout

A [separate workload](../scripts/bench-templates.mjs) mounts 1,000 inventory cards with two live text fields and three local components for the category, warehouse and location. Both builds run the same source. This version of the workload splits the static labels into separate components, so the absolute timings are specific to this test. The [inlining pass](../packages/compiler/src/inline.ts) merges eligible components into one parent template. A deep clone creates the entire article and the runtime attaches the two live bindings at known paths. The baseline clones smaller fragments separately. A bare leaf still creates its text node directly. This test verifies 1,000 independent card clones, six isolated updates, and 2,000 writes after disposal. Instrumentation runs in a separate document. The two builds alternate over 11 fresh documents each. The table shows median DOM commit times for the first mount and for a subsequent mount after three additional warmups. [Raw samples](../benchmarks/results/templates.json) include bundle hashes.

| Browser | First, before → after (ms) | Change | Warm, before → after (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 4.515 → 3.640 | -19.4% | 2.880 → 2.380 | -17.4% |
| Firefox | 8.800 → 6.460 | -26.6% | 5.520 → 4.580 | -17.0% |
| WebKit | 7.000 → 5.000 | -28.6% | 5.000 → 4.000 | -20.0% |

## General-purpose proxy initialization

The [store](../packages/store/src/deep.ts) uses the handler itself for the first subscription. It caches a child after repeated access to a configurable data property. A second field or a single membership check uses a small subscription slot. Maps appear only when several active keys require them. Stale computed values now drop their cached result and inputs immediately. Cleanup callbacks still run on the next read or disposal. The [retention checks](../scripts/retention.mjs) found zero old payloads reachable in 1,000 lazy computations and zero of 5,000 objects reachable in the shared-computation test. A separate effect stopped reading a thousand signals. None remained reachable after collection with the effect still mounted. The test retained another 1,000 stale computed values and verified that all their old object results could be collected. All 1,000 previous results from stopped computations were also collectible, even when disposal happened during the read. These checks cover specific retention paths.

This table isolates Bingo's general-purpose `reactive` API. Each round starts with 8 fresh sets of 1,000 records. Timing excludes data generation and DOM work. The first stage wraps only root objects. The second creates an effect per row and reads to depth 8 for the first time, creating nested proxies and subscriptions on demand. After timing, the harness changes one row and checks the subscription. It runs 3 warmups and 9 measured rounds, divides each round by 8 and reports medians per 1,000 records. The total uses the start and end times of the same round, so individual column medians may not add up to it. Arrows run from baseline to optimized results. Changes use unrounded summary values.

| Browser | Root proxies (ms) | First read and subscription (ms) | Total (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 0.135 → 0.134 | 1.742 → 1.353 | 2.316 → 1.500 | -35.2% |
| Firefox | 0.287 → 0.328 | 2.837 → 2.563 | 3.200 → 2.980 | -6.9% |
| WebKit | 0.125 → 0.250 | 1.375 → 1.375 | 1.625 → 1.750 | +7.7% |

### Sample variability

The ranges below are the 25th to 75th percentiles of individual rounds in milliseconds, using nearest ranks. They describe one local run. They are not confidence intervals. Allocation, garbage collection and coarse timers can affect short measurements.

| Browser | Proxy total before | Proxy total after | First tree mount before | First tree mount after |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 1.408–2.795 | 1.441–3.304 | 1.700–1.815 | 1.635–1.710 |
| Firefox | 3.018–3.977 | 2.725–4.290 | 2.580–3.500 | 2.660–3.200 |
| WebKit | 1.500–2.000 | 1.625–1.875 | 2.000–2.000 | 2.000–2.000 |

## Paired check for form input and proxy setup

A [second experiment](../scripts/bench-inputs.mjs) alternates the baseline and current builds after three warmups. Each build has a separate document. Each row reports medians from 12 measured rounds per build. Negative changes mean less time. See the [raw measurements, versions and bundle hashes](../benchmarks/results/inputs.json).

- **Input** uses a single mounted form with 1,000 fields per build. Each round sends 3,000 bubbling input events in three full sweeps. Every event changes the validation result. The timer includes the native setter, dispatch, state change, validation and flush. After each round the test checks all fields, their messages and node identities. The shorter main suite alternates filling and clearing one field before moving to another. Treat the paired timings as a separate workload.
- **Setup** uses eight fresh groups of 1,000 objects per round, including the first read and subscription at depth eight. The result is normalized to 1,000 objects. The two runs can disagree because of allocation and collection timing. Compare the direction and scale before interpreting a small change.

| Browser | Input before → after (µs) | Change | Setup before → after (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 1.90 → 1.85 | −3.0% | 1.934 → 2.078 | +7.5% |
| Firefox | 11.90 → 11.91 | +0.1% | 3.955 → 3.151 | −20.3% |
| WebKit | 4.67 → 4.83 | +3.6% | 1.500 → 1.625 | +8.3% |

### Variation across paired rounds

The table above compares two medians. The table below compares each round with its counterpart, then takes the median of the 12 percentage changes. The two calculations can differ. A faster round means the current build took less time. Sub-microsecond differences can fall below useful precision. The counts describe these samples only.

| Browser | Faster input rounds | Median input change | Faster setup rounds | Median setup change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 7 / 12 | -10.0% | 7 / 12 | -4.2% |
| Firefox | 7 / 12 | -1.4% | 8 / 12 | -13.1% |
| WebKit | 3 / 12 | +3.3% | 3 / 12 | +14.2% |

### Firefox form repeat at the original workload

A separate [Firefox repeat](../benchmarks/results/firefox-form-repeat.json) used the main workload with all six implementations. The numbers below compare the baseline with the current build. Each input includes dispatch and validation. The layout measurement also forces the browser to recalculate the page layout.

| Measurement | Main run | Isolated repeat |
| --- | ---: | ---: |
| First mount (ms) | 8.246 → 8.426 | 8.443 → 8.366 |
| One input (µs) | 17.30 → 16.00 | 16.82 → 16.87 |
| One input with layout (ms) | 1.808 → 1.808 | 1.821 → 1.823 |

## Retained subscription memory

This [standalone memory check](../scripts/bench-subscriptions.mjs) uses Node v24.16.0 with garbage collection exposed. Each build observes 10,000 records and holds one effect per record. Data creation precedes the baseline measurement. The test collects twice before each heap reading, verifies a live update, then disposes the root. Two warmups precede six alternating samples per build. The [recorded medians](../benchmarks/results/subscriptions.json) include live proxies, dependencies and effects. This is a JS heap test without a DOM. Browser process RSS and Chrome's mounted-page heap appear separately below.

| Pattern | Before MiB | After MiB | Change |
| --- | ---: | ---: | ---: |
| Two values | 6.21 | 3.93 | -36.8% |
| Two values and a membership check | 10.51 | 6.45 | -38.6% |
| Three values | 8.74 | 8.13 | -7.0% |
| One eight-level path | 13.78 | 9.51 | -31.0% |

## Frame scheduling

The optional [frame entry point](frame.md) splits an explicit, interruptible loop into slices with a default budget of 4 ms. A slice can overrun when a work item or the final flush takes a long time. The [browser smoke test](../scripts/frame-smoke.mjs) checks intermediate visible state, the final DOM against a synchronous reference, abort and disposal in all three engines. The comparative FPS tests below keep the synchronous workload identical for all implementations. They never defer a portion of Bingo's work to improve the reported frame rate.

Direct string inputs now notify validation and peer controls while skipping the control that already displays the exact value. Previously queued writes, numeric conversion and custom setters retain their respective update paths.

The full default core bundle is 5,105 bytes gzipped, up from 5,016 bytes at the baseline. The optional frame entry and store are separate.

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
| Vanilla JS | 0.880 | 2.304 | 0.435 | 0.17 | 15.73 | 0.05 | 60.0 | 60.0 | 0.12 | 17.45 | 0.0 |
| **Bingo** | 1.676 | 3.084 | 0.606 | 0.34 | 17.84 | 0.18 | 60.0 | 59.9 | 0.22 | 17.48 | 0.0 |
| Bingo baseline | 1.761 | 3.234 | 0.656 | 0.40 | 18.11 | 0.19 | 60.0 | 60.1 | 0.20 | 17.48 | 0.0 |
| React | 4.559 | 6.005 | 0.733 | 4.71 | 22.97 | 0.50 | 60.0 | 60.1 | 1.44 | 17.51 | 0.0 |
| Vue | 6.450 | 7.957 | 1.603 | 0.64 | 42.42 | 1.97 | 60.0 | 60.0 | 0.35 | 17.45 | 0.0 |
| Solid | 2.160 | 3.581 | 0.648 | 0.47 | 22.14 | 0.55 | 60.0 | 59.9 | 0.24 | 17.38 | 0.0 |

### Firefox - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.174 | 3.029 | 0.680 | 0.34 | 8.45 | 120.0 | 120.0 | 0.22 | 9.26 | 0.0 |
| **Bingo** | 2.874 | 4.777 | 0.931 | 6.87 | 11.97 | 103.5 | 120.0 | 1.01 | 16.14 | 8.9 |
| Bingo baseline | 2.883 | 4.763 | 0.889 | 6.60 | 12.50 | 108.0 | 120.0 | 0.95 | 9.24 | 2.2 |
| React | 5.943 | 7.949 | 1.703 | 16.63 | 18.47 | 119.9 | 120.3 | 2.51 | 9.40 | 2.2 |
| Vue | 14.434 | 16.340 | 5.583 | 7.10 | 41.36 | 122.0 | 115.2 | 1.30 | 8.78 | 1.1 |
| Solid | 3.594 | 5.531 | 1.154 | 0.78 | 17.22 | 120.0 | 119.6 | 0.48 | 9.04 | 0.0 |

### WebKit - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.000 | 4.429 | 1.000 | 0.24 | 16.52 | 60.0 | 59.9 | 0.00 | 17.00 | 0.0 |
| **Bingo** | 2.000 | 5.571 | 1.000 | 0.49 | 23.73 | 60.0 | 60.0 | 0.00 | 18.00 | 0.0 |
| Bingo baseline | 2.000 | 5.286 | 1.000 | 0.49 | 24.50 | 60.0 | 60.0 | 0.00 | 17.00 | 0.0 |
| React | 3.143 | 6.714 | 1.000 | 4.39 | 35.16 | 60.0 | 59.7 | 1.00 | 17.00 | 0.0 |
| Vue | 7.143 | 10.714 | 3.000 | 1.29 | 61.88 | 60.0 | 60.0 | 1.00 | 17.00 | 0.0 |
| Solid | 2.000 | 5.286 | 1.000 | 0.73 | 29.55 | 60.0 | 60.2 | 1.00 | 17.00 | 0.0 |

## Deep reactivity

### Chrome - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.702 | 1.872 | 0.396 | 6.94 | 17.13 | 0.16 | 60.0 | 60.1 | 0.24 | 17.59 | 0.0 |
| **Bingo** | 3.286 | 4.459 | 2.319 | 43.59 | 26.02 | 0.66 | 60.0 | 59.9 | 1.07 | 17.47 | 0.0 |
| Bingo baseline | 3.425 | 4.552 | 2.167 | 42.78 | 28.89 | 0.88 | 60.0 | 59.9 | 0.99 | 17.25 | 0.0 |
| React | 4.768 | 5.951 | 0.544 | 141.11 | 23.20 | 0.48 | 60.0 | 60.0 | 2.52 | 17.42 | 0.0 |
| Vue | 9.196 | 10.358 | 3.844 | 107.18 | 54.72 | 3.15 | 60.2 | 60.0 | 3.09 | 17.43 | 0.0 |
| Solid | 9.850 | 11.036 | 6.383 | 100.88 | 52.58 | 3.21 | 60.0 | 60.0 | 2.33 | 17.48 | 0.0 |

### Firefox - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.877 | 2.254 | 0.494 | 8.02 | 9.78 | 120.0 | 119.8 | 0.30 | 8.64 | 0.0 |
| **Bingo** | 7.874 | 9.249 | 4.226 | 68.45 | 23.69 | 120.0 | 120.0 | 1.19 | 8.80 | 0.0 |
| Bingo baseline | 8.323 | 9.729 | 4.029 | 60.59 | 25.92 | 120.0 | 120.0 | 1.29 | 9.22 | 0.0 |
| React | 5.431 | 6.906 | 1.340 | 278.36 | 19.58 | 118.7 | 120.0 | 3.46 | 10.62 | 3.3 |
| Vue | 18.386 | 19.771 | 13.069 | 208.91 | 55.25 | 119.7 | 120.4 | 3.68 | 9.00 | 0.0 |
| Solid | 17.120 | 18.540 | 11.640 | 117.88 | 56.19 | 120.0 | 119.8 | 1.90 | 9.18 | 0.0 |

### WebKit - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.714 | 2.714 | 0.571 | 7.14 | 11.69 | 60.0 | 59.9 | 0.00 | 17.00 | 0.0 |
| **Bingo** | 3.429 | 5.714 | 2.429 | 30.36 | 36.66 | 60.0 | 59.9 | 1.00 | 17.00 | 0.0 |
| Bingo baseline | 3.000 | 5.000 | 2.429 | 30.36 | 36.06 | 60.0 | 60.2 | 1.00 | 17.00 | 0.0 |
| React | 2.857 | 4.857 | 0.857 | 110.71 | 28.20 | 60.0 | 60.0 | 2.00 | 18.00 | 0.0 |
| Vue | 8.857 | 10.857 | 6.286 | 110.71 | 77.91 | 60.0 | 60.0 | 3.00 | 17.00 | 0.0 |
| Solid | 9.000 | 11.000 | 6.571 | 100.89 | 67.05 | 60.0 | 60.0 | 2.00 | 17.00 | 0.0 |

## Large form

### Chrome - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.089 | 6.258 | 0.900 | 1.52 | 35.95 | 0.05 | 60.0 | 60.1 | 0.07 | 17.43 | 0.0 |
| **Bingo** | 3.017 | 8.226 | 1.506 | 1.83 | 42.48 | 0.27 | 60.0 | 60.0 | 0.09 | 17.50 | 0.0 |
| Bingo baseline | 2.967 | 8.034 | 1.436 | 1.79 | 42.14 | 0.27 | 60.0 | 60.0 | 0.09 | 17.49 | 0.0 |
| React | 17.506 | 22.719 | 14.408 | 59.78 | 53.14 | 1.32 | 60.0 | 60.1 | 0.99 | 17.37 | 0.0 |
| Vue | 18.971 | 24.043 | 15.544 | 2.86 | 61.64 | 1.92 | 60.0 | 60.1 | 0.12 | 17.43 | 0.0 |
| Solid | 12.811 | 17.866 | 13.302 | 3.33 | 43.22 | 0.77 | 60.0 | 60.1 | 0.12 | 17.49 | 0.0 |

### Firefox - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 3.369 | 19.126 | 3.131 | 9.00 | 65.50 | 113.3 | 119.9 | 0.28 | 11.10 | 2.2 |
| **Bingo** | 8.426 | 24.263 | 5.697 | 16.00 | 72.80 | 118.4 | 120.3 | 0.34 | 10.56 | 1.1 |
| Bingo baseline | 8.246 | 23.837 | 5.571 | 17.30 | 72.88 | 118.7 | 120.0 | 0.34 | 10.74 | 0.0 |
| React | 15.877 | 31.554 | 10.689 | 128.80 | 88.09 | 105.2 | 120.0 | 1.86 | 12.94 | 8.9 |
| Vue | 24.823 | 40.574 | 15.040 | 24.06 | 100.44 | 114.0 | 115.2 | 0.46 | 12.28 | 3.3 |
| Solid | 6.083 | 21.969 | 3.606 | 13.29 | 74.09 | 115.4 | 120.5 | 0.32 | 10.48 | 2.2 |

### WebKit - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | Work ms | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 8.571 | 21.143 | 8.571 | 3.13 | 41.27 | 45.5 | 60.0 | 0.00 | 25.00 | 2.2 |
| **Bingo** | 10.714 | 22.714 | 9.429 | 4.46 | 61.83 | 46.0 | 60.0 | 0.00 | 25.00 | 1.1 |
| Bingo baseline | 10.571 | 22.571 | 9.571 | 3.57 | 61.31 | 45.5 | 60.0 | 0.00 | 24.00 | 1.1 |
| React | 16.429 | 29.143 | 13.571 | 67.41 | 75.28 | 41.8 | 59.9 | 1.00 | 27.00 | 25.6 |
| Vue | 23.429 | 35.143 | 18.857 | 8.48 | 96.42 | 44.5 | 59.9 | 1.00 | 26.00 | 7.8 |
| Solid | 13.714 | 25.286 | 13.143 | 7.14 | 54.52 | 44.9 | 59.9 | 0.00 | 25.00 | 3.3 |

## Firefox tree repeat

We repeated all six implementations with the same workload to check the variation in Firefox frame intervals. The main table keeps the first run. The longest interval in the first run was 84.36 ms for Bingo baseline. An individual delay cannot be attributed to a framework from these measurements alone.

| Implementation | First FPS | First P95 ms | First slow % | Repeat FPS | Repeat P95 ms | Repeat slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 120.0 | 9.26 | 0.0 | 120.0 | 9.30 | 0.0 |
| **Bingo** | 103.5 | 16.14 | 8.9 | 120.0 | 8.86 | 0.0 |
| Bingo baseline | 108.0 | 9.24 | 2.2 | 119.7 | 10.16 | 0.0 |
| React | 119.9 | 9.40 | 2.2 | 120.0 | 8.58 | 0.0 |
| Vue | 122.0 | 8.78 | 1.1 | 118.7 | 9.30 | 1.1 |
| Solid | 120.0 | 9.04 | 0.0 | 120.1 | 9.10 | 0.0 |

Run `npm run bench:firefox-tree` after the full benchmark to save a separate [summary](../benchmarks/results/firefox-tree-repeat.json) and [raw observations](../benchmarks/results/firefox-tree-repeat-samples.json). The playground displays a repeat only when it matches the main run.

## Firefox form repeat

We repeated all six implementations with the same workload to check the variation in Firefox frame intervals. The main table keeps the first run. The longest interval in the first run was 18.24 ms for Solid. An individual delay cannot be attributed to a framework from these measurements alone.

| Implementation | First FPS | First P95 ms | First slow % | Repeat FPS | Repeat P95 ms | Repeat slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 113.3 | 11.10 | 2.2 | 117.0 | 11.08 | 3.3 |
| **Bingo** | 118.4 | 10.56 | 1.1 | 111.9 | 12.02 | 4.4 |
| Bingo baseline | 118.7 | 10.74 | 0.0 | 119.3 | 10.46 | 0.0 |
| React | 105.2 | 12.94 | 8.9 | 109.7 | 12.10 | 2.2 |
| Vue | 114.0 | 12.28 | 3.3 | 91.2 | 28.42 | 14.4 |
| Solid | 115.4 | 10.48 | 2.2 | 119.1 | 9.90 | 0.0 |

Run `npm run bench:firefox-form` after the full benchmark to save a separate [summary](../benchmarks/results/firefox-form-repeat.json) and [raw observations](../benchmarks/results/firefox-form-repeat-samples.json). The playground displays a repeat only when it matches the main run.

## Reproducing the results

Run these commands from the project root. For a fresh setup, follow the [README](../README.md) to install dependencies and install browsers matching your Playwright version.

```sh
pnpm exec playwright install chromium firefox webkit
npm run bench:browsers
npm run bench:deep-updates
npm run bench:templates
npm run bench:inputs
npm run bench:tree
npm run bench:subscriptions
npm run bench:firefox-form
npm run bench:firefox-tree
npm run verify:browsers
npm run verify:optimizations
npm run verify:inputs
npm run verify:tree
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
