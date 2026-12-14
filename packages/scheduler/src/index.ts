type Callback = () => void
type Job = Callback | { run(): void; slot?: number }

const queue: (Job | undefined)[] = []
const callbacks = new Map<Callback, number>()
const resolved = Promise.resolve()
let pending: Promise<void> | undefined
let flushing = false

/** Object jobs carry their own queue position. Don't allocate a Set entry per invalidated binding. */
export function queueJob(job: Job) {
  if (typeof job === 'function') {
    if (callbacks.has(job)) return
    callbacks.set(job, queue.length)
  } else {
    if (job.slot !== undefined) return
    job.slot = queue.length
  }
  queue.push(job)
  pending ??= resolved.then(drain)
}
function release(job: Job) {
  if (typeof job === 'function') callbacks.delete(job)
  else job.slot = undefined
}
export function cancelJob(job: Job) {
  const index = typeof job === 'function' ? callbacks.get(job) : job.slot
  if (index === undefined) return
  queue[index] = undefined
  release(job)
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
function flush() {
  if (flushing || !queue.length) return
  flushing = true
  const initial = queue.length
  let runs: Map<Job, number> | undefined
  let errors: unknown[] | undefined
  let i = 0
  try {
    for (; i < queue.length; i++) {
      const job = queue[i]
      if (!job) continue
      release(job)
      // All initial entries are unique. Track run counts only when a job schedules more work.
      if (i >= initial) {
        if (!runs) {
          runs = new Map()
          for (let k = 0; k < initial; k++) {
            const first = queue[k]
            if (first) runs.set(first, 1)
          }
        }
        const count = (runs.get(job) ?? 0) + 1
        if (count > 100) {
          ;(errors ??= []).push(new Error('Bingo: circular reactive updates (over 100 runs)'))
          break
        }
        runs.set(job, count)
      }
      try {
        if (typeof job === 'function') job()
        else job.run()
      } catch (error) {
        ;(errors ??= []).push(error)
      }
    }
  } finally {
    for (; i < queue.length; i++) {
      const job = queue[i]
      if (job) release(job)
    }
    // Avoid resetting the backing array for a single, frequent text or form job.
    if (queue.length === 1) queue.pop()
    else queue.length = 0
    flushing = false
  }
  if (errors?.length === 1) throw errors[0]
  if (errors) throw new AggregateError(errors, 'Bingo: update failed')
}

export function nextTick(): Promise<void> {
  return pending ?? resolved
}
export { flush as flushSync }
