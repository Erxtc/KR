from __future__ import annotations

from datetime import UTC, datetime
from enum import IntEnum
from uuid import UUID, uuid7

from sqlalchemy import (
    CheckConstraint,
    Column,
    Index,
    Integer,
    UniqueConstraint,
)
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

    name: str | None = Field(default=None, index=True)
    definition: str | None = Field(default=None, unique=True)

    relation_type_id: UUID | None = Field(
        foreign_key="entity.id",
        index=True,
        default=None,
    )

    arguments_hash: str | None = Field(
        default=None,
        unique=True,
        index=True,
    )

    signature: str | None = Field(default=None, index=True)
    public_key: str | None = Field(default=None, index=True)

    __table_args__ = (
        CheckConstraint(
            """
            (
                type = 0
                AND name IS NOT NULL
                AND arguments_hash IS NULL
                AND relation_type_id IS NULL
            )
            OR
            (
                type = 1
                AND name IS NOT NULL
                AND definition IS NULL
                AND arguments_hash IS NULL
                AND relation_type_id IS NULL
            )
            OR
            (
                type = 2
                AND name IS NULL
                AND definition IS NULL
                AND arguments_hash IS NOT NULL
                AND relation_type_id IS NOT NULL
            )
            """,
            name="entity_type_constraint",
        ),
    )

    def f(self, *arguments: Entity) -> Entity:
        """Create a relationship using this entity as its relation type."""
        from kr.db.entity import f

        return f(self, list(arguments))

    def edges(self) -> list[Entity]:
        """Get the arguments of this relationship."""
        from kr.db.entity import get_edges

        return get_edges([self])[self.id]

    def relation(self) -> Entity:
        if self.type != Type.relationship or self.relation_type_id is None:
            raise ValueError("Not relationship")

        from kr.db.entity import get_relation_by_id

        relation = get_relation_by_id(self.relation_type_id)

        if relation is None:
            raise ValueError("Relation not found")

        return relation

    def edge(self) -> Entity:
        """Get exactly one argument."""
        edges = self.edges()

        if len(edges) != 1:
            raise ValueError(f"Expected exactly one edge, got {len(edges)}")

        return edges[0]

    def relations(self, relation_type: Entity | None = None) -> list[Entity]:
        """Get relationship instances containing this entity."""
        from kr.db.entity import get_relation_instances

        return get_relation_instances(self, relation_type)

    def related(
        self,
        relation: Entity,
        object_type: Entity,
    ) -> list[Entity]:
        from kr.db.entity import get_relations

        return get_relations(relation, [object_type.f(self)])

    def toStr(self, depth: int = 2) -> str:
        from kr.db.entity import toStr

        return toStr(self, depth)

    def param(self, parameter: Entity) -> Entity:
        matches = [
            edge for edge in self.edges() if edge.relation_type_id == parameter.id
        ]

        if len(matches) != 1:
            raise ValueError(f"Expected exactly one parameter, got {len(matches)}")

        return matches[0]

    def in_(self, parameter: Entity) -> Entity:
        from kr.db.entity import get_edges

        return get_edge(self, parameter)

    def out(
        self,
        relation: Entity,
        get_param: list[Entity] | None = None,
    ) -> list[Entity]:
        from kr.db.entity import get_relations

        return get_relations(relation, [self], get_param)


class RelationArgument(SQLModel, table=True):
    __tablename__ = "relation_argument"

    id: UUID = Field(default_factory=uuid7, primary_key=True)
    index: float = Field(index=True)

    entity_id: UUID = Field(foreign_key="entity.id")
    relation_id: UUID = Field(foreign_key="entity.id")

    __table_args__ = (
        UniqueConstraint(
            "relation_id",
            "entity_id",
            name="uq_ra_relation_entity",
        ),
        Index(
            "ix_ra_entity_relation",
            "entity_id",
            "relation_id",
        ),
    )


class Cache(SQLModel, table=True):
    """The answer to a call, kept so the ui can skip the round trip."""

    query: str = Field(primary_key=True)
    cached_at: int
    results: str
