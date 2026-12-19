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

    name: str | None = Field(default=None, unique=True, index=True)
    definition: str | None = Field(default=None, unique=True)

    relation_type_id: UUID | None = Field(
        foreign_key="entity.id",
        index=True,
        default=None,
    )

    hash: str | None = Field(
        default=None,
        unique=True,
        index=True,
    )

    __table_args__ = (
        Index("ix_entity_type_name", "type", "name"),
        CheckConstraint(
            """
            (
                type = 0
                AND name IS NOT NULL
                AND hash IS NULL
                AND relation_type_id IS NULL
            )
            OR
            (
                type = 1
                AND name IS NOT NULL
                AND definition IS NULL
                AND hash IS NULL
                AND relation_type_id IS NULL
            )
            OR
            (
                type = 2
                AND name IS NULL
                AND definition IS NULL
                AND hash IS NOT NULL
                AND relation_type_id IS NOT NULL
            )
            """,
            name="entity_type_constraint",
        ),
    )

    @property
    def roles(self) -> list[str]:
        """What this relation stands over, in the order it puts them."""
        if self.type != Type.relationship:
            return []

        return [edge.head_name for edge in self.edges()]

    @property
    def head_name(self) -> str:
        """The name this reads under, however deep its relation type goes."""
        if self.type != Type.relationship:
            return self.name or ""

        return self.relation().head_name

    @property
    def form(self) -> str:
        """
        What this is, written out: `region(Sweden)`, `∈(element, set)`,
        `function(name, input)(population, input(spain))`.

        A str or a number is its own name. A relationship has no name of its
        own, so it is its relation type over its arguments, each of them
        written out the same way — and whatever the relation already says is
        not said again: an argument labelled with the very role its position
        names loses the label.
        """
        from kr.db import key

        if self.type != Type.relationship:
            return key.escaped(self.name or "")

        relation = self.relation()
        roles = relation.roles

        def written(argument: Entity, at: int) -> str:
            label = at < len(roles) and argument.type == Type.relationship
            edges = argument.edges() if label else []

            if len(edges) == 1 and argument.head_name == roles[at]:
                return edges[0].form

            return argument.form

        return key.form(
            relation.form,
            [written(argument, at) for at, argument in enumerate(self.edges())],
        )

    @property
    def key(self) -> str:
        """The hash of what this says."""
        from kr.db import key

        return key.statement_key(self.form)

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

        return get_edges(self, parameter)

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

    index: float

    entity_id: UUID = Field(foreign_key="entity.id")
    relation_id: UUID = Field(foreign_key="entity.id")

    __table_args__ = (
        UniqueConstraint(
            "relation_id",
            "index",
            name="uq_ra_relation_index",
        ),
        Index(
            "ix_ra_relation_index",
            "relation_id",
            "index",
        ),
        Index(
            "ix_ra_entity_relation",
            "entity_id",
            "relation_id",
        ),
    )


class Cache(SQLModel, table=True):
    query: str = Field(primary_key=True)
    cached_at: int
    results: str
