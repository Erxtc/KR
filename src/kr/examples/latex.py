"""Render a statement as LaTeX.

A statement is a relation type applied to arguments, and every argument is a
statement again, so rendering is one walk over the tree. What differs from
`toStr` is only the notation, and notation is data, keyed by the relation type
name:

    SYMBOL  how a relation type prints when nothing is applied to it
    FORM    how a relation type prints itself applied to its arguments

A relation type in neither table still renders as `\\operatorname{name}(...)`,
so adding a relation type needs no change here.
"""

from __future__ import annotations

from collections.abc import Callable

from kr.db.db import get_session
from kr.db.schema import Entity, Type


def call(head: str, *arguments: str) -> str:
    """A function application, e.g. `\\mathrm{LO}\\left(x\\right)`."""
    return rf"{head}\left({', '.join(arguments)}\right)"


SYMBOL: dict[str, str] = {
    "argmax": r"\operatorname*{arg\,max}",
    "argmin": r"\operatorname*{arg\,min}",
    "=": r"=",
    ">=": r"\geq",
    "|": r"\mid",
    "LO": r"\mathrm{LO}",
    "RO": r"\mathrm{RO}",
}

FORM: dict[str, Callable[..., str]] = {
    "argmax": lambda domain, expression: rf"{SYMBOL['argmax']}_{{{domain}}}\,{expression}",
    "argmin": lambda domain, expression: rf"{SYMBOL['argmin']}_{{{domain}}}\,{expression}",
    "domain": lambda variable, set: rf"{variable} \in {set}",
    "set": lambda value: rf"\left\{{{value}\right\}}",
    "expression": lambda value: rf"\left({value}\right)",
    "|": lambda left, right: rf"{left} \mid {right}",
    "=": lambda left, right: rf"{left} = {right}",
    ">=": lambda left, right: rf"{left} \geq {right}",
    "LO": lambda value: call(SYMBOL["LO"], value),
    "RO": lambda value: call(SYMBOL["RO"], value),
    "variable": lambda value, *_type: value,  # a variable prints as its definition
}

ESCAPES = {
    "_": r"\_",
    "%": r"\%",
    "&": r"\&",
    "#": r"\#",
    "$": r"\$",
    "{": r"\{",
    "}": r"\}",
    "\\": r"\textbackslash{}",
}


def plain(value: str) -> str:
    """Escape a name for use inside a macro argument."""
    return "".join(ESCAPES.get(character, character) for character in value)


def text(value: str) -> str:
    """A name in math mode: one letter is a symbol, a word is upright text."""
    if len(value) == 1:
        return value

    return rf"\text{{{plain(value)}}}"


def symbol(name: str) -> str:
    """A relation type on its own, without arguments."""
    return SYMBOL.get(name) or rf"\operatorname{{{plain(name)}}}"


def leaf(entity: Entity) -> str:
    name = entity.name or "?"

    if entity.type == Type.number:
        return name

    return SYMBOL.get(name) or text(name)


def head_name(entity: Entity | None) -> str:
    """The named entity at the bottom of the relation type chain."""
    while entity is not None and entity.type == Type.relationship:
        with get_session() as session:
            entity = session.get(Entity, entity.relation_type_id)

    if entity is None:
        return "?"

    return entity.name or "?"


def to_latex(entity: Entity, depth: int | None = None) -> str:
    """A statement as math-mode LaTeX. `depth` truncates, like `toStr`."""
    if entity.type != Type.relationship:
        return leaf(entity)

    with get_session() as session:
        relation_type = session.get(Entity, entity.relation_type_id)

    name = head_name(relation_type)

    if depth == 0:
        return symbol(name)

    arguments = [
        to_latex(argument, None if depth is None else depth - 1)
        for argument in entity.edges()
    ]

    form = FORM.get(name)

    return form(*arguments) if form is not None else call(symbol(name), *arguments)
