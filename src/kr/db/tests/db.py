from sqlmodel import Session, SQLModel, create_engine

import kr.db.tests.schema

DATABASE_URL = f"sqlite:///./test.sqlite"
engine = create_engine(DATABASE_URL, echo=False)


def create_db() -> None:
    SQLModel.metadata.create_all(engine)


def get_tests_session() -> Session:
    return Session(engine)


create_db()
