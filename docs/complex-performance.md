# Bingo performance and memory under complex workloads

This report captures the December 14, 2026 run on an Apple M2 Pro with macOS arm64 and headless Chrome 158.0.8127.108. Native JS, React 19.3.1, Vue 3.5.47 and Solid 1.9.21 served as comparisons. All implementations used production builds and a 1280 × 800 viewport. **Performance → Complex workloads** in the playground reads the [summary of the latest full run](../benchmarks/results/complex.json).

## Findings

- Component tree mount time fell from 1.430 ms to 0.890 ms, down 37.8%. The JS heap after mount fell 9.6%. Solid and native JS mounted faster on this machine.
- When each record displays just one value, prefer a subscription per record. Updating 50 records fell from 42.71 µs to 21.04 µs, down 50.7%. Field-level subscriptions track ancestor replacement and individual properties. In this workload they took 37.6% longer than the baseline and used about 2.99 times its JS heap after mount.
- Mount time for the 1,000-field form fell 16.3%, and the JS heap after mount fell 48.3%. A single input commit rose from 7.71 µs to 9.38 µs. Both versions took about 0.9 ms including layout. Timer resolution and background load can affect differences of a few microseconds.
- This round identified and fixed a retention bug. When callers kept a cleanup function after invoking it, the old version retained data referenced by setup callbacks and effects. A separate forced-collection test below checks this path.
- The full gzipped core grew from 4,335 B to 4,780 B, within the 5,120 B budget. This excludes the optional store, compiler, Vite plugin and comparison frameworks.

## Component tree

The six-level tree has four children per branch, 341 branches and 1,024 leaves. Each update changes the text of one leaf, advancing by a fixed stride. Bingo omits boundary comments for static child groups without subscriptions. It passes stable arguments directly as props and evaluates dynamic props lazily. Changing one leaf refreshes only its text.

| Implementation | Mount ms | Update µs | Update P95 µs | Update with layout ms | Unmount ms | Heap after mount MiB | After unmount KiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.510 | 1.25 | 5.00 | 0.0112 | 0.235 | 0.045 | 0.27 |
| Bingo baseline | 1.430 | 2.08 | 10.00 | 0.0125 | 0.325 | 0.301 | 0.66 |
| **Bingo** | 0.890 | 1.88 | 5.00 | 0.0119 | 0.295 | 0.273 | 2.20 |
| React | 0.905 | 11.67 | 25.00 | 0.0227 | 0.515 | 0.494 | 0.79 |
| Vue | 1.880 | 5.00 | 10.00 | 0.0163 | 0.535 | 1.970 | 2.73 |
| Solid | 0.770 | 2.71 | 10.00 | 0.0135 | 0.305 | 0.550 | 0.18 |

## Deep reactivity

Each update commits a batch of 50 changes across 1,000 records. It writes the eighth-level property `account.profile.preferences.display.metrics.daily.total.value`. The starting position advances each step, covering all records in 20 steps.

| Implementation | Mount ms | Update µs | Update P95 µs | Update with layout ms | Unmount ms | Heap after mount MiB | After unmount KiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.400 | 14.38 | 25.00 | 0.6271 | 0.180 | 0.160 | 0.04 |
| Bingo baseline | 0.690 | 42.71 | 65.00 | 0.6352 | 0.215 | 0.314 | 0.80 |
| **Bingo per field** | 3.200 | 58.75 | 80.00 | 0.6623 | 0.260 | 0.939 | 0.68 |
| **Bingo per record** | 0.665 | 21.04 | 35.00 | 0.6262 | 0.235 | 0.329 | 0.46 |
| React | 0.770 | 153.54 | 250.00 | 0.7429 | 0.425 | 0.472 | 0.47 |
| Vue | 4.620 | 163.96 | 215.00 | 0.7892 | 0.650 | 3.160 | 0.55 |
| Solid | 6.290 | 140.83 | 190.00 | 0.7348 | 0.765 | 3.216 | 7.45 |

The baseline used shallow signals and copied each changed path. The newer [reactive](deep.md) wraps objects on demand and collects dependencies again when an intermediate node changes. This suits records with several independently changing fields. With [mutable](deep.md), a synchronous `mutate` callback edits the original object and notifies subscribers to the entire record. One output per row makes that granularity sufficient here. Both approaches appear in the table. The long-running tests use field-level `reactive` throughout.

## Large form

The form has 1,000 inputs with validation messages. Each step uses the native `value` setter on one field and dispatches a bubbling `input` event. The validation result alternates between empty and valid as the target field rotates. Timing includes event dispatch, framework updates and writing the validation message. The test excludes keyboard input, input methods, cursor movement and remote validation.

| Implementation | Mount ms | Update µs | Update P95 µs | Update with layout ms | Unmount ms | Heap after mount MiB | After unmount KiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.875 | 7.71 | 40.00 | 0.9108 | 0.730 | 0.046 | 0.07 |
| Bingo baseline | 1.870 | 7.71 | 30.00 | 0.9040 | 0.855 | 0.615 | 0.38 |
| **Bingo** | 1.565 | 9.38 | 35.00 | 0.9200 | 0.830 | 0.318 | 0.56 |
| React | 13.180 | 92.71 | 235.00 | 0.9790 | 1.130 | 1.316 | -2.22 |
| Vue | 14.240 | 12.92 | 30.00 | 0.9115 | 1.075 | 1.937 | 0.12 |
| Solid | 12.040 | 14.38 | 55.00 | 0.9094 | 0.800 | 0.771 | 1.71 |

