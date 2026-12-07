from kr.db.entity import get_entity
from kr.db.schema import Entity
from kr.db.tests.test import create_test, register
from kr.examples.lib import function, function_fi, input, output


@register
def to_json(entity: Entity):
    args = entity.edges()
    relation = entity.relation()

    if entity.name:
        return entity.name

    variable_names: list[Entity] = []
    relations: list[Entity] = []
    json = f"{relation.name}: {{\n"
    print(json)

    print("edges", args)

    for arg in args:
        if arg.name:
            variable_names.append(arg)
            json += f"{arg.name},\n"
        else:
            relations.append(arg)
            json += f": {to_json(arg)}"

    json += ""

    print("json", json)


# country = get_entity("country")
# country_ = country.f(country)
# x = country_.f(sweden)
# country(sweden)
to_json(function_fi)

create_test(to_json.__name__, {"entity": function_fi}, to_json(function_fi))
