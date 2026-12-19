from kr.db.entity import create_entity, get_entity

function = get_entity("function")
name = get_entity("name")
input = get_entity("input")
output = get_entity("output")
population = get_entity("population")
region = get_entity("region")
time = get_entity("unix_ms")
value = get_entity("value")
spain = get_entity("spain")
market = get_entity("market")
range = get_entity("range")


function_ = function.f(name, input.f(region, time), output.f(value))

number = get_entity("number")
outcome = get_entity("outcome")
type = get_entity("type")
or_ = get_entity("||")
start = get_entity("start")
end = get_entity("end")
z = get_entity("ℤ")
e = get_entity("∈")
element = get_entity("element")
set = get_entity("set")
x = get_entity("x")

e = e.f(element, set)

num_or_outcome = or_.f(number, outcome)

market = market.f(
    type.f(num_or_outcome),
)

market_num = market.f(
    type.f(number),
    e,
)

function_ = function.f(name, input.f(region, time))
# Makes this valid
equals = create_entity("=")
pop_spain_2030 = function_.f(
    name.f(population),
    input.f(
        region.f(spain),
        time.f(create_entity(2030)),
    ),
)

variable = create_entity("variable")
and_ = create_entity("∧")
element_of = create_entity("∈")
interval = create_entity("()")

exp = equals.f(pop_spain_2030, variable.f(x))
and_.f(
    exp,
    element_of.f(
        variable.f(x),
        interval.f(
            create_entity(1_000_000), create_entity(10_000_000)
        ),  # TODO Review interval ()
    ),
)

chemical_reaction = create_entity("chemical_reaction")
chemical_reaction = function_.f(
    name.f(chemical_reaction),
)

# P(X | ℱ, X ⊔ b ⊔ c)

country = create_entity("country")
struct = create_entity("struct")


# We need to integrate nicely the math page to be usable on the world map page as well, like I want to be able to write an equation
table = create_entity("table")
table.f()

# UI Pairs.
struct = function.f(name, input.f(region, time))


# {
# 	function: {
# 		name,
# 		input: {region, time}
#     }
# }


X = SEP(P, 2) > 0.8

# P(X | ℱ, X ⊔ b ⊔ c),
# X~Population()
