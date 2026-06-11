/**
 * LLM Observability & Logging Pattern
 *
 * Three-tier model built for TreeScribe:
 *
 *   Tier 1 — AiLog (session)
 *     One per pipeline run. Tracks overall status lifecycle.
 *     Answers: "did this pipeline run succeed?"
 *
 *   Tier 2 — ChunkLog (batch)
 *     One per batch chunk. Captures exact prompt + raw response + token counts.
 *     Answers: "what did we send to the model and what came back?"
 *     This is the tier you need when debugging a prompt regression.
 *
 *   Tier 3 — DecisionLog (widget)
 *     One per widget answer. Records the decision and its provenance.
 *     Answers: "what was decided for this specific field and why?"
 *
 * Maps to: LangSmith, LangFuse — they solve this at the framework level
 * with structured trace storage and a UI. My version is bespoke in MongoDB.
 * The data model is equivalent.
 *
 * Why this matters:
 *   Without tier 2, you cannot debug a bad prompt. You don't know what was sent.
 *   Without tier 3, you cannot audit a specific answer or explain it to a client.
 *   Without tier 1, you cannot find failed runs in aggregate.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SessionStatus = "pending" | "processing" | "completed" | "failed" | "partial";
type Phase = "instruction" | "suggestion";

interface AiLog {
  sessionId: string;
  documentId: string;
  userId: string;
  model: string;
  status: SessionStatus;
  startedAt: Date;
  completedAt?: Date;
  totalWidgets: number;
  completedWidgets: number;
  failedWidgets: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  error?: string;
}

interface ChunkLog {
  sessionId: string;
  chunkIndex: number;
  widgetIds: string[];
  model: string;
  // Exact prompt sent — critical for debugging. Log the full string.
  promptText: string;
  // Exact raw response before any parsing
  rawResponse: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  success: boolean;
  error?: string;
  timestamp: Date;
}

interface DecisionLog {
  sessionId: string;
  widgetId: string;
  widgetType: "choice" | "blank" | "list";
  question: string;
  value: string | string[] | null;
  phase: Phase;
  // Was this answer accepted, overridden by user, or flagged for review?
  outcome: "accepted" | "overridden" | "flagged" | "pending-review";
  validationPassed: boolean;
  validationError?: string;
  timestamp: Date;
}

// ---------------------------------------------------------------------------
// Instrumented Anthropic call
// ---------------------------------------------------------------------------

import Anthropic from "@anthropic-ai/sdk";

interface CallResult {
  rawResponse: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  model: string;
}

/**
 * Wraps a single Anthropic messages.create call with wall-clock timing
 * and token count extraction. Returns everything needed for a ChunkLog entry.
 *
 * Wall-clock timing in the SDK adapter (not application layer) means you get
 * accurate latency including network round-trip, not just parsing time.
 */
async function instrumentedCall(
  client: Anthropic,
  params: Anthropic.MessageCreateParamsNonStreaming
): Promise<CallResult> {
  const start = performance.now();

  const response = await client.messages.create(params);

  const durationMs = Math.round(performance.now() - start);
  const rawResponse = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

  return {
    rawResponse,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    durationMs,
    model: response.model,
  };
}

// ---------------------------------------------------------------------------
// In-memory log store (replace with MongoDB / Postgres in production)
// ---------------------------------------------------------------------------

class LogStore {
  private sessions = new Map<string, AiLog>();
  private chunks: ChunkLog[] = [];
  private decisions: DecisionLog[] = [];

  // Session logs
  createSession(log: AiLog): void {
    this.sessions.set(log.sessionId, { ...log });
  }

  updateSession(sessionId: string, updates: Partial<AiLog>): void {
    const existing = this.sessions.get(sessionId);
    if (!existing) throw new Error(`Session not found: ${sessionId}`);
    this.sessions.set(sessionId, { ...existing, ...updates });
  }

  getSession(sessionId: string): AiLog | undefined {
    return this.sessions.get(sessionId);
  }

  // Chunk logs
  logChunk(log: ChunkLog): void {
    this.chunks.push({ ...log });
  }

  getChunksForSession(sessionId: string): ChunkLog[] {
    return this.chunks.filter((c) => c.sessionId === sessionId);
  }

  // Decision logs
  logDecision(log: DecisionLog): void {
    this.decisions.push({ ...log });
  }

  getDecisionsForSession(sessionId: string): DecisionLog[] {
    return this.decisions.filter((d) => d.sessionId === sessionId);
  }
}

// ---------------------------------------------------------------------------
// Instrumented pipeline runner
// ---------------------------------------------------------------------------

interface Widget {
  id: string;
  type: "choice" | "blank" | "list";
  question: string;
}

class InstrumentedPipeline {
  constructor(
    private client: Anthropic,
    private store: LogStore
  ) {}

