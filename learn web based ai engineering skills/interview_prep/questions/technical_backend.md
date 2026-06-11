# Technical Backend Questions

Focus areas: Node.js/TypeScript architecture, PostgreSQL, REST API design, event-driven patterns, scalability, system design. Matthew has 30 years of backend experience — he'll probe the *why* behind decisions, not just the what.

---

## Architecture & System Design

### "Walk me through how you'd design a document processing pipeline at scale."

The key decomposition is ingestion vs. processing — they have different scaling characteristics. Ingestion is I/O-bound and bursty (user uploads), processing is CPU/API-bound and steady. I'd separate them with a queue.

Ingestion service: receives upload, validates file type (magic number detection, not MIME headers — browsers can lie), stores raw file to object storage (S3), publishes a job message to the queue. Returns immediately to the caller with a job ID.

Processing workers: pull from the queue, hydrate the document, run the pipeline, write results. Workers scale independently from the API tier. If processing is LLM-heavy, each worker should be lightweight — the bottleneck is API call concurrency, not CPU.

For legal documents specifically: processing must be atomic per-document with a durable audit trail. Failed jobs go to a dead-letter queue, not silently dropped.

In TreeScribe I didn't have a message queue — it was a Meteor.js monolith with synchronous processing — but I isolated ingestion (`SourceManager`) from decision-making (`AI Decision Maker`) explicitly so the seam exists when the system grows.

---

### "How would you handle idempotency in a document processing API?"

Every write operation gets a client-supplied or server-generated idempotency key. The server stores the key + result on first execution. On retry with the same key, return the cached result without re-running. Keys expire after a reasonable window (24h for most cases; longer for async jobs).

For LLM calls specifically: I wouldn't make the LLM call itself idempotent (too expensive to cache at that level) but I would make the *job* idempotent — if the job is already `completed` in the DB, return the existing result. This covers the case where the client retried because the response was lost in transit.

---

### "Explain your approach to error handling in an async pipeline."

Three categories:

1. **Transient failures** (network timeout, rate limit, 503): retry with exponential backoff + jitter. Cap retries at 3–5.
2. **Permanent failures** (malformed input, schema violation, invalid auth): fail fast, log, don't retry. Route to dead-letter.
3. **Partial failures** (5 of 10 items succeeded): complete what can be completed, record individual item failures separately from the job status. A job isn't "failed" because one item failed — it's "partially completed."

In my batch LLM processing, each chunk produces a `ChunkLog` with success/failure per item. The session-level `AiLog` only reaches `failed` if I can't recover at all — a single bad widget answer doesn't abort the whole run.

---

## Node.js & TypeScript

### "How do you prevent memory leaks in a long-running Node.js service?"

Specific patterns I watch:

- **Event listener accumulation**: always remove listeners when the emitter is no longer needed. My typed `EventTarget` wrappers enforce `addEventListener`/`removeEventListener` through the custom event map interface.
- **Unclosed streams**: always handle the `error` event on streams; unclosed streams hold file descriptors.
- **Circular references in caches**: use `WeakMap` or explicit TTL + eviction for any in-memory cache.
- **Singleton pattern misuse**: singletons that accumulate state across requests (session data, per-request objects stored on the singleton) are a common source of leaks in server contexts.

My Anthropic SDK adapter is a singleton but holds only the client instance and configuration — no per-request state.

---

### "What's your approach to TypeScript in a backend service — how strict do you go?"

`strict: true`, always. The specific flags that matter most in practice: `strictNullChecks` (eliminates an entire class of runtime errors), `noUncheckedIndexedAccess` (makes array indexing type-safe), `exactOptionalPropertyTypes` (prevents treating `undefined` and absence-of-key as equivalent).

For external data — API responses, database rows, user input — I validate at the boundary with a schema library (AJV for JSON schema, or Zod for TypeScript-first). Types inside the validated boundary can be trusted; types at the boundary cannot.

I treat `any` as a code smell. If I have to use it, I wrap it: accept `unknown`, narrow with a type guard, and let TypeScript enforce the shape from there.

---

### "Describe your approach to testing."

I distinguish four testing targets:

1. **Unit tests**: pure functions, no I/O — fast and easy. Cover business logic and transformation functions.
2. **Integration tests**: real database, real file system, no mocks for the things you're testing. I avoid mocking the database — mocks let you build a false sense of confidence if your query is subtly wrong.
3. **LLM behavior tests**: this is its own category. You can't assert exact output equality because the model is non-deterministic. Instead I test for structural validity (schema), semantic validity (does the answer type match the widget type), and consistency across N runs. I built `ToolsTest.service.ts` exactly for this — it runs the pipeline on real documents, stores results in MongoDB, and reports pass/fail across multiple runs.
4. **End-to-end**: run the full pipeline on a representative document, verify the output is complete and correctly typed.

