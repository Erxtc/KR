from __future__ import annotations

from typing import Literal, overload

from sqlmodel import select

from db import key
from db.db import get_session
from db.entity import f, get_entity
from db.schema import (
    Entity,
    Type,
)


def create_entity(entity: Entity | str | float) -> Entity:
    with get_session() as session:
        exists = get_entity(entity, check=False)
        if exists:
            return exists

        entity = (
            entity
            if isinstance(entity, Entity)
            else Entity(name=str(entity), type=Type.number)
            if isinstance(entity, (float, int))
            else Entity(name=entity, definition=entity, type=Type.str)
        )

        session.add(entity)
        session.commit()
        session.refresh(entity)

        return entity


def create_relation_type(relation_type: Entity) -> Entity:
    with get_session() as session:
        relation_type = create_entity(relation_type)

        is_ = get_entity("is")
        relation = get_entity("relation")

        f(
            relation_type=is_,
            arguments=[relation_type, relation],
        )

        session.commit()
        session.add(relation_type)

        return relation_type
