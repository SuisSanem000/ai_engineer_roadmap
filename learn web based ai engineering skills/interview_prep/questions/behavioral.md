# Behavioral Questions

All answers use STAR (Situation → Task → Action → Result). Keep each answer to 90–120 seconds spoken. Don't read — anchor on the keywords and tell it naturally.

---

## "Tell me about a technically complex problem you solved."

**Situation:** In TreeScribe, I needed to take an uploaded legal document — PDF, DOCX, or image — and use it to fill in a decision tree automatically. The catch was that legal documents are unstructured: a 40-page contract doesn't organize itself around the questions in the tree.

**Task:** Design an AI pipeline that could read any document format, traverse the tree widget by widget, and answer each one with a verifiable answer grounded in the source document.

**Action:** I broke it into two decoupled services. The first (`SourceManager`) handled ingestion — PDFs and images go straight to Claude's multimodal API, but DOCX files I converted to HTML in-memory using mammoth.js before passing to the model. No temp files, no disk I/O, just a buffer that lives for the request. The second service (`AI Decision Maker`) traversed the tree and answered each widget using a two-phase strategy: first ask the model to answer from the document (instruction phase), and if the widget type allows, fall back to inference (suggestion phase). Every answer is tagged with which phase produced it, which matters for legal provenance — a law firm needs to know whether the system is citing the document or guessing.

**Result:** A reliable, auditable pipeline with phase-tagged answers and full logging. The two-phase tagging became one of the features clients specifically asked about — it let them review AI-inferred answers separately from document-grounded ones.

---

## "Describe a time you had to make a technical decision with incomplete information."

**Situation:** When building the batch processing layer in TreeScribe, I had to decide how many widgets to process concurrently. Too few and it's slow; too many and I risk context-window overflow on the model side and rate-limit errors on the API side.

**Task:** Pick a batch size with no direct data to benchmark against — I was building the first version.

**Action:** I reasoned from first principles. A legal document might be 30–50 pages; widgets vary in complexity. I estimated average prompt sizes at ~2–4K tokens per widget, leaving headroom for the source document context. I chose a chunk size of 5 with parallel execution within each chunk — small enough to stay well under context limits, large enough to get meaningful throughput gains over sequential processing. I also built the observability layer from the start so I'd have real token counts after the first real runs to validate or revise.

**Result:** The batch size held up in practice. The token logs confirmed I was using roughly 60–70% of available context on the heaviest documents, which was the right margin. I had the data to defend or change the number — I wasn't flying blind after day one.

---

## "Tell me about a time you built something that required you to learn quickly."

**Situation:** When I started TreeScribe, I had never integrated directly with an LLM API in production. I'd experimented, but the reliability bar for legal documents is much higher than a demo.

**Task:** Build a production-grade LLM integration layer from scratch, including error handling, response validation, and observability — all in a domain (legal) where wrong answers have real consequences.

**Action:** I treated the LLM as an unreliable external dependency — same mental model as a flaky third-party API. I built multiple validation layers: JSON parse first, XML fallback parser for models that occasionally wrap responses in tags, AJV schema validation, then per-widget type validation on top of that. I also implemented JSON prefill — seeding Claude's assistant turn with `{` — because I found prompt-only JSON instructions weren't reliable enough for production. I read Anthropic's documentation thoroughly, ran experiments, and built a test harness so I could measure consistency across multiple runs on the same document.

**Result:** I shipped a system that my test harness showed was producing consistent, schema-valid output across runs. The learning curve was steep but the outcome was a set of patterns I now understand deeply — patterns I later realized map directly to what tools like Instructor or Outlines formalize.

---

## "Describe a time you improved the reliability or quality of a system."

**Situation:** Early in the News Feed AI pipeline, I was seeing inconsistent outputs — some articles returned malformed JSON or responses with embedded newlines inside string values that broke the parser.

**Task:** Make the pipeline robust enough to run unattended across hundreds of articles per crawl cycle.

**Action:** I added two layers of defense. First, a preprocessing step that stripped embedded newlines inside JSON string values before parsing. Second, a validation step that checked all required fields were present before writing to the database — if a field was missing, the article was flagged rather than written with null values. I also built a separate parser path that handles markdown-fenced JSON responses (the model sometimes wraps output in triple-backtick blocks), stripping the fence before parsing.

**Result:** The pipeline ran reliably end-to-end without manual intervention. I went from periodic data quality incidents to zero missed fields in the DB over the following weeks.

---

## "Tell me about a time you proactively added something the spec didn't require."

**Situation:** The TreeScribe spec only required that the AI layer answer widgets. It said nothing about logging.

**Task:** Decide whether to ship without observability or invest time in it.

**Action:** I built a three-tier logging system without being asked: an `AiLog` per session (overall status lifecycle), a `ChunkLog` per batch (exact prompt, raw response, model used, token counts, wall-clock time), and a `DecisionLog` per widget answer (what was asked, what was returned, which phase, confidence). My reasoning: an LLM pipeline without observability is a black box. When something goes wrong — and it will — you need to know if the failure was in the prompt, the response parsing, or the validation logic.

**Result:** On the first real-document run that produced unexpected answers, I had the full audit trail in MongoDB. I could see the exact prompt, the exact response, and which validation layer caught or missed the issue. The logging layer paid for itself on day one of real usage.

---

## "How do you handle disagreement with a technical decision?"

**Answer:** I try to separate the decision from the ego. My default is to ask "what data would change my mind?" — if I can answer that, I propose running a small experiment or pulling the relevant metric rather than debating opinions. In the batch size decision on TreeScribe, I could have argued theory all day. Instead I built the observability layer so the real token data would resolve it. If someone senior makes a call I disagree with, I'll state my concern once, clearly, with a specific reason — not vague unease — then defer and watch to see if the data proves me right. If it does, that's the time to revisit.

---

## "Why use.ai specifically? Why not a bigger company?"

**Answer:** A few things drew me here. First, the scope of the AI squad work — integrating across multiple products, multiple models, a real platform — is exactly the kind of problem I want to get depth in. At a larger company I'd be specializing on one model integration in one product for two years. Second, self-funded and product-focused means engineering decisions are made on outcomes, not org politics. That suits how I work. Third, the legal-tech angle: I've already shipped a production system for law firms, I understand the reliability bar that domain requires, and I want to keep building in that space.

---

## "What's a weakness or gap in your current experience?"

**Answer:** I've been the primary or sole engineer on everything I've built, which means I'm genuinely strong on design and depth but I haven't had to operate inside someone else's established architecture at scale yet. I've studied how teams handle this — LangChain, LlamaIndex, vector store integrations — and I've mapped my own patterns to them. But I want to be honest: I haven't done production operations on a system I inherited. That's the gap I'm most actively closing. The upside is I come in without bad habits and with strong opinions formed from having built the fundamentals from scratch.
