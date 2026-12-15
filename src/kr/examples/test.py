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

# Makes this valid
pop_spain_2030 = function_.f(
    name.f(population),
    input.f(
        region.f(spain),
        time.f(create_entity(2030)),
    ),
    output.f(
        market.f(
            type.f(number),
            e.f(
                element.f(x),
                set.f(z),
            ),
        )
    ),
)

chemical_reaction = create_entity("chemical_reaction")
chemical_reaction = function_.f(
    name.f(chemical_reaction),
)


# function_.f(population, input.f(region.f()))

liquidity_pool = create_entity("liquidity_pool")

liquidity_pool.f(pop_spain_2030)
