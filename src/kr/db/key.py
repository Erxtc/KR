from __future__ import annotations

import hashlib
from collections.abc import Iterable
from uuid import UUID


def _uuid(value: UUID | str) -> UUID:
    return value if isinstance(value, UUID) else UUID(str(value))


def statement_key(
    relation_type_id: UUID | str, argument_ids: Iterable[UUID | str]
) -> str:
    ids = sorted(str(_uuid(argument)) for argument in argument_ids)
    canonical = f"{_uuid(relation_type_id)}:{','.join(ids)}"
    return hashlib.sha256(canonical.encode()).hexdigest()
