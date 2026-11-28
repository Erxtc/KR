from __future__ import annotations

from datetime import UTC, datetime
from enum import IntEnum
from uuid import UUID, uuid7

from sqlalchemy import CheckConstraint, Column, Integer
from sqlmodel import Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(UTC)


class Type(IntEnum):
    str = 0
    number = 1
    relationship = 2


class Entity(SQLModel, table=True):
    id: UUID = Field(default_factory=uuid7, primary_key=True)
    type: Type = Field(
        default=Type.str,
        sa_column=Column(Integer, nullable=False, default=Type.str),
    )
    value: float | None = Field(index=True, default=None)
    name: str | None = Field(index=True, default=None)
    definition: str | None = Field(unique=True, default=None)

    relation_type_id: UUID | None = Field(
        foreign_key="entity.id", index=True, default=None
    )

    arguments_hash: str | None = Field(index=True, unique=True, default=None)

    signature: str | None = Field(index=True, default=None)
    public_key: str | None = Field(index=True, default=None)

    __table_args__ = (
        CheckConstraint(
            """
            (type = 0 AND
                (name IS NOT NULL AND definition IS NOT NULL) AND
                (value IS NULL) AND
                (arguments_hash IS NULL AND relation_type_id IS NULL)
            ) OR
            (type = 1 AND
                (name IS NULL AND definition IS NULL) AND
                (value IS NOT NULL) AND
                (arguments_hash IS NULL AND relation_type_id IS NULL)
            ) OR
            (type = 2 AND
                (name IS NULL AND definition IS NULL) AND
                (value IS NULL) AND
                (arguments_hash IS NOT NULL AND relation_type_id IS NOT NULL)
            )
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
