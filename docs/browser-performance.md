# Bingo performance, memory and frame rates across browsers

This report covers the December 14, 2026 run on an Apple M2 Pro with macOS 15.7.7 (arm64) and Playwright 1.55.1. The browsers were Chrome 158.0.8127.108, Firefox 141.0 and WebKit 26.0. Playwright uses an automated WebKit build, so these results cannot stand in for release Safari. All implementations used production builds in a 1,280 × 800 viewport. The comparisons were native JS, React 19.3.1, Vue 3.5.47 and Solid 1.9.21.

## Findings

- **General-purpose proxy setup** for 1,000 rows includes creating the root proxies, reading to depth 8 for the first time and establishing subscriptions. Total time fell 22.8% in Chrome, 37.2% in Firefox and 23.5% in WebKit. Chrome samples varied considerably, as the percentile ranges below show.
- **First mount of the component tree** took 20.2%, 8.7% and 11.8% less time in those browsers, respectively. Bingo was about 0.26 ms faster than this Solid implementation in Chrome and about 0.07 ms slower in Firefox. They had the same trimmed mean in WebKit. Native JS led in all three browsers. Bingo still took about 2.1 to 2.9 times as long.
- With 5 component trees mounted, the **increase in page process RSS** for Bingo was lower than for React, Vue and Solid and higher than for native JS in all three browsers. In Chrome, the JS heap increase for one deep reactivity workload fell from 0.94 to 0.79 MiB. To let replaced branches be collected promptly, repeated child reads now use weak map lookups. Updating 50 nested fields rose from 41.83, 69.39 and 32.14 µs to 50.06, 88.07 and 41.96 µs respectively, a regression of about 20% to 31%. React mounted the deep workload faster in Firefox and WebKit and used less JS heap in Chrome.
- Under the component tree workload, Bingo reached **frame rates** of 60.0, 119.2 and 60.0 FPS respectively. With 12 input events per frame in a 1,000-field form, all five implementations in WebKit fell below the idle rate of about 60 FPS. Bingo measured 42.9 FPS and native JS 42.2 FPS. The Firefox form run included one unusually long frame. A separate repeat of all implementations appears below.

## Two optimizations

### General-purpose deep proxies

The [deep proxy implementation](../packages/store/src/deep.ts) keeps one weak map entry per original object. The proxy handler stores the first property subscription directly and adds slots only when readers access other properties. It keeps no strong references to child objects. Replaced branches can therefore be collected even when a lazy computed value becomes stale and is never read again. The [retention test](../scripts/retention.mjs) kept 1,000 such computed values alive and replaced all their branches. After collection, 0 old payloads remained reachable. Re-evaluation returned the new values. This check covers only the specified reference paths.

This table isolates Bingo's general-purpose `reactive` API. Each round starts with 8 fresh sets of 1,000 records. Timing excludes data generation and DOM work. The first stage wraps only root objects. The second creates an effect per row and reads to depth 8 for the first time, creating nested proxies and subscriptions on demand. After timing, the harness changes one row and checks the subscription. It runs 3 warmups and 9 measured rounds, divides each round by 8 and reports medians per 1,000 records. The total uses the start and end times of the same round, so individual column medians may not add up to it. Arrows run from baseline to optimized results. Changes use unrounded summary values.

| Browser | Root proxy creation ms | First read and subscription ms | Total ms | Change in total |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 0.319 → 0.193 | 3.054 → 2.427 | 3.506 → 2.707 | -22.8% |
| Firefox | 0.640 → 0.255 | 4.615 → 2.868 | 5.435 → 3.413 | -37.2% |
| WebKit | 0.250 → 0.125 | 1.750 → 1.250 | 2.125 → 1.625 | -23.5% |

### First mount of a complex component tree

The [compiler](../packages/compiler/src/index.ts) omits the child array for ordinary HTML elements with no attributes and one dynamic child. When reading `.value` on an earlier `const` with a stable reference, it can pass the object directly to the [binding code](../packages/runtime-dom/src/children.ts). For a plain signal that initially returns a string or number, the runtime creates a text node and subscribes directly. Later updates can still switch to an element, an array or empty content. Returning a node directly from the root view also saves a document fragment. SVG, custom tags, scripts and elements with multiple children still follow the general path.

