import { readFileSync } from 'node:fs'
import { randomInt } from 'node:crypto'
const bank = JSON.parse(readFileSync(new URL('../data/material-items.json', import.meta.url),'utf8'))

export function sampleMaterialItems(question, choose = randomInt) {
  if (question.id !== 'OS-B1') return question
  const page = question.asset.views[0].sourcePage
  const entry = bank.pages.find(row => row.page === page)
  if (!entry || entry.items.length < 3) throw new Error('Missing material answer bank')
  const pool = [...entry.items]
  const selected = []
  for (let i=0;i<3;i++) selected.push(pool.splice(choose(0,pool.length),1)[0])
  const numbers = selected.map(item => item.itemNo).sort((a,b)=>a-b)
  return {...question,version:6, materialItemNos:numbers, referenceVariant:`page-${page}`,
    stem:{zh:`查看本题单线图材料表，回答材料序号 ${numbers.join('、')} 分别是什么材料，并说明名称或缩写、规格、材质、连接形式及图示数量。图上未注明的信息，请说明还需查什么资料。`,en:`Study this isometric's bill of materials. Identify items ${numbers.join(', ')} and explain their names or abbreviations, sizes, materials, connections and listed quantities. State which further information is needed if it is not shown.`},
  }
}
