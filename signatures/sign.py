from __future__ import annotations

import base64
import hashlib
from typing import Any

import rfc8785
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from kr.db.db import get_session
from kr.db.schema import Entity
from kr.main import create_entity, f, get_entity


def hash_entity(entity: Entity) -> str:
    data: dict[str, Any] = entity.model_dump(
        mode="json",
        exclude={"id"},
        exclude_none=True,
    )

    return hashlib.sha256(data=b"KR:entity:v1\x00" + rfc8785.dumps(data)).hexdigest()


signed_message_class = None
property_public_key = None
property_signature = None


def init_sign():
    class_ = get_entity("class")
    signed_message_class = f(class_, [create_entity("signed_message")])
    property = get_entity("property")
    property_public_key = f(property, [create_entity("public_key")])
    property_signature = f(property, [create_entity("signature")])

    has_property = get_entity("has_property")
    f(has_property, [signed_message_class, property_public_key])
    f(has_property, [signed_message_class, property_signature])


def sign(
    entity: Entity,
    private_key: Ed25519PrivateKey,
) -> Entity:
    if not signed_message_class or not property_public_key or not property_signature:
        raise Exception("Call init_sign() first")

    hashes = hash_entity(entity)

    payload = b"KR:bundle:v1\x00" + rfc8785.dumps(hashes)

    public_key = create_entity(
        base64.b64encode(
            private_key.public_key().public_bytes(
                encoding=serialization.Encoding.Raw,
                format=serialization.PublicFormat.Raw,
            )
        ).decode()
    )

    signature = base64.b64encode(private_key.sign(payload)).decode()
    payload = b"KR:bundle:v1\x00" + rfc8785.dumps(hashes)

    public_key = base64.b64encode(
        private_key.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
    ).decode()

    with get_session() as session:
        entity.public_key = public_key
        entity.signature = signature

        session.add(entity)

    return entity
