"""Select document paragraphs and complete documents within an estimated budget."""
from collections import defaultdict
import json
from app.services.interview_context_budget import estimated_tokens


def evidence_cost(items):
    # Evidence JSON is itself embedded in the user message, then serialized again.
    return estimated_tokens(json.dumps(items, ensure_ascii=False))


def assemble_project_evidence(ranked, authorized_candidates, *, budget_tokens, report=None):
    docs = {str(item['id']): item for item in authorized_candidates if item.get('type') == 'material'}
    grouped = defaultdict(list)
    seen = set()
    for rank, item in enumerate(ranked, 1):
        doc_id = str(item.get('id'))
        if item.get('type') != 'material' or doc_id not in docs:
            continue
        start, end = item.get('start'), item.get('end')
        text = docs[doc_id].get('text', '')
        if not isinstance(start, int) or not isinstance(end, int) or start < 0 or end <= start or text[start:end] != item.get('text'):
            continue  # Never use ambiguous string matching for repeated text.
        identity = (doc_id, start, end)
        if identity in seen:
            continue
        seen.add(identity)
        grouped[doc_id].append((rank, start, end))
    order = sorted(grouped, key=lambda key: (grouped[key][0][0], -len(grouped[key]), key))
    selected = []
    omitted = []
    for index, doc_id in enumerate(order):
        doc = docs[doc_id]; text = doc['text']; _, start, end = grouped[doc_id][0]
        para_start = text.rfind('\n', 0, start) + 1
        para_end = text.find('\n', end)
        if para_end < 0:
            para_end = len(text)
        item = {'type': 'material', 'id': doc_id, 'title': doc['title'], 'text': text[para_start:para_end],
                'content_scope': 'paragraph', 'start': para_start, 'end': para_end}
        if evidence_cost(selected + [item]) > budget_tokens:
            omitted = order[index:]
            break
        selected.append(item)
    # Basic coverage is reserved before full documents are expanded.
    for index, item in enumerate(selected):
        full = {**item, 'text': docs[item['id']]['text'], 'content_scope': 'full', 'start': 0,
                'end': len(docs[item['id']]['text'])}
        replacement = selected[:index] + [full] + selected[index + 1:]
        if evidence_cost(replacement) <= budget_tokens:
            selected[index] = full
    if report is not None:
        report.update({'candidate_documents': len(order), 'included_documents': len(selected),
                       'omitted_document_ids': omitted, 'omitted_documents': [{'id': key, 'title': docs[key]['title']} for key in omitted], 'estimated_evidence_tokens': evidence_cost(selected) if selected else 0,
                       'scope_by_document': [{'id': item['id'], 'title': item['title'], 'scope': item['content_scope']} for item in selected]})
    return selected
