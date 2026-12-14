# Bingo performance, memory and frame rates across browsers

This report covers the December 14, 2026 run on an Apple M2 Pro with macOS 15.7.7 (arm64) and Playwright 1.55.1. The browsers were Chrome 158.0.8127.108, Firefox 141.0 and WebKit 26.0. Playwright uses an automated WebKit build, so these results cannot stand in for release Safari. All implementations used production builds in a 1,280 × 800 viewport. The comparisons were native JS, React 19.3.1, Vue 3.5.47 and Solid 1.9.21.

The baseline is the [first English commit, b854df2](https://github.com/ClarkPgOne/Bingo/commit/b854df2056bcd733d4669981fe519318243a8dc6). The same JSX, form validation strings, data generators and update sequences run against both builds. The older report and its samples remain available [at that commit](https://github.com/ClarkPgOne/Bingo/blob/b854df2056bcd733d4669981fe519318243a8dc6/docs/browser-performance.md).

## Findings

- **First mount** of the six-level tree took 12.9% less time in Chrome, 7.7% less in Firefox and 6.7% less in WebKit. Bingo was quicker than React and Vue, quicker than Solid in Chrome and Firefox, and tied with Solid in WebKit. All three results exceeded the 1.5× native target. Including layout narrows the ratios to 1.38×, 1.60× and 1.27× respectively.
- **Deep updates** took 18.2%, 28.5% and 30.6% less time per batch than the baseline in the main comparison, in the same browser order. Bingo was the fastest framework for this operation in all three engines. Native JS still took only 6.90–7.73 µs. In the longer three-build comparison, the new code returned to the pre-regression level in Chrome and WebKit and was 18.0% faster in Firefox. First proxy subscription remains a trade-off. Total setup time fell 11.5% in Chrome, rose 6.6% in Firefox and held steady in WebKit.
- **Repeated templates** benefited most where the compiler could clone a larger static structure. First mount of 1,000 cards fell by 21.9–28.6%. The recursive tree uses components and individual signal leaves, leaving less static structure to share.
- **Tree memory** fell 4.2–10.1% by the five-copy RSS measure. Bingo used more than native JS and less than the three other frameworks. For deep data, React used less RSS than Bingo on all three engines. The cache also increased Chrome's deep workload from 27.97 to 29.14 MiB of RSS and from 0.79 to 0.88 MiB of single-copy JS heap.
- **Forms** mounted faster than the baseline in all three browsers, while the time per input before layout rose from 2.01 to 2.21 µs in Chrome, 15.97 to 16.74 µs in Firefox and 3.13 to 4.02 µs in WebKit. At 12 inputs per frame, WebKit sustained 43–47 FPS across all implementations against a 60 FPS idle rate.
- **Frame rates** clustered near each engine's idle frequency on most tree and deep update tests. Firefox recorded two intervals above 67 ms for Bingo's tree, reducing the first run to 100.9 FPS. The repeat reached 120.0 FPS. In the form test Bingo reached 114.6 and 119.1 FPS. Both sets of results appear below. These measurements do not establish the cause of a delay or a consistent frame rate advantage.

## First mount versus the 1.5× target

The target uses time through DOM commit in a fresh document. Layout-inclusive times, warm mounts and the separate card workload do not count toward this target.

| Browser | Native JS (ms) | Before → after (ms) | Change | Bingo / native | 1.5× limit (ms) | Over limit (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome | 0.895 | 2.033 → 1.770 | -12.9% | 1.98× | 1.343 | 0.427 |
| Firefox | 1.143 | 3.254 → 3.003 | -7.7% | 2.63× | 1.714 | 1.289 |
| WebKit | 1.000 | 2.143 → 2.000 | -6.7% | 2.00× | 1.500 | 0.500 |

## Checking the nested update regression

The main comparison below measures single batches of 50 writes through the general-purpose proxy. A [separate longer test](../scripts/bench-deep-updates.mjs) also runs the compiler and runtime from before the regression, preserved in the first commit as the previous benchmark baseline. All three versions use the same mounted DOM, 1,000 records and eight-level property path. The driver rotates their order across 12 rounds. Each fresh document warms up for 1,920 batches and times the next 640, then validates every final value and disposes the view. The table reports the median of the 12 per-batch means. Changes below a few percent are sensitive to machine load and timer granularity. Negative changes mean less time. See the [individual rounds and build hashes](../benchmarks/results/deep-updates.json).

| Browser | Pre-regression (µs) | Baseline (µs) | Current (µs) | vs. baseline | vs. pre-regression |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 41.01 | 52.96 | 40.52 | -23.5% | -1.2% |
| Firefox | 71.52 | 74.75 | 58.64 | -21.6% | -18.0% |
| WebKit | 26.56 | 40.63 | 26.56 | -34.6% | 0.0% |

## Template cloning in a repeated layout

A [separate workload](../scripts/bench-templates.mjs) mounts 1,000 inventory cards with static headings and labels plus two live text fields. The compiler now hoists the shared HTML structure and attaches bindings at known paths inside each clone. A bare leaf still creates its text node directly. This test verifies 1,000 independent card clones, six isolated updates, and 2,000 writes after disposal. Instrumentation runs in a separate document. The two builds alternate over 11 fresh documents each. The table shows median DOM commit times for the first mount and for a subsequent mount after three additional warmups. [Raw samples](../benchmarks/results/templates.json) include bundle hashes.

| Browser | First, before → after (ms) | Change | Warm, before → after (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 4.750 → 3.710 | -21.9% | 3.065 → 2.405 | -21.5% |
| Firefox | 8.700 → 6.480 | -25.5% | 5.740 → 4.380 | -23.7% |
| WebKit | 7.000 → 5.000 | -28.6% | 6.000 → 4.000 | -33.3% |

## General-purpose proxy initialization

The [store](../packages/store/src/deep.ts) caches the hot child of a configurable data property and invalidates that cache on replacement. Subscriptions live in separate slots so a stale computed value does not retain an obsolete handler and its child. Observers reuse the overflow dependency array on long paths, clearing references when a path changes. The [retention checks](../scripts/retention.mjs) found zero old payloads reachable in 1,000 lazy computations and zero of 5,000 objects reachable in the shared-computation test. A separate effect stopped reading a thousand signals. None remained reachable after collection with the effect still mounted. These checks cover specific retention paths.

This table isolates Bingo's general-purpose `reactive` API. Each round starts with 8 fresh sets of 1,000 records. Timing excludes data generation and DOM work. The first stage wraps only root objects. The second creates an effect per row and reads to depth 8 for the first time, creating nested proxies and subscriptions on demand. After timing, the harness changes one row and checks the subscription. It runs 3 warmups and 9 measured rounds, divides each round by 8 and reports medians per 1,000 records. The total uses the start and end times of the same round, so individual column medians may not add up to it. Arrows run from baseline to optimized results. Changes use unrounded summary values.

| Browser | Root proxies (ms) | First read and subscription (ms) | Total (ms) | Change |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 0.244 → 0.173 | 2.489 → 1.844 | 2.954 → 2.614 | -11.5% |
| Firefox | 0.422 → 0.310 | 2.638 → 3.018 | 3.152 → 3.360 | +6.6% |
| WebKit | 0.125 → 0.125 | 1.125 → 1.125 | 1.375 → 1.375 | 0.0% |

### Sample variability

The ranges below are the 25th to 75th percentiles of individual rounds in milliseconds, using nearest ranks. They describe one local run. They are not confidence intervals. Allocation, garbage collection and coarse timers can affect short measurements.

| Browser | Proxy total before | Proxy total after | First tree mount before | First tree mount after |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 2.387–3.817 | 1.458–3.120 | 1.935–2.150 | 1.720–1.865 |
| Firefox | 2.898–4.860 | 3.190–3.868 | 2.920–3.580 | 2.640–3.560 |
| WebKit | 1.250–1.750 | 1.250–1.875 | 2.000–3.000 | 2.000–2.000 |

## Frame scheduling

The optional [frame entry point](frame.md) splits an explicit, interruptible loop into slices with a default budget of 4 ms. A slice can overrun when a work item or the final flush takes a long time. The [browser smoke test](../scripts/frame-smoke.mjs) checks intermediate visible state, the final DOM against a synchronous reference, abort and disposal in all three engines. The comparative FPS tests below keep the synchronous workload identical for all implementations. They never defer a portion of Bingo's work to improve the reported frame rate.

The full default core bundle is 5,016 bytes gzipped, up from 4,990 bytes at the baseline. The optional frame entry and store are separate.

## Reading the tables

| Scenario | Initial mount | One local update | Work per loaded frame |
| --- | --- | --- | --- |
| Component tree | Six levels, four children per branch, 341 branches and 1,024 leaves | Change 1 leaf at a fixed stride | 128 independent updates |
| Deep reactivity | 1,000 records and their text nodes | Change a value at depth 8 in 50 records | 12 batches, 600 changes total |
| Large form | 1,000 inputs and validation messages | Write one field with the native setter, dispatch a bubbling input event and validate | 12 input events |

- **First and warm mounts** both end at DOM commit. The layout column extends the first mount through layout. Updates are mean times for a single warm operation in microseconds. Lower times are better.
- **RSS** is the total increase in page process memory with **5 copies** mounted at once. The JS heap figure is the increase after collection with **one copy** mounted in Chrome only. Both use MiB. They cover different memory and use different baselines, so subtracting one from the other is invalid.
- **Loaded and idle FPS** measure animation frame callback frequency. P95 is the frame interval under load, and slow frames are a percentage. Compare loaded FPS with the idle reference in the same row before interpreting slow frames and P95.

## Component tree

### Chrome - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.895 | 2.334 | 0.459 | 0.19 | 15.78 | 0.05 | 60.0 | 60.0 | 16.99 | 0.0 |
| **Bingo** | 1.770 | 3.211 | 0.642 | 0.35 | 18.13 | 0.19 | 60.0 | 60.0 | 17.33 | 0.0 |
| Bingo baseline | 2.033 | 3.500 | 0.772 | 0.37 | 18.92 | 0.24 | 60.0 | 60.0 | 17.32 | 0.0 |
| React | 4.611 | 6.064 | 0.721 | 4.80 | 23.06 | 0.50 | 60.0 | 59.9 | 17.43 | 0.0 |
| Vue | 6.616 | 8.144 | 2.095 | 0.76 | 42.53 | 1.97 | 60.0 | 59.9 | 17.52 | 0.0 |
| Solid | 2.219 | 3.646 | 0.676 | 0.52 | 22.09 | 0.55 | 60.0 | 59.9 | 17.45 | 0.0 |

### Firefox - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.143 | 3.031 | 0.674 | 0.33 | 8.47 | 120.0 | 120.0 | 8.66 | 0.0 |
| **Bingo** | 3.003 | 4.863 | 0.923 | 6.28 | 12.25 | 100.9 | 119.5 | 12.86 | 5.6 |
| Bingo baseline | 3.254 | 5.091 | 0.900 | 5.72 | 13.63 | 120.1 | 119.8 | 8.68 | 0.0 |
| React | 5.866 | 7.846 | 1.689 | 15.09 | 17.83 | 120.0 | 119.8 | 9.06 | 0.0 |
| Vue | 13.637 | 15.554 | 5.403 | 6.63 | 40.72 | 120.0 | 120.0 | 8.40 | 0.0 |
| Solid | 3.666 | 5.546 | 1.209 | 0.86 | 17.25 | 120.0 | 120.2 | 8.60 | 0.0 |

### WebKit - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.000 | 4.286 | 0.571 | 0.35 | 16.48 | 60.0 | 60.0 | 17.00 | 0.0 |
| **Bingo** | 2.000 | 5.429 | 1.000 | 0.49 | 23.84 | 60.0 | 60.0 | 18.00 | 0.0 |
| Bingo baseline | 2.143 | 5.857 | 1.000 | 0.49 | 25.92 | 60.0 | 60.0 | 18.00 | 0.0 |
| React | 3.286 | 6.571 | 1.143 | 4.64 | 35.38 | 60.0 | 60.0 | 18.00 | 0.0 |
| Vue | 7.000 | 10.429 | 3.143 | 1.19 | 62.17 | 60.0 | 60.0 | 17.00 | 0.0 |
| Solid | 2.000 | 5.143 | 0.857 | 0.59 | 29.58 | 60.0 | 60.0 | 18.00 | 0.0 |

## Deep reactivity

### Chrome - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.688 | 1.826 | 0.365 | 6.90 | 17.03 | 0.16 | 60.0 | 60.0 | 17.38 | 0.0 |
| **Bingo** | 3.347 | 4.533 | 2.092 | 41.62 | 29.14 | 0.88 | 60.0 | 60.0 | 17.20 | 0.0 |
| Bingo baseline | 3.474 | 4.650 | 2.136 | 50.88 | 27.97 | 0.79 | 60.0 | 60.0 | 17.48 | 0.0 |
| React | 4.592 | 5.749 | 0.571 | 141.42 | 23.39 | 0.48 | 60.0 | 60.1 | 17.53 | 0.0 |
| Vue | 9.229 | 10.521 | 4.604 | 110.30 | 55.05 | 3.15 | 60.1 | 59.8 | 17.34 | 0.0 |
| Solid | 9.739 | 10.898 | 6.191 | 100.57 | 54.27 | 3.21 | 60.0 | 59.9 | 17.16 | 0.0 |

### Firefox - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 0.831 | 2.154 | 0.503 | 7.73 | 9.77 | 120.0 | 119.7 | 8.70 | 0.0 |
| **Bingo** | 7.871 | 9.220 | 3.986 | 55.96 | 25.52 | 120.0 | 120.0 | 8.40 | 0.0 |
| Bingo baseline | 8.349 | 9.743 | 4.300 | 78.30 | 29.84 | 120.0 | 120.2 | 8.38 | 0.0 |
| React | 4.711 | 6.066 | 1.166 | 271.02 | 20.08 | 118.7 | 121.7 | 8.84 | 2.2 |
| Vue | 17.620 | 18.954 | 14.309 | 287.27 | 56.06 | 119.3 | 119.6 | 9.22 | 0.0 |
| Solid | 15.643 | 17.017 | 13.114 | 120.32 | 58.38 | 120.0 | 119.8 | 8.86 | 0.0 |

### WebKit - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.000 | 3.000 | 0.714 | 7.14 | 11.64 | 60.0 | 59.9 | 17.00 | 0.0 |
| **Bingo** | 3.000 | 5.143 | 2.857 | 30.36 | 36.08 | 60.0 | 60.3 | 17.00 | 0.0 |
| Bingo baseline | 3.714 | 5.714 | 2.143 | 43.75 | 38.20 | 60.0 | 60.0 | 17.00 | 0.0 |
| React | 2.857 | 4.857 | 1.000 | 110.71 | 28.44 | 60.0 | 60.0 | 18.00 | 0.0 |
| Vue | 8.857 | 11.000 | 6.000 | 123.21 | 77.42 | 60.0 | 59.9 | 17.00 | 0.0 |
| Solid | 9.000 | 11.000 | 6.857 | 101.79 | 67.36 | 60.0 | 60.0 | 17.00 | 0.0 |

## Large form

### Chrome - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 1.110 | 6.424 | 0.958 | 1.66 | 35.94 | 0.05 | 60.0 | 59.8 | 17.34 | 0.0 |
| **Bingo** | 3.052 | 8.370 | 1.458 | 2.21 | 42.70 | 0.27 | 60.0 | 60.0 | 17.07 | 0.0 |
| Bingo baseline | 3.354 | 8.706 | 1.538 | 2.01 | 42.30 | 0.33 | 60.0 | 59.8 | 17.39 | 0.0 |
| React | 18.318 | 23.652 | 14.855 | 60.29 | 53.25 | 1.32 | 60.0 | 60.0 | 17.64 | 0.0 |
| Vue | 19.544 | 24.855 | 16.073 | 3.29 | 61.75 | 1.92 | 60.0 | 60.0 | 17.39 | 0.0 |
| Solid | 13.099 | 18.204 | 13.157 | 3.44 | 43.34 | 0.77 | 60.0 | 59.9 | 17.49 | 0.0 |

### Firefox - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 3.374 | 18.911 | 3.063 | 9.01 | 65.53 | 119.2 | 119.7 | 10.08 | 0.0 |
| **Bingo** | 8.171 | 23.786 | 5.569 | 16.74 | 72.98 | 114.6 | 120.4 | 11.02 | 3.3 |
| Bingo baseline | 9.029 | 25.243 | 5.734 | 15.97 | 73.03 | 119.2 | 119.8 | 9.24 | 1.1 |
| React | 16.351 | 32.277 | 11.071 | 128.80 | 88.19 | 106.8 | 119.9 | 12.74 | 5.6 |
| Vue | 24.297 | 40.729 | 15.134 | 21.29 | 99.91 | 107.9 | 115.2 | 16.26 | 8.9 |
| Solid | 6.120 | 21.611 | 3.871 | 13.09 | 74.45 | 120.4 | 120.0 | 8.82 | 0.0 |

### WebKit - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 8.286 | 20.429 | 8.286 | 3.13 | 41.25 | 45.1 | 60.0 | 25.00 | 3.3 |
| **Bingo** | 10.571 | 22.000 | 9.143 | 4.02 | 61.30 | 46.8 | 60.0 | 24.00 | 0.0 |
| Bingo baseline | 11.429 | 23.429 | 9.286 | 3.13 | 65.09 | 44.2 | 60.0 | 26.00 | 5.6 |
| React | 15.857 | 27.143 | 13.857 | 66.07 | 74.77 | 43.2 | 60.0 | 26.00 | 6.7 |
| Vue | 22.000 | 33.571 | 17.286 | 7.59 | 96.30 | 45.2 | 60.0 | 26.00 | 6.7 |
| Solid | 14.714 | 25.714 | 13.571 | 6.70 | 54.48 | 45.4 | 59.9 | 25.00 | 0.0 |

## Firefox tree repeat

We repeated all six implementations with the same workload to check the variation in Firefox frame intervals. The main table keeps the first run. The longest interval in the first run was 72.16 ms for **Bingo**. An individual delay cannot be attributed to a framework from these measurements alone.

| Implementation | First FPS | First P95 ms | First slow % | Repeat FPS | Repeat P95 ms | Repeat slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 120.0 | 8.66 | 0.0 | 120.0 | 9.02 | 0.0 |
| **Bingo** | 100.9 | 12.86 | 5.6 | 120.0 | 9.12 | 0.0 |
| Bingo baseline | 120.1 | 8.68 | 0.0 | 120.1 | 8.98 | 0.0 |
| React | 120.0 | 9.06 | 0.0 | 117.0 | 10.08 | 3.3 |
| Vue | 120.0 | 8.40 | 0.0 | 119.9 | 9.10 | 0.0 |
| Solid | 120.0 | 8.60 | 0.0 | 120.0 | 9.08 | 0.0 |

Run `npm run bench:firefox-tree` after the full benchmark to save a separate [summary](../benchmarks/results/firefox-tree-repeat.json) and [raw observations](../benchmarks/results/firefox-tree-repeat-samples.json). The playground displays a repeat only when it matches the main run.

## Firefox form repeat

We repeated all six implementations with the same workload to check the variation in Firefox frame intervals. The main table keeps the first run. The longest interval in the first run was 31.50 ms for Vue. An individual delay cannot be attributed to a framework from these measurements alone.

| Implementation | First FPS | First P95 ms | First slow % | Repeat FPS | Repeat P95 ms | Repeat slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Vanilla JS | 119.2 | 10.08 | 0.0 | 119.6 | 9.98 | 0.0 |
| **Bingo** | 114.6 | 11.02 | 3.3 | 119.1 | 10.70 | 0.0 |
| Bingo baseline | 119.2 | 9.24 | 1.1 | 105.3 | 16.00 | 7.8 |
| React | 106.8 | 12.74 | 5.6 | 109.3 | 11.54 | 3.3 |
| Vue | 107.9 | 16.26 | 8.9 | 90.3 | 27.12 | 13.3 |
| Solid | 120.4 | 8.82 | 0.0 | 118.7 | 9.04 | 1.1 |

Run `npm run bench:firefox-form` after the full benchmark to save a separate [summary](../benchmarks/results/firefox-form-repeat.json) and [raw observations](../benchmarks/results/firefox-form-repeat-samples.json). The playground displays a repeat only when it matches the main run.

## Reproducing the results

Run these commands from the project root. For a fresh setup, follow the [README](../README.md) to install dependencies and install browsers matching your Playwright version.

```sh
pnpm exec playwright install chromium firefox webkit
npm run bench:browsers
npm run bench:deep-updates
npm run bench:templates
npm run bench:firefox-form
npm run bench:firefox-tree
npm run verify:browsers
npm run verify:optimizations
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
