type Callback = () => void
type Job = { run(): void; slot?: number }

const queue: (Job | undefined)[] = []
const resolved = Promise.resolve()
let pending: Promise<void> | undefined
let flushing = false

// A reaction is already a queue entry. Only standalone callbacks need adapters.
const callbacks = new WeakMap<Callback, Job>()
export function queueJob(job: Job | Callback) {
  if (typeof job !== 'function') return enqueue(job)
  let entry = callbacks.get(job)
  if (!entry) {
    entry = { run: () => job() }
    callbacks.set(job, entry)
  }
  enqueue(entry)
}

export function cancelJob(job: Job | Callback) {
  const entry = typeof job === 'function' ? callbacks.get(job) : job
  if (entry) cancel(entry)
}

/** @internal Used directly by reactive bindings. */
export function enqueue(job: Job) {
  if (job.slot !== undefined) return
  job.slot = queue.length
  queue.push(job)
  pending ??= resolved.then(drain)
}

/** @internal */
export function cancel(job: Job) {
  if (job.slot !== undefined) {
    queue[job.slot] = undefined
    job.slot = undefined
  }
}

// Synchronous commits may drain the queue many times in one turn. Reuse
// the already scheduled microtask until it actually runs.
function drain() {
  try {
    flush()
  } finally {
    pending = undefined
  }
}
/** @internal Preserve a lone failure and surface every error in a failed batch. */
export function reportErrors(errors: unknown[], aggregate?: boolean) {
  if (!aggregate && errors.length === 1) throw errors[0]
  if (errors.length) throw new AggregateError(errors, 'Bingo: batch failed')
}
function flush() {
  const initial = queue.length
  if (flushing || !initial) return
  flushing = true
  let runs: Map<Job, number> | undefined
  const errors: unknown[] = []
  let i = 0
  try {
    for (; i < queue.length; i++) {
      const job = queue[i]
      if (!job) continue
      job.slot = undefined
      // All initial entries are unique. Track run counts only when a job schedules more work.
      if (i >= initial) {
        runs ??= new Map()
        const count = (runs.get(job) ?? 0) + 1
        // Only a job reaching the cap needs to check for its one possible initial run.
        if (count > 100 || (count === 100 && queue.indexOf(job) < initial)) {
          errors.push(new Error('Bingo: circular updates'))
          break
        }
        runs.set(job, count)
      }
      try {
        job.run()
      } catch (error) {
        errors.push(error)
      }
    }
  } finally {
    for (; i < queue.length; i++) {
      const job = queue[i]
      if (job) job.slot = undefined
    }
    if (queue.length === 1) queue.pop()
    else queue.length = 0
    flushing = false
  }
  reportErrors(errors)
}

export function nextTick(): Promise<void> {
  return pending ?? resolved
}
export { flush as flushSync }
