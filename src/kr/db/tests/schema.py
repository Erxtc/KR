from sqlmodel import Field, SQLModel


class Test(SQLModel, table=True):
    function: str = Field(primary_key=True, index=True)
    input: str = Field(index=True)
    output: str = Field(index=True)
