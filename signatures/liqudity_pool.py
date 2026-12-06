from kr.expression import instance_of, schema
from kr.main import create_entity, f, get_entity

property = create_entity("property")
property_value = f(property, [get_entity("value")])
has_property = get_entity("has_property")
has_value = get_entity("has_value")
trade = create_entity("trade")
liquidity_pool = create_entity("liquidity_pool")


def init_pool():
	class_ = get_entity("class_")
	class_trade = f(class_, [trade])

	schema(class_trade, [property_value])


def make_pool():
	liquidity_pool_instance = instance_of(liquidity_pool)
	property_value = f(property, [get_entity("value")])

	value = create_entity(1_000)
	user = get_entity('user')

	f(has_value, [liquidity_pool_instance, property_value, value])


	class_prediction_market = f(class_, [prediction_market])


liqudity pool
liquidity_providers[]
trades[]

