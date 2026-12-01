export function parseRoster(text) {
  const rows = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const result = rows.map(line => {
    // Name-column paste from Excel, or the first column in a one-name-per-row CSV.
    if (line.startsWith('"')) return /^"((?:[^"]|"")*)"/.exec(line)?.[1].replace(/""/g, '"') || ''
    return line.split(/[\t,]/)[0].trim()
  })
  if (/^(姓名|考生姓名|name|candidate name)(\s*\/\s*(name|candidate name))?$/i.test(result[0] || '')) result.shift()
  return result
}

export function rosterCsv(rows) {
  const cell = value => {
    let text = String(value ?? '')
    if (/^[=+@\-\t\r]/.test(text)) text = "'" + text
    return '"' + text.replace(/"/g, '""') + '"'
  }
  const values = [['姓名 / Name','工种 / Trade','验证码 / Code','批次 / Batch','试卷编号 / Paper ID'],
    ...rows.map(row => [row.candidateName,row.examType === 'rivet' ? '铆工 / Platework' : '管工 / Pipefitter',row.code,row.batchName,row.preparedAttemptId])]
  return '\uFEFF' + values.map(row => row.map(cell).join(',')).join('\r\n')
}