The LLM test category is the one most teams don't have. It's also the one that catches regressions when you change a prompt.

---

## Databases

### "How do you approach indexing in PostgreSQL?"

Start by understanding query patterns — index to serve the queries you actually have, not all possible queries. My defaults:

- Foreign keys always get an index (Postgres doesn't create them automatically, unlike MySQL).
- Columns used in `WHERE` + `ORDER BY` together benefit from a composite index in that order.
- For LIKE prefix searches: a B-tree index works (`column LIKE 'prefix%'`). For full-text: `tsvector` + GIN index.
- Partial indexes for soft-deletes: `WHERE deleted_at IS NULL` — the index only covers live rows.

I use `EXPLAIN ANALYZE` before and after index changes to verify the plan changes as expected, and watch for seq scans on large tables.

---

### "When would you reach for an ORM vs. raw SQL?"

ORMs earn their keep for CRUD-heavy services where the query shapes are simple and type-safety on the result is worth the abstraction cost (Prisma is genuinely good here). Raw SQL is better when queries are complex, performance matters at the margin, or I need to use database-specific features the ORM doesn't expose (window functions, CTEs, lateral joins, advisory locks).

I don't use ORMs as a crutch to avoid learning SQL. Complex business logic expressed as a chain of ORM operations usually produces N+1 queries or over-fetching that would be a single JOIN in SQL.

---

### "How do you handle schema migrations in a team environment?"

Migration-per-change, committed to version control alongside the code that requires it. Each migration is a transaction — all or nothing. I keep migrations forward-only in production (no rollbacks after deploy); instead, rollbacks are a new forward migration if needed.

For zero-downtime migrations on live tables: add columns as nullable first, backfill in batches, then add the constraint. Dropping columns requires two deploys (remove references in code, then drop the column). Renaming is the hardest — expand-contract pattern: add new name, migrate data, update code, remove old name across three separate deploys.

---

## APIs & Integration

### "REST vs. GraphQL — when do you pick one over the other?"

REST by default: it's simpler to operate, cache (HTTP caching works naturally), and document. Every reverse proxy, CDN, and monitoring tool understands REST verbs and status codes.

GraphQL earns its complexity when: the consumer set is diverse and each consumer fetches different shapes of data (mobile vs. web vs. partner APIs), or when the frontend team is iterating quickly and you want to avoid deploying a new REST endpoint per UI change.

For an AI platform API where the server controls what data LLM outputs contain, REST is almost always the right call — the response shape isn't consumer-driven.

---

### "How would you design rate limiting for an API that proxies LLM calls?"

Two tiers:

1. **Per-user rate limiting**: token bucket or sliding window counter in Redis. Track per `(user_id, endpoint)` pair. Return `429` with a `Retry-After` header.
2. **Upstream rate limiting**: the LLM API has its own rate limits (requests per minute, tokens per minute). Buffer with a queue — don't let upstream rate limit errors surface as 500s to clients. Track token usage per window against the upstream limit and throttle internally before hitting the provider's limit.

For legal-tech specifically: you likely have different rate limit tiers per subscription plan, so the per-user limit is keyed on `(user_id, plan_tier)` not just user.

---

## Monorepo & Build Systems

### "What are the trade-offs of a PNPM monorepo vs. separate repos?"

Monorepo wins on: atomic cross-package changes (one PR updates shared library + all consumers), consistent tooling config, easier dependency deduplication. PNPM specifically is good here because it uses content-addressable storage and symlinked `node_modules` — no phantom dependencies.

It costs on: CI times grow with repo size (mitigated by caching + affected-package detection), merge conflicts on shared files (`package.json`, lockfile), and onboarding complexity.

For a team of 8 backend engineers working across multiple products in the use.ai ecosystem, a monorepo with PNPM workspaces is a reasonable choice — shared model client, shared types, shared validation schemas all benefit from atomic updates.

---

## Event-Driven Architecture

### "When do you use events vs. direct function calls?"

Events when: the emitter shouldn't know or care who responds (decoupling), multiple handlers may react to the same action, or you want to allow extension without modifying the emitter. Direct calls when: you need the result synchronously, there's a single well-defined handler, or you want TypeScript to enforce the call contract end-to-end.

I use typed custom `EventTarget` with a declared event map — the keys are event names, the values are the event payload types. TypeScript checks at compile time that you're dispatching and listening with the right types. This gives you the loose coupling of events with the type safety of direct calls.

The risk with events is making it hard to trace what runs when — keep event names specific and document the event→handler mapping.
