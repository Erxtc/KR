from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid7

from sqlalchemy import JSON, CheckConstraint, UniqueConstraint
from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(UTC)


class Entity(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid7, primary_key=True)
    name: str | None = Field(index=True, default=None)
    definition: str | None = Field(unique=True, default=None)

    # Expected output
    relation_type_id: UUID | None = Field(
        foreign_key="entity.id", index=True, default=None
    )

    arguments_hash: str | None = Field(index=True, unique=True, default=None)

    __table_args__ = (
        CheckConstraint(
            """
            (name IS NULL AND definition IS NULL) AND
            (arguments_hash IS NOT NULL AND relation_type_id IS NOT NULL)
            OR
            (name IS NOT NULL AND definition IS NOT NULL) AND
            (arguments_hash IS NULL AND relation_type_id IS NULL)
            """,
            name="entity_unique",
        ),
    )


class RelationArgument(SQLModel, table=True):
    __tablename__ = "relation_argument"

    id: UUID = Field(default_factory=uuid7, primary_key=True)

    entity_id: UUID = Field(
        foreign_key="entity.id",
    )

    relation_instance_id: UUID = Field(
        foreign_key="entity.id",
    )
