from __future__ import annotations

import base64
import hashlib
from typing import Any

import rfc8785
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

STATEMENT_DOMAIN = b"KR:statement:v1\x00"
BUNDLE_DOMAIN = b"KR:bundle:v1\x00"


def canonical_bytes(data: dict[str, Any]) -> bytes:
    return rfc8785.dumps(data)


def statement_hash(statement: dict[str, Any]) -> str:
    payload = STATEMENT_DOMAIN + canonical_bytes(statement)
    return hashlib.sha256(payload).hexdigest()


def create_bundle(
    statements: list[dict[str, Any]],
) -> dict[str, Any]:
    hashes = [statement_hash(s) for s in statements]

    return {
        "format": "kr.bundle.v1",
        "statement_hashes": sorted(hashes),
    }


def sign_bundle(
    bundle: dict[str, Any],
    private_key: Ed25519PrivateKey,
) -> dict[str, Any]:
    payload = BUNDLE_DOMAIN + canonical_bytes(bundle)
    signature = private_key.sign(payload)

    public_key = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )

    return {
        "format": "kr.signature.v1",
        "algorithm": "Ed25519",
        "public_key": base64.b64encode(public_key).decode("ascii"),
        "signature": base64.b64encode(signature).decode("ascii"),
        "bundle": bundle,
    }


def verify_bundle(envelope: dict[str, Any]) -> bool:
    public_key = Ed25519PublicKey.from_public_bytes(
        base64.b64decode(envelope["public_key"])
    )
    signature = base64.b64decode(envelope["signature"])

    payload = BUNDLE_DOMAIN + canonical_bytes(envelope["bundle"])

    try:
        public_key.verify(signature, payload)
        return True
    except Exception:
        return False


private_key = Ed25519PrivateKey.generate()

private_bytes = private_key.private_bytes(
    encoding=serialization.Encoding.PEM,
    format=serialization.PrivateFormat.PKCS8,
    encryption_algorithm=serialization.NoEncryption(),
)

public_bytes = private_key.public_key().public_bytes(
    encoding=serialization.Encoding.PEM,
    format=serialization.PublicFormat.SubjectPublicKeyInfo,
)


# Only accept schema from select users


# So for a prediction market, all the valid ones are all the ones sent by a signed user
# A user can also load a dataset from another user


# UI class

# Optimizer from graph to SQL tables & JSON


# They can have more trust in
# Private Encryption key that user can sign and encrypt
