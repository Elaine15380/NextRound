"""Opt-in diagnostic. Run only in the existing backend container; stdout is PRIVATE.
Uses read-only DB and cached local vectors; model HTTP is intercepted by MockTransport.
"""
import argparse, asyncio, hashlib, json, os, sys
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID
import httpx
from sqlalchemy import select, text
from app.db.models.conversation import Conversation, Message
from app.db.models.interview_vector import InterviewVector
from app.db.session import async_session_maker, engine
import app.services.interview_chat_context as ctx
import app.services.interview_retrieval as retrieval
import app.services.vector_retrieval as vec
import app.agents.langgraph_assistant as agent

parser = argparse.ArgumentParser()
parser.add_argument('--user-id', type=UUID, required=True)
parser.add_argument('--conversation-id', type=UUID, required=True)
parser.add_argument('--question', required=True)
parser.add_argument('--final-regression', action='store_true')
parser.add_argument('--exact-recorded', action='store_true')
options = parser.parse_args()
USER, CONVERSATION, QUESTION = options.user_id, options.conversation_id, options.question

async def main():
 if os.environ.get('NEXTROUND_VECTOR_SEARCH','').lower() != 'true':
  raise RuntimeError('Expected local vector retrieval; refusing alternate path')
 captured={}
 async with async_session_maker() as db:
  await db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))
  owner=(await db.execute(select(Conversation.user_id).where(Conversation.id==CONVERSATION))).scalar_one_or_none()
  if owner != USER:raise RuntimeError('Conversation does not belong to the selected user')
  messages=(await db.execute(select(Message).where(Message.conversation_id==CONVERSATION).order_by(Message.created_at,Message.id))).scalars().all()
  actual=[{'role':m.role,'content':m.content} for m in messages if m.role in ('user','assistant') and m.content]
  if not actual or QUESTION not in actual[0]['content']:raise RuntimeError('History mismatch')
  print_roles=[m['role'] for m in actual]
  if len(actual)<4 or print_roles[:4]!=['user','assistant','user','assistant']:raise RuntimeError('Insufficient actual history')
  rows=(await db.execute(select(InterviewVector.content_hash,InterviewVector.embedding).where(InterviewVector.user_id==USER,InterviewVector.model==vec.MODEL_ID))).all()
  cache=dict(rows)
  async def readonly_vectors(db_,user,chunks):
   keys={vec.content_key(x['text']) for x in chunks}; missing=keys-cache.keys()
   if missing:raise RuntimeError('Missing cached embeddings: '+str(len(missing)))
   return {k:cache[k] for k in keys}
  async def no_cleanup(*args, **kwargs):
   return 0
  original_collect=retrieval.collect_evidence
  async def record_collect(*args,**kwargs):
   values=await original_collect(*args,**kwargs);captured['candidate_count']=len(values);captured['candidate_ids']=[(x['type'],x['id']) for x in values];return values
  original_approx=vec.approximate_keys
  def readonly_approx(user,vectors,query,limit,reconcile=False): return original_approx(user,vectors,query,limit,False)
  original_rank=vec.rank_vectors
  async def rank(*args,**kwargs):
   captured['actual_query'] = args[2]
   captured.setdefault('all_queries', []).append(args[2])
   capture={}
   def trace(frame,event,arg):
    if frame.f_code is original_rank.__code__ and event=='return':
     for name in ('ranked','result','chunks','query_terms','nearest'):
      capture[name]=frame.f_locals.get(name)
    return trace
   previous=sys.gettrace();sys.settrace(trace)
   try:out=await original_rank(*args,**kwargs)
   finally:sys.settrace(previous)
   captured['ranking']=capture;return out
  calls=0
  @asynccontextmanager
  async def fake_context():
   nonlocal calls
   calls+=1
   if calls%2:
    class FakeDB:
     async def execute(self,*_):return SimpleNamespace(scalar_one_or_none=lambda:SimpleNamespace(user_id=USER,interview_context=None))
    yield FakeDB()
   else:yield db
  request_bodies=[]
  def transport(request):
   if request.url.host!='api.deepseek.com':raise RuntimeError('Blocked external request')
   request_bodies.append(json.loads(request.content))
   data='data: '+json.dumps({'id':'mock','object':'chat.completion.chunk','created':0,'model':'mock','choices':[{'index':0,'delta':{'role':'assistant','content':'[离线模拟响应]'},'finish_reason':None}]})+'\n\n'+'data: '+json.dumps({'id':'mock','object':'chat.completion.chunk','created':0,'model':'mock','choices':[{'index':0,'delta':{},'finish_reason':'stop'}]})+'\n\ndata: [DONE]\n\n'
   return httpx.Response(200,headers={'content-type':'text/event-stream'},content=data)
  original_model=agent.ChatOpenAI
  def mock_model(*args,**kwargs):
   kwargs['http_async_client']=httpx.AsyncClient(transport=httpx.MockTransport(transport));return original_model(*args,**kwargs)
  runs=[]
  first_message = actual[0]['content']
  first_question = QUESTION
  if options.final_regression:
   marker=first_message.find('\n{'); data,_=json.JSONDecoder().raw_decode(first_message[marker+1:])
   first_question=QUESTION.rstrip('。')+'，生成3—5分钟的中文口述稿。';data['问题']=first_question
   first_message=first_message[:marker+1]+json.dumps(data,ensure_ascii=False,indent=2)
  with patch.object(ctx,'get_db_context',fake_context),patch.object(retrieval,'collect_evidence',record_collect),patch.object(vec,'ensure_vectors',readonly_vectors),patch.object(vec,'clear_stale_vectors',no_cleanup),patch.object(vec,'approximate_keys',readonly_approx),patch.object(vec,'rank_vectors',rank),patch.object(agent,'ChatOpenAI',mock_model),patch.dict(os.environ,{'DEEPSEEK_API_KEY':'offline-mock-key'}):
   for number in range(3):
    if options.exact_recorded:
     if len(actual) < 5:raise RuntimeError('Three recorded user turns required')
     message=actual[number*2]['content'];history=actual[:number*2];question=QUESTION if number==0 else None
    elif options.final_regression:
     if number==0:message=first_message;history=[];question=first_question
     elif number==1:message='再自然一点，更像真实面试中的表达。';history=[{'role':'user','content':first_message},actual[1]];question=None
     else:message='再展开一下关键产品方案的设计原因，仍然控制在3—5分钟。';history=[{'role':'user','content':first_message},actual[1],{'role':'user','content':'再自然一点，更像真实面试中的表达。'},actual[3]];question=None
    elif number==0: message=actual[0]['content'];history=[];question=QUESTION
    elif number==1:message=actual[2]['content'];history=actual[:2];question=None
    else:message='生成约3—5分钟的口述稿。';history=actual[:4];question=None
    query=ctx.optimization_query(question,message) if question else ctx.followup_query(message,history)
    if options.final_regression and number:
     anchor=ctx.project_task_anchor(None,message,history)
     if anchor:query=message[:250]+'\n'+anchor[0]+'\n'+anchor[1][:700]
    captured.clear();chat=await ctx.build_chat_input(USER,UUID(int=0),message,project_id=None,review_session_id=None,optimization_question=question,history=history,model_name='deepseek-flash')
    query=captured.get('actual_query',query)
    ranking=captured['ranking']; ranked=ranking.get('ranked') or []; selected=chat.sources
    model=agent.LangGraphAssistant(model_name='deepseek-flash',system_prompt=chat.system_prompt,max_tokens=chat.max_tokens);request_bodies.clear()
    async for _ in model.stream(chat.prompt,history=history,thread_id='offline-'+str(number)):pass
    if not request_bodies:raise RuntimeError('Transport did not capture request')
    items=[]
    for i,(score,item) in enumerate(ranked,1):
     items.append({'rank':i,'score':score,'chunk_id':vec.content_key(item['text']),'type':item['type'],'id':item['id'],'title':item['title'],'text':item['text']})
    runs.append({'round':number+1,'retrieval_query':{'actual_queries':captured.get('all_queries', []),'last_query':query},'retrieved_chunks':{'candidate_count':captured['candidate_count'],'ranked_last_query':items,'selection_report':chat.context_budget},'selected_evidence':selected,'final_context':chat.prompt,'model_requests':list(request_bodies),'history_source':'recorded real turns; round 3 user instruction is synthetic'})
  await db.rollback()
 await engine.dispose()
 print(json.dumps({'runs':runs,'metadata':{'mode':'offline_mock_http_transport','db':'read only repeatable read','embeddings':'cached local vectors; query local','index':'in-memory, no persistence','conversation_history':'real saved history; fresh temporary LangGraph per round','model':'deepseek-flash','http_headers':'not captured','http_network':'mock transport only','limit':'current database and current code; not a historical replay'}},ensure_ascii=False))
asyncio.run(main())
