// Only components incident to a shop weld belong to a prefab spool.
export function prefabColors(welds, choices) {
  const parent = new Map()
  const find = id => { if (!parent.has(id)) parent.set(id, id); if (parent.get(id) !== id) parent.set(id, find(parent.get(id))); return parent.get(id) }
  for (const weld of welds) {
    if (choices[weld.id] !== 'S') continue
    const ids = weld.connectedComponentIds || []
    ids.forEach(id => { parent.set(find(id), find(ids[0])) })
  }
  const adjacency = new Map([...parent.keys()].map(id => [find(id), new Set()]))
  for (const weld of welds) {
    if (choices[weld.id] !== 'F') continue
    const roots = [...new Set((weld.connectedComponentIds || []).filter(id => parent.has(id)).map(find))]
    roots.forEach(a => roots.forEach(b => { if (a !== b) adjacency.get(a).add(b) }))
  }
  const colors = new Map()
  const palette = ['#FACC15', '#F59E0B', '#A78BFA', '#38BDF8']
  // Breadth-first coloring alternates yellow/orange on tree-like pipe topology.
  for (const root of [...adjacency.keys()].sort()) {
    if (colors.has(root)) continue
    const queue = [root]; const queued = new Set(queue)
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]
      const used = new Set([...adjacency.get(id)].map(n => colors.get(n)))
      let color = 0; while (used.has(color)) color++
      colors.set(id, color)
      for (const next of [...adjacency.get(id)].sort()) if (!queued.has(next) && !colors.has(next)) { queued.add(next); queue.push(next) }
    }
  }
  return new Map([...parent.keys()].map(id => { const n = colors.get(find(id)); return [id, palette[n] || `hsl(${n * 137.5 % 360}, 70%, 60%)`] }))
}
