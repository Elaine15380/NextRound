"""Offline-only candidate: assemble previously authorized documents; no DB or network."""
import hashlib
from collections import defaultdict


def assemble(ranked, documents, *, allowed_ids, question_id, answer_id, original_answer, char_budget=12000, source_budget=5000):
    if char_budget <= 0 or source_budget <= 0:
        raise ValueError('budgets must be positive')
    allowed = set(allowed_ids)
    # The caller must populate documents solely from the current user's business-authorized collect_evidence.
    docs = {str(x['id']): x for x in documents if x.get('type') == 'material' and str(x.get('id')) in allowed}
    skipped, grouped, seen = [], defaultdict(list), set()
    for item in ranked:
        text = item.get('text', '').strip()
        digest = hashlib.sha256(text.encode()).hexdigest()
        identity = str(item.get('chunk_id') or digest)
        reason = None
        if item.get('id') in (question_id, answer_id): reason = 'current_task_input'
        elif item.get('type') == 'confirmed_pair': reason = 'unverified_review_pair'
        elif not text: reason = 'empty'
        elif identity in seen or digest in seen: reason = 'duplicate_chunk'
        elif len(text) >= 20 and text in original_answer: reason = 'duplicates_original_answer'
        elif item.get('type') != 'material' or str(item.get('id')) not in docs: reason = 'outside_authorized_documents'
        if reason:
            skipped.append({'id': item.get('id'), 'chunk_id': identity, 'reason': reason}); continue
        seen.update((identity, digest))
        grouped[str(item['id'])].append(item)
    remaining = char_budget
    sources = []
    # Rank order of documents is first occurrence in the original retrieval ranking.
    for doc_id, hits in grouped.items():
        doc = docs[doc_id]
        original = doc.get('text', '')
        if not isinstance(original, str) or not original.strip():
            continue
        limit = min(remaining, source_budget)
        if not limit:
            skipped.append({'id': doc_id, 'reason': 'overall_budget_exhausted'}); continue
        if len(original) <= limit:
            excerpt = original
            strategy = 'full_document'
        else:
            # Preserve source order, centered on top-ranked hit; no invented section labels.
            first = next((original.find(x['text']) for x in hits if original.find(x['text']) >= 0), -1)
            start = max(0, first - limit // 3) if first >= 0 else 0
            start = min(start, max(0, len(original) - limit))
            excerpt = original[start:start + limit]
            strategy = 'ranked_hit_window' if first >= 0 else 'document_prefix_no_matching_hit'
        sources.append({'type':'material','id':doc_id,'title':doc.get('title',''),'text':excerpt,'source_length':len(original),'selected_length':len(excerpt),'truncated':len(excerpt)<len(original),'selection':strategy})
        remaining -= len(excerpt)
    return {'sources':sources,'filtered':skipped,'budget':{'unit':'unicode_characters_not_tokens','total':char_budget,'per_source':source_budget,'used':char_budget-remaining},'authorization':'caller_supplied_current_authorized_ids'}
