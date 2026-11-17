"""Database operations scoped to the record owner."""

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


async def update(db: AsyncSession, item: Any, values: dict[str, Any]) -> Any:
    for name, value in values.items():
        setattr(item, name, value)
    await db.flush()
    await db.refresh(item)
    return item

async def create(db: AsyncSession, model: type, user_id: UUID, values: dict[str, Any]) -> Any:
    item = model(user_id=user_id, **values)
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return item


async def get_owned(db: AsyncSession, model: type, user_id: UUID, item_id: UUID) -> Any:
    result = await db.execute(select(model).where(model.id == item_id, model.user_id == user_id))
    return result.scalar_one_or_none()


async def list_owned(db: AsyncSession, model: type, user_id: UUID, *, skip: int = 0, limit: int = 50, **filters: Any) -> list[Any]:
    query = select(model).where(model.user_id == user_id).filter_by(**filters)
    result = await db.execute(query.order_by(model.created_at.desc(), model.id.desc()).offset(skip).limit(limit))
    return list(result.scalars().all())
