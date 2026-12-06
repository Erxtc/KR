from __future__ import annotations

from typing import Literal

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
)

from kr.main import create_entity, f


def create_user() -> dict[Literal["private_key", "public_key"], str]:
    private_key = Ed25519PrivateKey.generate()

    private_bytes = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()

    public_bytes = (
        private_key.public_key()
        .public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        .decode()
    )

    user = create_entity(str(public_bytes))
    aa = f(create_entity("is_user"), [user])

    return {"private_key": private_bytes, "public_key": public_bytes}


# Only accept schema from select users


# So for a prediction market, all the valid ones are all the ones sent by a signed user
# A user can also load a dataset from another user


# UI class

# Optimizer from graph to SQL tables & JSON


# They can have more trust in
# Private Encryption key that user can sign and encrypt
