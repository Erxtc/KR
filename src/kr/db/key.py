from __future__ import annotations

import hashlib
from collections.abc import Iterable

# What a statement is, written out: `∈(element, set)`. Whatever structures the
# form has to be escaped where it occurs inside a name, or a name could imitate
# the structure around it — there is an entity called `region, sweden`.
STRUCTURE = ("\\", ",", "(", ")")


def escaped(name: str) -> str:
    """A name as it stands inside a form. The backslash goes first."""
    for character in STRUCTURE:
        name = name.replace(character, "\\" + character)

    return name


def form(relation: str, arguments: Iterable[str]) -> str:
    """
    A relation over its arguments, both already written out.

    The arguments are sorted, because a statement is the set of its arguments
    and not a sequence of them: `∈(set, element)` and `∈(element, set)` are the
    same thing said twice, and both come out as `∈(element, set)`.
    """
    return f"{relation}({', '.join(sorted(arguments))})"


def statement_key(written: str) -> str:
    """What a statement is, as one short name for it."""
    return hashlib.sha256(written.encode()).hexdigest()
