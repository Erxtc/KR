from main import create_entity, get_entity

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
expression = create_entity("expression")

set = set.f(set)
domain = domain.f(variable, set)

function_ = function.f(function.f(function), input, output)
argmin = argmin.f(domain, expression)

# Market
market = create_entity("market")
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

population_func = function_.f(population, input.f(time, region))
population_func_output = function_.f(
    population, input.f(time, region), input.f(equal.f(lo.f(variable), ro.f()))
)


sweden_population_2030 = population_func.f(
    time.f(create_entity(2030)),
    region.f(sweden),
)


condition = equal.f(lo.f(sweden_population_2030), ro.f(variable))
# User submits
market.f(expression.f(condition), estimate.f(variable))
liquidity_pools = get_entity("liquidity_pools")

# Server submits
x = market.f(
    expression.f(condition),
    estimate.f(variable),
)

# x.update(
#     liquidity_pools.f(set.f()),
# )
continuous = create_entity("continuos")
continuous_ = continuous.f(continuous)
continuous_ = continuous_.f(population_func)

population_func_output.f()


population_at_t = population_func.f(
    input.f(
        time.f(variable),
        region.f(sweden),
    ),
)

condition = equal.f(
    lo.f(population_at_t),
    ro.f(create_entity(2_000_000)),
)

condition = greater_than_or_equal.f(
    lo.f(population_at_t),
    ro.f(get_entity(2_000_000)),
)

market_sweden_population_at_t = argmin.f(
    domain.f(variable, unix_ms), expression.f(condition)
)

equal_condition = argmin.f(
    domain.f(variable, unix_ms),
    expression.f(
        equal.f(
            lo.f(population_at_t),
            ro.f(get_entity(2_000_000)),
        )
    ),
)

greater_condition = argmin.f(
    domain.f(variable, unix_ms),
    expression.f(
        greater_than_or_equal.f(
            lo.f(population_at_t),
            ro.f(get_entity(2_000_000)),
        ),
    ),
)

continuous = continuous.f(
    population_at_t,
    unix_ms,
)

equivalent_under = create_entity("equivalent_under")

equivalent_under.f(
    expression.f(equal_condition),
    expression.f(greater_condition),
)
