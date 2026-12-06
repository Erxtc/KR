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
argmax = create_entity("argmax")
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
argmax = argmax.f(domain, expression)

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


function_ = function.f(function, input)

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
liquidity_pools = create_entity("liquidity_pools")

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

function_ = function.f(function, input, output)
probability = get_entity("p")
given = get_entity("lo|ro")

probability = function.f(probability)

case_facts = create_entity("case_facts")
case_outcome = create_entity("case_outcome")
law_case = create_entity("law_case")

years = create_entity("years")
jail_time = create_entity("jail_time")
fine = create_entity("fine")

# Can either predict the individual mutually exclusive outcomes, like fine, years in jail, but gets more complicated for more extensive things like multiple people going to jail
# So, can say, n people going to jail, and to predict each person, you could spawn in names by buying them, anyone could add any name on KR anyways,
#

law_case = law_case.f(
    input,
    output,
)
# Estimate in grid row

law_case.f(
    input.f(),
    output.f(
        jail_time.f(
            variable.f(estimate.f(unix_ms)),
        ),
    ),
)

# Laws broken
# bet on a specific persons story/bet, select one,

input_law_case = input.f(law_case)
output_law_case = output.f(law_case)
law_case.f()

given = given.f(lo, ro)
given.f(
    lo.f(input_law_case),
    ro.f(output_law_case),
)

probability.f(output_law_case, input_law_case)
# Calculable by math from estimates of row above

p = function.f(function_.f(given))

# Calculable

medical_treatment = get_entity("medical_treatment")
medical_case = create_entity("medical_case")
best_medical_treatment = create_entity("best_medical_treatment")

given.f(lo.f(medical_treatment), ro.f(medical_case))

best_medical_treatment = function_.f(
    best_medical_treatment, medical_case.f(medical_case)
)
best_medical_treatment.f(medical_case.f(create_entity("image##")))

# Estimate human anatomy region / position
# Say for each value

medical_state = create_entity("medical_state")
medical_state_index = create_entity("medical_state_index")

medical_state_index = function_.f(medical_state_index, medical_state, output)

medical_row = create_entity("medical_row")
row = medical_row.f(medical_state, medical_treatment, medical_outcome)
# P(medical_outcome | medical_treatment)

best_medical_treatment = argmax.f(
    domain.f(variable.f(create_entity("T")), set.f(medical_treatment)),
    expression.f(
        given.f(
            lo.f(variable.f(medical_state_index.f(medical_state.f(outcome)), output)),
            ro.f(medical_state),
        )
    ),
)

medicine = create_entity("medicine")


# \[
# T^* = \underset{T \in \mathcal{T}}{\arg\max}
# \ \mathbb{E}[U(O)\mid C,T]
# \]


# Categorical,
# |3|
# |2|
# |3|

# specific type of therapy
# specific type of physiotherapy
# specific excercises

# therapy


market.f(medical_treatment)
