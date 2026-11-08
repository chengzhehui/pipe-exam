import { readFileSync } from 'node:fs'

const atlas=JSON.parse(readFileSync(new URL('../data/model-screenshot-atlas.json',import.meta.url),'utf8'))

export function modelScreenshotAtlasAsset() {
  return {
    type:'drawing-pages',url:'',manualSelection:true,
    drawingNumber:'模型截图 / Model screenshots',
    atlasLabel:{zh:'按文件名数字顺序1—10编号',en:'Figures numbered by filenames 1–10'},
    selectorLabel:{zh:'图号',en:'Figure'},
    hint:{
      zh:'由考官选择模型截图，不随机抽取。图1—图10对应原文件1.png—10.png；点击图片可放大、拖动和缩放。',
      en:'The examiner selects a model screenshot; no random sampling. Figures 1–10 correspond to files 1.png–10.png. Enlarge the image to pan and zoom.',
    },
    views:structuredClone(atlas.views),
  }
}
