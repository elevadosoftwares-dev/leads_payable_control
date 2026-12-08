// OpenAI access for the AI features. Server-only: holds the API key from .env.
import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, NoObjectGeneratedError } from "ai";

const DEFAULT_MODEL = "gpt-4.1-mini";

export class AiNotConfiguredError extends Error {
  constructor() {
    super("AI is not configured. Set OPENAI_API_KEY in .env to use AI features.");
    this.name = "AiNotConfiguredError";
  }
}

/**
 * The language model for the AI features. OPENAI_CHAT_MODEL (assistant, review, payments,
 * summaries) falls back to OPENAI_MODEL, then to gpt-4.1-mini.
 */
export function chatModel() {
  const apiKey = process.env["OPENAI_API_KEY"];
  if (!apiKey) throw new AiNotConfiguredError();
  const baseURL = process.env["OPENAI_BASE_URL"];
  const provider = createOpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
  const model = process.env["OPENAI_CHAT_MODEL"] || process.env["OPENAI_MODEL"] || DEFAULT_MODEL;
  return provider.responses(model);
}

/** A message that is safe to show the user; details go to the server log only. */
export function aiErrorMessage(error: unknown): string {
  if (error instanceof AiNotConfiguredError) return error.message;
  if (error instanceof Error && error.name === "AbortError") return "Stopped.";
  if (APICallError.isInstance(error)) {
    console.error("[ai]", error.statusCode, error.message);
    if (error.statusCode === 401)
      return "The OpenAI API key was rejected. Check OPENAI_API_KEY in .env.";
    if (error.statusCode === 429)
      return "AI is busy or out of credit right now. Please try again in a moment.";
    return "AI is unavailable right now. Please try again later.";
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    console.error("[ai] no structured output", error.message);
    return "AI returned an unreadable answer. Please try again.";
  }
  console.error("[ai]", error);
  return "Something went wrong. Please try again.";
}
