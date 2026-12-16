"""Bounded project evidence assembly over freshly authorized business candidates."""
import hashlib
from collections import defaultdict


def assemble_project_evidence(ranked, authorized_candidates, *, max_total_bytes=48000, max_document_bytes=24000, max_documents=3):
    """Expand only materials present in the current ownership/scope-filtered candidate set.

    UTF-8 byte caps are conservative size guards, not provider token counts.
    No persistence: updated, revoked and deleted documents are rechecked on every turn.
    """
    docs={str(item['id']):item for item in authorized_candidates if item.get('type')=='material'}
    grouped=defaultdict(list);seen=set()
    for rank,item in enumerate(ranked,1):
        if item.get('type')!='material' or str(item.get('id')) not in docs:
            continue
        text=item.get('text','').strip()
        if len(text)<20:
            continue
        key=hashlib.sha256(text.encode()).hexdigest()
        if key in seen:
            continue
        seen.add(key); grouped[str(item['id'])].append((rank,item))
    # Include short documents when their single fragment is a strong match.
    eligible=[(items[0][0],doc_id,items) for doc_id,items in grouped.items()
              if len(items)>=2 or (len(docs[doc_id].get('text',''))<=200 and items[0][1].get('score',0)>=0.65)]
    eligible.sort(key=lambda row:row[0]);remaining=max_total_bytes;out=[]
    for _,doc_id,hits in eligible[:max_documents]:
        doc=docs[doc_id];original=doc.get('text','')
        if not isinstance(original,str) or not original.strip() or remaining<=0:continue
        cap=min(remaining,max_document_bytes);encoded=original.encode('utf-8')
        if len(encoded)<=cap: selected=original
        else:
            index=original.find(hits[0][1]['text']); start=max(0,index-500) if index>=0 else 0
            selected=original[start:].encode('utf-8')[:cap].decode('utf-8',errors='ignore')
        if not selected:continue
        out.append({'type':'material','id':doc_id,'title':doc['title'],'text':selected})
        remaining-=len(selected.encode('utf-8'))
    return out
