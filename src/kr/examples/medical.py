from kr.examples.latex import to_latex
from kr.examples.lib import (
    a_given_b,
    argmax,
    best_medical_treatment,
    create_entity,
    domain,
    expression,
    greater_than,
    lo,
    medical_state,
    medical_state_index,
    medical_treatment,
    output,
    probability,
    ro,
    set,
    variable,
)

outcome = create_entity("outcome")

# There can be 2 approaches to specify a market
# estimate()


best_medical_treatment = argmax.f(
    domain.f(variable.f(create_entity("T")), set.f(medical_treatment)),
    expression.f(
        a_given_b.f(
            lo.f(variable.f(medical_state_index.f(medical_state.f(outcome)), output)),
            ro.f(medical_state),
        )
    ),
)


probability.f(
    greater_than.f(adult_percentile, 0.8),
    a_given_b.f(
        birth_percentile.f(range(0, 0.2)),
        birth_region.f(sweden),
    ),
)

print(best_medical_treatment.toStr(6))
print(to_latex(best_medical_treatment))
