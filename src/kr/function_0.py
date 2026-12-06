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

input = create_entity("input")
output = create_entity("output")

set = set.f(set)
domain = domain.f(variable, set)

function_ = function.f(function.f(function), input, output)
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
population = create_entity("population")
usd = create_entity("usd")
time_range = create_entity("time_range")
start_time = create_entity("start_time")
end_time = create_entity("end_time")
unix_ms = create_entity("unix_ms")

value_ = value_.f(value_)
start_time = start_time.f(unix_ms)
end_time = end_time.f(unix_ms)
time_range = time_range.f(start_time, end_time)
time = unix_ms.f(unix_ms)
region = region.f(region)


function_ = function.f(function, input, output)

population_func = function_.f(population, input.f(time, region), output.f(value_))
population_func = function_.f(population, input.f(time, region))


sweden_population_2030 = population_func.f(
    input.f(
        time.f(create_entity(2030)),
        region.f(sweden),
    ),
    output.f(value_),
)

print(sweden_population_2030.toStr(7))

sweden_population_2030_market = market.f(
    expression.f(sweden_population_2030),
    estimate.f(value_),
)

sweden_population_2m = population_func.f(
    input.f(
        time.f(variable),
        region.f(sweden),
    ),
    output.f(
        time.f(create_entity(2_000_000)),
    ),
)

sweden_population_2m = argmin.f(domain.f(variable, unix_ms), population)
