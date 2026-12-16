import importlib.util
import unittest
from pathlib import Path
p=Path(__file__).resolve().parents[1]/'graders'/'candidate_context.py'
spec=importlib.util.spec_from_file_location('candidate_context',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class CandidateContextTest(unittest.TestCase):
 def test_filter_duplicates_review_and_permissions(self):
  text='这是一个完整项目资料，包含经过允许的项目背景及实施细节。'
  docs=[{'type':'material','id':'ok','title':'项目','text':text},{'type':'material','id':'secret','title':'未授权','text':'机密内容'}]
  chunk={'type':'material','id':'ok','text':text,'chunk_id':'a'}
  ranked=[{'type':'question','id':'q','text':'问题'}, {'type':'answer','id':'a0','text':'用户原回答'}, {'type':'confirmed_pair','id':'r','text':'待确认：未经核实的记录'}, chunk,chunk,{'type':'material','id':'secret','text':'机密内容'}]
  out=m.assemble(ranked,docs,allowed_ids=['ok'],question_id='q',answer_id='a0',original_answer='用户原回答')
  self.assertEqual([x['id'] for x in out['sources']],['ok'])
  self.assertTrue({'current_task_input','unverified_review_pair','duplicate_chunk','outside_authorized_documents'}.issubset({x['reason'] for x in out['filtered']}))
 def test_budget_and_source_window(self):
  text='甲'*100+'关键内容'+'乙'*100
  out=m.assemble([{'type':'material','id':'x','text':'关键内容'}],[{'type':'material','id':'x','title':'长文','text':text}],allowed_ids=['x'],question_id='q',answer_id='a',original_answer='',char_budget=60,source_budget=40)
  self.assertEqual(out['budget']['used'],40);self.assertTrue(out['sources'][0]['truncated']);self.assertIn('关键内容',out['sources'][0]['text'])
 def test_short_document_complete_and_zero_budget_rejected(self):
  doc={'type':'material','id':'x','title':'短文','text':'完整可读取的材料事实'}
  result=m.assemble([doc],[doc],allowed_ids=['x'],question_id='q',answer_id='a',original_answer='')
  self.assertEqual(result['sources'][0]['text'],doc['text'])
  with self.assertRaises(ValueError):m.assemble([],[],allowed_ids=[],question_id='',answer_id='',original_answer='',char_budget=0)
if __name__=='__main__':unittest.main()