Bingo passes local signals directly to two-way bindings. One binding object handles reads, writes, events and disposal. Native JS delegates events to the form. Both insert controls in batches through a `DocumentFragment`. The other frameworks use their usual component and rendering paths. Mount time depends strongly on insertion order and how the browser associates controls with forms. These gaps cannot predict typing speed in other forms.

## Long-running memory tests

| Implementation | After 300 cycles (KiB) | Fitted B/cycle | After 10,000 updates (KiB) | Fitted B/update | Extra nodes / listeners after remounts | Extra nodes / listeners after updates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 19.67 | 87.5 | 0.28 | 0.03 | 0 / 0 | 0 / 0 |
| Bingo baseline | 39.30 | 138.2 | 4.23 | 0.47 | 0 / 0 | 0 / 0 |
| **Bingo** | 40.03 | 162.8 | 4.23 | 0.47 | 0 / 0 | 0 / 0 |
| React | 160.95 | 537.1 | 35.02 | 1.98 | 0 / 0 | 0 / 0 |
| Vue | 94.96 | 313.6 | 0.28 | 0.03 | 0 / 0 | 0 / 0 |
| Solid | 57.59 | 219.2 | 17.85 | 1.06 | 0 / 0 | 0 / 0 |

- **Repeated mounts.** After 25 warmup cycles, the harness used the empty page after unmount as the baseline. Each cycle mounted the three scenarios in turn, updated each twice and unmounted it, for 900 page lifecycles in total. It forced collection and sampled every 25 cycles. The last three Bingo samples were 40.03, 40.03 and 40.03 KiB. The final increase was 40.03 KiB versus 39.30 KiB for the baseline implementation.
- **Continuous updates.** The deep reactivity page stayed mounted. After 1,000 warmup updates, the harness recorded a baseline, then made 10,000 more updates totaling 500,000 field changes. It forced collection and sampled every 1,000 updates. The final Bingo increase was 4.23 KiB. The harness checked all record values at the end.
- The trend is the least-squares slope across all samples, including the baseline. JIT compilation, internal caches and the debugging protocol can affect the heap after collection. The slope cannot establish the number of bytes leaked per cycle. Both tests use accelerated loops. Real workloads running for hours or days still need separate testing.
- **Retained cleanup functions.** A separate [WeakRef test](../scripts/retention.mjs) ran on Node.js 24.16. It created 1,000 payloads each for roots and effects, ran cleanup and kept strong references to the cleanup functions. After four forced collections across event-loop turns, the baseline retained all 1,000 payloads in each group. The updated version retained 0 in both. All 1,000 child proxies replaced under a live parent proxy also became unreachable. This only verifies those specific reference paths.

## Measurement and reproduction

1. Run `npm run bench:complex` from the project root to write the [summary](../benchmarks/results/complex.json) and [raw samples](../benchmarks/results/complex-samples.json). Use `npm run bench:complex -- --quick` for a short run or append `-- --only=bingo,before` to filter implementations. Both modes write only to `test-results/complex/`. Run `npm run test:retention` separately to check cleanup functions.
2. The [runner](../scripts/complex.mjs) reuses the [production build and browser isolation code](../scripts/bench-browser.mjs). It intercepts requests locally and loads no external resources. Each implementation and scenario gets its own browser context. The [shared harness](../benchmarks/complex/harness.js) first runs 24 separate validation steps, checking all outputs, element identity, structure and unmount behavior.
3. Each group runs 4 warmup rounds and 11 timed rounds of 24 updates, rotating the starting order. Mount includes data creation. Unmount includes framework cleanup. Mount and unmount times are medians across rounds. Update times, with and without layout, are medians of the per-round means. P95 uses the nearest rank across 264 individual samples. A microsecond average can fall below the clock tick without implying that level of precision. Layout timing ends on reading the container height and excludes paint and display refresh.
4. Memory runs separately for 5 rounds. Values are median increases over a warmed-up empty page. After forcing collection, the harness reads `usedSize` from `Runtime.getHeapUsage` and counts nodes and listeners with `Memory.getDOMCounters` through the Chrome DevTools Protocol. Heap figures after mount and unmount cover the JS heap, excluding full native DOM costs, peak allocation, browser process memory and initial framework loading. Small negative values can result from releasing objects present at baseline.
5. [Native JS](../benchmarks/complex/native.js) updates nodes directly. [Bingo](../benchmarks/complex/bingo.jsx) uses JSX and synchronous flushing. The baseline pins its [compiler](../benchmarks/complex/before-compiler.js) and [core](../benchmarks/complex/before-core.js). [React](../benchmarks/complex/react.jsx) uses `memo`, immutable path copying, field-local state and `flushSync`. [Vue](../benchmarks/complex/vue.js) uses `h`, `ref`, `reactive` and `nextTick`. [Solid](../benchmarks/complex/solid.jsx) uses the official Babel preset, signals, a store and `batch`. The comparison measures the cost of the same visible work in these specific implementations.
