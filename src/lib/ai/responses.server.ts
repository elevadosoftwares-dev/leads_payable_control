import { extractionSchema } from "../invoice-ai";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, Output, type ModelMessage } from "ai";

/** Structured invoice extraction through the OpenAI Responses API. Server-only (holds the API key). */
export function createResponsesCall(
  request: Request,
  config: { apiKey: string; model: string; baseURL?: string | undefined },
  messages: ModelMessage[],
  instructions?: string,
) {
  const provider = createOpenAI({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
  });
  const result = streamText({
    model: provider.responses(config.model),
    maxRetries: 1,
    output: Output.object({ schema: extractionSchema }),
    ...(instructions ? { instructions } : {}),
    messages,
    abortSignal: request.signal,
    providerOptions: { openai: { store: false } },
  });
  return { result };
}
