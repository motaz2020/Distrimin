"""Prometheus instruments for background work, agents and dependencies."""

from __future__ import annotations

from prometheus_client import Counter, Gauge, Histogram

TASKS_STARTED = Counter(
    "distribmin_celery_tasks_started_total",
    "Celery tasks started",
    ["task"],
)
TASKS_SUCCEEDED = Counter(
    "distribmin_celery_tasks_succeeded_total",
    "Celery tasks completed successfully",
    ["task"],
)
TASKS_FAILED = Counter(
    "distribmin_celery_tasks_failed_total",
    "Celery tasks that raised",
    ["task"],
)
TASK_DURATION = Histogram(
    "distribmin_celery_task_duration_seconds",
    "Celery task duration",
    ["task"],
    buckets=(0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300),
)
AGENT_DURATION = Histogram(
    "distribmin_agent_execution_duration_seconds",
    "Agent execution duration",
    ["agent"],
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30),
)
AGENT_FAILURES = Counter(
    "distribmin_agent_failures_total",
    "Agent execution failures",
    ["agent"],
)
LLM_CALLS = Counter("distribmin_llm_calls_total", "LLM invocations", ["provider"])
LLM_FAILURES = Counter("distribmin_llm_failures_total", "LLM invocation failures", ["provider"])
LLM_DURATION = Histogram(
    "distribmin_llm_duration_seconds",
    "LLM invocation duration",
    ["provider"],
    buckets=(0.1, 0.5, 1, 2.5, 5, 10, 30, 60),
)
DB_HEALTH = Gauge("distribmin_database_healthy", "Database connectivity (1=healthy)")
REDIS_HEALTH = Gauge("distribmin_redis_healthy", "Redis connectivity (1=healthy)")
