from kr.db.db import create_db
from kr.db.entity import create_entity, create_relation_type
from kr.db.schema import Entity

create_db()

is_ = Entity(
    name="is",
    definition="An entity is a particular entity class",
)


entities = [
    Entity(name="Entity", definition="Entity"),
    Entity(name="properties", definition="Properties"),
    Entity(name="NS", definition="Dutch railway company"),
    Entity(name="Sweden", definition="Country in Northern Europe"),
    Entity(name="FC Barcelona", definition="Football club"),
    Entity(name="Nottingham FC", definition="Football club"),
    Entity(name="relation", definition="relation"),
    Entity(name="GDP", definition="GDP"),
    Entity(name="country", definition="A country"),
    Entity(name="company", definition="A company"),
    Entity(name="parameter", definition="parameter"),
    Entity(name="relation_args", definition="relation arguments"),
    Entity(name="attribute", definition="attribute"),
    Entity(name="chemical", definition="chemical"),
    Entity(name="input", definition="input"),
    Entity(name="output", definition="output"),
    is_,
]

relation_types = [
    is_,
    Entity(
        name="has_value",
        definition="An entity or variable has a particular value",
    ),
    Entity(
        name="chemical_reaction",
        definition="A chemical reaction",
    ),
    Entity(
        name="has",
        definition="has",
    ),
    Entity(
        name="predicate",
        definition="Predicate",
    ),
    Entity(
        name="instance_of",
        definition="An entity is an instance of a particular class",
    ),
    Entity(
        name="subclass",
        definition="A class is a particular subclass of class",
    ),
    Entity(
        name="class",
        definition="Class",
    ),
    Entity(
        name="has_attribute",
        definition="has attribute",
    ),
    Entity(
        name="subject",
        definition="Subject",
    ),
    Entity(
        name="object",
        definition="Object",
    ),
    Entity(
        name="predicate",
        definition="Predicate",
    ),
    Entity(
        name="participates_in",
        definition="An entity participates in a process",
    ),
    Entity(
        name="causes",
        definition="A causal relationship",
    ),
    Entity(
        name="contains",
        definition="An entity contains another entity",
    ),
    Entity(
        name="equals",
        definition="Two values or variables are equal",
    ),
    Entity(
        name="chemical_reaction",
        definition="A chemical process transforming reactants into products",
    ),
]

# schemas = [
#     EntityClass(name="company", definition="A business organization"),
#     EntityClass(name="country", definition="A sovereign country"),
#     EntityClass(name="football_team", definition="A football club"),
#     EntityClass(name="person", definition="An individual human"),
#     EntityClass(name="chemical", definition="A chemical substance"),
#     EntityClass(name="GDP", definition="GDP"),
#     EntityClass(name="USD", definition="USD"),
# ]


def load_db() -> None:
    seed_records = (
        (create_entity, entities),
        (create_relation_type, relation_types),
        # (Assumption, assumptions),
    )
    for create_func, records in seed_records:
        for entity in records:
            create_func(entity)


if __name__ == "__main__":
    load_db()

    print("Loaded DB successfully")
