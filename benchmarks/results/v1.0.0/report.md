# Bingo browser comparison

2026-12-14T09:49:50.476Z · Apple M2 Pro · darwin arm64 · Playwright 1.55.1

Chrome 158.0.8127.108 · Firefox 141.0 · WebKit 26.0

React 19.3.1 · Vue 3.5.47 · Solid 1.9.21 · Production bundles · 1,280 × 800

## First mount target

This target covers a fresh document through DOM commit. Bundle loading, layout and paint are outside the timer. Ratios use the stored measurements before rounding for display.

| Browser | Native ms | Bingo ms | Bingo / native | 1.5× limit ms | Within limit |
| --- | ---: | ---: | ---: | ---: | --- |
| Chrome | 0.898 | 1.722 | 1.92× | 1.347 | No |
| Firefox | 1.140 | 2.686 | 2.36× | 1.710 | No |
| WebKit | 1.000 | 2.000 | 2.00× | 1.500 | No |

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
| Native JS | 0.898 | 0.448 | 0.176 | 15.77 | 0.05 | 60.0 | 59.9 | 17.505 | 0.0 |
| **Bingo** | 1.722 | 0.586 | 0.327 | 17.75 | 0.20 | 60.0 | 60.0 | 17.270 | 0.0 |
| React | 4.869 | 0.735 | 4.887 | 23.13 | 0.50 | 60.0 | 59.9 | 17.410 | 0.0 |
| Vue | 6.444 | 1.957 | 0.647 | 42.45 | 1.97 | 60.0 | 60.0 | 17.230 | 0.0 |
| Solid | 2.266 | 0.676 | 0.491 | 22.03 | 0.55 | 60.0 | 60.0 | 17.000 | 0.0 |

### Firefox

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.140 | 0.700 | 0.340 | 8.48 | — | 120.1 | 120.0 | 9.280 | 0.0 |
| **Bingo** | 2.686 | 0.834 | 6.196 | 11.59 | — | 120.0 | 120.2 | 9.200 | 1.1 |
| React | 5.994 | 1.671 | 16.003 | 16.89 | — | 119.9 | 120.2 | 9.240 | 1.1 |
| Vue | 14.237 | 6.411 | 7.149 | 40.83 | — | 120.7 | 117.1 | 8.940 | 0.0 |
| Solid | 3.454 | 1.157 | 0.891 | 17.31 | — | 99.2 | 120.5 | 22.960 | 10.0 |

### WebKit

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.000 | 0.714 | 0.244 | 16.41 | — | 60.2 | 60.3 | 17.000 | 0.0 |
| **Bingo** | 2.000 | 1.000 | 0.384 | 24.16 | — | 60.0 | 60.0 | 17.000 | 0.0 |
| React | 3.000 | 1.143 | 4.639 | 35.20 | — | 60.0 | 59.9 | 18.000 | 0.0 |
| Vue | 7.429 | 3.000 | 1.325 | 61.41 | — | 60.0 | 60.0 | 17.000 | 0.0 |
| Solid | 2.000 | 1.000 | 0.663 | 29.50 | — | 60.0 | 60.0 | 18.000 | 0.0 |

## Deep state

Each update changes 50 of 1,000 records at a depth of eight properties. The timing loop uses 160 updates per trial. The frame loop uses 12 updates per frame.

### Chrome

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.656 | 0.356 | 6.795 | 17.14 | 0.16 | 60.0 | 60.1 | 17.305 | 0.0 |
| **Bingo** | 2.985 | 1.984 | 47.835 | 26.11 | 0.78 | 60.0 | 60.0 | 17.385 | 0.0 |
| React | 4.588 | 0.537 | 143.259 | 23.20 | 0.48 | 60.0 | 60.0 | 17.300 | 0.0 |
| Vue | 8.744 | 3.754 | 101.299 | 54.70 | 3.15 | 60.0 | 60.0 | 17.455 | 0.0 |
| Solid | 9.611 | 6.414 | 103.000 | 52.53 | 3.21 | 60.0 | 60.0 | 17.425 | 0.0 |

