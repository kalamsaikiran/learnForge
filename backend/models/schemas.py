from pydantic import BaseModel
from typing import Optional, List, Any


class SummarizeFullRequest(BaseModel):
    document_id: Optional[int] = None
    session_id: Optional[str] = None
    length: Optional[str] = "medium"


class SummarizeTopicRequest(BaseModel):
    document_id: Optional[int] = None
    session_id: Optional[str] = None
    topic: str
    length: Optional[str] = "medium"


class SummarizePageRequest(BaseModel):
    document_id: int
    page_number: int


class SummarizeChunkRequest(BaseModel):
    document_id: int
    chunk_index: Optional[int] = None


class QuestionRequest(BaseModel):
    document_id: Optional[int] = None
    session_id: Optional[str] = None
    question_type: Optional[str] = "mcq"
    num_questions: Optional[int] = 10
    topic: Optional[str] = None
    difficulty: Optional[str] = "mixed"


class FlashcardRequest(BaseModel):
    document_id: Optional[int] = None
    session_id: Optional[str] = None
    num_cards: Optional[int] = 20
    topic: Optional[str] = None


class MindmapRequest(BaseModel):
    document_id: Optional[int] = None
    session_id: Optional[str] = None


class ConceptLinkRequest(BaseModel):
    document_ids: Optional[List[int]] = None
    session_id: Optional[str] = None
    threshold: Optional[float] = 0.65


class VideoRequest(BaseModel):
    url: str
    session_id: Optional[str] = None
