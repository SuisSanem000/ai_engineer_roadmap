# RAG vs. Fine-Tuning — Decision Framework

## The Core Distinction

**RAG changes what the model knows at inference time.**
**Fine-tuning changes how the model behaves permanently.**

They are not competing techniques for the same problem. They solve different problems, and often the best production system uses both.

---

## Mental Model

Think of a smart analyst employee:

- **Base model** = their education, general knowledge, reasoning ability
- **Fine-tuning** = specialized training (law school, medical residency) — changes how they think
- **RAG** = giving them a briefing packet before each meeting — doesn't change who they are, but tells them what they need to know right now

You wouldn't fire a lawyer and hire a new one every time a new contract comes in. You hand them the contract. That's RAG.

You would send a general-purpose analyst to law school if your business requires legal reasoning every day, for years. That's fine-tuning.

---

## When to Use RAG

### Canonical scenarios:
- **Document Q&A:** User uploads a contract, asks "what's the termination clause?" — the answer is in the document, not baked into any model.
- **Dynamic knowledge:** Legal precedents, regulatory updates, internal knowledge bases — content changes faster than you can retrain.
- **User-specific content:** Each user's documents, emails, notes are unique. You cannot and should not train a model per user.
- **Citation and provenance requirements:** Legal and compliance contexts often require you to show *where* an answer came from. RAG gives you the source chunk.

### RAG pipeline:
```
Document → chunk → embed → store in vector DB
                                    ↓
Query → embed → retrieve top-K chunks → inject into prompt → generate answer
```

### RAG quality levers:
| Lever | Effect |
|---|---|
| Chunk size | Smaller = more precise retrieval, less context per chunk |
| Chunk overlap | Prevents cutting off relevant context at boundaries |
| Embedding model | Better embeddings = better retrieval relevance |
| Top-K | More chunks = more context, more noise, higher cost |
| Reranking | Second-pass relevance filter after initial retrieval |
| Chunking strategy | By sentence vs. by section vs. by semantic similarity |

### Failure modes:
- **Bad retrieval:** Garbage in, garbage out. The model can't answer well from irrelevant chunks.
- **Context stuffing:** Too many chunks dilutes signal and wastes context window.
- **Chunking at the wrong boundary:** Splitting a clause across two chunks loses meaning.

---

## When to Use Fine-Tuning

### Canonical scenarios:
- **Consistent output format:** The model keeps returning natural language when you need a strict JSON schema, and prompt engineering alone won't fix it.
- **Domain-specific reasoning style:** A legal reasoning model that needs to always follow "identify clause → identify condition → identify exception → apply to facts" — a reasoning pattern, not just knowledge.
- **Brand voice at scale:** A customer service model that must always respond in a specific tone, no matter how the user writes.
- **Specialized vocabulary:** Medical, legal, scientific domains with terminology the base model handles inconsistently.

### Fine-tuning cost model:
- **Training cost:** One-time compute cost, but substantial for large models. GPT-4 fine-tuning is measured in hundreds to thousands of dollars depending on dataset size.
- **Inference cost:** Fine-tuned models often cost more per call than base models.
- **Iteration cost:** Changing the behavior requires retraining. Unlike prompt changes, you can't ship a fix in minutes.
- **Evaluation cost:** You must measure whether the new behavior is actually better across a held-out dataset.

### Failure modes:
- **Catastrophic forgetting:** Over-training on a narrow dataset degrades performance on general tasks.
- **Dataset quality dependency:** Fine-tuning amplifies both good and bad patterns in your training data.
- **Overfitting:** Model learns the training examples, not the underlying pattern.

---

## The Combined Approach (Advanced)

For production legal-tech systems, the best architecture is often:

```
Fine-tuned model (legal reasoning patterns)
        +
RAG (inject the specific document being worked on)
```

Fine-tuning shapes *how* the model reasons. RAG provides *what* it reasons about.

Example: fine-tune on legal reasoning patterns (clause analysis, exception identification), then at inference time RAG-inject the specific contract being reviewed.

---

## What I Built (TreeScribe Context)

My TreeScribe pipeline is a RAG-adjacent pattern:

- No separate vector store — legal documents are small enough to inject the full document into context (Claude's 200K context window helps here)
- The "retrieval" step is the document upload itself — the user provides the source, I inject it
- Two-phase tagging maps directly to the RAG vs. inference distinction:
  - Instruction phase = answer grounded in the injected document (RAG-equivalent)
  - Suggestion phase = answer from model knowledge only (base model)

If the documents were larger (entire case files, multi-contract archives), I would chunk and embed them. The pattern would be identical; I'd add a vector store between upload and prompt construction.

---

## Interview-Ready One-Paragraph Answer

> "RAG and fine-tuning solve different problems. RAG addresses the knowledge problem — you inject what the model needs to know at inference time, which is essential when knowledge is dynamic, user-specific, or requires provenance. Fine-tuning addresses the behavior problem — you adjust the model's weights to make a reasoning style or output format the default, which prompt engineering alone can't reliably enforce. For legal-tech, RAG is almost always the right starting point because every document is unique and clients need to know where answers came from. Fine-tuning becomes relevant if the model's reasoning patterns themselves need to change — for example, if you need it to consistently follow a clause-analysis framework. In my TreeScribe system I implemented the RAG principle directly: the source document is injected as context, and every widget answer is tagged by whether it came from the document or from inference. I didn't need a separate vector store because documents fit in Claude's context window, but the pattern is identical."
