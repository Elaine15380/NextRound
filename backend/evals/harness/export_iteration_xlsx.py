"""Export the private, canonical iteration JSON to an offline XLSX; never overwrites."""
import argparse,json,zipfile
from pathlib import Path
from xml.sax.saxutils import escape,quoteattr

def col(n):
 s=''
 while n:n,r=divmod(n-1,26);s=chr(65+r)+s
 return s

def main():
 p=argparse.ArgumentParser();p.add_argument('--input',type=Path,required=True);p.add_argument('--output',type=Path,required=True);a=p.parse_args();d=json.loads(a.input.read_text());tables=d['tables'];a.output.parent.mkdir(parents=True,exist_ok=True)
 validations={'问题与根因分析':{'D':'检索,上下文,任务遵循,界面,事实可靠性,其他','F':'已确认,高度怀疑,尚待验证,已确认及假设并存','H':'高,中,低','J':'待处理,已提出,代码已修改,离线测试通过,真实模型测试通过,回归评测通过,尚未验证'},'优化迭代记录':{'F':'已提出,代码已修改,离线测试通过,真实模型测试通过,回归评测通过,尚未验证'},'评测用例库':{'H':'待设计,待审核,可执行,进行中,已完成,已保留,真实对话已发生；待评分'},'实验运行记录':{'C':'A,B,C,D,E'}}
 with a.output.open('xb') as out,zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('[Content_Types].xml','<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+''.join(f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(1,len(tables)+1))+'</Types>')
  z.writestr('_rels/.rels','<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  z.writestr('xl/workbook.xml','<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+''.join(f'<sheet name={quoteattr(name)} sheetId="{i}" r:id="rId{i}"/>' for i,name in enumerate(tables,1))+'</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>')
  z.writestr('xl/_rels/workbook.xml.rels','<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1,len(tables)+1))+f'<Relationship Id="rId{len(tables)+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  z.writestr('xl/styles.xml','<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF263548"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="center"/></xf><xf xfId="0"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>')
  for i,(name,rows) in enumerate(tables.items(),1):
   rows=[list(row) for row in rows]; data=[]
   for r,row in enumerate(rows,1):
    cells=[]
    for c,value in enumerate(row,1):
     ref=f'{col(c)}{r}';formula=None
     if name=='评测指标与评分' and c==9 and r>1:formula=f'IF(COUNT(D{r}:H{r})=5,AVERAGE(D{r}:H{r}),"")'
     if name=='版本效果对比' and c==7 and r>1:formula=f'IF(AND(ISNUMBER(E{r}),ISNUMBER(F{r})),F{r}-E{r},"")'
     if name=='版本效果对比' and c==9 and r>1:formula=f'IF(AND(B{r}="任务完成耗时（秒）",ISNUMBER(E{r}),ISNUMBER(F{r}),E{r}>0),(E{r}-F{r})/E{r},"")'
     if formula:cells.append(f'<c r="{ref}" s="2"><f>{escape(formula)}</f></c>')
     elif value is not None and value!='':cells.append(f'<c r="{ref}" s="{1 if r==1 else 2}" t="inlineStr"><is><t xml:space="preserve">{escape(str(value))}</t></is></c>')
    data.append(f'<row r="{r}">'+''.join(cells)+'</row>')
   v=validations.get(name,{});dv=''
   if v:dv=f'<dataValidations count="{len(v)}">'+''.join(f'<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="{c}2:{c}500"><formula1>{escape(chr(34)+options+chr(34))}</formula1></dataValidation>' for c,options in v.items())+'</dataValidations>'
   xml='<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="2" width="20" customWidth="1"/><col min="3" max="30" width="27" customWidth="1"/></cols><sheetData>'+''.join(data)+'</sheetData><autoFilter ref="A1:'+col(len(rows[0]))+str(max(2,len(rows)))+'"/>'+dv+'</worksheet>'
   z.writestr(f'xl/worksheets/sheet{i}.xml',xml)
 print('导出工作表:',len(tables))
if __name__=='__main__':main()
