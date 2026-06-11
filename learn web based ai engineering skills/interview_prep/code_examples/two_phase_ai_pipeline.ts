/**
 * Two-Phase AI Pipeline — Instruction + Suggestion
 *
 * Phase 1 (Instruction): Answer grounded in the uploaded document.
 *   → "What does this document say about X?"
 *   → Returns null if document doesn't contain the information.
 *
 * Phase 2 (Suggestion): Inference fallback when document is silent.
 *   → "What would a reasonable default be for X?"
 *   → Only runs if the widget type allows inference AND phase 1 returned null.
 *
 * Why this matters for legal-tech:
 *   Every answer is tagged with its provenance phase.
 *   Law firms can apply different review workflows:
 *     - instruction answers: spot-check (model read the doc)
 *     - suggestion answers: mandatory review (model is inferring)
 *
 * Maps to: agentic routing — the routing decision is in code here,
 * not delegated to the model. A fully agentic version would let the
 * model decide which phase to use via tool-use or ReAct.
 */

import Anthropic from "@anthropic-ai/sdk";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type WidgetType = "choice" | "blank" | "list";
type Phase = "instruction" | "suggestion";

interface Widget {
  id: string;
  type: WidgetType;
  question: string;
  allowedOptions?: string[]; // for choice widgets
  allowSuggestion: boolean;  // false for mandatory/legal-sensitive widgets
}

interface PhaseResult {
  value: string | string[] | null;
  phase: Phase;
  rawResponse: string;
  inputTokens: number;
  outputTokens: number;
}

// ---------------------------------------------------------------------------
// System prompts
// ---------------------------------------------------------------------------

const INSTRUCTION_SYSTEM = `
You are a legal document analyzer extracting information from a provided source document.

Rules:
- Answer ONLY from information explicitly present in the document.
- If the document does not contain the answer, return exactly: {"found": false}
- Do NOT infer, guess, or combine information from multiple clauses unless the question asks you to.
- Cite the clause or section where you found the answer when confidence is not 'high'.

Respond with JSON: {"found": true, "value": <answer>, "confidence": "high"|"medium"|"low"}
or: {"found": false}
`.trim();

const SUGGESTION_SYSTEM = `
You are a legal document assistant suggesting reasonable defaults for document fields.

Rules:
- The source document does not contain this information.
- Provide a reasonable default based on common legal practice and the document context.
- Be conservative — when in doubt, suggest the more protective/cautious option.

Respond with JSON: {"value": <suggested answer>, "confidence": "high"|"medium"|"low"}
`.trim();

// ---------------------------------------------------------------------------
// Phase 1: Instruction (document-grounded)
// ---------------------------------------------------------------------------

async function runInstructionPhase(
  client: Anthropic,
  widget: Widget,
  documentContext: string
): Promise<PhaseResult> {
  const userMessage = `
SOURCE DOCUMENT:
${documentContext}

WIDGET QUESTION:
ID: ${widget.id}
Type: ${widget.type}
Question: ${widget.question}
${widget.allowedOptions ? `Allowed choices: ${widget.allowedOptions.join(", ")}` : ""}
  `.trim();

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 256,
    system: INSTRUCTION_SYSTEM,
    messages: [
      { role: "user", content: userMessage },
      { role: "assistant", content: "{" }, // JSON prefill
    ],
  });

  const rawText = "{" + (response.content[0] as Anthropic.TextBlock).text;
  const parsed = JSON.parse(rawText) as
    | { found: true; value: string | string[]; confidence: string }
    | { found: false };

  return {
    value: parsed.found ? parsed.value : null,
    phase: "instruction",
    rawResponse: rawText,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}

// ---------------------------------------------------------------------------
// Phase 2: Suggestion (inference fallback)
// ---------------------------------------------------------------------------

