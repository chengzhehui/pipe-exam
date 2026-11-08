import { readFileSync } from 'node:fs'

const atlas = JSON.parse(readFileSync(new URL('../data/hatched-iso-atlas.json', import.meta.url), 'utf8'))

export function hatchedIsoAtlasAsset() {
  return {
    type: 'drawing-pages', url: '', manualSelection: true,
    drawingNumber: '阴影图纸识图题库 / Hatched isometric atlas',
    atlasLabel: { zh: 'ISO-2.pdf原文件页序', en: 'Original page order in ISO-2.pdf' },
    selectorLabel: { zh: '页码', en: 'Page' },
    hint: {
      zh: '由考官点击原PDF页码选图，不随机抽取。页码按ISO-2.pdf实际页序，不是图纸印刷页号。点击图纸可放大、拖动和缩放，也可打开所选页的独立PDF。',
      en: 'The examiner selects a source PDF page; no random sampling. Numbers follow the actual page order in ISO-2.pdf, not printed sheet numbers. Enlarge to pan and zoom, or open the extracted single-page PDF.',
    },
    views: structuredClone(atlas.views),
  }
}
