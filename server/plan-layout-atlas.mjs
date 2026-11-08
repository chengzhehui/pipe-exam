import { readFileSync } from 'node:fs'

const atlas = JSON.parse(readFileSync(new URL('../data/plan-layout-atlas.json', import.meta.url), 'utf8'))

export function planLayoutAtlasAsset() {
  return {
    type: 'drawing-pages', url: '', manualSelection: true,
    drawingNumber: '平面布置图 / Piping layout drawings',
    atlasLabel: { zh: 'Word文档图片顺序1—7', en: 'Figures 1–7 in Word document order' },
    selectorLabel: { zh: '图号', en: 'Figure' },
    hint: {
      zh: '由考官选择图1—图7，不随机抽取。图号严格对应《平面布置图.doc》中图片的先后顺序；点击图纸可放大、拖动和缩放。',
      en: 'The examiner selects Figure 1–7; no random sampling. Figure numbers follow the picture order in the source Word document. Enlarge the drawing to pan and zoom.',
    },
    views: structuredClone(atlas.views),
  }
}
