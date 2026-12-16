"""Isolated candidate for explicitly scoped task state. Not wired into product."""
import hashlib,re


def route(text, *, topics, active_topic):
    found=[topic for topic in topics if topic and topic.casefold() in text.casefold()]
    if len(found)>1 or (found and re.search(r'比较|对比|差异|异同',text)):
        return 'cross_project'
    if found and active_topic and found[0]!=active_topic:
        return 'project_switch'
    if re.search(r'展开|详细|补充|增加|深入|为什么|原因|原理|依据|机制',text):
        return 'expand'
    if re.search(r'口语|口述|自然|润色|简洁|压缩|精简|改写|改成|改为|分钟|时长|字数|短一点|长一点',text):
        return 'expression'
    return 'unknown'


def validate_evidence(saved, *, currently_authorized, current_documents):
    """Revalidate each source per turn against freshly authorized content, never trust cached text."""
    allowed=set(currently_authorized);valid=[];rejected=[]
    for entry in saved:
        identity=entry['id'];current=current_documents.get(identity)
        if identity not in allowed or not isinstance(current,str):rejected.append({'id':identity,'reason':'access_revoked_or_deleted'});continue
        sha=hashlib.sha256(current.encode()).hexdigest()
        if sha!=entry.get('sha256'):rejected.append({'id':identity,'reason':'source_changed'});continue
        valid.append({'id':identity,'sha256':sha})
    return valid,rejected
