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

# Math
lo = create_entity("LO")
ro = create_entity("RO")
lo_equal_ro = create_entity("=")
greater_than_or_equal = create_entity(">=")

equal = lo_equal_ro.f(lo, ro)
greater_than_or_equal = greater_than_or_equal.f(lo, ro)

variable = create_entity("variable")
argmin = create_entity("argmin")
domain = create_entity("domain")
set = create_entity("set")
function = create_entity("function")

variable = variable.f(variable)
set = set.f(set)
domain = domain.f(variable, set)

function = function.f(function)
argmin = argmin.f(domain, function)

# Market
market = create_entity("market")
expression = create_entity("expression")
estimate = create_entity("estimate")

expression = expression.f(expression)
estimate = estimate.f(estimate)

market = market.f(expression, estimate)

# Base entities
sweden = get_entity("Sweden")
region = create_entity("region")
country = get_entity("country")

value_ = create_entity("value")
gdp = create_entity("gdp")
unit = create_entity("unit")
population = create_entity("population")
usd = create_entity("usd")
time_range = create_entity("time_range")
start_time = create_entity("start_time")
end_time = create_entity("end_time")
unix_ms = create_entity("unix_ms")

unit = unit.f(unit)
value_ = value_.f(value_)
start_time = start_time.f(unix_ms)
end_time = end_time.f(unix_ms)
time_range = time_range.f(start_time, end_time)
region = region.f(region)

gdp_params = gdp.f(unit, time_range, region, value_)

gdp_params.f(
    unit.f(usd),
    unix_ms.f(create_entity(2030)),
    region.f(sweden),
)

population_definition = population.f(unix_ms, region, value_)

# Population of sweden in 2030
sweden_expression = equal.f(
    lo.f(
        population_definition.f(
            region.f(sweden),
            unix_ms.f(create_entity(2030)),
        )
    ),
    ro.f(value_),
)

# value_ = population(year, region: Estonia)

sweden_2030_population_market = market.f(
    function.f(sweden_expression), estimate.f(value_)
)
print(sweden_2030_population_market.toStr(5))

# or

sweden_population_2030 = population_definition.f(
    region.f(sweden),
    unix_ms.f(create_entity(2030)),
    value_,
)

sweden_population_2030_market = market.f(
    expression.f(sweden_population_2030),
    estimate.f(value_),
)

print(sweden_population_2030_market.toStr(6))

# First time population of sweden >= 2_000_000

sweden_population = population_definition.f(
    region.f(sweden),
    value_.f(
        create_entity(2_000_000),
    ),
    unix_ms.f(variable),
)

condition = argmin.f(
    domain.f(
        variable.f(variable),
        set.f(unix_ms),
    ),
    function.f(sweden_population),
)

a = market.f(
    expression.f(condition),
    estimate.f(variable),
)

print(a.toStr(6))

# or

sweden_population = population_definition.f(
    region.f(sweden),
    unix_ms.f(variable),
)

condition = argmin.f(
    domain.f(
        variable.f(variable),
        set.f(unix_ms),
    ),
    function.f(
        greater_than_or_equal.f(
            lo.f(sweden_population),
            ro.f(create_entity(2_000_000)),
        )
    ),
)

b = market.f(
    expression.f(condition),
    estimate.f(variable),
)

print(b.toStr(6))


# input = create_entity("input")
# output = create_entity("output")
# function = get_entity("function")

# function = function.f(input, output)
# population = function.f(input.f)
# population = population.f()
