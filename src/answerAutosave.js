// Serialize writes across questions; acknowledge only the latest local revision.
export function createAnswerAutosave({ save, onSaved, onError, delay = 400 }) {
  const pending = new Map(), revisions = new Map()
  let timer, running, disposed = false
  function enqueue(id, answer) {
    const revision = (revisions.get(id) || 0) + 1
    revisions.set(id,revision)
    pending.set(id,{ answer: structuredClone(answer), revision })
    clearTimeout(timer)
    timer = setTimeout(() => { void flush() },delay)
  }
  async function drain() {
    while (pending.size && !disposed) {
      const [id,job] = pending.entries().next().value
      pending.delete(id)
      try {
        const saved = await save(id,job.answer)
        if (!disposed && revisions.get(id) === job.revision) onSaved(id,saved)
      } catch (error) {
        if (!disposed) {
          if (revisions.get(id) === job.revision) onError(id,error)
          // Drafts remain in sessionStorage. Avoid repeated requests on a failed connection.
          for (const [queuedId] of pending) onError(queuedId,error)
          pending.clear()
        }
        break
      }
    }
  }
  async function flush() {
    clearTimeout(timer)
    while (!disposed) {
      if (running) { await running; continue }
      if (!pending.size) return
      const task = drain()
      running = task
      try { await task } finally { if (running === task) running = null }
    }
  }
  return { enqueue, flush, dispose() { disposed = true; clearTimeout(timer); pending.clear() } }
}
