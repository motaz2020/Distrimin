"""Ingest the curated knowledge base into Qdrant.

Usage (from backend/, with Qdrant running):
    python -m scripts.seed_knowledge_base --recreate
    python -m scripts.seed_knowledge_base --documents-dir ./knowledge
"""

from __future__ import annotations

import argparse
import asyncio

from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, get_logger
from app.rag.chunking import chunk_document
from app.rag.documents import (
    Document,
    DocumentCategory,
    DocumentVisibility,
    load_documents,
)
from app.rag.dependencies import get_embedding_provider
from app.rag.vector_store import QdrantVectorStore, build_qdrant_client

logger = get_logger(__name__)

CURATED_DOCUMENTS: tuple[Document, ...] = (
    Document(
        id="returns-policy",
        title="Returns and credit policy",
        category=DocumentCategory.POLICY,
        visibility=DocumentVisibility.PUBLIC,
        text=(
            "Retailers may request a return authorization within 14 days of delivery. "
            "Products must be unopened and in resalable condition. Approved returns are "
            "credited to the retailer account within 7 business days. "
            "سياسة الإرجاع: يمكن للبائع طلب إذن إرجاع خلال 14 يوما من التسليم، "
            "ويجب أن تكون المنتجات غير مفتوحة وبحالة قابلة لإعادة البيع."
        ),
        source="curated://policies/returns",
    ),
    Document(
        id="ordering-guide",
        title="Ordering and delivery guide",
        category=DocumentCategory.ORDERING,
        visibility=DocumentVisibility.PUBLIC,
        text=(
            "Standard orders are confirmed within one business day and delivered within "
            "three to five business days depending on the assigned route. Expedited orders "
            "must be placed before 14:00 local time. Order status changes are visible in "
            "the retailer portal."
        ),
        source="curated://guides/ordering",
    ),
    Document(
        id="product-catalog-overview",
        title="Product catalog overview",
        category=DocumentCategory.PRODUCT,
        visibility=DocumentVisibility.PUBLIC,
        text=(
            "The catalog is grouped into eight categories and includes stable SKUs, unit "
            "prices and product descriptions. Use the product lookup tool for current "
            "prices and availability instead of relying on this overview."
        ),
        source="curated://catalog/overview",
    ),
    Document(
        id="internal-support-escalation",
        title="Internal support escalation matrix",
        category=DocumentCategory.OTHER,
        visibility=DocumentVisibility.INTERNAL,
        text=(
            "Manager and sales representative accounts may access internal support "
            "escalation guidance. Retailer accounts never receive internal documents."
        ),
        source="curated://internal/support",
    ),
    Document(
        id="arabic-retailer-faq",
        title="الأسئلة الشائعة للبائعين",
        category=DocumentCategory.FAQ,
        visibility=DocumentVisibility.PUBLIC,
        text=(
            "كيف أتحقق من حالة طلبي؟ يمكنك الاستعلام عن حالة الطلب من خلال سجل الطلبات في بوابة البائعين. "
            "مدة التسليم المعتادة من ثلاثة إلى خمسة أيام عمل. "
            "للاستفسارات الخاصة بمنتج معين، استخدم اسم المنتج أو رمز SKU."
        ),
        source="curated://faq/arabic",
    ),
)


async def ingest(
    settings: Settings,
    documents: list[Document],
    *,
    recreate: bool = False,
) -> int:
    embeddings = get_embedding_provider(settings)
    client = build_qdrant_client(settings.qdrant_url, settings.qdrant_api_key)
    store = QdrantVectorStore(client, settings.qdrant_collection, embeddings)
    chunks = [
        chunk
        for document in documents
        for chunk in chunk_document(
            document,
            chunk_size=settings.rag_chunk_size,
            overlap=settings.rag_chunk_overlap,
        )
    ]
    if not chunks:
        raise ValueError("No chunks were produced from the supplied documents")
    vectors = embeddings.embed_documents([chunk.text for chunk in chunks])
    if recreate:
        await store.recreate_collection(len(vectors[0]))
    return await store.upsert_chunks(chunks)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Seed the Qdrant knowledge base")
    parser.add_argument("--documents-dir", help="Optional directory with JSON/TXT/MD documents")
    parser.add_argument("--recreate", action="store_true", help="Recreate the collection first")
    parser.add_argument("--collection", help="Override QDRANT_COLLECTION")
    parser.add_argument("--url", help="Override QDRANT_URL")
    return parser.parse_args()


async def main() -> None:
    args = parse_args()
    settings = get_settings()
    if args.collection:
        settings.qdrant_collection = args.collection
    if args.url:
        settings.qdrant_url = args.url
    documents = list(CURATED_DOCUMENTS)
    if args.documents_dir:
        documents.extend(load_documents(args.documents_dir))
    count = await ingest(settings, documents, recreate=args.recreate)
    logger.info("knowledge_base_seeded", extra={"documents": len(documents), "chunks": count})


if __name__ == "__main__":
    configure_logging()
    asyncio.run(main())
