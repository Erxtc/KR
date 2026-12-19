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
    A relation over its arguments, in the order the relation puts them.

    The order belongs to the relation: `function(name, input)` says that the
    first argument is the name and the second is the input, so an instance of
    it needs no labels of its own. It also keeps a relation that is not
    symmetric honest — `>(a, b)` and `>(b, a)` are different statements, which
    they were not while the arguments were sorted.
    """
    return f"{relation}({', '.join(arguments)})"


def statement_key(written: str) -> str:
    """What a statement is, as one short name for it."""
    return hashlib.sha256(written.encode()).hexdigest()
