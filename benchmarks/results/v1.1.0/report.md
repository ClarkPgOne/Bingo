# Bingo browser comparison

2026-12-16T06:29:30.279Z · Apple M2 Pro · darwin arm64 · Playwright 1.55.1

Chrome 159.0.8154.59 · Firefox 141.0 · WebKit 26.0

React 19.3.1 · Vue 3.5.47 · Solid 1.9.21 · Production bundles · 1,280 × 800

## First mount target

This target covers a fresh document through DOM commit. Bundle loading, layout and paint are outside the timer. Ratios use the stored measurements before rounding for display.

| Browser | Native ms | Bingo ms | Bingo / native | 1.5× limit ms | Within limit |
| --- | ---: | ---: | ---: | ---: | --- |
| Chrome | 0.884 | 1.641 | 1.86× | 1.325 | No |
| Firefox | 1.229 | 2.317 | 1.89× | 1.843 | No |
| WebKit | 1.000 | 1.714 | 1.71× | 1.500 | No |

## Reading the measurements

- Cold mounts use 11 fresh documents. Warm mounts and commits use 9 trials after 3 warmups. Each mean drops the lowest and highest fifth, rounded down to whole trials.
- RSS is the change in resident renderer memory for 5 mounted copies on macOS. Heap covers one copy after forced collection in Chrome or Chromium. Memory columns show medians across 3 trials in MiB. A dash marks unavailable data.
- Loaded and idle FPS use 90 and 24 foreground animation callback intervals. P95 is the loaded frame interval in ms. A slow frame exceeds 1.5× the median idle interval.
- Headless callback rates can differ from displayed frames on a device. The WebKit automation build can differ from Safari. Timer granularity and machine load affect these samples.

## Recursive tree

The tree has 1,024 leaves across six levels. One update changes one leaf. The timing loop uses 4096 updates per trial. The frame loop uses 128 updates per frame.

### Chrome

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.884 | 0.453 | 0.159 | 16.03 | 0.05 | 59.9 | 60.0 | 17.485 | 0.0 |
| **Bingo** | 1.641 | 0.596 | 0.324 | 17.73 | 0.14 | 60.0 | 60.0 | 17.090 | 0.0 |
| React | 4.631 | 0.743 | 4.823 | 22.00 | 0.50 | 60.0 | 60.0 | 17.315 | 0.0 |
| Vue | 6.396 | 1.866 | 0.675 | 38.72 | 1.97 | 60.0 | 59.9 | 17.545 | 0.0 |
| Solid | 2.282 | 0.815 | 0.489 | 22.25 | 0.55 | 60.0 | 60.0 | 17.295 | 0.0 |

### Firefox

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.229 | 0.709 | 0.342 | 8.52 | — | 120.0 | 120.0 | 9.200 | 0.0 |
| **Bingo** | 2.317 | 0.897 | 6.048 | 10.72 | — | 120.0 | 120.4 | 8.940 | 1.1 |
| React | 5.614 | 2.086 | 16.505 | 17.80 | — | 120.0 | 119.9 | 9.060 | 0.0 |
| Vue | 14.177 | 4.934 | 7.323 | 40.98 | — | 120.0 | 120.0 | 8.840 | 0.0 |
| Solid | 3.631 | 1.191 | 0.936 | 17.28 | — | 119.3 | 120.0 | 8.540 | 1.1 |

### WebKit

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.000 | 1.000 | 0.244 | 16.50 | — | 60.0 | 59.9 | 17.000 | 0.0 |
| **Bingo** | 1.714 | 1.143 | 0.558 | 20.69 | — | 60.0 | 60.0 | 18.000 | 0.0 |
| React | 3.000 | 1.286 | 4.569 | 35.28 | — | 60.0 | 59.9 | 17.000 | 0.0 |
| Vue | 7.143 | 3.000 | 1.186 | 61.84 | — | 60.3 | 60.0 | 17.000 | 0.0 |
| Solid | 2.000 | 1.000 | 0.663 | 29.59 | — | 60.0 | 59.9 | 17.000 | 0.0 |

## Deep state

Each update changes 50 of 1,000 records at a depth of eight properties. The timing loop uses 160 updates per trial. The frame loop uses 12 updates per frame.