| Browser | First mount ms | Change | First mount with layout ms | Warm mount ms | RSS increase for 5 copies MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 2.577 → 2.056 | -20.2% | 4.129 → 3.540 | 0.879 → 0.772 | 20.08 → 18.64 |
| Firefox | 3.760 → 3.434 | -8.7% | 5.663 → 5.417 | 1.126 → 0.934 | 13.61 → 13.48 |
| WebKit | 2.429 → 2.143 | -11.8% | 6.000 → 5.429 | 1.000 → 1.000 | 30.59 → 25.73 |

These changes increased the full gzipped `@bingo/core` from 4,780 B to 4,990 B, still within the 5 KiB budget. The optional `@bingo/store` is measured separately.

### Variation within this run

The table shows the 25th to 75th percentiles in milliseconds using the nearest-rank method. Proxy times are totals per 1,000 records. These ranges describe the spread of local samples and should not be read as confidence intervals. Allocation and garbage collection can affect proxy timings. A difference in one run is especially weak evidence for a sustained gain when ranges overlap.

| Browser | Proxy baseline | Proxy optimized | First tree mount baseline | First tree mount optimized |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 2.931–7.104 | 1.906–3.423 | 2.380–2.865 | 2.040–2.075 |
| Firefox | 4.585–5.843 | 3.020–4.587 | 3.300–4.500 | 3.220–3.820 |
| WebKit | 2.000–2.875 | 1.500–1.625 | 2.000–3.000 | 2.000–3.000 |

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
| Native JS | 0.939 | 2.439 | 0.455 | 0.17 | 15.84 | 0.05 | 60.0 | 60.1 | 17.45 | 0.0 |
| **Bingo** | 2.056 | 3.540 | 0.772 | 0.34 | 18.64 | 0.24 | 60.0 | 60.0 | 17.45 | 0.0 |
| Bingo baseline | 2.577 | 4.129 | 0.879 | 0.35 | 20.08 | 0.28 | 60.0 | 59.9 | 17.40 | 0.0 |
| React | 4.719 | 6.209 | 0.715 | 4.73 | 22.98 | 0.50 | 60.0 | 60.0 | 17.43 | 0.0 |
| Vue | 6.576 | 8.081 | 1.979 | 0.72 | 42.25 | 1.97 | 60.0 | 60.0 | 17.28 | 0.0 |
| Solid | 2.312 | 3.813 | 0.808 | 0.48 | 22.11 | 0.55 | 60.0 | 59.9 | 17.25 | 0.0 |

### Firefox - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.203 | 3.214 | 0.691 | 0.35 | 8.48 | 120.0 | 120.0 | 8.38 | 0.0 |
| **Bingo** | 3.434 | 5.417 | 0.934 | 6.25 | 13.48 | 119.2 | 120.3 | 9.28 | 0.0 |
| Bingo baseline | 3.760 | 5.663 | 1.126 | 6.30 | 13.61 | 120.0 | 119.8 | 9.12 | 0.0 |
| React | 6.263 | 8.306 | 2.454 | 16.01 | 16.89 | 120.0 | 119.8 | 9.20 | 0.0 |
| Vue | 14.526 | 16.591 | 5.169 | 7.37 | 41.28 | 120.0 | 120.0 | 9.04 | 0.0 |
| Solid | 3.369 | 5.306 | 1.157 | 0.91 | 17.23 | 120.0 | 119.7 | 9.12 | 0.0 |

### WebKit - Component tree

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.000 | 4.143 | 1.000 | 0.24 | 16.47 | 60.0 | 60.0 | 17.00 | 0.0 |
| **Bingo** | 2.143 | 5.429 | 1.000 | 0.45 | 25.73 | 60.0 | 60.0 | 17.00 | 0.0 |
| Bingo baseline | 2.429 | 6.000 | 1.000 | 0.49 | 30.59 | 60.0 | 60.0 | 18.00 | 0.0 |
| React | 3.429 | 7.000 | 1.143 | 4.64 | 35.14 | 60.0 | 60.0 | 17.00 | 0.0 |
| Vue | 7.429 | 11.000 | 3.000 | 1.36 | 61.58 | 60.0 | 60.0 | 17.00 | 0.0 |
| Solid | 2.143 | 5.429 | 1.000 | 0.66 | 29.94 | 60.0 | 60.0 | 17.00 | 0.0 |

