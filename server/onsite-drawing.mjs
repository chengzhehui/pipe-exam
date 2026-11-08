// The examiner supplies actual drawings and identifies one target per category.
// The examiner manually selects the drawing for each on-site category.
import { supportAtlasAsset } from './support-atlas.mjs'
import { isoMaterialAtlasAsset } from './iso-material-atlas.mjs'
import { planLayoutAtlasAsset } from './plan-layout-atlas.mjs'
import { pidAtlasAsset } from './pid-atlas.mjs'
import { hatchedIsoAtlasAsset } from './hatched-iso-atlas.mjs'
const categories = [
  ['S', '支架材料 / Supports',
    '查看考官选择的支架详图，写出材料构成和各项数量，并在图上指出对应部位。',
    'Study the support detail selected by the examiner. List the component materials and quantities and identify each on the drawing.'],
  ['P', '平面走向 / Plan routing',
    '查看考官选择的管道平面布置图，按考官指定的管线，现场演示或画出管道走向。结合现场提供的剖面或标高资料，说明转弯、升降和支管方向。',
    'Study the piping layout selected by the examiner. Demonstrate or sketch the route of the designated line in person. Use any supplied sections or elevations to explain turns, rises, drops and branch directions.'],
  ['I', '阴影走向 / Hatched isometrics',
    '查看考官选择的单线图，针对考官指定的阴影部分，现场演示或画出该段管道的空间走向，说明两端接口、转弯和升降方向。',
    'Study the isometric selected by the examiner. For the designated shaded region, demonstrate or sketch its spatial route in person and explain end connections, turns, rises and drops.'],
  ['B', '英文材料表 / English BOM',
    '查看考官选择的单线图及英文材料表，解释考官指定的材料条目，包括名称或缩写、规格、材质、连接形式及数量单位。条目没有注明的信息，请说明还需要查什么资料。',
    'Study the isometric and English bill of materials selected by the examiner. Explain the designated items: names or abbreviations, size, material, end connections, quantities and units. Identify any further information needed for items not specified.'],
  ['PID', 'PID流程 / P&ID process flow',
    '查看考官选择的PID图，如果能看懂，请描述图中的工艺流程。',
    'Study the P&ID selected by the examiner. If you can read it, describe the process flow shown in the diagram.'],
]

export function onsiteDrawingPrompts() {
  return categories.map(([prefix, category, zh, en]) => ({
    id: `OS-${prefix}1`, code: `OS-${prefix}1`, version: 5, recordOnly: true, module: 'drawing',
    category, type: 'onsite', points: 0, stem: { zh, en },
    options: [], asset: prefix === 'S' ? supportAtlasAsset() : prefix === 'B' ? isoMaterialAtlasAsset() : prefix === 'P' ? planLayoutAtlasAsset() : prefix === 'PID' ? pidAtlasAsset() : hatchedIsoAtlasAsset(),
    onsiteInstructions: {
      zh: '由考官点击页码或图号选图，以口述或现场演示作答，可记录要点。',
      en: 'The examiner selects a page or figure. Respond orally or demonstrate and record key points.',
    },
  }))
}

export function normalizeOnsiteAnswer(value, partial = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['drawingRef', 'response', 'performed'].includes(key))) throw new Error('Invalid answer: onsite response')
  const out = { drawingRef: '', response: '', performed: false }
  for (const key of ['drawingRef', 'response']) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > (key === 'drawingRef' ? 200 : 6000))) throw new Error('Invalid answer: onsite text')
    out[key] = (value[key] || '').trim()
  }
  if (value.performed !== undefined && typeof value.performed !== 'boolean') throw new Error('Invalid answer: onsite demonstration')
  out.performed = value.performed === true
  if (!partial && !out.performed && !out.response) throw new Error('Invalid answer: missing onsite response')
  return out
}

export function normalizeTextAnswer(value, partial = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['response','drawingRef'].includes(key)) || (value.response !== undefined && (typeof value.response !== 'string' || value.response.length > 6000))) throw new Error('Invalid answer: written response')
  if (value.drawingRef !== undefined && (typeof value.drawingRef !== 'string' || value.drawingRef.length > 200)) throw new Error('Invalid answer: drawing reference')
  const response = (value.response || '').trim()
  if (!partial && !response) throw new Error('Invalid answer: missing written response')
  return { response, ...(value.drawingRef !== undefined ? {drawingRef:value.drawingRef.trim()} : {}) }
}
