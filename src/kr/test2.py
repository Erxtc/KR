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
region = create_entity("region")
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
population = create_entity("population")
usd = create_entity("usd")
time_range = create_entity("time_range")
start_time = create_entity("start_time")
end_time = create_entity("end_time")
market = create_entity("market")
definition = create_entity("definition")
estimate = create_entity("estimate")
unix_ms = create_entity("unix_ms")
a_greater_than_or_equal_b = create_entity(">=")

unit = unit.f(unit)
value_ = value_.f(value_)
start_time = start_time.f(unix_ms)
end_time = end_time.f(unix_ms)
time_range = time_range.f(start_time, end_time)
year = year.f(year)
region = region.f(region)

gdp_params = gdp.f(unit, time_range, region, value_)

gdp_params.f(
    unit.f(usd),
    unix_ms.f(create_entity(2030)),
    region.f(sweden),
    value_.f(create_entity(2_000_000)),
)

population_definition = population.f(unix_ms, region, value_)

sweden_population = population_definition.f(
    region.f(sweden),
    unix_ms.f(create_entity(30000)),
    value_.f(create_entity(1_000)),
)

definition = definition.f(definition)
estimate = estimate.f(estimate)

market = market.f(definition, estimate)

sweden_population_2030 = population_definition.f(
    region.f(sweden),
    unix_ms.f(start_time.f(create_entity(30_000))),
    value_.f(market.f()),
)

sweden_population_2030.f()
population.f(region.f(sweden), unix_ms.f(create_entity(20_000)))

lo = create_entity("LO")
ro = create_entity("RO")

lo_equal_ro = create_entity("=")
equal = lo_equal_ro.f(lo, ro)
greater_than_or_equal = a_greater_than_or_equal_b.f(lo, ro)

# population_reaches_2m = population_definition.f(
#     region.f(sweden),
#     value_.f(equal.f(lo.f(market.f()), ro.f())),
#     value_.f(market.f()),
# )

argmin = create_entity("argmin")
domain = create_entity("domain")
function = create_entity("function")

argmin = argmin.f(domain, function)

t = create_entity("t")
variable = create_entity("variable")
t = variable.f(unix_ms)

population_at_t = population.f(
    region.f(sweden),
    t,
)

condition = greater_than_or_equal.f(
    lo.f(population_at_t),
    ro.f(create_entity(2_000_000)),
)

market = argmin.f(domain.f(t), function.f(condition))
# argmin(t, population(region: Estonia, t) >= 2_000_000)
# t=1718-1720

print(market.toStr(6))


# How would I say specifically the value param of sweden_population_2030
population_reaches_2m = a_greater_than_or_equal_b.f(
    sweden_population_2030,
    create_entity(entity=2_000_000),
)

population_reaches_value_by_date = population_definition.f(
    region.f(sweden),
    value_.f(create_entity(2_000_000)),
)

# How do I define that either first() time it reaches this value, or the lowest(time_range) given these definitions, infact it needs to know also which starting year, maybe theres a more fundamental way to express this
market.f(definition.f(population_reaches_value_by_date), estimate.f(time_range))


sweden_uses = sweden.relations()
print([[x.toStr() for x in sweden_use.relations()] for sweden_use in sweden_uses])
