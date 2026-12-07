from __future__ import annotations

from typing import Literal, overload
from uuid import UUID

from sqlalchemy import exists
from sqlalchemy.orm import aliased
from sqlmodel import select

from kr.db import key
from kr.db.db import get_session
from kr.db.schema import Entity, RelationArgument, Type


class EntityNotFoundError(Exception):
    pass


def create_entity(entity: Entity | str | float, check: bool = True) -> Entity:
    with get_session() as session:
        if check and (exists := get_entity(entity, error=False, create=False)):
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


@overload
def get_entity(
    target: str | float | Entity,
    /,
    *,
    error: Literal[True] = True,
    create: bool = True,
) -> Entity: ...


@overload
def get_entity(
    target: str | float | Entity,
    /,
    *,
    error: Literal[False],
    create: bool = True,
) -> Entity | None: ...


@overload
def get_entity(
    relation_type: Entity,
    arguments: list[Entity],
    /,
    *,
    error: Literal[True] = True,
    create: bool = True,
) -> Entity: ...


@overload
def get_entity(
    relation_type: Entity,
    arguments: list[Entity],
    /,
    *,
    error: Literal[False],
    create: bool = True,
) -> Entity | None: ...


def get_entity(
    target: str | float | Entity,
    arguments: list[Entity] | None = None,
    /,
    *,
    error: bool = False,
    create: bool = True,
) -> Entity | None:
    with get_session() as session:
        if isinstance(target, str):
            statement = select(Entity).where(Entity.name == target)

        elif isinstance(target, (float, int)):
            statement = select(Entity).where(Entity.name == str(target))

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

        if entity is None:
            if create:
                create_entity(target, check=False)
            if error:
                raise EntityNotFoundError(f"Entity {target} not found")

        return entity


def f(relation_type: Entity, arguments: list[Entity]) -> Entity:
    if not arguments:
        raise ValueError("a statement needs at least one argument")

    args_hashed = key.statement_key(
        relation_type.id, [argument.id for argument in arguments]
    )

    with get_session() as session:
        existing = get_entity(relation_type, arguments, error=False)
        if existing:
            return existing

        relation = Entity(
            relation_type_id=relation_type.id,
            arguments_hash=args_hashed,
            type=Type.relationship,
        )

        session.add(relation)
        session.flush()

        for i, argument in enumerate(arguments):
            session.add(
                RelationArgument(
                    relation_id=relation.id,
                    entity_id=argument.id,
                    index=i,
                )
            )

        session.commit()
        session.refresh(relation)

        return relation


def get_relations(
    relation: Entity,
    parameters: list[Entity],
    get_params: list[Entity],
) -> list[Entity]:
    if not parameters or not get_params:
        return []

    parameter_ids = list({x.id for x in parameters})
    get_param_ids = [x.id for x in get_params]

    relation_entity = aliased(Entity)
    matching_arg = aliased(RelationArgument)
    result_arg = aliased(RelationArgument)
    result = aliased(Entity)

    matching_exists = exists(
        select(1)
        .select_from(matching_arg)
        .where(
            matching_arg.relation_id == relation_entity.id,
            matching_arg.entity_id.in_(parameter_ids),
        )
    )

    statement = (
        select(result)
        .select_from(relation_entity)
        .join(
            result_arg,
            result_arg.relation_id == relation_entity.id,
        )
        .join(
            result,
            result.id == result_arg.entity_id,
        )
        .where(
            relation_entity.relation_type_id == relation.id,
            matching_exists,
            result.relation_type_id.in_(get_param_ids),
        )
        .distinct()
    )

    with get_session() as session:
        return session.exec(statement).all()


def get_relation_by_id(id: UUID) -> Entity | None:
    with get_session() as session:
        return session.get(Entity, id)


def get_edges(
    relations: list[Entity],
) -> dict[UUID, list[Entity]]:

    relation_ids = list(dict.fromkeys(r.id for r in relations))

    if not relation_ids:
        return {}

    statement = (
        select(RelationArgument.relation_id, Entity)
        .join(
            Entity,
            Entity.id == RelationArgument.entity_id,
        )
        .where(RelationArgument.relation_id.in_(relation_ids))
        .order_by(RelationArgument.index)
    )

    with get_session() as session:
        rows = session.exec(statement).all()

    result = {relation_id: [] for relation_id in relation_ids}

    for relation_id, entity in rows:
        result[relation_id].append(entity)

    return result


def get_single_edges(relations: list[Entity]) -> list[Entity]:
    edges = get_edges(relations)
    return [edges[r.id][0] for r in relations]


