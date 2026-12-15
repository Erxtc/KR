from kr.db.schema import Entity, Type
from kr.db.tests.test import register
from kr.examples.lib import function_fi, sweden_pop


@register
def to_json(entity: Entity):
    if entity.type != Type.relationship:
        return entity.name

    args = entity.edges()
    # params = entity.relation().edges()

    json = "{\n"
    for arg in args:
        if arg.name:
            json += f"{arg.name}\n"
        else:
            json += f"{arg.relation().name}: {to_json(arg)}\n"

    json += "}"

    return json


# country = get_entity("country")
# country_ = country.f(country)
# x = country_.f(sweden)
# country(sweden)
a = to_json(function_fi)
print(a)
print("----c")
c = to_json(sweden_pop)
print(c)
