import { readFileSync } from 'node:fs'

const atlas = JSON.parse(readFileSync(new URL('../data/iso-material-atlas.json', import.meta.url), 'utf8'))

export function isoMaterialAtlasAsset() {
  return {
    type: 'drawing-pages', url: '', manualSelection: true,
    drawingNumber: '单线图材料识图题库 / Isometric materials atlas',
    atlasLabel: { zh: '合并PDF第1—10页', en: 'Merged PDF pages 1–10' },
    hint: {
      zh: '由考官选择图纸，不随机抽取。按钮页码与《单线图材料识图题库_10页.pdf》第1—10页一致；点击图纸可放大查看材料表。',
      en: 'The examiner selects a drawing; no random sampling. Buttons match pages 1–10 of the merged atlas PDF. Enlarge the drawing to read its bill of materials.',
    },
    views: structuredClone(atlas.views),
  }
}
