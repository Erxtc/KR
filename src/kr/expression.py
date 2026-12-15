from kr.db.entity import create_entity, f, get_entity
from kr.db.schema import Entity

chemical = get_entity("chemical")
chemical_reaction = get_entity("chemical_reaction")
input = get_entity("input")
output = get_entity("output")

h2o = f(chemical, [create_entity("H2O")])
h3o = f(chemical, [create_entity("H3O")])
h5o = f(chemical, [create_entity("H5O")])

c_20 = create_entity("293.15")  # Will be a real number later
temperature = create_entity("temperature K")
reaction_temperature = f(temperature, [c_20])

chemical_input = f(input, [h2o, h3o, reaction_temperature])
chemical_output = f(output, [h5o])

chemical_reaction = f(chemical_reaction, [chemical_input, chemical_output])

output = f(output, [f(chemical, [h5o])])


def expression(expression_type: Entity, inputs: list[Entity], outputs: list[Entity]):
    expression_in = f(input, inputs)
    expression_out = f(output, outputs)
    f(expression_type, [expression_in, expression_out])


# property_year_2030 = f(property, [f(year, [create_entity(2030)])])
# gdp_year_2030 = f(has_property, [class_gdp, property_year_2030])

has_property = create_entity("has_property")


def schema(class_: Entity, properties: list[Entity]):
    has_property = create_entity("has_property")
    for property in properties:
        f(has_property, [class_, property])


def set_value(object: Entity, property: Entity, value: Entity):
    has_value = get_entity("has_value")
    f(has_value, [object, property, value])


def instance_of(class_: Entity):
    instance_of_f = get_entity("instance_of")
    return f(instance_of_f, [class_])


# expression(chemical_reaction, chemical_input, chemical_output)