### Chrome

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.670 | 0.383 | 6.955 | 17.50 | 0.16 | 60.0 | 60.0 | 16.845 | 0.0 |
| **Bingo** | 2.876 | 2.116 | 40.281 | 26.09 | 0.72 | 60.0 | 60.0 | 17.190 | 0.0 |
| React | 4.536 | 0.550 | 137.009 | 22.92 | 0.48 | 60.0 | 59.9 | 16.740 | 0.0 |
| Vue | 8.560 | 4.502 | 105.688 | 54.34 | 3.15 | 60.0 | 59.9 | 17.560 | 0.0 |
| Solid | 9.509 | 5.964 | 97.295 | 54.86 | 3.21 | 60.0 | 60.0 | 17.430 | 0.0 |

### Firefox

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.820 | 0.523 | 7.911 | 9.78 | — | 120.0 | 120.4 | 8.960 | 0.0 |
| **Bingo** | 7.177 | 3.851 | 55.714 | 23.20 | — | 120.0 | 119.7 | 8.380 | 0.0 |
| React | 4.669 | 1.189 | 278.214 | 20.28 | — | 117.8 | 120.0 | 9.240 | 3.3 |
| Vue | 18.446 | 11.677 | 205.571 | 56.97 | — | 120.0 | 120.0 | 8.360 | 0.0 |
| Solid | 16.666 | 10.806 | 113.321 | 58.59 | — | 117.4 | 119.8 | 9.160 | 2.2 |

### WebKit

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.857 | 0.714 | 6.250 | 11.69 | — | 60.2 | 60.2 | 17.000 | 0.0 |
| **Bingo** | 4.571 | 3.000 | 25.893 | 33.38 | — | 60.0 | 60.0 | 17.000 | 0.0 |
| React | 2.714 | 1.000 | 108.929 | 28.69 | — | 60.0 | 60.0 | 18.000 | 0.0 |
| Vue | 8.429 | 6.000 | 116.071 | 75.83 | — | 60.0 | 60.0 | 17.000 | 0.0 |
| Solid | 8.429 | 6.429 | 102.679 | 67.06 | — | 60.0 | 59.9 | 17.000 | 0.0 |

## Large form

One update dispatches a bubbling input event and settles validation in a form with 1,000 fields. The timing loop uses 320 updates per trial. The frame loop uses 12 updates per frame.

### Chrome

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.151 | 0.904 | 1.645 | 35.95 | 0.05 | 60.0 | 59.9 | 17.510 | 0.0 |
| **Bingo** | 2.997 | 1.653 | 1.911 | 40.39 | 0.23 | 60.0 | 60.0 | 17.385 | 0.0 |
| React | 18.769 | 14.617 | 63.882 | 52.45 | 1.32 | 60.0 | 59.9 | 17.555 | 0.0 |
| Vue | 19.631 | 15.714 | 3.047 | 58.80 | 1.91 | 60.1 | 60.0 | 17.495 | 0.0 |
| Solid | 13.600 | 13.180 | 3.699 | 43.83 | 0.77 | 60.0 | 59.8 | 17.550 | 0.0 |

### Firefox

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 3.431 | 3.069 | 9.214 | 65.50 | — | 116.1 | 119.9 | 10.640 | 2.2 |
| **Bingo** | 7.731 | 5.314 | 16.527 | 71.48 | — | 119.9 | 119.6 | 9.080 | 0.0 |
| React | 16.323 | 10.789 | 129.259 | 87.63 | — | 108.0 | 120.0 | 11.460 | 3.3 |
| Vue | 24.000 | 15.597 | 22.062 | 99.80 | — | 111.8 | 110.8 | 11.940 | 2.2 |
| Solid | 6.320 | 3.900 | 12.795 | 74.13 | — | 114.6 | 119.3 | 11.040 | 3.3 |

### WebKit

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 8.143 | 8.286 | 3.125 | 41.42 | — | 42.0 | 60.0 | 34.000 | 13.3 |
| **Bingo** | 10.000 | 8.857 | 4.911 | 51.31 | — | 44.8 | 59.9 | 27.000 | 11.1 |
| React | 16.286 | 13.429 | 66.964 | 74.63 | — | 42.9 | 60.0 | 26.000 | 5.6 |
| Vue | 23.429 | 19.000 | 7.589 | 96.23 | — | 45.3 | 60.2 | 24.000 | 1.1 |
| Solid | 15.000 | 13.286 | 6.250 | 54.45 | — | 44.8 | 59.9 | 26.000 | 11.1 |

## Reproduction

Run `npm run bench:current` for a new comparison or `npm run report:current` to recheck the [summary](browsers.json) and [raw samples](browsers-samples.json).

Run fingerprint `d17a6684028bcf0f2675fbf3309efdf8f1215003a0829904687dc80a6cd1dfe7`