def toStr(entity: Entity, depth: int = 0) -> str:
    if depth < 0:
        return "..."

    if entity.type in (Type.str, Type.number):
        return entity.name or "?"

    if entity.type == Type.relationship:
        with get_session() as session:
            relation_type = session.get(Entity, entity.relation_type_id)

        if relation_type is None:
            return "?"

        name = relation_type.toStr(depth=0)

        if depth == 0:
            return name

        arguments = entity.edges()

        return f"{name}({', '.join(arg.toStr(depth - 1) for arg in arguments)})"

    return "?"


def get_edge(
    relation: Entity,
    parameter: Entity,
) -> Entity:

    statement = (
        select(Entity)
        .join(
            RelationArgument,
            RelationArgument.entity_id == Entity.id,
        )
        .where(
            RelationArgument.relation_id == relation.id,
            Entity.relation_type_id == parameter.relation_type_id,
        )
    )

    with get_session() as session:
        results = session.exec(statement).all()

    if len(results) != 1:
        raise ValueError(f"Expected exactly one argument, got {len(results)}")

    return results[0]


def get_relations_grouped(
    relation: Entity,
    parameters: list[Entity],
    get_params: list[Entity] | None = None,
) -> dict[UUID, list[Entity]]:

    parameter_ids = list(dict.fromkeys(p.id for p in parameters))

    if not parameter_ids:
        return {}

    result_dict = {parameter_id: [] for parameter_id in parameter_ids}

    if get_params is not None and not get_params:
        return result_dict

    relation_entity = aliased(Entity)
    matching_arg = aliased(RelationArgument)
    other_arg = aliased(RelationArgument)
    output_entity = aliased(Entity)

    statement = (
        select(matching_arg.entity_id, output_entity)
        .select_from(relation_entity)
        .join(
            matching_arg,
            matching_arg.relation_id == relation_entity.id,
        )
        .join(
            other_arg,
            other_arg.relation_id == relation_entity.id,
        )
        .join(
            output_entity,
            output_entity.id == other_arg.entity_id,
        )
        .where(
            relation_entity.relation_type_id == relation.id,
            matching_arg.entity_id.in_(parameter_ids),
            other_arg.entity_id.not_in(parameter_ids),
        )
        .distinct()
    )

    if get_params is not None:
        statement = statement.where(
            output_entity.relation_type_id.in_([p.id for p in get_params])
        )

    with get_session() as session:
        rows = session.exec(statement).all()

    for parameter_id, entity in rows:
        result_dict[parameter_id].append(entity)

    return result_dict


def f_many(
    relation_type: Entity,
    arguments_list: list[list[Entity]],
) -> list[Entity]:

    if not arguments_list:
        return []

    # Validate and calculate hashes
    hashes = [
        key.statement_key(
            relation_type.id,
            [argument.id for argument in arguments],
        )
        for arguments in arguments_list
    ]

    if any(not arguments for arguments in arguments_list):
        raise ValueError("A statement needs at least one argument")

    unique_hashes = list(dict.fromkeys(hashes))

    with get_session() as session:
        # 1. Fetch all existing relationships in one query
        statement = select(Entity).where(
            Entity.arguments_hash.in_(unique_hashes),
            Entity.relation_type_id == relation_type.id,
            Entity.type == Type.relationship,
        )

        existing = session.exec(statement).all()

        relations_by_hash = {relation.arguments_hash: relation for relation in existing}

        # 2. Create only relationships that don't exist
        new_relations: list[tuple[Entity, list[Entity]]] = []

        for arguments, args_hash in zip(arguments_list, hashes):
            if args_hash not in relations_by_hash:
                relation = Entity(
                    relation_type_id=relation_type.id,
                    arguments_hash=args_hash,
                    type=Type.relationship,
                )

                relations_by_hash[args_hash] = relation
                new_relations.append((relation, arguments))

        # 3. Insert all new relationships
        session.add_all([relation for relation, _ in new_relations])
        session.flush()

        # 4. Insert all arguments in one batch
        session.add_all(
            [
                RelationArgument(
                    relation_id=relation.id,
                    entity_id=argument.id,
                )
                for relation, arguments in new_relations
                for argument in arguments
            ]
        )

        session.commit()

        # 5. Refresh returned entities
        result = [relations_by_hash[args_hash] for args_hash in hashes]

        return result


def get_relation_instances(
    entity: Entity,
    relation_type: Entity | None = None,
) -> list[Entity]:

    statement = (
        select(Entity)
        .join(
            RelationArgument,
            RelationArgument.relation_id == Entity.id,
        )
        .where(RelationArgument.entity_id == entity.id)
    )

    if relation_type is not None:
        statement = statement.where(Entity.relation_type_id == relation_type.id)

    with get_session() as session:
        return session.exec(statement).all()
