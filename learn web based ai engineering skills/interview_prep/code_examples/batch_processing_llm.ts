/**
 * Batch Processing for LLM Pipelines
 *
 * Problem: Process N widgets with LLM calls efficiently.
 *
 * Constraints:
 *   - Sequential processing: too slow (each call is 1–3s)
 *   - All in parallel: risks context-window overflow, rate limits, and poor
 *     observability (hard to debug when 50 calls fire at once)
 *
 * Solution: Chunk into groups of CHUNK_SIZE, process each chunk in parallel,
 * process chunks sequentially. Gives a balance of throughput and safety.
 *
 * Chunk size reasoning (TreeScribe):
 *   - Average widget prompt: ~2–4K tokens
 *   - Source document context: ~8–20K tokens (shared across batch)
 *   - Claude Sonnet context: 200K
 *   - Chunk of 5: ~30K tokens max — well within limits, leaves ample headroom
 *   - Observed via ChunkLogs post-launch: 60–70% context utilization on heaviest docs
 *
 * Maps to: LangChain's RunnableBatch, LlamaIndex's BatchEvalRunner
 */

import Anthropic from "@anthropic-ai/sdk";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Widget {
  id: string;
  type: "choice" | "blank" | "list";
  question: string;
  allowedOptions?: string[];
  allowSuggestion: boolean;
}

interface WidgetResult {
  widgetId: string;
  value: string | string[] | null;
  phase: "instruction" | "suggestion";
  error?: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
}

interface ChunkLog {
  chunkIndex: number;
  widgetIds: string[];
  results: WidgetResult[];
  chunkDurationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  errorCount: number;
}

// ---------------------------------------------------------------------------
// Core: process a single widget (simplified — see two_phase_ai_pipeline.ts)
// ---------------------------------------------------------------------------

async function processWidget(
  client: Anthropic,
  widget: Widget,
  documentContext: string
): Promise<WidgetResult> {
  const start = Date.now();

  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-5",
      max_tokens: 256,
      system: "Extract the answer from the provided document. Respond with JSON only.",
      messages: [
        {
          role: "user",
          content: `DOCUMENT:\n${documentContext}\n\nQUESTION: ${widget.question}`,
        },
        { role: "assistant", content: '{"value":' }, // JSON prefill
      ],
    });

    const rawText = '{"value":' + (response.content[0] as Anthropic.TextBlock).text;
    const parsed = JSON.parse(rawText) as { value: string | string[] | null };

    return {
      widgetId: widget.id,
      value: parsed.value,
      phase: "instruction",
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      widgetId: widget.id,
      value: null,
      phase: "instruction",
      error: err instanceof Error ? err.message : String(err),
      inputTokens: 0,
      outputTokens: 0,
      durationMs: Date.now() - start,
    };
  }
}

// ---------------------------------------------------------------------------
// Chunk helper
// ---------------------------------------------------------------------------

function chunk<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// Batch processor
// ---------------------------------------------------------------------------

const CHUNK_SIZE = 5; // empirically chosen — see module comment

interface BatchResult {
  sessionId: string;
  chunkLogs: ChunkLog[];
  totalWidgets: number;
  successCount: number;
  errorCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalDurationMs: number;
}

