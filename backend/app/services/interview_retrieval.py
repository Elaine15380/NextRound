"""Bounded, local keyword retrieval for interview evidence (no model calls)."""
from uuid import UUID
import os

from sqlalchemy import select
from sqlalchemy.orm import defer

from app.db.models.interview import InterviewAnswerVersion, InterviewFact, InterviewMaterial, InterviewProject, InterviewProjectImage, InterviewQuestion, InterviewResume, InterviewSession, InterviewExperience, InterviewResumeExperience, InterviewMaterialExperience
from app.services.interview_library import InterviewLibraryService
from app.repositories.interview_library import get_owned
from app.services.evidence_ranking import rank_evidence


async def collect_evidence(
    db, user_id: UUID, project_id: UUID | None, *,
    pinned_resume_id: UUID | None = None, use_linked_resume: bool = True, include_jd: bool = True,
):
    service = InterviewLibraryService(db)
    project = await service.get_project(user_id, project_id) if project_id else None
    resume = None
    if project and pinned_resume_id:
        resume = await get_owned(db, InterviewResume, user_id, pinned_resume_id)
    elif project and use_linked_resume:
        resume = await service.get_project_resume(user_id, project_id)
    candidates = []

    def add(kind, identifier, title, text):
        if isinstance(text, str) and text.strip():
            candidates.append({"type": kind, "id": str(identifier), "title": title, "text": text})

    resumes = (await db.execute(select(InterviewResume).options(defer(InterviewResume.file_data)).where(InterviewResume.user_id == user_id))).scalars().all()
    for entry in resumes:
        add("resume", entry.id, entry.title, entry.content)
    projects = (await db.execute(select(InterviewProject).where(InterviewProject.user_id == user_id))).scalars().all()
    for entry in projects:
        if include_jd or (project and entry.id != project.id):
            jd = await service.get_effective_jd(user_id, entry.id, allow_empty=True) if project and entry.id == project.id else entry.job_description
            add("job_description", entry.id, f"岗位描述：{entry.company} · {entry.position}", jd)
        for round_ in (entry.interview_record or {}).get("rounds", []):
            add("round_summary", entry.id, f"面试总结：{round_.get('name', '')}", round_.get("summary", ""))
            add("round_questions", entry.id, f"面试问题：{round_.get('name', '')}", round_.get("questions", ""))
    if include_jd or project:
        images = (await db.execute(select(InterviewProjectImage.project_id, InterviewProjectImage.extracted_text).where(InterviewProjectImage.user_id == user_id, InterviewProjectImage.extracted_text.is_not(None)))).all()
        for image_project_id, extracted_text in images:
            if not project or image_project_id != project.id:
                add("job_description", image_project_id, "岗位描述（图片识别）", extracted_text)
    linked_material_ids = set()
    if resume:
        linked_material_ids = set((await db.execute(
            select(InterviewMaterialExperience.material_id)
            .join(InterviewExperience, InterviewExperience.id == InterviewMaterialExperience.experience_id)
            .join(InterviewResumeExperience, InterviewResumeExperience.experience_id == InterviewExperience.id)
            .join(InterviewMaterial, InterviewMaterial.id == InterviewMaterialExperience.material_id)
            .where(InterviewExperience.user_id == user_id, InterviewMaterial.user_id == user_id,
                   InterviewResumeExperience.resume_id == resume.id)
        )).scalars().all())
    materials = (await db.execute(select(InterviewMaterial).options(defer(InterviewMaterial.file_data)).where(InterviewMaterial.user_id == user_id))).scalars().all()
    for item in materials:
        if isinstance(item.content, str) and item.content.strip():
            candidates.append({"type": "material", "id": str(item.id), "title": item.title, "text": item.content,
                               "linked_to_resume": item.id in linked_material_ids})
    facts = (await db.execute(select(InterviewFact).where(InterviewFact.user_id == user_id))).scalars().all()
    for item in facts:
        add("fact", item.id, "个人经历", item.content)
    questions = (await db.execute(select(InterviewQuestion).where(InterviewQuestion.user_id == user_id))).scalars().all()
    titles = {item.id: item.content for item in questions}
    for item in questions:
        add("question", item.id, "问题库问题", item.content)
    answers = (await db.execute(select(InterviewAnswerVersion).where(InterviewAnswerVersion.user_id == user_id))).scalars().all()
    for item in answers:
        add("answer", item.id, f"问题库回答：{titles.get(item.question_id, '')}", item.content)
    session_query = select(InterviewSession).where(InterviewSession.user_id == user_id)
    sessions = (await db.execute(session_query)).scalars().all()
    for session in sessions:
        add("transcript", session.id, f"面试记录：{session.title}（可能有识别误差）", session.raw_transcript)
        for pair in session.confirmed_pairs or []:
            add("confirmed_pair", session.id, f"已确认问答：{session.title}", f"问题：{pair.get('question', '')}\n回答：{pair.get('answer', '')}\n待确认：{pair.get('uncertainty', '')}")
    return candidates


