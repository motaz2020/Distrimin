"""Qdrant visibility filtering and chunking evidence with an in-memory client."""

from __future__ import annotations

import uuid

import pytest
from qdrant_client import QdrantClient

from app.auth.dependencies import Principal
from app.auth.enums import RoleName
from app.rag.chunking import chunk_document, chunk_text
from app.rag.documents import Document, DocumentCategory, DocumentVisibility
from app.rag.embeddings import EmbeddingProvider
from app.rag.vector_store import QdrantVectorStore


class HashingEmbeddings:
    """Deterministic local embeddings; no model download in unit tests."""

    dimension = 16

    def _vector(self, text: str) -> list[float]:
        vector = [0.0] * self.dimension
        for token in text.lower().replace(":", " ").split():
            vector[sum(ord(char) for char in token) % self.dimension] += 1.0
        norm = sum(value * value for value in vector) ** 0.5
        return [value / norm for value in vector] if norm else vector

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    def embed_query(self, query: str) -> list[float]:
        return self._vector(query)


@pytest.fixture
def embeddings() -> EmbeddingProvider:
    return HashingEmbeddings()


def _principal(
    role: RoleName,
    retailer_id: uuid.UUID | None = None,
    assigned: set[uuid.UUID] | None = None,
) -> Principal:
    return Principal(
        user_id=uuid.uuid4(),
        email=f"{role.value}@test.local",
        role=role,
        retailer_id=retailer_id,
        assigned_retailer_ids=frozenset(assigned or set()),
    )


def test_chunking_keeps_overlap_and_handles_arabic() -> None:
    text = " ".join(f"الجملة رقم {index}." for index in range(60))
    chunks = chunk_text(text, chunk_size=80, overlap=20)
    assert len(chunks) > 1
    assert all(len(chunk) <= 80 for chunk in chunks)
    assert chunks[0][-20:] in chunks[1]


@pytest.mark.asyncio
async def test_qdrant_filters_documents_by_visibility_and_retailer(
    embeddings: EmbeddingProvider,
) -> None:
    client = QdrantClient(":memory:")
    store = QdrantVectorStore(client, "test_knowledge", embeddings)
    retailer_a = uuid.uuid4()
    retailer_b = uuid.uuid4()
    documents = [
        Document(
            id="public-doc",
            title="Public returns",
            text="publicreturns alpha beta",
            category=DocumentCategory.POLICY,
            visibility=DocumentVisibility.PUBLIC,
        ),
        Document(
            id="internal-doc",
            title="Internal matrix",
            text="internalescalation gamma delta",
            visibility=DocumentVisibility.INTERNAL,
        ),
        Document(
            id="retailer-a-doc",
            title="Retailer A terms",
            text="retailera epsilon zeta",
            visibility=DocumentVisibility.RETAILER,
            retailer_id=retailer_a,
        ),
        Document(
            id="retailer-b-doc",
            title="Retailer B terms",
            text="retailerbeta eta theta",
            visibility=DocumentVisibility.RETAILER,
            retailer_id=retailer_b,
        ),
    ]
    chunks = [
        chunk
        for document in documents
        for chunk in chunk_document(document, chunk_size=900, overlap=0)
    ]
    assert await store.upsert_chunks(chunks) == 4

    retailer_results = await store.search(
        "retailera epsilon", _principal(RoleName.RETAILER, retailer_a), top_k=10
    )
    retailer_ids = {chunk.document_id for chunk in retailer_results}
    assert "retailer-a-doc" in retailer_ids
    assert "retailer-b-doc" not in retailer_ids
    assert "internal-doc" not in retailer_ids
    assert "public-doc" in retailer_ids

    manager_results = await store.search(
        "internalescalation", _principal(RoleName.MANAGER), top_k=10
    )
    manager_ids = {chunk.document_id for chunk in manager_results}
    assert "internal-doc" in manager_ids
    assert "retailer-a-doc" not in manager_ids
    assert "retailer-b-doc" not in manager_ids

    rep_results = await store.search(
        "retailerbeta eta", _principal(RoleName.SALES_REP, assigned={retailer_b}), top_k=10
    )
    assert "retailer-b-doc" in {chunk.document_id for chunk in rep_results}

    category_results = await store.search(
        "publicreturns",
        _principal(RoleName.RETAILER, retailer_a),
        top_k=10,
        category=DocumentCategory.POLICY,
    )
    assert {chunk.document_id for chunk in category_results} == {"public-doc"}
