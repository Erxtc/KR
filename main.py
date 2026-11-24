from typing import Literal, overload

from sqlmodel import select

from db import key
from db.db import get_session
from db.schema import (
    Entity,
    RelationArgument,
)


class EntityNotFoundError(Exception):
    pass


@overload
def get_entity(name: str, check: Literal[True] = True) -> Entity: ...


@overload
def get_entity(name: str, check: Literal[False]) -> Entity | None: ...


@overload
def get_entity(entity: Entity, check: Literal[True] = True) -> Entity: ...


@overload
def get_entity(entity: Entity, check: Literal[False]) -> Entity | None: ...


@overload
def get_entity(
    relation_type: Entity,
    arguments: list[Entity],
    check: Literal[True] = True,
) -> Entity: ...


@overload
def get_entity(
    relation_type: Entity,
    arguments: list[Entity],
    check: Literal[False],
) -> Entity | None: ...


def get_entity(
    name_or_entity: str | Entity,
    arguments: list[Entity] | None = None,
    check: bool = True,
) -> Entity | None:
    with get_session() as session:
        if isinstance(name_or_entity, str):
            statement = select(Entity).where(Entity.name == name_or_entity)

        elif arguments is None:
            statement = select(Entity).where(
                Entity.definition == name_or_entity.definition
            )

        else:
            args_hashed = key.statement_key(
                name_or_entity.id,
                [argument.id for argument in arguments],
            )

            statement = (
                select(Entity)
                .where(Entity.relation_type_id == name_or_entity.id)
                .where(Entity.arguments_hash == args_hashed)
            )

        entity = session.exec(statement).first()

        if check and entity is None:
            raise EntityNotFoundError(f"Entity {name_or_entity} not found")

        return entity


def create_entity(entity: Entity) -> Entity:
    with get_session() as session:
        exists = get_entity(entity, check=False)
        if exists:
            return exists

        session.add(entity)
        session.commit()
        session.refresh(entity)

        return entity


def create_relation_type(relation_type: Entity) -> Entity:
    with get_session() as session:
        relation_type = create_entity(relation_type)

        is_ = get_entity("is")
        relation = get_entity("relation")

        relate(
            relation_type=is_,
            arguments=[relation_type, relation],
        )

        session.commit()
        session.add(relation_type)

        return relation_type


def relate(relation_type: Entity, arguments: list[Entity]) -> Entity:
    if not arguments:
        raise ValueError("a statement needs at least one argument")

    args_hashed = key.statement_key(
        relation_type.id, [argument.id for argument in arguments]
    )

    with get_session() as session:
        existing = get_entity(relation_type, arguments, check=False)
        if existing:
            return existing

        relation = Entity(
            relation_type_id=relation_type.id,
            arguments_hash=args_hashed,
        )

        session.add(relation)
        session.flush()

        for argument in arguments:
            session.add(
                RelationArgument(
                    relation_instance_id=relation.id,
                    entity_id=argument.id,
                )
            )

        session.commit()
        session.refresh(relation)

        return relation


def get_parameters(relation: Entity):
    parameters = get_entity("parameters")


def relate_args(relation_type: Entity, params: list[Entity], arguments: list[Entity]):
    if len(params) != len(arguments):
        raise Exception("Param len != arguments len", params, arguments)

    relation = relate(relation_type, arguments)

    for i, argument in enumerate(arguments):
        parameter: Entity = params[i]
        relate(relation, [parameter, argument])
