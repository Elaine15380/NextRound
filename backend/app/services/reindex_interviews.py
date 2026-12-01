"""Index existing interview evidence and remove obsolete derived caches."""
import asyncio
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.db.models.user import User
from app.db.session import get_db_context
from app.services.interview_retrieval import collect_evidence
from app.services.vector_retrieval import approximate_keys, clear_empty_index, clear_stale_vectors, ensure_vectors, passages


async def main():
    async with get_db_context() as db:
        users = (await db.execute(select(User.id))).scalars().all()
    total_vectors = total_removed = 0
    for user_id in users:
        async with get_db_context() as db:
            chunks = passages(await collect_evidence(db, user_id, None))
            vectors = await ensure_vectors(db, user_id, chunks)
            if vectors:
                await run_in_threadpool(approximate_keys, user_id, vectors, next(iter(vectors.values())), 6, True)
            else:
                await run_in_threadpool(clear_empty_index, user_id)
            removed = await clear_stale_vectors(db, user_id, set(vectors))
            total_vectors += len(vectors)
            total_removed += removed
    print(f"索引完成：{len(users)} 个用户，{total_vectors} 个有效片段；清理 {total_removed} 条过期向量缓存。")


if __name__ == "__main__":
    asyncio.run(main())
