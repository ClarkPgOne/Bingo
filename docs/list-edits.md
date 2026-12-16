# Sustained list edits

Run `npm run bench:edits` with Google Chrome installed. The command builds the workspace and bundles the current BingoX and native JS drivers from `benchmarks/compare`. It uses Playwright's Chrome channel and fulfills the page locally. No archived bundles or running server are needed.

The default run uses 12 trials. Each trial visits four fresh documents covering both drivers and both key types. Every four trials balance which driver and which key type goes first. Use `npm run bench:edits -- --long` for 48 trials. Copy `test-results/list-edits.json` before repeating a run to keep the previous result.

Each document mounts 10,000 rows once, runs eight warmup updates and forces layout. Each of the next 24 synchronous updates appends one character to every tenth row, changing 1,000 text nodes. BingoX updates row signals and flushes once per update. Native JS writes through stored text references and ignores keys. Numeric and string keys exercise different BingoX list setups. These edits leave item order and keys intact.

- `commitMs` measures the full 24-update burst without any intervening layout reads.
- `totalMs` includes one forced layout after that burst.
- `commitPerUpdateMs` and `totalPerUpdateMs` divide those durations by 24. The second amortizes the **single** final layout across the edits. Neither value measures paint, frame rate or end-to-end input latency.

After timing, each document checks the list height, row order, row and text node identities, all final labels and root disposal. The JSON file records environment details, SHA-256 hashes of both bundles, workload settings, raw document samples in execution order and per-driver medians for each key type. Compare medians on the same machine with the same Chrome version. Keep the existing single-update benchmark for first-edit costs.
