from kr.db.schema import Entity
from kr.db.tests.test import register
from kr.examples.lib import function_fi, population_func


@register
def to_json(entity: Entity):
    args = entity.edges()
    relation = entity.relation()

    if entity.name:
        return entity.name

    variable_names: list[Entity] = []
    relations: list[Entity] = []
    if relation.name is None:
        json = f"{to_json(relation)}: {{\n"
    else:
        json = f"{relation.name}: {{\n"

    for arg in args:
        if arg.name:
            variable_names.append(arg)
            json += f"{arg.name},\n"
        else:
            relations.append(arg)
            json += f"{to_json(arg)}"

    json += "}"

    return json


# country = get_entity("country")
# country_ = country.f(country)
# x = country_.f(sweden)
# country(sweden)
a = to_json(function_fi)
print(a)
print("----")
b = to_json(population_func)
print(b)