  async run(
    sessionId: string,
    documentId: string,
    userId: string,
    widgets: Widget[],
    documentContext: string
  ): Promise<void> {
    // Initialize session log
    this.store.createSession({
      sessionId,
      documentId,
      userId,
      model: "claude-sonnet-4-5",
      status: "pending",
      startedAt: new Date(),
      totalWidgets: widgets.length,
      completedWidgets: 0,
      failedWidgets: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
    });

    this.store.updateSession(sessionId, { status: "processing" });

    let totalInput = 0;
    let totalOutput = 0;
    let completed = 0;
    let failed = 0;

    // Process widgets in chunks (see batch_processing_llm.ts for chunk logic)
    const CHUNK_SIZE = 5;
    const chunks = this.chunkArray(widgets, CHUNK_SIZE);

    for (let i = 0; i < chunks.length; i++) {
      const chunkWidgets = chunks[i];

      // Build the prompt for this chunk
      const promptText = this.buildChunkPrompt(chunkWidgets, documentContext);

      try {
        const callResult = await instrumentedCall(this.client, {
          model: "claude-sonnet-4-5",
          max_tokens: 1024,
          system: "Extract answers for each widget from the document. Return JSON array.",
          messages: [
            { role: "user", content: promptText },
            { role: "assistant", content: "[" }, // JSON array prefill
          ],
        });

        // Log the chunk — EXACT prompt and response stored
        this.store.logChunk({
          sessionId,
          chunkIndex: i,
          widgetIds: chunkWidgets.map((w) => w.id),
          model: callResult.model,
          promptText, // full prompt, not summarized
          rawResponse: "[" + callResult.rawResponse,
          inputTokens: callResult.inputTokens,
          outputTokens: callResult.outputTokens,
          durationMs: callResult.durationMs,
          success: true,
          timestamp: new Date(),
        });

        // Parse and log individual decisions
        const answers = JSON.parse("[" + callResult.rawResponse) as Array<{
          widgetId: string;
          value: string | string[] | null;
          phase: Phase;
        }>;

        for (const answer of answers) {
          const widget = chunkWidgets.find((w) => w.id === answer.widgetId);
          this.store.logDecision({
            sessionId,
            widgetId: answer.widgetId,
            widgetType: widget?.type ?? "blank",
            question: widget?.question ?? "",
            value: answer.value,
            phase: answer.phase,
            outcome: "pending-review",
            validationPassed: true,
            timestamp: new Date(),
          });
          completed++;
        }

        totalInput += callResult.inputTokens;
        totalOutput += callResult.outputTokens;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);

        this.store.logChunk({
          sessionId,
          chunkIndex: i,
          widgetIds: chunkWidgets.map((w) => w.id),
          model: "claude-sonnet-4-5",
          promptText,
          rawResponse: "",
          inputTokens: 0,
          outputTokens: 0,
          durationMs: 0,
          success: false,
          error: errorMsg,
          timestamp: new Date(),
        });

        failed += chunkWidgets.length;
      }
    }

    // Finalize session log
    const finalStatus: SessionStatus =
      failed === 0 ? "completed" : completed === 0 ? "failed" : "partial";

    this.store.updateSession(sessionId, {
      status: finalStatus,
      completedAt: new Date(),
      completedWidgets: completed,
      failedWidgets: failed,
      totalInputTokens: totalInput,
      totalOutputTokens: totalOutput,
    });
  }

  private buildChunkPrompt(widgets: Widget[], context: string): string {
    return `
DOCUMENT:
${context}

WIDGETS:
${widgets.map((w) => `- ID: ${w.id}, Type: ${w.type}, Question: ${w.question}`).join("\n")}

Return a JSON array with one entry per widget.
    `.trim();
  }

  private chunkArray<T>(arr: T[], size: number): T[][] {
    const result: T[][] = [];
    for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
    return result;
  }
}

// ---------------------------------------------------------------------------
// Metrics queries (what you'd run on the log store / DB)
// ---------------------------------------------------------------------------

function computeSessionMetrics(store: LogStore, sessionId: string) {
  const session = store.getSession(sessionId);
  const chunks = store.getChunksForSession(sessionId);
  const decisions = store.getDecisionsForSession(sessionId);

  if (!session) return null;

  const instructionCount = decisions.filter((d) => d.phase === "instruction").length;
  const suggestionCount = decisions.filter((d) => d.phase === "suggestion").length;
  const nullCount = decisions.filter((d) => d.value === null).length;

  const avgChunkLatency =
    chunks.length > 0
      ? Math.round(chunks.reduce((s, c) => s + c.durationMs, 0) / chunks.length)
      : 0;

  return {
    sessionId,
    status: session.status,
    // Cost signal
    totalInputTokens: session.totalInputTokens,
    totalOutputTokens: session.totalOutputTokens,
    estimatedCostUsd:
      (session.totalInputTokens * 3.0 + session.totalOutputTokens * 15.0) / 1_000_000,
    // Quality signal: what % of answers came from the document vs. inference?
    // High instruction% = model found answers; high suggestion% = document was sparse
    instructionPct: decisions.length > 0 ? (instructionCount / decisions.length) * 100 : 0,
    suggestionPct: decisions.length > 0 ? (suggestionCount / decisions.length) * 100 : 0,
    nullPct: decisions.length > 0 ? (nullCount / decisions.length) * 100 : 0,
    // Latency
    avgChunkLatencyMs: avgChunkLatency,
    totalDurationMs: session.completedAt
      ? session.completedAt.getTime() - session.startedAt.getTime()
      : null,
  };
}

// ---------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------

async function example() {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });
  const store = new LogStore();
  const pipeline = new InstrumentedPipeline(client, store);

  const widgets: Widget[] = [
    { id: "parties", type: "blank", question: "Who are the parties?" },
    { id: "term", type: "blank", question: "What is the contract term?" },
  ];

  await pipeline.run(
    "session-001",
    "doc-abc",
    "user-xyz",
    widgets,
    "Service Agreement between Acme and Widget Co..."
  );

  const metrics = computeSessionMetrics(store, "session-001");
  console.log(metrics);
  // → { status: 'completed', totalInputTokens: 1234, instructionPct: 80, ... }

  // Access raw chunk log for debugging
  const chunks = store.getChunksForSession("session-001");
  console.log("First chunk prompt:", chunks[0]?.promptText);
  console.log("First chunk raw response:", chunks[0]?.rawResponse);
}
