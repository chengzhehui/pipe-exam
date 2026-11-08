import { readFileSync } from 'node:fs'

const atlas = JSON.parse(readFileSync(new URL('../data/pid-atlas.json', import.meta.url), 'utf8'))

export function pidAtlasAsset() {
  return {
    type: 'drawing-pages', url: '', manualSelection: true,
    drawingNumber: 'PID流程识图 / P&ID process flow drawings',
    atlasLabel: { zh: '按图号选择6张PID图', en: 'Select one of six P&IDs by drawing number' },
    selectorLabel: { zh: '图号', en: 'Drawing number' },
    hint: {
      zh: '由考官点击图号选择PID图，不随机抽取。点击图纸可放大、拖动和缩放，也可打开对应PDF查看细节。',
      en: 'The examiner selects a P&ID by drawing number; no random sampling. Enlarge the drawing to pan and zoom, or open its PDF for details.',
    },
    views: structuredClone(atlas.views),
  }
}
