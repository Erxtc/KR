import json
from collections.abc import Callable
from typing import Any

from sqlmodel import select

from kr.db.tests.db import get_tests_session
from kr.db.tests.schema import Test

_functions: dict[str, Callable[..., Any]] = {}


def register(fn: Callable[..., Any]):
    _functions[fn.__name__] = fn
    return fn


def create_test(function: str, input: dict[str, Any], output: Any):
    with get_tests_session() as session:
        existing = session.exec(
            select(Test).where(
                Test.function == function,
                Test.input == json.dumps(input),
            )
        ).first()

        serialized_output = json.dumps(output)

        if existing:
            if existing.output != serialized_output:
                raise ValueError(f"Different expected output for {function}")
            return existing

        test = Test(
            function=function,
            input=json.dumps(input),
            output=serialized_output,
        )

        session.add(test)
        session.commit()
        session.refresh(test)

        return test


def test(function: str | None = None):
    with get_tests_session() as session:
        statement = select(Test)

        if function:
            statement = statement.where(Test.function == function)

        cases = session.exec(statement).all()

    failed: list[tuple[Test, str]] = []

    for case in cases:
        fn = _functions.get(case.function)

        if fn is None:
            failed.append((case, "Function not registered"))
            continue

        try:
            input = json.loads(case.input)

            actual = fn(**input)
            expected = json.loads(case.output)

            if actual != expected:
                failed.append((case, f"Expected: {expected}\nActual: {actual}"))

        except Exception as e:
            failed.append((case, repr(e)))

    print(f"Tests: {len(cases) - len(failed)}/{len(cases)} passed")

    for case, error in failed:
        print(f"\nFAILED: {case.function}\n{error}")

    return len(cases) - len(failed), len(failed)
