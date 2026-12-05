"""Celery application configured entirely from environment-driven settings."""

from __future__ import annotations

from celery import Celery

from app.core.config import get_settings

settings = get_settings()

celery_app = Celery(
    "distribmin",
    broker=settings.redis_url,
    backend=settings.redis_url,
    include=["app.workers.tasks"],
)
celery_app.conf.update(
    task_always_eager=settings.celery_task_always_eager,
    task_eager_propagates=True,
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    result_expires=86_400,
    task_default_retry_delay=5,
    task_max_retries=3,
)
celery_app.conf.task_routes = {
    "app.workers.tasks.run_execution": {"queue": "orchestration"},
    "app.workers.tasks.resume_execution": {"queue": "orchestration"},
    "app.workers.tasks.ingest_knowledge_base": {"queue": "ingestion"},
    "app.workers.tasks.generate_synthetic_data": {"queue": "maintenance"},
}
celery_app.conf.beat_schedule = {
    "failed-execution-sweep": {
        "task": "app.workers.tasks.sweep_stale_executions",
        "schedule": 300.0,
        "options": {"queue": "maintenance"},
    }
}
celery_app.set_current()
