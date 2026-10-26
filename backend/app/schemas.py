from pydantic import BaseModel


class JobCreated(BaseModel):
    id: str
    status: str
    processor_mode: str


class JobOut(BaseModel):
    id: str
    status: str
    original_filename: str
    processor_mode: str
    error: str | None = None
    original_url: str | None = None
    result_url: str | None = None
    created_at: str | None = None