### Firefox

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 0.894 | 0.514 | 7.857 | 9.78 | — | 120.0 | 119.7 | 8.980 | 0.0 |
| **Bingo** | 7.866 | 4.386 | 75.750 | 24.05 | — | 120.0 | 120.0 | 8.500 | 0.0 |
| React | 5.414 | 1.209 | 277.732 | 19.77 | — | 120.0 | 120.0 | 9.040 | 0.0 |
| Vue | 19.066 | 13.314 | 215.625 | 57.72 | — | 115.9 | 120.2 | 10.380 | 1.1 |
| Solid | 16.960 | 11.643 | 121.571 | 55.97 | — | 119.9 | 120.0 | 9.260 | 0.0 |

### WebKit

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.000 | 0.286 | 6.250 | 11.64 | — | 60.0 | 59.4 | 17.000 | 0.0 |
| **Bingo** | 3.714 | 2.857 | 33.929 | 34.61 | — | 60.0 | 59.9 | 17.000 | 0.0 |
| React | 3.000 | 1.000 | 111.607 | 28.05 | — | 60.0 | 59.9 | 18.000 | 0.0 |
| Vue | 9.000 | 6.143 | 124.107 | 77.63 | — | 59.8 | 59.7 | 18.000 | 0.0 |
| Solid | 8.571 | 7.000 | 100.893 | 63.61 | — | 60.0 | 59.9 | 17.000 | 0.0 |

## Large form

One update dispatches a bubbling input event and settles validation in a form with 1,000 fields. The timing loop uses 320 updates per trial. The frame loop uses 12 updates per frame.

### Chrome

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 1.135 | 0.923 | 1.482 | 35.95 | 0.05 | 60.0 | 60.0 | 17.420 | 0.0 |
| **Bingo** | 2.762 | 1.565 | 1.701 | 40.86 | 0.25 | 59.3 | 60.0 | 17.160 | 0.0 |
| React | 18.097 | 15.196 | 61.607 | 53.39 | 1.32 | 60.0 | 60.0 | 17.415 | 0.0 |
| Vue | 19.238 | 15.762 | 3.194 | 61.39 | 1.92 | 60.0 | 59.9 | 17.550 | 0.0 |
| Solid | 13.226 | 13.454 | 3.511 | 43.22 | 0.77 | 60.0 | 60.0 | 17.195 | 0.0 |

### Firefox

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 3.566 | 3.123 | 9.107 | 65.53 | — | 102.3 | 119.9 | 14.900 | 12.2 |
| **Bingo** | 7.237 | 5.451 | 17.330 | 71.20 | — | 106.2 | 120.0 | 13.120 | 6.7 |
| React | 16.660 | 11.403 | 128.938 | 87.73 | — | 111.5 | 120.0 | 10.800 | 0.0 |
| Vue | 24.934 | 17.214 | 21.687 | 98.67 | — | 79.7 | 110.9 | 32.380 | 22.2 |
| Solid | 6.131 | 3.657 | 13.143 | 74.31 | — | 119.2 | 120.2 | 9.080 | 0.0 |

### WebKit

| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native JS | 8.571 | 8.143 | 3.125 | 41.25 | — | 44.9 | 60.0 | 26.000 | 5.6 |
| **Bingo** | 10.857 | 9.286 | 3.571 | 53.69 | — | 45.1 | 60.0 | 25.000 | 3.3 |
| React | 16.429 | 13.714 | 68.750 | 74.55 | — | 40.8 | 60.0 | 29.000 | 36.7 |
| Vue | 22.286 | 17.714 | 8.036 | 95.97 | — | 44.6 | 60.0 | 25.000 | 3.3 |
| Solid | 14.000 | 12.286 | 6.250 | 54.38 | — | 45.0 | 60.0 | 25.000 | 4.4 |

## Reproduction

Run `npm run bench:current` for a new comparison or `npm run report:current` to recheck the [summary](browsers.json) and [raw samples](browsers-samples.json).

Run fingerprint `5a37d9722350d19a6be3e9410ec0085c269b9f6d854826e0bfa0cb8abf51b38e`
