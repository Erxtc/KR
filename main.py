from typing import Literal, overload

from sqlmodel import select

from db import key
from db.db import get_session
from db.schema import (
    Entity,
    RelationArgument,
    Type,
)


class EntityNotFoundError(Exception):
    pass


@overload
def get_entity(
    target: str | float | Entity,
    /,
    *,
    check: Literal[True] = True,
) -> Entity: ...


@overload
def get_entity(
    target: str | float | Entity,
    /,
    *,
    check: Literal[False],
) -> Entity | None: ...


@overload
def get_entity(
    relation_type: Entity,
    arguments: list[Entity],
    /,
    *,
    check: Literal[True] = True,
) -> Entity: ...


@overload
def get_entity(
    relation_type: Entity,
    arguments: list[Entity],
    /,
    *,
    check: Literal[False],
) -> Entity | None: ...


def get_entity(
    target: str | float | Entity,
    arguments: list[Entity] | None = None,
    /,
    *,
    check: bool = True,
) -> Entity | None:
    with get_session() as session:
        print("float", target)
        if isinstance(target, str):
            statement = select(Entity).where(Entity.name == target)

        elif isinstance(target, (float, int)):
            statement = select(Entity).where(Entity.value == float(target))

        elif arguments is None:
            statement = select(Entity).where(Entity.definition == target.definition)

        else:
            args_hashed = key.statement_key(
                target.id,
                [argument.id for argument in arguments],
            )

            statement = (
                select(Entity)
                .where(Entity.relation_type_id == target.id)
                .where(Entity.arguments_hash == args_hashed)
            )

        entity = session.exec(statement).first()

        if check and entity is None:
            raise EntityNotFoundError(f"Entity {target} not found")

        return entity


def create_entity(entity: Entity | str | float) -> Entity:
    with get_session() as session:
        exists = get_entity(entity, check=False)
        if exists:
            return exists

        entity = (
            entity
            if isinstance(entity, Entity)
            else Entity(value=entity, type=Type.number)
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


def f(relation_type: Entity, arguments: list[Entity]) -> Entity:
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
            type=Type.relationship,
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
    get_entity(parameters, [relation])


def init_params():
    parameters = get_entity("parameters")
    entity = get_entity("entity")
    f(parameters, [entity])


def set_parameters(relation: Entity, parameters: list[Entity]):
    parameters_relation = get_entity("parameters")
    f(parameters_relation, [*parameters, relation])
    # params(entity) -> list[entity_params]


def relate_args(relation_type: Entity, params: list[Entity], arguments: list[Entity]):
    if len(params) != len(arguments):
        raise Exception("Param len != arguments len", params, arguments)

    relation = f(relation_type, arguments)

    for i, argument in enumerate(arguments):
        parameter: Entity = params[i]
        f(relation, [parameter, argument])
