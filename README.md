# DistriMin — Multi-Agent Retail & Distribution Platform

DistriMin is a modular-monolith FastAPI application with five specialized agents, a
LangGraph orchestrator with human-in-the-loop approvals, PostgreSQL persistence,
Qdrant retrieval, Redis/Celery background work, and two frontends (Streamlit and
Next.js) that share the same API contracts.

> The system is intentionally credential-driven. External providers (LLM, Langfuse,
> optional Slack/email) are **not** faked: configure real keys in `.env` to enable
> them. Without keys, deterministic agents and local infrastructure still work.

## 1. Quick start (Docker Compose)

```bash
cp .env.example .env
# Edit .env: set a real JWT secret; add LLM/Langfuse credentials when needed.
docker compose up --build
```

Services:

| URL | Service |
| --- | --- |
| http://localhost:8000/docs | FastAPI OpenAPI / Swagger |
| http://localhost:8000/api/v1/health/ready | Readiness (PostgreSQL + Redis) |
| http://localhost:8501 | Streamlit manager console |
| http://localhost:3000 | Next.js web console |
| http://localhost:6333 | Qdrant dashboard |
| http://localhost:9090 | Prometheus |
| http://localhost:3001 | Grafana (`admin` / `admin` by default) |

Optional knowledge-base seeding (downloads the multilingual embedding model on
first run):

```bash
docker compose --profile seed run --rm seed-kb
```

Stop and remove volumes:

```bash
docker compose down -v
```

## 2. Demo accounts

`docker compose up` runs Alembic migrations and seeds deterministic demo data via
`python -m scripts.seed_database --mode demo`.

| Role | Email | Password |
| --- | --- | --- |
| Manager | `manager@distrimin.local` | `DemoManager!2024` |
| Sales representative | `salesrep01@distrimin.local` | `DemoRep!2024` |
| Retailer | `retailer01@distrimin.local` | `DemoRetailer!2024` |

These credentials are development-only. Override them with `DEMO_MANAGER_PASSWORD`,
`DEMO_REP_PASSWORD`, and `DEMO_RETAILER_PASSWORD`. The seed command refuses to run
when `ENVIRONMENT=production`.

## 3. Configuration

All configuration comes from environment variables; see `.env.example` for the
complete list. Important groups:

- **Database/checkpointing:** `DATABASE_URL`, `CHECKPOINT_DATABASE_URL`
- **Security:** `JWT_SECRET_KEY` (must be changed in production), token lifetimes
- **Redis/Celery:** `REDIS_URL`, `CELERY_TASK_ALWAYS_EAGER`
- **LLM:** `LLM_PROVIDER` (`groq`, `openai`, `ollama`, `vllm`), `LLM_MODEL`, API keys,
  timeout/retries, and explicit capability overrides
- **RAG:** `QDRANT_URL`, `QDRANT_COLLECTION`, `EMBEDDING_MODEL`, chunking/top-k
- **Observability:** `LANGFUSE_ENABLED` + keys, `OTEL_ENABLED`, `PROMETHEUS_ENABLED`
- **Frontends:** `STREAMLIT_API_BASE_URL`, `NEXT_PUBLIC_API_BASE_URL`

The embedding model is independent from the LLM. The configured
`intfloat/multilingual-e5-small` name is transparently mapped to FastEmbed's
supported `intfloat/multilingual-e5-large` with a logged warning.

## 4. Architecture at a glance

- `backend/app/api` — versioned FastAPI routers and consistent response envelopes
- `backend/app/auth`, `app/users` — JWT + rotated refresh tokens, RBAC, invitations
- `backend/app/business` — normalized commercial data and scoped repository/service
- `backend/app/agents` — Retailer (RAG+scoped SQL) plus four deterministic agents
- `backend/app/orchestration` — LangGraph state machine, interrupt-based approvals,
  exactly-once execution of approved business changes
- `backend/app/approvals`, `app/chat` — execution audit, SSE event stream, approval APIs
- `backend/app/workers` — Celery tasks, dispatch abstraction, stale-execution sweep
- `backend/app/observability` — Langfuse, OpenTelemetry, Prometheus instrumentation
- `frontend/streamlit_app`, `frontend/next_app` — thin clients; no business logic

Detailed design notes live in `docs/architecture/` and `docs/database/`.

## 5. API contract

Every success response is:

```json
{ "data": ..., "meta": { "request_id": "...", "timestamp": "..." } }
```

Every error response is:

```json
{ "error": { "code": "...", "message": "...", "details": null, "request_id": "..." } }
```

See `docs/api.md` for endpoint groups and `http://localhost:8000/docs` for the
authoritative generated schema.

## 6. Running tests locally

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
python -m compileall -q app scripts tests ../frontend
python -m pytest tests -q
```

Frontend unit tests:

```bash
cd frontend/next_app
npm install
npm test
npm run build
```

Live vendor LLM inference and Langfuse Cloud delivery require real credentials and
are deliberately not mocked in the default test suite. Agent orchestration is
verified with injected providers; live infrastructure checks (PostgreSQL
checkpoints, Redis/Celery, Qdrant retrieval, Streamlit health) were performed
separately against real services.

## 7. Approval persistence

Approvals are rows in PostgreSQL. The LangGraph checkpoint thread is
`conversation:<conversation_id>`, so an interrupted workflow resumes from the
persisted checkpoint after an API or worker restart. `ApprovalRequest.executed_at`
guarantees exactly-once application of an approved action; rejection never mutates
business data.

## 8. Production notes

- Replace all development secrets and demo passwords.
- Set `ENVIRONMENT=production` to enable strict settings validation.
- Provide real `GROQ_API_KEY`/`OPENAI_API_KEY` (or Ollama/vLLM URL) and Langfuse keys.
- Back up PostgreSQL; it holds business data, audit history, and LangGraph checkpoints.
- Do not expose Prometheus/Grafana or Qdrant publicly without authentication.