## Deep reactivity

### Chrome - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.714 | 1.877 | 0.397 | 7.38 | 17.09 | 0.16 | 60.0 | 60.0 | 16.79 | 0.0 |
| **Bingo** | 3.527 | 4.689 | 2.386 | 50.06 | 27.92 | 0.79 | 60.0 | 59.9 | 17.50 | 0.0 |
| Bingo baseline | 4.619 | 5.861 | 3.316 | 41.83 | 30.69 | 0.94 | 60.0 | 60.0 | 16.75 | 0.0 |
| React | 4.591 | 5.757 | 0.541 | 142.77 | 23.28 | 0.48 | 60.0 | 60.0 | 17.43 | 0.0 |
| Vue | 9.719 | 11.035 | 4.644 | 106.56 | 54.81 | 3.15 | 60.0 | 60.1 | 17.46 | 0.0 |
| Solid | 10.261 | 11.444 | 6.301 | 99.74 | 52.66 | 3.21 | 60.0 | 59.9 | 16.80 | 0.0 |

### Firefox - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.846 | 2.226 | 0.517 | 8.04 | 9.81 | 120.0 | 119.8 | 9.16 | 0.0 |
| **Bingo** | 7.931 | 9.311 | 4.697 | 88.07 | 29.81 | 120.0 | 120.0 | 8.66 | 0.0 |
| Bingo baseline | 9.786 | 11.166 | 4.820 | 69.39 | 33.00 | 118.7 | 120.0 | 9.20 | 1.1 |
| React | 4.791 | 6.089 | 1.226 | 283.86 | 20.13 | 120.0 | 119.7 | 9.06 | 0.0 |
| Vue | 18.574 | 20.006 | 10.389 | 206.71 | 56.97 | 120.0 | 120.0 | 8.64 | 0.0 |
| Solid | 16.066 | 17.469 | 10.374 | 119.89 | 56.31 | 120.0 | 119.8 | 8.38 | 0.0 |

### WebKit - Deep reactivity

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.714 | 2.857 | 1.000 | 6.25 | 11.72 | 60.0 | 60.0 | 17.00 | 0.0 |
| **Bingo** | 3.714 | 5.714 | 2.571 | 41.96 | 37.50 | 60.0 | 60.0 | 17.00 | 0.0 |
| Bingo baseline | 3.857 | 6.143 | 2.857 | 32.14 | 39.17 | 60.0 | 60.0 | 17.00 | 0.0 |
| React | 2.857 | 5.000 | 1.000 | 110.71 | 28.33 | 60.0 | 60.0 | 17.00 | 0.0 |
| Vue | 8.571 | 10.714 | 6.286 | 122.32 | 77.55 | 60.0 | 59.9 | 17.00 | 0.0 |
| Solid | 8.714 | 11.000 | 6.714 | 108.93 | 66.67 | 60.0 | 60.0 | 17.00 | 0.0 |

## Large form

### Chrome - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | JS heap MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.187 | 6.699 | 0.939 | 1.58 | 39.17 | 0.05 | 60.0 | 60.0 | 16.84 | 0.0 |
| **Bingo** | 3.409 | 8.919 | 1.549 | 2.11 | 47.30 | 0.33 | 60.0 | 60.0 | 17.25 | 0.0 |
| Bingo baseline | 3.746 | 9.248 | 1.650 | 1.94 | 46.53 | 0.31 | 60.0 | 60.0 | 18.13 | 0.0 |
| React | 18.078 | 23.579 | 14.798 | 61.39 | 56.13 | 1.32 | 60.0 | 60.0 | 17.43 | 0.0 |
| Vue | 19.329 | 24.761 | 16.756 | 3.20 | 64.55 | 1.92 | 60.0 | 59.9 | 17.05 | 0.0 |
| Solid | 13.196 | 18.546 | 13.639 | 3.94 | 46.56 | 0.77 | 60.0 | 60.0 | 17.46 | 0.0 |

