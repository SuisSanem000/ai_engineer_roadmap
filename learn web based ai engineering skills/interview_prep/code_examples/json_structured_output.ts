/**
 * JSON Structured Output Pattern
 *
 * Three layers working together:
 * 1. JSON prefill  — seed the assistant turn with `{` to force JSON completion
 * 2. Fallback parser — handles XML-wrapped responses and embedded newlines
 * 3. AJV validation — schema-validates the parsed object before trusting it
 *
 * Maps to: Instructor (Python), zod-to-json-schema + Vercel AI SDK (TS ecosystem)
 * Advantage of from-scratch: no magic, full control over each failure mode.
 */

import Anthropic from "@anthropic-ai/sdk";
import Ajv, { JSONSchemaType } from "ajv";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WidgetAnswer {
  widgetId: string;
  answerType: "choice" | "blank" | "list";
  value: string | string[];
  confidence: "high" | "medium" | "low";
  phase: "instruction" | "suggestion"; // provenance tag — critical for legal
}

// ---------------------------------------------------------------------------
// JSON Schema (AJV)
// ---------------------------------------------------------------------------

const widgetAnswerSchema: JSONSchemaType<WidgetAnswer> = {
  type: "object",
  properties: {
    widgetId: { type: "string" },
    answerType: { type: "string", enum: ["choice", "blank", "list"] },
    value: {
      oneOf: [
        { type: "string" },
        { type: "array", items: { type: "string" } },
      ],
    } as JSONSchemaType<string | string[]>,
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    phase: { type: "string", enum: ["instruction", "suggestion"] },
  },
  required: ["widgetId", "answerType", "value", "confidence", "phase"],
  additionalProperties: false,
};

const ajv = new Ajv();
const validateWidgetAnswer = ajv.compile(widgetAnswerSchema);

// ---------------------------------------------------------------------------
// Fallback parser
// ---------------------------------------------------------------------------

/**
 * Attempt to extract a JSON object from a response that may be:
 * - Raw JSON string
 * - Markdown-fenced: ```json { ... } ```
 * - XML-wrapped: <json>{ ... }</json>  (some models do this occasionally)
 * - JSON with embedded newlines in string values (breaks JSON.parse)
 */
function parseFlexible(raw: string): unknown {
  const text = raw.trim();

  // 1. Try direct parse first (fast path)
  try {
    return JSON.parse(text);
  } catch (_) {
    // fall through
  }

  // 2. Strip markdown fences
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch (_) {
      // fall through
    }
  }

  // 3. Strip XML wrapper (<json>...</json> or <response>...</response>)
  const xmlWrapped = text.match(/<(?:json|response)>([\s\S]*?)<\/(?:json|response)>/i);
  if (xmlWrapped) {
    try {
      return JSON.parse(xmlWrapped[1].trim());
    } catch (_) {
      // fall through
    }
  }

  // 4. Strip embedded newlines inside string values — common LLM artifact
  // Replace \n inside quoted strings with a space before attempting parse
  const sanitized = text.replace(/"([^"]*)"/g, (_, inner) =>
    `"${inner.replace(/\n/g, " ").replace(/\r/g, "")}"`
  );
  try {
    return JSON.parse(sanitized);
  } catch (_) {
    // fall through
  }

  throw new Error(`Could not parse response as JSON. Raw: ${text.slice(0, 200)}`);
}

// ---------------------------------------------------------------------------
// Structured call with prefill
// ---------------------------------------------------------------------------

async function callWithStructuredOutput(
  client: Anthropic,
  systemPrompt: string,
  userMessage: string,
  widgetId: string
): Promise<WidgetAnswer> {
  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 512,
    system: systemPrompt,
    messages: [
      { role: "user", content: userMessage },
      // JSON PREFILL: seed the assistant turn with `{`
      // This exploits next-token prediction — the model completes a JSON object
      // rather than generating prose about a JSON object.
      // More reliable than prompt-only JSON instructions for production use.
      { role: "assistant", content: "{" },
    ],
  });

  // The response will be the rest of the JSON after the `{` we seeded.
  // Re-attach the opening brace before parsing.
  const rawContent = response.content[0];
  if (rawContent.type !== "text") {
    throw new Error("Unexpected response type: " + rawContent.type);
  }

  const rawJson = "{" + rawContent.text;

  // Multi-layer parse
  const parsed = parseFlexible(rawJson);

  // AJV schema validation
  if (!validateWidgetAnswer(parsed)) {
    const errors = ajv.errorsText(validateWidgetAnswer.errors);
    throw new Error(`Schema validation failed for widget ${widgetId}: ${errors}`);
  }

  // Per-type semantic validation (beyond schema)
  validateSemantics(parsed);

  return parsed;
}

// ---------------------------------------------------------------------------
// Semantic validation (schema-valid ≠ semantically valid)
// ---------------------------------------------------------------------------

function validateSemantics(answer: WidgetAnswer): void {
  if (answer.answerType === "list" && !Array.isArray(answer.value)) {
    throw new Error(
      `Widget ${answer.widgetId}: answerType is 'list' but value is not an array`
    );
  }
  if (
    (answer.answerType === "choice" || answer.answerType === "blank") &&
    typeof answer.value !== "string"
  ) {
    throw new Error(
      `Widget ${answer.widgetId}: answerType '${answer.answerType}' requires a string value`
    );
  }
  if (typeof answer.value === "string" && answer.value.trim() === "") {
    throw new Error(
      `Widget ${answer.widgetId}: value is empty string — model returned no answer`
    );
  }
}

// ---------------------------------------------------------------------------
// Usage example
// ---------------------------------------------------------------------------

async function example() {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

  const systemPrompt = `
You are a legal document analyzer. Given a document excerpt and a widget question,
extract the answer from the document.

Always respond with a valid JSON object matching this schema:
{
  "widgetId": string,
  "answerType": "choice" | "blank" | "list",
  "value": string | string[],
  "confidence": "high" | "medium" | "low",
  "phase": "instruction" | "suggestion"
}

Use phase "instruction" if the answer comes directly from the document.
Use phase "suggestion" if you are inferring a reasonable default.
  `.trim();

  const answer = await callWithStructuredOutput(
    client,
    systemPrompt,
    `Document: "The agreement shall terminate on December 31, 2025."
Widget ID: termination-date
Widget type: blank
Question: What is the termination date?`,
    "termination-date"
  );

  console.log(answer);
  // → { widgetId: 'termination-date', answerType: 'blank', value: 'December 31, 2025',
  //     confidence: 'high', phase: 'instruction' }
}
