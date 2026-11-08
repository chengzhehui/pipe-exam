// Fixed written questions; the support-drawing item is covered by OS-S1.
import { modelScreenshotAtlasAsset } from './model-screenshot-atlas.mjs'
const questions = [
  {
    "id": "FT-01",
    "code": "FT-01",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 1,
    "category": "泵口法兰配管 / Pump-nozzle flange piping",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "泵口法兰配管有哪些要求？",
      "en": "What are the requirements for piping connections at a pump-nozzle flange?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true,
    "paperAnswer": true
  },
  {
    "id": "FT-02",
    "code": "FT-02",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 2,
    "category": "有缝管预制安装 / Welded pipe fabrication and installation",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "单线图材料中材料为有缝管和有缝弯头，管工预制或安装需注意哪些？",
      "en": "The isometric specifies welded pipe and welded elbows. What should a pipefitter check during fabrication or installation?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true,
    "paperAnswer": true
  },
  {
    "id": "FT-03",
    "code": "FT-03",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 3,
    "category": "法兰螺栓紧固 / Flange bolt tightening",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "法兰螺栓怎样紧固？注意哪些要点？",
      "en": "How should flange bolts be tightened? What key points need attention?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true,
    "paperAnswer": true
  },
  {
    "id": "FT-04",
    "code": "FT-04",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 4,
    "category": "阀门安装流向 / Valve installation direction",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "闸阀、止回阀、截止阀、球阀、蝶阀、疏水阀，哪几个阀需要注意阀门安装流向？",
      "en": "Among gate, check, globe, ball and butterfly valves and steam traps, which need attention to flow direction during installation?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true,
    "paperAnswer": true
  },
  {
    "id": "FT-05",
    "code": "FT-05",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 5,
    "category": "管廊管线定位 / Pipe-rack line setting-out",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "管廊施工，施工队长已下发单线图纸给您，您通过什么方式定位管线位置？或者还需队长提供哪些图纸？",
      "en": "The supervisor has issued an isometric for pipe-rack work. How do you locate the line on site, and what other drawings or information do you need?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true,
    "paperAnswer": true
  },
  {
    "id": "FT-07",
    "code": "FT-07",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 7,
    "category": "试压准备、压力表与盲板 / Test preparation, gauges and blinds",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "（见单线图或模型图）管道试压前需做哪些准备工作？压力表你认为装在哪个位置合适？盲板装到哪个位置合适？",
      "en": "(See the isometric or model) What preparations are needed before a piping pressure test? Where should pressure gauges and test blinds be installed?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true
  },
  {
    "id": "FT-09",
    "code": "FT-09",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 8,
    "category": "单条管线安装顺序 / Single-line installation sequence",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "（见模型图）怎样能快速安装这条管线？此条管线的安装顺序是什么？",
      "en": "(See the model) How can this line be installed efficiently, and what should its installation sequence be?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true
  },
  {
    "id": "FT-10",
    "code": "FT-10",
    "version": 5,
    "module": "theory",
    "points": 0,
    "type": "text",
    "standardItem": 9,
    "category": "狭小空间安装顺序 / Tight-space installation sequence",
    "difficulty": "管工基础 / Pipefitting fundamentals",
    "stem": {
      "zh": "（见模型图）狭小空间中有多根不同管径的管线，管道合理的安装顺序是什么？",
      "en": "(See the model) Several pipe sizes share a confined space. What is a practical installation sequence?"
    },
    "options": [],
    "asset": {
      "type": "none",
      "url": "",
      "hint": {
        "zh": "",
        "en": ""
      }
    },
    "recordOnly": true
  }
]

export function fixedTheoryQuestions() {
  return structuredClone(questions).map(q=>q.standardItem>=7?{...q,version:6,asset:modelScreenshotAtlasAsset()}:q)
}
