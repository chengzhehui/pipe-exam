"""Create a field checklist; import the actual control codes after H3 form editing."""
import argparse
import json
import re
from pathlib import Path
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

ROOT=Path(__file__).resolve().parents[1]
TEMPLATE=ROOT/'docs/氚云考试结果主子表_字段调整与控件映射.xlsx'
ROWS=[
 ('主表','examId','考试编号','单行文本（唯一）','是','新增；按试卷UUID去重，建议设置不允许重复'),
 ('主表','name','姓名','单行文本','是','复用已有姓名控件，保留原编码'),
 ('主表','examType','考试类型','单行文本','是','管工/铆工，保留中英文标签'),
 ('主表','score','得分','数字（允许小数）','是','复用原得分控件，允许0.5分'),
 ('主表','total','满分','数字','是','当前均为100'),
 ('主表','questionCount','题目数量','数字','是','管工16、铆工13'),
 ('主表','submittedAt','考试提交时间','日期时间','是','自定义考试时间；系统创建时间不由代码写入'),
 ('主表','gradedAt','评分完成时间','日期时间','是','与提交时间分开记录'),
 ('主表','gradeStatus','评分状态','单行文本','是','AI评分完成或AI初评待复核，勿当正式人工成绩'),
 ('主表','model','评分模型','单行文本','是','DeepSeek模型名；每题评分方法见子表'),
 ('主表','referenceVersion','答案版本','单行文本','是','保留本场实际使用的参考版本'),
 ('主表','needsReview','需人工复核','是/否文本或单选','否','当前主表API返回文本，写入是/否；若改逻辑开关需同步修改valueFormats'),
 ('子表控件','control','逐题作答评分明细','子表','是','可将原“思路作答明细”改显示名并保留子表控件编码，覆盖所有题目'),
 ('子表字段','number','题号','数字','是','显示顺序1—16或1—13'),
 ('子表字段','questionId','题目编号','单行文本','是','稳定ID，例如FT-01、RV-P3'),
 ('子表字段','module','题目模块','单行文本','是','theory/drawing/prefab/schedule/workshop'),
 ('子表字段','question','题目内容','多行文本','是','建议容量12000字符，保存中英文题干'),
 ('子表字段','reference','图纸规格及抽选内容','多行文本','是','页码/模型/规格和材料序号'),
 ('子表字段','maxScore','本题满分','数字','是','分项评分不超过本题满分'),
 ('子表字段','answer','考生作答摘要','多行文本','是','建议容量12000字符；排产为资源及任务汇总，完整逐口任务仍保存在本地'),
 ('子表字段','score','AI得分','数字（允许小数）','是','初评分，不应覆盖后续人工复核分'),
 ('子表字段','explanation','评分说明','多行文本','是','建议容量12000字符，中英文理由'),
 ('子表字段','criteria','分项评分JSON','多行文本','是','建议容量12000字符，包含每项满分、得分、理由与作答证据'),
 ('子表字段','needsReview','需人工复核','逻辑开关','是','草稿答案、现场演示或条件缺失等情况'),
 ('子表字段','reviewReason','复核原因','多行文本','是','建议容量12000字符，保留不确定性说明'),
 ('子表字段','referenceAnswer','本题参考答案','多行文本','否','可选，保存本场实际使用的通用和变体参考，供氚云中复核'),
]


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--import-file',type=Path)
    parser.add_argument('--output',type=Path,default=ROOT/'data/h3-result-mapping.json')
    args=parser.parse_args()
    if args.import_file:
        sheet=load_workbook(args.import_file,data_only=True)['控件映射']
        mapping={'enabled':True,'timeZone':'Asia/Shanghai','valueFormats':{'main.needsReview':'yes_no'},'schemaCode':'D148357sme07c4f0e74e44d23b2f8d59c571a7ece','main':{},'child':{'control':'','fields':{}}}
        expected={(r[0],r[1]):r for r in ROWS}
        missing=[]
        seen=set()
        for values in sheet.iter_rows(min_row=2,values_only=True):
            scope,key,_,_,required,_,code=values[:7]
            if (scope,key) not in expected:
                raise ValueError(f'Unknown field row: {scope}/{key}')
            if (scope,key) in seen:raise ValueError('Duplicate row')
            seen.add((scope,key))
            code=str(code or '').strip()
            if code and not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*',code):raise ValueError(f'Invalid control code: {scope}/{key}')
            if not code and expected[(scope,key)][4]=='是':missing.append(f'{scope}/{key}')
            if scope=='主表':mapping['main'][key]=code
            elif scope=='子表控件':mapping['child']['control']=code
            else:mapping['child']['fields'][key]=code
        if len(seen)!=len(expected) or missing:raise ValueError('Missing actual control codes: '+','.join(missing))
        for scope in [[*mapping['main'].values(),mapping['child']['control']],list(mapping['child']['fields'].values())]:
            codes=[v for v in scope if v]
            if len(codes)!=len(set(codes)):raise ValueError('Duplicate control codes in the same scope')
        args.output.write_text(json.dumps(mapping,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        print('Imported control mapping. The server will retry blocked uploads when the mapping validates.')
        return
    workbook=Workbook();sheet=workbook.active;sheet.title='控件映射'
    sheet.append(['层级','逻辑映射键（勿改）','建议显示名称','控件类型','必需','调整说明','实际控件编码（请填写）'])
    for row in ROWS:sheet.append([*row,''])
    sheet.freeze_panes='A2';sheet.auto_filter.ref=sheet.dimensions
    for index,width in enumerate([15,27,26,27,9,80,34],1):sheet.column_dimensions[chr(64+index)].width=width
    for cell in sheet[1]:cell.fill=PatternFill('solid',fgColor='173F4D');cell.font=Font(color='FFFFFF',bold=True)
    for row in sheet.iter_rows(min_row=2):
        for cell in row:cell.alignment=Alignment(vertical='top',wrap_text=True)
        row[6].fill=PatternFill('solid',fgColor='FFF2CC')
        sheet.row_dimensions[row[0].row].height=48
    notes=workbook.create_sheet('使用说明')
    for row in [
      ['用途','保留主表+子表结构；新增/扩充显示字段，不要删除原姓名/得分/子表控件编码。'],
      ['表单SchemaCode','D148357sme07c4f0e74e44d23b2f8d59c571a7ece'],
      ['操作1','在氚云调整表单并发布；取消不适用的必填限制，确认接口可新增。'],
      ['操作2','在“实际控件编码”列填入真实编码；子表行必须填子表控件编码，后续各行填子表内字段编码。'],
      ['操作3','将已填Excel交回，或执行 python tools/configure_h3_result_mapping.py --import-file "已填写文件.xlsx"。'],
      ['重试','导入通过后，运行中的服务会在约15秒内尝试上传此前等待映射的已评分试卷；也可在管理员后台点重试。'],
      ['数据说明','系统创建时间无需代码赋值；排产上传摘要，完整逐口JSON仍保存在本机。多行容量不足时上传会报错而不会偷偷截断。'],
      ['人工复核','可另加人工复核分、复核人、复核时间；本轮接口不修改这些人工字段。'],
      ['去重','考试编号应唯一；重试会先查询已有考试编号，再决定是否创建，避免超时造成重复记录。'],
    ]:notes.append(row)
    notes.column_dimensions['A'].width=20;notes.column_dimensions['B'].width=125
    for row in notes:
        for cell in row:cell.alignment=Alignment(wrap_text=True,vertical='top')
        notes.row_dimensions[row[0].row].height=45
    workbook.save(TEMPLATE);print(TEMPLATE)


if __name__=='__main__':main()
