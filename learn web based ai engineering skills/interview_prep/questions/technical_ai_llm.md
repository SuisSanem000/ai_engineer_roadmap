# Technical AI/LLM Questions

This is the core of your interview with Matthew. These questions probe your depth on LLM integration patterns, not ML theory. Use.ai is an integration platform — they care about reliability, cost, observability, and architectural decisions.

---

## RAG vs. Fine-Tuning (HR-FLAGGED — know this cold)

### "When would you use RAG compared to fine-tuning?"

**The short version:** RAG when the knowledge changes or is document-specific; fine-tuning when the *behavior* needs to change.

**Full answer:**

RAG (Retrieval-Augmented Generation) and fine-tuning solve different problems, and conflating them is a common mistake.

**RAG addresses the knowledge problem.** The model's weights are frozen at training time. If you need the model to answer questions about documents it's never seen — a specific contract, a recent legal ruling, a user's uploaded file — you can't bake that into weights. Instead you retrieve relevant chunks at inference time and inject them into the prompt. This is exactly what I did in TreeScribe: the uploaded source document is the retrieval result, injected as context for every widget answer. No separate vector store in my case — the document is small enough to fit in context — but the pattern is identical.

**Fine-tuning addresses the behavior problem.** If your base model produces the right information but in the wrong format, tone, or reasoning style — and prompt engineering alone isn't fixing it — fine-tuning adjusts the weights to make that behavior the default. Examples: a customer service model that needs to always respond in a specific brand voice, a code model that needs to produce a proprietary DSL, a legal model that needs to reason through clause analysis in a specific structured way.

**The decision framework:**

| Situation | Choose |
|---|---|
| Knowledge is dynamic (new documents, live data) | RAG |
| Knowledge is user-specific or document-specific | RAG |
| You need citations and provenance | RAG |
| The model produces correct content but wrong behavior | Fine-tuning |
| You need consistent formatting prompt engineering can't enforce | Fine-tuning |
| You need domain adaptation (specialized vocabulary, reasoning patterns) | Fine-tuning |
| Both knowledge and behavior need to change | RAG + fine-tuning (most sophisticated) |

**For legal-tech specifically:** RAG is almost always the right starting point. Every case, every contract, every filing is unique. Fine-tuning a model on generic legal text won't help it answer questions about *this specific contract*. You need the document in context. Fine-tuning becomes relevant if your base model is bad at legal reasoning patterns themselves — clause interpretation, exception carve-outs, condition chains — and prompt engineering isn't closing the gap.

**Practical caveats:**
- Fine-tuning is expensive to iterate (training cost + evaluation). RAG is expensive at inference (retrieval + longer prompts). At low document volume, RAG is cheaper overall.
- Fine-tuning can degrade general capability ("catastrophic forgetting") if not done carefully.
- RAG quality depends heavily on chunking strategy and retrieval relevance. Bad retrieval produces worse results than just asking the base model.

**What I built:** My TreeScribe pipeline is a RAG-adjacent pattern — no vector store because documents fit in context, but the principle is identical: inject the source document, ground answers in it, tag which answers came from the document vs. inference. The two-phase tagging (instruction = grounded, suggestion = inferred) maps directly to the RAG vs. model-knowledge distinction.

---

## Prompt Engineering

### "What prompt engineering techniques have you used in production?"

**JSON prefill:** Most reliable structured output technique I found. Seed Claude's assistant turn with `{` — the model completes a JSON object rather than narrating about what JSON it would return. More reliable than prompt-only instructions because it exploits the model's next-token prediction directly. See `code_examples/json_structured_output.ts`.

**Informing call pattern (context priming):** In the News Feed pipeline, I didn't repeat category definitions in every article prompt. Instead I sent a single context-priming prompt once per session establishing all category definitions, then individual article prompts referenced them by index. Significant token reduction vs. repeating full definitions per call. This is essentially prompt chaining / multi-turn context management.

**Phase-based prompting:** Different prompt for different tasks — instruction phase asks "what does this document say about X", suggestion phase asks "what would a reasonable default be for X". Keeping them separate prevents the model from blending grounded extraction with inference in ambiguous ways.

