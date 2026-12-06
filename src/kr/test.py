from kr.db.entity import (
    f,
    f_many,
    get_edges,
    get_relations,
    get_relations_grouped,
    get_single_edges,
)
from kr.db.schema import Entity, Type
from kr.main import create_entity, get_entity

# Base entities
sweden = get_entity("Sweden")
country = get_entity("country")

object_ = get_entity("object")
class_ = get_entity("class")
instance_of_ = get_entity("instance_of")

has_property = create_entity("has_property")
has_value = get_entity("has_value")

property_ = create_entity("property")
value_ = create_entity("value")
year = create_entity("year")
gdp = create_entity("gdp")
unit = create_entity("unit")

gdp_unit_year = gdp.f(unit, year)

# Parameter definitions
object_object = object_.f(object_)
class_class = class_.f(class_)
property_property = property_.f(property_)
value_value = value_.f(value_)
year_year = year.f(year)

# Sweden is an object and an instance of country
object_sweden = object_object.f(sweden)
class_country = class_class.f(country)

object_instance_of_class = instance_of_.f(object_object, class_class)
object_instance_of_class.f(object_sweden, class_country)

# Country has GDP
class_has_property = has_property.f(class_, property_)

property_gdp = property_property.f(gdp)

class_has_property.f(class_country, property_gdp)

# GDP has a year parameter: 2030
class_gdp = class_class.f(gdp)

year_2030 = year_year.f(create_entity(2030))
property_year_2030 = property_property.f(year_2030)

gdp_year_2030 = class_has_property.f(
    class_gdp,
    property_year_2030,
)

# Sweden's GDP in 2030 = 2
two = create_entity(Entity(value=2, type=Type.number))

object_property_has_value = has_value.f(
    object_object,
    property_property,
    value_value,
)

object_property_has_value.f(
    object_sweden,
    property_property.f(gdp_year_2030),
    value_value.f(two),
)


object_countries = class_country.out(object_instance_of_class, [object_object])
print("object_countries", [country.toStr() for country in object_countries])

countries = [
    object_country.in_(
        object_,
    )
    for object_country in object_countries
]

print("countries", [country.toStr() for country in countries])
country_properties = class_country.out(class_has_property, [property_property])

print([x.toStr() for x in country_properties])
country_properties = [
    object_country.out(object_property_has_value) for object_country in object_countries
]

print("country_properties", country_properties)
print([x.toStr() for x in country_properties[0]])

# country_properties = class_country.out(class_has_property, [property_property])

# properties_values = get_relations(
#     object_property_has_value,
#     countries,
# )

# print([x.toStr() for x in properties_values])

# for relation in properties_values:
#     property = relation.param(property_property)
#     value = relation.param(value_value)

#     print(value.edge().value)
#     # print(value)
#     print(property.toStr(5))
