import importlib.util,unittest,copy
from pathlib import Path
p=Path(__file__).resolve().parents[1]/'harness'/'prepare_ablation.py';s=importlib.util.spec_from_file_location('prep',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class AblationTest(unittest.TestCase):
 def test_four_groups_only_vary_prompt_and_context(self):
  trace={'calls':[{'model':'deepseek-flash','temperature':0.7,'thinking':{'type':'disabled'},'stream':True,'tools':[], 'messages':[{'role':'system','content':'P0'},{'role':'user','content':'用户输入'+m.SEPARATOR+'原有上下文'}]}]}
  snap={'retrievable_corpus':[{'type':'material','id':str(i),'title':n,'text':'合成事实'+str(i)} for i,n in enumerate(('项目材料甲','项目材料乙','项目材料丙'))]}
  x=m.create(trace,snap,'P1','任务规则',document_titles=('项目材料甲','项目材料乙','项目材料丙'))
  self.assertEqual(x['A']['context_sha256'],x['C']['context_sha256']);self.assertEqual(x['B']['context_sha256'],x['D']['context_sha256']);self.assertNotEqual(x['A']['context_sha256'],x['B']['context_sha256'])
  self.assertEqual(x['A']['prompt_sha256'],x['B']['prompt_sha256']);self.assertEqual(x['C']['prompt_sha256'],x['D']['prompt_sha256']);self.assertNotEqual(x['A']['prompt_sha256'],x['C']['prompt_sha256'])
  for v in x.values():
   body=v['body'];self.assertEqual(body['temperature'],0.7);self.assertEqual(body['model'],'deepseek-flash');self.assertEqual(body['thinking'],{'type':'disabled'});self.assertIn('3—5 分钟',body['messages'][1]['content'])
 def test_rejects_missing_or_wrong_type_docs(self):
  body={'calls':[{'messages':[{'role':'system','content':'x'},{'role':'user','content':'q'+m.SEPARATOR+'e'}]}]}
  with self.assertRaises(ValueError):m.create(body,{'retrievable_corpus':[]},'p1','task')
if __name__=='__main__':unittest.main()
