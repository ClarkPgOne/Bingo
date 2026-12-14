# Background work across animation frames

Use `scheduleFrames` when a long loop can publish partial results, such as indexing
search terms or preparing a large preview. Import it from `@bingo/core/frame` in
the workspace or a generated starter. The default core entry stays unchanged.

```ts
import { signal } from '@bingo/core'
import { scheduleFrames } from '@bingo/core/frame'

export function indexTitles(titles: readonly string[]) {
  const index: string[] = []
  const progress = signal(0)
  const task = scheduleFrames(
    titles.length,
    (i) => {
      index[i] = titles[i].trim().toLowerCase()
      progress.value = i + 1
    },
    { budgetMs: 4 },
  )
  return { index, progress, task }
}
```

Call `indexTitles` during component setup to cancel the job automatically on
unmount. A job scheduled inside an effect is cancelled when the effect reruns or
stops. Scheduling from an event handler or outside a Bingo scope also works.
In those cases, call `task.cancel()` or pass an `AbortSignal` to control its lifetime.
Create effects and cleanup hooks during setup. The asynchronous frame callbacks
run outside the original component scope.

```ts
const controller = new AbortController()
const task = scheduleFrames(1000, prepareRow, { signal: controller.signal })
cancelButton.onclick = () => controller.abort()

try {
  const status = await task.done
  if (status === 'completed') showPreview()
} catch (error) {
  showError(error)
}
```

## Timing and cancellation

- `scheduleFrames(count, work, options?)` calls `work(index)` in order from zero to
  `count - 1`. The first unit runs on the next animation frame. A count of zero
  finishes without requesting a frame. A pre-aborted signal cancels immediately.
- `budgetMs` defaults to 4 milliseconds per task per frame. The deadline starts at
  the frame timestamp, so time spent in earlier callbacks counts against the
  budget. Even a late frame runs one unit to keep the job moving.
- Each unit must be synchronous and small. The browser cannot interrupt it midway.
  An expensive unit, a reactive flush, layout or paint can take the frame over
  budget. Multiple jobs share the main thread. Hidden tabs may pause animation
  frames. This API requires browser animation frame support.
- Bingo calls `flushSync()` after each slice, including after cancellation or a
  thrown error. This also commits other pending Bingo writes. `nextTick()` still
  waits only for the existing reactive queue. Await `task.done` for the whole job.
  The browser may paint after the completion promise resolves.
- `task.cancel()` is idempotent. Cancellation stops future units and keeps previous
  changes. The current unit can finish. `task.done` resolves to `'completed'` or
  `'cancelled'`. If a unit or flush throws, the promise rejects. If both throw,
  `AggregateError.errors` contains both failures in order.
- An invalid count or budget throws immediately. Use a non-negative safe integer
  for the count and a positive, finite number for the budget. An async callback
  rejects the job with a `TypeError`. Keep network requests outside the loop.

## Browser smoke test

Run `npm run build:lib` and then `node scripts/frame-smoke.mjs` from the repository
root with Playwright’s browser engines installed. On macOS the test uses the
installed Chrome when available, falling back to Chromium otherwise. It also
runs in Firefox and WebKit. The test checks an intermediate value in a visible
mounted element, compares the final DOM with a synchronous reference, and checks
abort and unmount cleanup. It uses real animation frames with a deliberately tiny
budget to force yielding. No assertion depends on elapsed time or display refresh rate.
