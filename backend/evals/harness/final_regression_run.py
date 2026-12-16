"""Explicit, live model regression; reads private input JSON from stdin.

Calls DeepSeek and writes ordinary business conversation messages. Never run
without user approval; validates source IDs and hashes, limits one call per turn.
"""
import asyncio,json,sys,time,hashlib
from unittest.mock import patch
from types import SimpleNamespace
from uuid import UUID
import httpx
from sqlalchemy import select
from app.db.models.user import User
from app.db.session import async_session_maker,engine
import app.services.agent_session as sess
import app.agents.langgraph_assistant as agent

async def main():
 data=json.load(sys.stdin); user_id=UUID(data['user_id']); allowed=data['allowed']; turns=data['turns'];
 async with async_session_maker() as db:
  user=(await db.execute(select(User).where(User.id==user_id))).scalar_one_or_none()
  if user is None:raise RuntimeError('User unavailable')
  user=SimpleNamespace(id=user.id,email=user.email)
  await db.rollback()
 events=[];requests=[];state={'round':0,'calls_this_turn':0,'guard_ok':False}
 async def event(ws,event_type,payload):
  if event_type=='reference_sources':
   sources=payload.get('sources',[])
   for src in sources:
    if src.get('type')!='material' or src.get('id') not in allowed or hashlib.sha256(src.get('text','').encode()).hexdigest()!=allowed[src['id']]:
     raise RuntimeError('Source not authorized or changed; refusing external request')
   if not sources:raise RuntimeError('No source evidence; refusing external request')
   state['guard_ok']=True
  if event_type in ('reference_sources','final_result','complete','error','conversation_created','message_saved'):
   events.append({'event':event_type,'data':payload})
 async def on_request(request):
  state['calls_this_turn']+=1
  if not state['guard_ok'] or state['calls_this_turn']>1:raise RuntimeError('Unexpected or unauthorized model request blocked')
  body=json.loads(request.content)
  if body.get('model')!='deepseek-flash' or body.get('temperature')!=0.7 or body.get('thinking')!={'type':'disabled'} or body.get('max_tokens')!=4096:raise RuntimeError('Unexpected model configuration')
  requests.append(body)
 original=agent.ChatOpenAI
 def create_model(*args,**kwargs):
  kwargs['http_async_client']=httpx.AsyncClient(event_hooks={'request':[on_request]},timeout=60,trust_env=True)
  return original(*args,**kwargs)
 session=sess.AgentSession(SimpleNamespaceWebSocket(),user)
 with patch.object(sess,'send_event',event),patch.object(agent,'ChatOpenAI',create_model):
  for index,message in enumerate(turns):
   state.update(round=index+1,calls_this_turn=0,guard_ok=False);events.clear();requests.clear();start=time.monotonic()
   payload={'message':message,'model':'deepseek-flash'}
   if index==0:payload.update({'conversation_id':None,'optimization_question':data['question']})
   else:payload['conversation_id']=session.current_conversation_id
   await session.process_message(payload)
   final=next((x['data'].get('output') for x in events if x['event']=='final_result'),None)
   value={'round':index+1,'conversation_id':session.current_conversation_id,'requests':list(requests),'events':list(events),'output':final,'elapsed_seconds':round(time.monotonic()-start,3),'usage':session._last_usage_metadata}
   print(json.dumps(value,ensure_ascii=False,default=str),flush=True)
   if not final or len(requests)!=1:break
 await engine.dispose()
class SimpleNamespaceWebSocket:pass
asyncio.run(main())