async function processBatch(
  client: Anthropic,
  sessionId: string,
  widgets: Widget[],
  documentContext: string,
  onChunkComplete?: (log: ChunkLog) => void
): Promise<BatchResult> {
  const sessionStart = Date.now();
  const chunks = chunk(widgets, CHUNK_SIZE);
  const chunkLogs: ChunkLog[] = [];

  console.log(
    `[${sessionId}] Starting batch: ${widgets.length} widgets in ${chunks.length} chunks`
  );

  // Process chunks SEQUENTIALLY — predictable memory pressure, easier to debug
  for (let i = 0; i < chunks.length; i++) {
    const chunkWidgets = chunks[i];
    const chunkStart = Date.now();

    console.log(
      `[${sessionId}] Chunk ${i + 1}/${chunks.length}: widgets [${chunkWidgets.map((w) => w.id).join(", ")}]`
    );

    // Process widgets within chunk in PARALLEL
    const results = await Promise.all(
      chunkWidgets.map((widget) => processWidget(client, widget, documentContext))
    );

    const chunkLog: ChunkLog = {
      chunkIndex: i,
      widgetIds: chunkWidgets.map((w) => w.id),
      results,
      chunkDurationMs: Date.now() - chunkStart,
      totalInputTokens: results.reduce((sum, r) => sum + r.inputTokens, 0),
      totalOutputTokens: results.reduce((sum, r) => sum + r.outputTokens, 0),
      errorCount: results.filter((r) => r.error != null).length,
    };

    chunkLogs.push(chunkLog);
    onChunkComplete?.(chunkLog);

    // Optional: small delay between chunks to be a good API citizen
    // In practice I removed this once I confirmed rate limits weren't an issue,
    // but it's a useful safety valve during initial deployment.
    // if (i < chunks.length - 1) await sleep(100);
  }

  const allResults = chunkLogs.flatMap((c) => c.results);

  return {
    sessionId,
    chunkLogs,
    totalWidgets: widgets.length,
    successCount: allResults.filter((r) => r.error == null).length,
    errorCount: allResults.filter((r) => r.error != null).length,
    totalInputTokens: chunkLogs.reduce((sum, c) => sum + c.totalInputTokens, 0),
    totalOutputTokens: chunkLogs.reduce((sum, c) => sum + c.totalOutputTokens, 0),
    totalDurationMs: Date.now() - sessionStart,
  };
}

// ---------------------------------------------------------------------------
// Retry wrapper (per-widget, not per-chunk)
// ---------------------------------------------------------------------------

/**
 * Wrap processWidget with retry logic for transient failures.
 * Don't retry the whole chunk — that wastes tokens for widgets that succeeded.
 */
async function processWidgetWithRetry(
  client: Anthropic,
  widget: Widget,
  documentContext: string,
  maxRetries = 3
): Promise<WidgetResult> {
  let lastError: string | undefined;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const result = await processWidget(client, widget, documentContext);

    if (!result.error) return result;

    lastError = result.error;

    // Only retry on transient errors — don't retry validation failures
    const isTransient =
      result.error.includes("rate_limit") ||
      result.error.includes("overloaded") ||
      result.error.includes("timeout");

    if (!isTransient) return result; // permanent failure — don't retry

    const backoffMs = Math.min(1000 * 2 ** attempt, 8000); // exponential backoff, cap 8s
    console.warn(`[widget:${widget.id}] attempt ${attempt + 1} failed, retrying in ${backoffMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, backoffMs));
  }

  // All retries exhausted
  return {
    widgetId: widget.id,
    value: null,
    phase: "instruction",
    error: `Max retries exceeded. Last error: ${lastError}`,
    inputTokens: 0,
    outputTokens: 0,
    durationMs: 0,
  };
}

// ---------------------------------------------------------------------------
// Usage example
// ---------------------------------------------------------------------------

async function example() {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

  const widgets: Widget[] = [
    { id: "parties", type: "blank", question: "Who are the parties to this agreement?", allowSuggestion: false },
    { id: "effective-date", type: "blank", question: "What is the effective date?", allowSuggestion: false },
    { id: "term", type: "blank", question: "What is the agreement term?", allowSuggestion: false },
    { id: "governing-law", type: "choice", question: "Which state's law governs this agreement?",
      allowedOptions: ["California", "New York", "Delaware", "Texas", "Other"], allowSuggestion: true },
    { id: "payment-terms", type: "choice", question: "What are the payment terms?",
      allowedOptions: ["Net 15", "Net 30", "Net 60", "Due on receipt"], allowSuggestion: true },
    { id: "termination-notice", type: "blank", question: "How many days notice is required for termination?", allowSuggestion: true },
    { id: "liability-cap", type: "blank", question: "What is the liability cap?", allowSuggestion: false },
  ];

  const documentContext = `SERVICE AGREEMENT between Acme Corp and Widget Co...`; // full doc here

  const result = await processBatch(
    client,
    "session-abc123",
    widgets,
    documentContext,
    (chunkLog) => {
      // Persist chunk log to DB as it completes (don't wait for full batch)
      console.log(`Chunk ${chunkLog.chunkIndex} done: ${chunkLog.results.length} widgets, ${chunkLog.errorCount} errors`);
    }
  );

  console.log(`
Batch complete:
  ${result.successCount}/${result.totalWidgets} succeeded
  ${result.totalInputTokens} input tokens / ${result.totalOutputTokens} output tokens
  ${result.totalDurationMs}ms total
  `);
}
