import { readFileSync } from 'node:fs'

const atlas = JSON.parse(readFileSync(new URL('../data/support-atlas.json', import.meta.url), 'utf8'))

export function supportAtlasAsset() {
  return {
    type: 'drawing-pages', url: '', manualSelection: true,
    drawingNumber: 'PIPING SUPPORT STD. DWG.',
    hint: {
      zh: '由考官点击页码选择图纸，不随机抽取。页码按原PDF实际页序；点击图纸可放大，支持拖动和缩放。',
      en: 'The examiner selects a page; no random sampling. Numbers follow the original PDF page order. Enlarge the drawing to pan and zoom.',
    },
    views: structuredClone(atlas.views),
  }
}
