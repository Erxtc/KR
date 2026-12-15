from pathlib import Path

from sqlmodel import Session, SQLModel, create_engine

from kr.db import schema
from kr.env import env

# src/kr/db/db.py -> project root is three levels up.
ROOT = Path(__file__).resolve().parents[3]
DATABASE_URL = f"sqlite:///{ROOT / env.db_name}.sqlite"
# DATABASE_URL = f"postgresql://postgres:{env.db_password}@{env.db_url}/{env.db_name}"

engine = create_engine(DATABASE_URL, echo=False)


def create_db() -> None:
    SQLModel.metadata.create_all(engine)


def get_session() -> Session:
    return Session(engine)