### Firefox - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 3.403 | 19.314 | 3.054 | 9.00 | 67.38 | 120.4 | 120.0 | 10.42 | 0.0 |
| **Bingo** | 9.326 | 25.394 | 5.754 | 17.10 | 74.81 | 120.0 | 120.0 | 10.58 | 0.0 |
| Bingo baseline | 9.080 | 25.117 | 6.626 | 16.83 | 75.11 | 116.9 | 120.4 | 10.54 | 2.2 |
| React | 17.237 | 33.389 | 11.097 | 129.45 | 89.61 | 118.6 | 120.0 | 9.32 | 0.0 |
| Vue | 25.417 | 41.600 | 14.723 | 23.90 | 100.02 | 59.1 | 106.9 | 43.96 | 17.8 |
| Solid | 6.209 | 22.043 | 3.514 | 13.03 | 75.88 | 118.1 | 119.8 | 10.48 | 1.1 |

### WebKit - Large form

| Implementation | First mount ms | With layout ms | Warm mount ms | Update µs | RSS MiB | Loaded FPS | Idle FPS | P95 ms | Slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 9.000 | 22.143 | 8.714 | 3.13 | 43.23 | 42.2 | 60.0 | 26.00 | 18.9 |
| **Bingo** | 11.000 | 23.571 | 9.429 | 4.46 | 66.69 | 42.9 | 59.9 | 26.00 | 8.9 |
| Bingo baseline | 11.143 | 24.143 | 9.857 | 4.02 | 65.27 | 42.5 | 60.0 | 27.00 | 14.4 |
| React | 16.000 | 29.000 | 13.571 | 66.07 | 76.72 | 39.6 | 60.0 | 28.00 | 43.3 |
| Vue | 22.429 | 34.714 | 17.571 | 8.04 | 98.33 | 42.5 | 60.0 | 26.00 | 8.9 |
| Solid | 13.857 | 26.571 | 12.571 | 6.25 | 56.36 | 41.7 | 60.0 | 27.00 | 11.1 |

## Firefox form repeat

In the full run, the longest of 90 loaded frame intervals for the Vue form was 460.26 ms. The longest update within a frame took 2.74 ms. Several factors can cause an unusual interval, so the entire pause cannot be attributed to Vue. We reran all six form implementations separately on the same machine and browser version with the same work per frame. The longest Vue interval on the repeat was 59.36 ms, and its longest update took 1.08 ms. The tables above and the main interactive table retain the original full-run values.

| Implementation | Original FPS | Original P95 ms | Original slow frames % | Repeat FPS | Repeat P95 ms | Repeat slow frames % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 120.4 | 10.42 | 0.0 | 120.0 | 8.44 | 0.0 |
| **Bingo** | 120.0 | 10.58 | 0.0 | 119.4 | 10.72 | 1.1 |
| Bingo baseline | 116.9 | 10.54 | 2.2 | 120.1 | 9.26 | 0.0 |
| React | 118.6 | 9.32 | 0.0 | 118.8 | 10.60 | 0.0 |
| Vue | 59.1 | 43.96 | 17.8 | 93.5 | 26.28 | 16.7 |
| Solid | 118.1 | 10.48 | 1.1 | 120.2 | 10.94 | 1.1 |

After the full run, use `npm run bench:firefox-form` to generate the separate [repeat summary](../benchmarks/results/firefox-form-repeat.json) and [repeat samples](../benchmarks/results/firefox-form-repeat-samples.json). **Large form → Frame performance** shows both runs. The page matches the repeat by the full run's collection timestamp, so a new full run cannot include an earlier repeat.

## Reproducing the results

Run these commands from the project root. For a fresh setup, follow the [README](../README.md) to install dependencies and install browsers matching your Playwright version.

```sh
pnpm exec playwright install chromium firefox webkit
npm run bench:browsers
npm run verify:browsers
npm run dev
```

Open the local URL printed by Vite and select **Performance → Cross-browser**. The page reads the [summary](../benchmarks/results/browsers.json). The verifier recomputes timings, memory, frame rates and P95 from the [raw samples](../benchmarks/results/browsers-samples.json) and checks versions, sample counts and values. This document records the historical run. Rerunning the benchmark refreshes the JSON files and the page.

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
