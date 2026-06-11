# Interview Prep Kit — use.ai AI Engineer (Junior-to-Mid)

**Date:** Review the night before. Skim questions → read your answers aloud → sleep.

---

## The Interview

| Segment | Who | Duration | Focus |
|---|---|---|---|
| Technical deep-dive | Matthew (Head of Backend, ~30 yrs exp) | ~30 min | Architecture decisions, AI/LLM reasoning, backend design |
| Culture + role fit | Managing Director | ~15 min | Motivation, product alignment, working style |

**Format:** Conversational — no whiteboard, no live coding. Matthew will probe *why* you made decisions, not just *what* you built.

---

## Company: use.ai

Self-funded (~350 employees), legal-tech/consumer SaaS. Ships use.ai as its core platform plus: **paynext**, **zendocs**, **clarity check**, **myiq**, **vegas bonanza**, **hint**. Founded 2018.

**Engineering org:** 57 engineers, 70% developers. Tight, delivery-focused. No sprawling process — opinions backed by shipped code matter here.

**AI Squad:** 8 backend engineers + some fullstacks, led by Matthew. They're integrating all major AI models across products via the use.ai platform. This is heavy LLM integration work — not ML research.

---

## Your Story in One Paragraph

> I designed and built the full AI integration layer for a legal document automation platform — everything from document ingestion (multimodal: PDFs direct to Claude's vision API, DOCX converted to HTML in-memory via mammoth.js), through a two-phase decision pipeline (instruction phase grounded in the uploaded document, suggestion phase for inference fallback), to structured output validation (JSON prefill + AJV schema enforcement + per-type widget validation). I built the observability stack from scratch: session logs, per-batch prompt/response/token logs, per-widget decision logs. I also wrote a test harness that runs the LLM against real documents and measures consistency across multiple runs. Separately I benchmarked OpenAI vs Vertex AI on output quality, latency, and cost per call. I came in understanding the *patterns* before I knew the tool names — the two-phase pipeline is agentic routing, the batch context-priming is prompt chaining, the AJV validation is what Instructor solves. I'm now mapping my implementation experience to the ecosystem.

Deliver this in 60–90 seconds when asked "tell me about yourself" or "walk me through your AI work."

---

## Key Themes Matthew Will Probe

### 1. Reliability under LLM non-determinism
You built multi-layer fallback: JSON parse → XML fallback → schema validation → type-specific rules → option enforcement. Know why each layer exists.

### 2. Observability as a first-class concern
You logged every prompt, every response, every token count, every wall-clock time. This is what a senior engineer looks for — not "it works" but "I can see that it works."

### 3. Cost and latency awareness
You made explicit choices: batch size 5 (not 1, not 50), parallel within batch, in-memory DOCX conversion (no temp files), JSON prefill (fewer correction tokens). Be ready to quantify the trade-offs.

### 4. Legal-domain sensitivity
You built provenance tagging into your data model — every widget answer knows whether it came from the document (instruction phase) or from inference (suggestion phase). This is exactly the kind of thing a legal-tech team cares about.

### 5. "Built it from scratch before I knew the tool" framing
This is a **strength**. You understand why LangChain or LlamaIndex exist because you needed what they do before you found them. Frame it exactly this way.

---

## Known Question (HR-flagged)

> **"When would you use RAG compared to fine-tuning?"**

Full answer in `questions/technical_ai_llm.md` (first question) and `code_examples/rag_vs_finetuning_explainer.md`.

---

## Kit Structure

```
README.md                        ← this file
questions/
  behavioral.md                  ← STAR-format answers from your actual projects
  technical_backend.md           ← Node.js, PostgreSQL, system design, APIs
  technical_ai_llm.md            ← LLM/AI questions — the core of the interview
  role_and_culture.md            ← fit questions + questions YOU should ask
code_examples/
  rag_vs_finetuning_explainer.md ← decision framework for the flagged question
  json_structured_output.ts      ← JSON prefill + AJV validation pattern
  two_phase_ai_pipeline.ts       ← instruction/suggestion phase pattern
  batch_processing_llm.ts        ← chunked parallel processing pattern
  llm_observability_logging.ts   ← logging/token tracking pattern
```

---

## Night-Before Checklist

- [ ] Read `technical_ai_llm.md` fully — this is 70% of your prep
- [ ] Read `rag_vs_finetuning_explainer.md` and say the answer aloud twice
- [ ] Skim `behavioral.md` — pick 3 answers to rehearse
- [ ] Read `role_and_culture.md` — pick 2 questions for Matthew, 2 for the MD
- [ ] Review code files to re-anchor your vocabulary on what you built
- [ ] Sleep

---

## Overclaim Watchlist

Areas where you must be careful not to claim production experience you don't have:

| Topic | What to say |
|---|---|
| LangChain / LlamaIndex | "I've studied how they work and mapped my patterns to them, but I haven't used them in production" |
| Vector databases (Pinecone, Weaviate, pgvector) | "I understand the architecture — embeddings, ANN search, metadata filtering — and I'm actively working with pgvector" |
| RAG pipelines | "I built the functional equivalent for my legal-doc system — chunk, embed, retrieve, generate — but using Claude's context window + document upload rather than a separate vector store" |
| Fine-tuning | "I haven't fine-tuned a model, but I have a clear mental model of when it's appropriate vs RAG vs prompt engineering" |

Being clear about this builds trust with Matthew. He has 30 years of experience — he will catch overclaiming instantly.
