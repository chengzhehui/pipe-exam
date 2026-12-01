// Standard metric centre-to-end dimensions, NOT values derived from 1.5 * DN.
// Columns: DN, NPS, 90deg LR A (mm), 45deg LR B (mm).
// Verified against the manufacturer catalogue, PDF page 1:
// https://www.uspeinc.com/data/CATALOGUE%20OF%20FITTINGS.pdf
// Cross-check: Rhinofitt catalogue p.14 (use NPS for matching; its 40in DN label is a typo).
export const dimensions = [
  [25, 1, 38, 22], [32, 1.25, 48, 25], [40, 1.5, 57, 29],
  [50, 2, 76, 35], [65, 2.5, 95, 44], [80, 3, 114, 51],
  [100, 4, 152, 64], [125, 5, 190, 79], [150, 6, 229, 95],
  [200, 8, 305, 127], [250, 10, 381, 159], [300, 12, 457, 190],
  [350, 14, 533, 222], [400, 16, 610, 254], [450, 18, 686, 286],
  [500, 20, 762, 318], [600, 24, 914, 381], [700, 28, 1067, 438],
  [800, 32, 1219, 502], [1000, 40, 1524, 632],
]
const catalogue = {
  title: '钢制管件目录 / Steel fittings catalogue · PDF p.1',
  url: 'https://www.uspeinc.com/data/CATALOGUE%20OF%20FITTINGS.pdf',
  note: '长半径弯头公制中心至端面尺寸：90°用A列、45°用B列；按DN/NPS对应查表，不用1.5×DN代替。 / Metric LR centre-to-end dimensions: column A for 90°, B for 45°; match DN/NPS rather than applying 1.5 × DN.',
}

export function randomElbowQuestion(choose) {
  const variants = dimensions.filter(([dn]) => [100,150,200,250,300,350,400].includes(dn))
  const [dn,nps,height90,height45] = variants[choose(0,variants.length)]
  return {
    ...examinerElbowQuestion(), version: 2, dn, nps, referenceVariant: `DN${dn}`,
    stem: {
      zh: `DN${dn}（${nps}寸）的90度长半径弯头和45度长半径弯头，高度分别是多少mm？`,
      en: `For DN${dn} (NPS ${nps}), what are the respective heights in mm of the 90° and 45° long-radius elbows?`,
    },
    fields: examinerElbowQuestion().fields.filter(f => f.key !== 'dn'),
    answer: {height90,height45}, tolerances: {height90:0,height45:0},
  }
}
export function elbowQuestions() {
  return dimensions.flatMap(([dn,nps,a,b]) => [45, 90].map(angle => {
    const height = angle === 90 ? a : b
    const size = ({1.25:'1¼',1.5:'1½',2.5:'2½'})[nps] || String(nps)
    return {
      id: `EC-DN${dn}-${angle}`, code: `EC-DN${dn}-${angle}`, version: 5, module: 'drawing',
      category: '弯头计算 / Elbow calculations', type: 'fields', points: 0, dn, nps, angle,
      stem: {
        zh: `DN${dn}（${size}寸）的${angle}°长半径弯头，高度是多少mm？`,
        en: `What is the height in mm of a DN${dn} (NPS ${size}), ${angle}° long-radius elbow?`,
      },
      options: [], asset: { type: 'none', url: '', hint: { zh: '', en: '' } },
      fields: [{ key: 'height', label: { zh: '弯头高度', en: 'Elbow height' }, type: 'number', unit: 'mm', step: 1 }],
      answer: { height }, tolerances: { height: 0 },
      explanation: {
        zh: `DN${dn}对应NPS ${size}，长半径${angle}°弯头的公制中心至端面尺寸为${height}mm，取尺寸表${angle === 90 ? 'A' : 'B'}列。DN是公称口径，不能把1.5×DN或理想圆弧计算结果直接当作标准尺寸。`,
        en: `DN${dn} corresponds to NPS ${size}. The metric LR ${angle}° centre-to-end dimension is ${height}mm, from table column ${angle === 90 ? 'A' : 'B'}. Nominal DN shortcuts or ideal-arc geometry do not replace tabulated fitting dimensions.`,
      },
      sources: [{...catalogue}],
    }
  }))
}

export function examinerElbowQuestion() {
  return {
    id: 'EC-EXAMINER', code: 'EC-EXAMINER', version: 1, module: 'drawing',
    category: '弯头计算 / Elbow calculations', type: 'fields', points: 0, recordOnly: true,
    stem: {
      zh: '由考官指定规格：（DN100、DN150、DN200、DN250、DN300、DN350、DN400）的90度长半径弯头和45度长半径弯头，高度分别是多少？',
      en: 'The examiner specifies a size from DN100, DN150, DN200, DN250, DN300, DN350 or DN400. What are the respective heights of the 90° and 45° long-radius elbows?',
    },
    options: [], asset: { type: 'none', url: '', hint: { zh: '', en: '' } },
    fields: [
      { key: 'dn', label: { zh: '考官指定规格', en: 'Examiner-specified size' }, type: 'select', options: [100,150,200,250,300,350,400].map(dn => ({ value: `DN${dn}`, zh: `DN${dn}`, en: `DN${dn}` })) },
      { key: 'height90', label: { zh: '90°长半径弯头高度', en: '90° long-radius elbow height' }, type: 'number', unit: 'mm', step: 1 },
      { key: 'height45', label: { zh: '45°长半径弯头高度', en: '45° long-radius elbow height' }, type: 'number', unit: 'mm', step: 1 },
    ],
  }
}