**System prompt vs. user turn:** System prompts establish persistent behavior and persona; user turns carry per-request context. I put the JSON schema instruction and output requirements in the system prompt, and the document context + widget-specific question in the user turn. This separation means the output format instruction applies to every call without token cost per call.

**Negative examples:** For legal-doc extraction, I found that telling the model what NOT to do (don't infer beyond what the document says, don't combine answers from multiple clauses unless explicitly asked) reduced hallucination in the instruction phase.

---

### "How do you get reliable structured output from an LLM?"

Multi-layer approach — no single technique is sufficient:

1. **Prompt instruction:** Explicitly describe the JSON schema in the prompt. Include an example in the schema comment, not just the structure.
2. **JSON prefill:** Seed the assistant turn with `{` (Anthropic) or use structured output mode (OpenAI's `response_format: { type: "json_object" }`).
3. **Parse with fallback:** Try `JSON.parse()` first. If it fails, try an XML fallback parser (models occasionally wrap responses in tags). If both fail, log the raw response and retry or surface a specific error.
4. **Schema validation:** Run the parsed object through AJV with your JSON Schema. This catches structure violations the parser won't catch.
5. **Semantic validation:** Schema-valid isn't always semantically valid. For a widget that expects one of a fixed list of choices, check that the answer is actually in the allowed options.

The key insight is that each layer catches a different failure mode. Removing any one of them leaves a gap.

⚠️ **Map to tools:** This is what Instructor (Python) and its TypeScript equivalents solve — they wrap the parse + validate cycle into a typed function call. I built this from scratch before I knew Instructor existed. If use.ai's stack uses Instructor or a similar library, I'd adopt it — it's solving the same problem with better ergonomics.

---

## Multimodal Processing

### "How did you handle multiple document formats in your pipeline?"

Three-path ingestion in `SourceManager`:

**PDFs and images:** Passed directly to Claude's multimodal API as base64-encoded binary. No intermediate conversion. The model reads the visual layout, not just extracted text — important for legal documents where formatting conveys meaning (section headers, indented clauses, tables).

**DOCX:** Converted to HTML in-memory using mammoth.js. No temp files, no disk I/O. The conversion happens in the request context, the HTML string goes directly to the LLM prompt. Why HTML not plain text? HTML preserves structure — headings, bold text, table layout — which helps the model understand document organization.

**Magic number detection:** File type determined from byte signatures, not MIME type or file extension. Browsers can misreport MIME types (and users can rename files). Reading the first 4–8 bytes of the file gives you the actual format. This prevents format-mismatch errors that would otherwise be opaque downstream.

---

### "What are the trade-offs between sending documents as images vs. extracted text to an LLM?"

**Image:** Preserves visual layout (tables, column structure, headers, handwriting). The model sees what a human would see. Cost: higher token count (images consume many tokens regardless of content), slower, and OCR quality varies across models.

**Extracted text:** Cheaper, faster, works well when the document is text-heavy with minimal formatting. Risk: extraction loses layout information that carries semantic meaning (e.g., a table where column position implies clause/value pairing). Also: scanned PDFs have no text layer to extract — you need OCR or vision.

**My choice for legal documents:** Images for PDFs (layout matters, scanned docs are common in legal). Text for DOCX (structure is well-preserved by mammoth.js HTML conversion). Worst-case fallback: vision for any format that fails text extraction.

---

## Agentic / Orchestration Patterns

### "What's your understanding of agentic AI systems?"

An agent is an LLM that can take actions in a loop — it observes state, decides what to do next, executes an action (calling a tool, running code, querying a database), observes the result, and continues until it reaches a stopping condition.

The key properties that make something "agentic": (1) it drives its own control flow based on model output rather than a fixed script, (2) it has access to tools/actions beyond just generating text, (3) it can run for multiple turns before returning to the caller.

**Map to my work:** My two-phase pipeline is a primitive form of agentic routing. Phase 1 (instruction) executes; if the answer type allows, Phase 2 (suggestion) executes on fallback. The routing decision is baked into my code, not delegated to the model itself — that's the main distinction from a fully agentic system where the model decides which phase to use. A ReAct or tool-use pattern would let the model decide whether to re-read the document or infer.

⚠️ **Honest gap:** I haven't built a multi-step agentic loop where the model drives its own tool selection. I've built pipelines where the orchestration logic is in code. I understand the architecture — I've studied how LangChain's `AgentExecutor` and Anthropic's tool-use API work — but I haven't shipped it. If asked, say this.

---

### "How does your work map to LangChain or LlamaIndex?"

I built the functional equivalents before I learned the tool names:

| What I built | LangChain equivalent | LlamaIndex equivalent |
|---|---|---|
| `SourceManager` (doc ingestion) | `Document Loaders` | `SimpleDirectoryReader`, `LlamaParse` |
| DOCX → HTML → LLM | `UnstructuredFileLoader` | `DocxReader` |
| Two-phase pipeline | `SequentialChain` or `LLMChain` with routing | `QueryPipeline` |
| Batch processing with validation | `RunnableBatch` + output parser | `BatchEvalRunner` |
| Per-call token logging | `CallbackManager` with `LLMStartHandler` | `CallbackManager` |
| AJV schema validation | `PydanticOutputParser` (Python) / `StructuredOutputParser` | Similar output parsers |
| Multi-run LLM test harness | LangSmith evals | LlamaIndex evaluation modules |

The difference is ergonomics and ecosystem integration. My implementations are tightly coupled to their specific use cases; the frameworks give you composability and pre-built integrations. I'd adopt them — they solve the same problems with better maintainability at scale.

---

## Cost and Token Management

### "How do you manage LLM API costs in a production system?"

**At the call level:**
- Measure every call: input tokens, output tokens, model, wall-clock time. I did this in my Anthropic SDK adapter — you can't optimize what you don't measure.
- Prefer smaller models for simpler tasks. An extraction task that Claude Haiku can handle correctly doesn't need Sonnet.
- Control output length: set `max_tokens` explicitly. Models will generate filler if not constrained.

**At the prompt level:**
- Informing call pattern: send context once, reference by index in subsequent calls (News Feed implementation). Avoids repeating large context blocks per item.
- Don't put the whole document in context if you only need a section. Retrieval (RAG) exists partly for this reason.

**At the architecture level:**
- Cache responses for identical inputs (same document, same question). Especially valuable if users re-run the same pipeline.
- Batch where the provider supports it (OpenAI Batch API gives 50% cost reduction for async workloads).
- Route to cheaper models first, escalate to more capable models only when the cheaper model fails validation.

**Measurement tools:** I used `@dqbd/tiktoken` for OpenAI token counting in the benchmarking app. For cost modeling: `input_tokens * input_price + output_tokens * output_price` per model, tracked over time.

---

## Observability

### "How do you instrument an LLM pipeline for production debugging?"

Three-tier model (what I built in TreeScribe):

**Session level** (`AiLog`): overall status, start/end time, document reference, user ID. Answers "did this pipeline run succeed?"

**Batch level** (`ChunkLog`): exact prompt text sent, exact raw response received, model used, token counts (input + output), wall-clock duration per call. Answers "what did we ask and what did we get back?"

**Decision level** (`DecisionLog`): per-widget — question context, answer value, answer type, phase (instruction vs. suggestion), validation result. Answers "what decision was made for this specific widget and why?"

Without the batch level, you can't debug a prompt regression — you don't know what was sent. Without the decision level, you can't audit a specific answer. Without the session level, you can't find failed runs in aggregate.

**Metrics to track beyond logs:**
- Token usage per session (cost tracking)
- Phase distribution: what % of answers came from instruction vs. suggestion (signals model confidence in the documents)
- Validation failure rates per widget type (signals prompt quality)
- P50/P95 latency per batch size

⚠️ **Map to tools:** LangSmith and LangFuse solve this at the framework level with structured trace storage. I built it bespoke in MongoDB. If use.ai is using either, I'd adopt them.

---

## Evaluation and Testing

### "How do you test LLM behavior?"

LLM outputs are non-deterministic, so standard assertion-based unit tests don't work. My approach:

**Structural tests:** Schema validation. Does the output match the expected JSON shape? Pass/fail. Deterministic, fast, high signal for regressions.

**Semantic tests:** Does the answer type match the widget type? Is a choice answer actually one of the allowed choices? Is a blank answer non-empty? These are still rule-based but catch semantic invalidity.

**Consistency tests across N runs:** Run the same prompt 3–5 times on the same input. Measure agreement rate. High variance signals a poorly constrained prompt, not just a noisy model. I stored all runs in MongoDB and computed agreement per widget per document.

**Golden dataset tests:** A set of documents with known correct answers. After prompt changes, re-run on the golden set and compare. This is the LLM equivalent of regression tests.

**Cost and latency as test dimensions:** A prompt change that improves accuracy but doubles token count is a mixed result, not a win. Log both and evaluate together.

⚠️ **Map to tools:** This is what LangSmith evals, RAGAS (for RAG pipelines), and DeepEval formalize. My `ToolsTest.service.ts` is a bespoke version of these. The framework versions add better reporting, dataset management, and CI integration.

---

## Hallucination and Reliability

### "How do you reduce and detect hallucination in production LLM systems?"

**Reduce:**
- Ground answers in source documents (my instruction phase). Explicitly tell the model "answer only from the provided document."
- Constrain answer space: give the model a list of valid options for choice-type widgets. It can't hallucinate if the answer must be one of five things you specify.
- Use lower temperature for extraction tasks. Temperature 0 (or near 0) maximizes determinism.
- Negative instructions: "If the document does not contain information about X, return null rather than guessing."

**Detect:**
- Phase tagging: answers from the instruction phase are grounded; answers from the suggestion phase are inferred. Surface this distinction to end users so they can apply appropriate skepticism.
- Confidence flagging: if the model returns a low-confidence signal (some models support this; you can also prompt for it explicitly), flag for human review.
- Cross-validation: for critical fields, ask two independent prompts and compare. Agreement = higher confidence. Disagreement = flag for review.

**For legal-tech specifically:** the instruction/suggestion distinction I built is exactly the hallucination mitigation that matters most in this domain. A law firm can accept a suggested answer with a review flag. They cannot accept a hallucinated answer presented as a document-grounded fact.

---

## Vector Databases and Embeddings

### "Explain how a RAG pipeline works and where vector databases fit."

A RAG pipeline has four steps:

1. **Indexing:** Split source documents into chunks. Generate an embedding vector for each chunk (a high-dimensional representation of its semantic meaning). Store chunks + vectors in a vector database.
2. **Retrieval:** At inference time, embed the query. Find the N chunks whose embeddings are closest to the query embedding (approximate nearest neighbor search). Return those chunks.
3. **Augmentation:** Inject the retrieved chunks into the LLM prompt as context.
4. **Generation:** The LLM answers the question using both its trained knowledge and the injected context.

Vector databases (Pinecone, Weaviate, pgvector, Qdrant) store the embeddings and serve ANN queries efficiently. At small scale, a simple cosine similarity over in-memory vectors works fine. At large scale, you need an index structure (HNSW, IVF) to make retrieval sub-linear.

**Chunking strategy matters enormously:** too small and chunks lack context; too large and you waste context window and dilute relevance. For legal documents, chunking by clause or section rather than fixed character count usually produces better retrieval.

⚠️ **Honest level-set:** I understand this architecture thoroughly from study and design. I implemented the functional equivalent in TreeScribe using full-document context injection (the document is small enough). I haven't operated a vector database in production. I'm actively working with pgvector. If asked about operational experience, be clear about this.

---

## Model Selection

### "How do you choose which LLM to use for a given task?"

My framework has four dimensions:

**Capability:** Can the model actually do this task well? Test with real examples, not benchmarks. Benchmarks measure training distribution performance; your task may be out of distribution.

**Cost:** Input token price × average prompt length + output token price × average response length. At volume, the difference between Haiku and Sonnet is significant. Route simpler tasks (classification, extraction from short text) to smaller models.

**Latency:** Smaller models are faster. If you're in a user-facing synchronous flow, latency matters. If you're processing async batch jobs, throughput matters more than P50 latency.

**Context window:** Long documents need large context windows. Claude's 200K context is a genuine advantage for legal documents where the relevant clause might be deep in a 50-page contract.

**My experience:** I used Claude Sonnet for TreeScribe because the task required reading and reasoning about long legal documents — capability and context window were the dominant factors. I benchmarked OpenAI vs. Vertex AI on the news enrichment task where the inputs were short — cost and quality per call were the dominant factors there.
