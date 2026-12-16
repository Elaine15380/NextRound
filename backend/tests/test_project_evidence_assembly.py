import unittest
from app.services.interview_evidence_assembly import assemble_project_evidence
from app.services.interview_chat_context import project_task_anchor

class ProjectAssemblyTests(unittest.TestCase):
 def test_authorization_dedup_and_full_documents(self):
  doc={'type':'material','id':'1','title':'项目甲','text':'背景与方案。' * 20}
  inaccessible={'type':'material','id':'2','title':'未授权','text':'隐私' * 20}
  items=[{'type':'material','id':'1','text':'项目甲的背景和细节：'+'一'*30}, {'type':'material','id':'1','text':'项目甲的背景和细节：'+'一'*30}, {'type':'material','id':'2','text':'未授权数据：'+'二'*30}, {'type':'material','id':'1','text':'项目甲的产品机制：'+'三'*30}, {'type':'confirmed_pair','id':'3','text':'待确认：'+'四'*30}]
  output=assemble_project_evidence(items,[doc]);self.assertEqual([x['id'] for x in output],['1']);self.assertEqual(output[0]['text'],doc['text'])
  self.assertEqual(assemble_project_evidence(items,[]),[])
  updated={**doc,'text':'更新后的项目正文。'*20}
  self.assertEqual(assemble_project_evidence(items,[updated])[0]['text'],updated['text'])
 def test_distinct_project_and_size_limit(self):
  doc={'type':'material','id':'a','title':'搜索质量平台','text':'搜索质量平台机制。'*1000}
  items=[{'type':'material','id':'a','text':'搜索质量改进方案详细描述'+'甲'*30},{'type':'material','id':'a','text':'搜索质量评估的实践细节'+'乙'*30}]
  result=assemble_project_evidence(items,[doc],max_total_bytes=1000,max_document_bytes=800)
  self.assertEqual(result[0]['id'],'a');self.assertLessEqual(len(result[0]['text'].encode()),800)
 def test_only_project_interview_optimization_is_anchored(self):
  def input(q):return '请帮我优化下面的面试回答\n{"问题":"'+q+'","回答":"项目原答"}'
  h=[{'role':'user','content':input('介绍一个项目经历')},{'role':'assistant','content':'不可信生成内容'}]
  self.assertEqual(project_task_anchor(None,'再自然一点',h),('介绍一个项目经历','项目原答'))
  self.assertIsNone(project_task_anchor('自我介绍',input('自我介绍'),[]))
  self.assertIsNone(project_task_anchor(None,'普通聊天',[{'role':'user','content':'普通聊天 项目介绍'}]))

class ProjectContinuityTests(unittest.IsolatedAsyncioTestCase):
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
    result=await build_chat_input(user,uuid4(),text,project_id=None,review_session_id=None,optimization_question=None,history=[{'role':'user','content':payload}]);self.assertIn('搜索质量平台',search.await_args.args[2]);self.assertIn(text,search.await_args.args[2]);self.assertIsNotNone(result.system_prompt)
  history=[{'role':'user','content':payload},{'role':'user','content':'换个项目讲推荐系统项目经历'}]
  with patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_project_evidence',new=AsyncMock(return_value=[])) as search:
   await build_chat_input(user,uuid4(),'再自然一点',project_id=None,review_session_id=None,optimization_question=None,history=history);query=search.await_args.args[2];self.assertIn('推荐系统',query);self.assertNotIn('搜索排序',query)
  with patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_project_evidence',new=AsyncMock(return_value=[])) as search:
   await build_chat_input(user,uuid4(),'对比两个项目的设计思路',project_id=None,review_session_id=None,optimization_question=None,history=[{'role':'user','content':payload}]);self.assertIn('搜索质量',search.await_args.args[2])
  with patch('app.services.interview_chat_context.get_db_context',fake_db),patch('app.services.interview_chat_context.retrieve_evidence',new=AsyncMock(return_value=[])) as ordinary:
   result=await build_chat_input(user,uuid4(),'解释数据库索引',project_id=None,review_session_id=None,optimization_question=None,history=[{'role':'user','content':payload}]);self.assertIsNone(result.system_prompt);self.assertEqual(ordinary.await_args.args[2],'解释数据库索引')
