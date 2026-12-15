from kr.db.entity import create_entity, get_entity

lo = create_entity("LO")
ro = create_entity("RO")
lo_equal_ro = create_entity("=")
greater_than_or_equal = create_entity(">=")
greater_than = create_entity(">")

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

function_fi = function.f(function, input, output)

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
time = unix_ms
implies = create_entity("implies")
antecedent = create_entity("antecedent")
consequent = create_entity("consequent")
and_ = create_entity("and")

implies_ = implies.f(antecedent, consequent)

# rule = implies.f(
#     and_.f(
#         instance_of.f(x, country),
#         located_in.f(x, y),
#     ),
#     geographical_entity.f(x),
# )

function = get_entity("function")
input = get_entity("input")

# {
# 	function: {
#         function, input, output
#     },
# 	function: {
#         population, input: {time, region}, output
#     }
# }
# ===
# {
# function: {
#   function: population,
#   input: {
#    time, region
#   },
# }

sweden_pop = function.f(
    function.f(population),
    input.f(
        time.f(create_entity(100)),
        region.f(sweden),
    ),
)

liquidity_pools = get_entity("liquidity_pools")
probability = get_entity("p")
a_given_b = get_entity("|")

case_facts = create_entity("case_facts")
case_outcome = create_entity("case_outcome")
law_case = create_entity("law_case")

years = create_entity("years")
jail_time = create_entity("jail_time")
fine = create_entity("fine")

sentence = create_entity("sentence")
function_fio = function.f(function, input, output)
len = create_entity("len")
p = function_fi.f(a_given_b, input)

medical_treatment = get_entity("medical_treatment")
medical_case = create_entity("medical_case")
best_medical_treatment = create_entity("best_medical_treatment")

best_medical_treatment = function_fi.f(
    best_medical_treatment, medical_case.f(medical_case)
)

medical_state = create_entity("medical_state")
medical_state_index = create_entity("medical_state_index")

medical_state_index = function_fi.f(medical_state_index, medical_state, output)

medical_row = create_entity("medical_row")
medicine = create_entity("medicine")