async function runSuggestionPhase(
  client: Anthropic,
  widget: Widget,
  documentContext: string
): Promise<PhaseResult> {
  const userMessage = `
DOCUMENT CONTEXT (for general understanding only — the specific answer is not in the document):
${documentContext.slice(0, 2000)} // truncated for suggestion — we only need context, not full doc

WIDGET:
ID: ${widget.id}
Type: ${widget.type}
Question: ${widget.question}
${widget.allowedOptions ? `Allowed choices: ${widget.allowedOptions.join(", ")}` : ""}
  `.trim();

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 256,
    system: SUGGESTION_SYSTEM,
    messages: [
      { role: "user", content: userMessage },
      { role: "assistant", content: "{" }, // JSON prefill
    ],
  });

  const rawText = "{" + (response.content[0] as Anthropic.TextBlock).text;
  const parsed = JSON.parse(rawText) as { value: string | string[]; confidence: string };

  return {
    value: parsed.value,
    phase: "suggestion",
    rawResponse: rawText,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}

// ---------------------------------------------------------------------------
// Main pipeline: route through phases
// ---------------------------------------------------------------------------

interface PipelineResult {
  widgetId: string;
  value: string | string[] | null;
  phase: Phase;
  totalInputTokens: number;
  totalOutputTokens: number;
}

async function processWidget(
  client: Anthropic,
  widget: Widget,
  documentContext: string
): Promise<PipelineResult> {
  let totalInput = 0;
  let totalOutput = 0;

  // Phase 1 — always run
  const instructionResult = await runInstructionPhase(client, widget, documentContext);
  totalInput += instructionResult.inputTokens;
  totalOutput += instructionResult.outputTokens;

  // If phase 1 found an answer, we're done
  if (instructionResult.value !== null) {
    return {
      widgetId: widget.id,
      value: instructionResult.value,
      phase: "instruction",
      totalInputTokens: totalInput,
      totalOutputTokens: totalOutput,
    };
  }

  // Phase 2 — only if widget allows suggestion AND phase 1 was silent
  if (!widget.allowSuggestion) {
    // Mandatory widget with no document answer — return null, flag for review
    return {
      widgetId: widget.id,
      value: null,
      phase: "instruction", // attempted instruction, found nothing
      totalInputTokens: totalInput,
      totalOutputTokens: totalOutput,
    };
  }

  const suggestionResult = await runSuggestionPhase(client, widget, documentContext);
  totalInput += suggestionResult.inputTokens;
  totalOutput += suggestionResult.outputTokens;

  return {
    widgetId: widget.id,
    value: suggestionResult.value,
    phase: "suggestion",
    totalInputTokens: totalInput,
    totalOutputTokens: totalOutput,
  };
}

// ---------------------------------------------------------------------------
// Usage example
// ---------------------------------------------------------------------------

async function example() {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

  const documentContext = `
SERVICE AGREEMENT
Parties: Acme Corp ("Client") and Widget Co ("Provider")
Effective Date: January 1, 2026
Term: This agreement shall continue for 12 months from the Effective Date.
Governing Law: This agreement shall be governed by the laws of California.
  `.trim();

  // Widget where answer IS in the document
  const termWidget: Widget = {
    id: "contract-term",
    type: "blank",
    question: "What is the contract term/duration?",
    allowSuggestion: false, // mandatory — must come from document
  };

  // Widget where answer is NOT in the document (payment terms not mentioned)
  const paymentWidget: Widget = {
    id: "payment-terms",
    type: "choice",
    question: "What are the payment terms?",
    allowedOptions: ["Net 15", "Net 30", "Net 60", "Due on receipt"],
    allowSuggestion: true, // can suggest a reasonable default
  };

  const termResult = await processWidget(client, termWidget, documentContext);
  console.log(termResult);
  // → { widgetId: 'contract-term', value: '12 months', phase: 'instruction', ... }

  const paymentResult = await processWidget(client, paymentWidget, documentContext);
  console.log(paymentResult);
  // → { widgetId: 'payment-terms', value: 'Net 30', phase: 'suggestion', ... }
  // phase: 'suggestion' signals to the UI: "show this as a suggested default, require review"
}