async def retrieve_evidence(
    db, user_id: UUID, query: str, project_id: UUID | None, *,
    pinned_resume_id: UUID | None = None, use_linked_resume: bool = True, include_jd: bool = True,
    exclude_question: str | None = None,
):
    candidates = await collect_evidence(
        db, user_id, project_id, pinned_resume_id=pinned_resume_id,
        use_linked_resume=use_linked_resume, include_jd=include_jd,
    )
    if exclude_question:
        candidates = [item for item in candidates if not (item["type"] == "question" and item["text"].strip() == exclude_question.strip())]
    if os.environ.get("NEXTROUND_VECTOR_SEARCH", "").lower() == "true":
        from app.services.vector_retrieval import rank_vectors
        return await rank_vectors(db, user_id, query, candidates, reconcile=project_id is None)
    return rank_evidence(query, candidates)


async def retrieve_project_evidence(db, user_id: UUID, query: str, project_id: UUID | None, *, pinned_resume_id: UUID | None = None, budget_tokens: int, query_parts: list[str] | None = None, report: dict | None = None):
    """Rank raw query windows and reserve paragraph coverage before full expansion."""
    from app.services.interview_evidence_assembly import assemble_project_evidence
    from app.services.local_embeddings import split_query_text
    candidates = await collect_evidence(db, user_id, project_id, pinned_resume_id=pinned_resume_id, use_linked_resume=False, include_jd=False)
    materials = [item for item in candidates if item['type'] == 'material']
    candidate_limit = 20
    parts = query_parts or [query]
    queries = []
    windows = []
    for part_index, part in enumerate(parts):
        position = 0
        for window in split_query_text(part):
            end = position + len(window)
            if window:
                queries.append(window)
                windows.append({'part_index': part_index, 'start': position, 'end': end})
            position = end
    combined = {}
    query_hits = {}
    for query_index, part in enumerate(queries):
        if os.environ.get('NEXTROUND_VECTOR_SEARCH', '').lower() == 'true':
            from app.services.vector_retrieval import rank_vectors
            ranked = await rank_vectors(db, user_id, part, materials, limit=candidate_limit, per_source=candidate_limit, include_score=True, allow_all=True)
        else:
            ranked = rank_evidence(part, materials, limit=candidate_limit, per_source=candidate_limit, include_score=True)
        for rank, item in enumerate(ranked, 1):
            key = (item['id'], item.get('start'), item.get('end'))
            priority = (rank, query_index)
            query_hits.setdefault(key, []).append({'query_index': query_index, 'rank': rank})
            if key not in combined or priority < combined[key][0]:
                combined[key] = (priority, item)
    top = [item for _, item in sorted(combined.values(), key=lambda value: (value[0], str(value[1]['id']), value[1].get('start', 0)))[:candidate_limit]]
    if report is not None:
        report.update({'query_count': len(queries), 'query_windows': windows, 'candidate_chunks': len(top), 'candidate_chunk_sources': [
            {'id': item['id'], 'start': item.get('start'), 'end': item.get('end'),
             'linked_to_resume': bool(item.get('linked_to_resume')), 'score': item.get('score'),
             'association_bonus': item.get('association_bonus', 0),
             'query_hits': query_hits[(item['id'], item.get('start'), item.get('end'))]} for item in top]})
    return assemble_project_evidence(top, materials, budget_tokens=budget_tokens, report=report)
