import unittest
from app.services.interview_evidence_assembly import assemble_project_evidence
from app.services.interview_chat_context import project_task_anchor

class ProjectAssemblyTests(unittest.TestCase):
 def test_authorization_and_single_hit_expand_to_full(self):
  doc={'type':'material','id':'1','title':'项目甲','text':'背景与方案。\n第二段内容。'}
  item={'type':'material','id':'1','text':'背景与方案。','start':0,'end':6}
  report={}
  output=assemble_project_evidence([item,item],[doc],budget_tokens=10000,report=report)
  self.assertEqual(len(output),1);self.assertEqual(output[0]['text'],doc['text']);self.assertEqual(output[0]['content_scope'],'full')
  self.assertEqual(assemble_project_evidence([item],[],budget_tokens=10000),[])
 def test_paragraph_coverage_and_budget_stop(self):
  doc={'type':'material','id':'a','title':'甲','text':'首段。\n目标片段。\n'+'长'*300}
  item={'type':'material','id':'a','text':'目标片段。','start':4,'end':9}
  result=assemble_project_evidence([item],[doc],budget_tokens=300)
  self.assertEqual(result[0]['text'],'目标片段。');self.assertEqual(result[0]['content_scope'],'paragraph')
  report={};self.assertEqual(assemble_project_evidence([item],[doc],budget_tokens=0,report=report),[]);self.assertEqual(report['omitted_document_ids'],['a'])
 def test_repeated_text_uses_provided_offset_and_rejects_stale(self):
  text='重复片段\n中间内容\n重复片段';doc={'type':'material','id':'a','title':'文档','text':text}
  hit={'type':'material','id':'a','text':'重复片段','start':10,'end':14}
  result=assemble_project_evidence([hit],[doc],budget_tokens=300)
  self.assertEqual(result[0]['text'],text)
  stale={**doc,'text':'资料已更新'}
  self.assertEqual(assemble_project_evidence([hit],[stale],budget_tokens=300),[])
 def test_cross_paragraph_match_and_stop_on_first_unaffordable_document(self):
  from app.services.interview_evidence_assembly import evidence_cost
  first={'type':'material','id':'a','title':'甲','text':'第一段\n第二段\n其他内容'}
  second={'type':'material','id':'b','title':'乙','text':'很长的段落'*100}
  hit1={'type':'material','id':'a','text':'一段\n第二','start':1,'end':6}
  hit2={'type':'material','id':'b','text':'很长的段落','start':0,'end':5}
  report={}
  result=assemble_project_evidence([hit1,hit2],[first,second],budget_tokens=300,report=report)
  self.assertEqual(result[0]['text'],first['text'])
  self.assertEqual(report['omitted_document_ids'],['b'])
  self.assertLessEqual(evidence_cost(result),300)

 def test_reserves_all_matched_paragraphs_before_expanding_documents(self):
  from app.services.interview_evidence_assembly import evidence_cost
  docs=[{'type':'material','id':str(i),'title':str(i),'text':'命中\n'+'长'*100} for i in range(4)]
  hits=[{'type':'material','id':str(i),'text':'命中','start':0,'end':2} for i in range(4)]
  placeholders=[{'type':'material','id':str(i),'title':str(i),'text':'命中','content_scope':'paragraph','start':0,'end':2} for i in range(4)]
  output=assemble_project_evidence(hits,docs,budget_tokens=evidence_cost(placeholders))
  self.assertEqual(len(output),4)
  self.assertTrue(all(item['content_scope']=='paragraph' for item in output))
 def test_only_project_interview_optimization_is_anchored(self):
  def input(q):return '请帮我优化下面的面试回答\n{"问题":"'+q+'","回答":"项目原答"}'
  h=[{'role':'user','content':input('介绍一个项目经历')},{'role':'assistant','content':'不可信生成内容'}]
  self.assertEqual(project_task_anchor(None,'再自然一点',h),('介绍一个项目经历','项目原答'))
  self.assertIsNone(project_task_anchor('自我介绍',input('自我介绍'),[]))
  self.assertIsNone(project_task_anchor(None,'普通聊天',[{'role':'user','content':'普通聊天 项目介绍'}]))

