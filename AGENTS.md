# AGENTS.md

This file provides guidance for AI coding agents (Codex, Copilot, Cursor, Zed, OpenCode).

## Project Overview

**job_agent** - FastAPI application generated with [Full-Stack AI Agent Template](https://github.com/vstorm-co/full-stack-ai-agent-template).

**Stack:** FastAPI + Pydantic v2, PostgreSQL
, JWT + API Key auth, Redis
, langgraph (openai), Next.js 15 (i18n)

## Commands

```bash
# Run server
cd backend && uv run uvicorn app.main:app --reload

# Tests & lint
pytest
ruff check . --fix && ruff format .

# Migrations
uv run alembic upgrade head
uv run alembic revision --autogenerate -m "Description"
```

## Project Structure

```
backend/app/
├── api/routes/v1/    # Endpoints
├── services/         # Business logic
├── repositories/     # Data access
├── schemas/          # Pydantic models
├── db/models/        # DB models
├── agents/           # AI agents
└── commands/         # CLI commands
```

## Key Conventions

- `db.flush()` in repositories, not `commit()`
- Services raise `NotFoundError`, `AlreadyExistsError`
- Separate `Create`, `Update`, `Response` schemas
- Commands auto-discovered from `app/commands/`

## Evaluation-driven iteration records

- After every evaluation, experiment, or evaluation-driven optimization, update the applicable records without waiting for a separate request: the private canonical data at `backend/evals/private/iteration_log/records.json`, relevant anonymized Markdown under `backend/evals/docs/`, the local Excel view, and the user's linked Feishu evaluation workbook.
- Follow `backend/evals/docs/README.md`: preserve earlier runs and failed results; link Case, Run, Issue, Change, Prompt and Version IDs; distinguish observed evidence, confirmed causes and hypotheses, as well as code changes, offline checks, real-model tests and regression results.
- Do not invent missing scores, timings or historical configuration. Keep personal data, full prompts and outputs, credentials and ground truth out of public documentation and external model requests. Respect explicit restrictions on model calls and business-data changes.
- The JSON and private evidence are the source of truth; synchronize the Excel and Feishu views from those records, check for existing user edits before writing, and verify the result. If a connector, permission or synchronization is unavailable, complete the local records and report precisely what could not be synchronized; do not claim automatic synchronization occurred.

## More Info

- `docs/architecture.md` - Architecture details
- `docs/adding_features.md` - How to add features
- `docs/testing.md` - Testing guide
- `docs/patterns.md` - Code patterns
