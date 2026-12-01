import { readFileSync } from 'node:fs'

const assets = JSON.parse(readFileSync(new URL('../data/rivet-exam-assets.json', import.meta.url), 'utf8'))
function asset(views) {
  if (!views.length) return { type: 'none', url: '', hint: { zh: '', en: '' } }
  return {
    type: 'drawing-pages', url: views[0].url, manualSelection: false,
    drawingNumber: '铆工考试配图 / Structural & platework exam drawing',
    atlasLabel: { zh: views.length > 1 ? '请查看本题全部配图' : '本题配图', en: views.length > 1 ? 'Review all figures for this question' : 'Question drawing' },
    hint: { zh: '点击图片可放大、拖动和缩放；需要画图时请画在答卷上，可在下方记录要点。', en: 'Tap the image to enlarge, pan and zoom. Draw sketches on the answer sheet and record key points below.' },
    views: structuredClone(views),
  }
}
const theory = [
  ['钢结构材料标识', 'Structural material designations',
    '查看钢结构材料表，DESCRIPTION列中的 UC203×203×46、PL20×210、BOLT M24×80+1N+1W+HG 分别表示什么？',
    'Study the structural bill of materials. What do UC203×203×46, PL20×210 and BOLT M24×80+1N+1W+HG in the DESCRIPTION column mean?', [0]],
  ['高强螺栓紧固', 'High-strength bolt tightening',
    '本项目主要采用大六角头高强螺栓，施工中螺栓紧固有什么要求？步骤是什么？',
    'The project mainly uses high-strength bolts with large hexagonal heads. What are the requirements and sequence for tightening these bolts?', [1]],
  ['钢结构安装流程', 'Structural steel erection sequence',
    '本项目主要采用无垫铁施工，钢结构已预制完成并已转运至现场，连接方式均为螺栓连接，请写出结构施工从开始至验收结束的流程。',
    'The project uses erection without permanent steel packing shims. Prefabricated steelwork has arrived on site and all connections are bolted. Describe the work sequence from preparation through final acceptance.', [1]],
  ['钢结构施工组织', 'Structural erection planning',
    '本项目主要采用无垫铁施工，钢结构已预制完成并已转运至现场，连接方式均为螺栓连接。作为铆工班组长，您有什么方法能快速完成结构施工？',
    'The project uses erection without permanent steel packing shims. Prefabricated steelwork has arrived on site and all connections are bolted. As the fitter team leader, how would you organize the work to complete erection efficiently?', [1]],
  ['柱脚放样下料', 'Column-base layout and cutting',
    '查看本题两张钢柱柱脚配图，在答题纸中写出筋板和垫片的规格尺寸。',
    'Review both column-base figures for this question. Write the sizes and dimensions of the stiffener plates and packing plates on your answer sheet.', [2, 3]],
  ['支架零件下料', 'Support part cutting patterns',
    '查看下图，在答卷上画出需要下料的样图形状（无需尺寸），并对应写出所需材料的块数。',
    'Study the drawing. Sketch the shapes of the parts to be cut on your answer sheet, without dimensions, and state the required number of pieces for each shape.', [4]],
  ['储罐底板铺设', 'Tank bottom-plate laying',
    '储罐施工，罐底板铺设顺序是什么？注意哪些细节？',
    'What is the laying sequence for storage-tank bottom plates? What details require attention?', []],
  ['储罐倒装法', 'Tank jack-up construction',
    '倒装法施工，装配顺序和关键控制点有哪些？',
    'For the jack-up method of tank construction, what are the assembly sequence and key control points?', []],
  ['弯曲件展开计算', 'Development of bent components',
    '储罐壁板、底板的下料涉及展开计算，弯曲件展开长度应按什么尺寸计算？',
    'Cutting tank shell and bottom plates involves development calculations. Which dimensional basis should be used to calculate the developed length of a bent component?', []],
  ['储罐施工试验', 'Tank construction tests',
    '储罐施工过程中和施工完成后需做哪些试验？',
    'Which tests are required during storage-tank construction and after completion?', []],
]
const practical = [
  ['RV-P3', '储罐排污孔制作', 'Tank drain cleanout fabrication',
    '查看实操图1（带放水管排污孔详图），按考官指定的储罐容积、放水管规格及系列，列出需要制作的主要零件和数量，现场演示或画出主要下料形状，并说明制作、组对顺序及检查要点。',
    'Study practical figure 1 (the drain cleanout detail). For the tank capacity, drain size and series specified by the examiner, list the main parts and quantities. Demonstrate or sketch the principal cutting patterns and explain fabrication, fit-up and inspection steps.'],
  ['RV-P1', '斜支撑节点放样', 'Inclined-brace connection layout',
    '查看实操图2，按考官指定的节点和规格，现场演示或在答卷上画出需要下料的零件，标注主要尺寸并列出数量，说明放样、下料和组对步骤。',
    'Study practical figure 2. For the connection and size specified by the examiner, demonstrate the layout or sketch the parts to be cut on your answer sheet. Mark principal dimensions, list quantities and explain layout, cutting and fit-up steps.'],
  ['RV-P2', '梁中部斜撑节点', 'Mid-beam brace connection',
    '查看实操图3，按考官指定的左侧或右侧节点，现场演示或在答卷上画出连接板和斜撑端部的下料形状，说明角度、尺寸如何确定，以及组对时需要检查哪些部位。',
    'Study practical figure 3. For the left or right connection specified by the examiner, demonstrate or sketch the cutting shapes for the connection plate and brace end. Explain how to determine angles and dimensions and what to check during fit-up.'],
]

export function rivetQuestions() {
  return [
    ...theory.map(([zhCategory, enCategory, zh, en, figures], index) => ({
      id: `RV-T${String(index + 1).padStart(2, '0')}`, code: `RV-T${String(index + 1).padStart(2, '0')}`, version: 1,
      module: 'theory', category: `${zhCategory} / ${enCategory}`, type: 'text', recordOnly: true, paperAnswer: true, points: 0,
      stem: { zh, en }, options: [], asset: asset(figures.map(i => assets.theory[i])),
    })),
    ...practical.map(([id, zhCategory, enCategory, zh, en], index) => ({
      id, code: id, version: 2,
      module: 'workshop', category: `${zhCategory} / ${enCategory}`, type: 'onsite', recordOnly: true, points: 0,
      stem: { zh, en }, options: [], asset: asset([assets.practical[index]]),
    })),
  ]
}