class ProjectContinuityTests(unittest.IsolatedAsyncioTestCase):
 async def test_first_turn_uses_edited_question_full_answer_and_extra_requirements(self):
  from unittest.mock import AsyncMock, patch
  from contextlib import asynccontextmanager
  from types import SimpleNamespace
  from uuid import uuid4
  import json
  from app.services.interview_chat_context import build_chat_input
  user=uuid4(); conversation=SimpleNamespace(user_id=user,interview_context=None)
  class DB:
   async def execute(self,*args):return SimpleNamespace(scalar_one_or_none=lambda:conversation)
  @asynccontextmanager
  async def fake_db():yield DB()
  answer='开头'*500+'末尾独有线索'
  message='请帮我优化下面的面试回答\n'+json.dumps({'问题':'介绍新的项目经历','回答':answer},ensure_ascii=False)+'\n重点讲设计原因'
  with patch('app.services.interview_chat_context.get_db_context',fake_db), \
       patch('app.services.local_embeddings.split_query_text',return_value=['一','二']), \
       patch('app.services.interview_chat_context.retrieve_project_evidence',new=AsyncMock(return_value=[])) as search:
   result=await build_chat_input(user,uuid4(),message,project_id=None,review_session_id=None,
       optimization_question='过期问题',history=[],model_name='deepseek-flash')
  parts=search.await_args.kwargs['query_parts']
  self.assertEqual(len(parts),1)
  self.assertIn('介绍新的项目经历',parts[0]);self.assertNotIn('过期问题',parts[0])
  self.assertIn('末尾独有线索',parts[0]);self.assertIn('重点讲设计原因',parts[0])
  self.assertLess(parts[0].index('末尾独有线索'),parts[0].index('重点讲设计原因'))
  self.assertIsNone(result.max_tokens)

 async def test_business_context_followups_and_topic_changes(self):
  from unittest.mock import AsyncMock,patch
  from contextlib import asynccontextmanager
  from types import SimpleNamespace
  from uuid import uuid4
  import json
  from app.services.interview_chat_context import build_chat_input
  user=uuid4(); conversation=SimpleNamespace(user_id=user,interview_context=None)
  class DB:
   async def execute(self,*args):return SimpleNamespace(scalar_one_or_none=lambda:conversation)
  @asynccontextmanager
  async def fake_db():yield DB()
  payload='请帮我优化下面的面试回答\n'+json.dumps({'问题':'介绍搜索质量平台项目经历','回答':'搜索排序与质量评估相关原始事实'},ensure_ascii=False)
  cases=['要变成面试中的适合口述的版本','生成约3—5分钟的口述稿','再自然一点','补充某项方案的设计原因']
  for text in cases:
   with self.subTest(text=text), patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_project_evidence',new=AsyncMock(return_value=[])) as search:
    result=await build_chat_input(user,uuid4(),text,project_id=None,review_session_id=None,optimization_question=None,model_name="deepseek-flash",history=[{'role':'user','content':payload}]);self.assertIn('搜索质量平台',search.await_args.args[2]);self.assertIn(text,search.await_args.args[2]);self.assertIsNotNone(result.system_prompt)
  history=[{'role':'user','content':payload},{'role':'user','content':'换个项目讲推荐系统项目经历'}]
  with patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_project_evidence',new=AsyncMock(return_value=[])) as search:
   await build_chat_input(user,uuid4(),'再自然一点',project_id=None,review_session_id=None,optimization_question=None,model_name="deepseek-flash",history=history);query=search.await_args.args[2];self.assertIn('推荐系统',query);self.assertNotIn('搜索排序',query)
  with patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_project_evidence',new=AsyncMock(return_value=[])) as search:
   await build_chat_input(user,uuid4(),'对比两个项目的设计思路',project_id=None,review_session_id=None,optimization_question=None,model_name="deepseek-flash",history=[{'role':'user','content':payload}]);self.assertIn('搜索质量',search.await_args.args[2])
  with patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_evidence',new=AsyncMock(return_value=[])) as ordinary:
   result=await build_chat_input(user,uuid4(),'解释数据库索引',project_id=None,review_session_id=None,optimization_question=None,model_name="deepseek-flash",history=[{'role':'user','content':payload}]);self.assertIsNone(result.system_prompt);self.assertEqual(ordinary.await_args.args[2],'解释数据库索引')
