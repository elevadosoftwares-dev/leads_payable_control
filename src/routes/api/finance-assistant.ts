import { createFileRoute } from "@tanstack/react-router";
import { chatInputSchema, type ChatLine } from "@/lib/finance-ai";

// Streams the finance assistant's answer as one JSON line per event; signed-in users only
// (the session cookie is checked on the server).
export const Route = createFileRoute("/api/finance-assistant")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getSessionUser } = await import("@/server/auth.server");
        const { startAssistant, aiErrorMessage } = await import("@/lib/finance-ai.server");
        let user;
        try {
          user = await getSessionUser();
        } catch (error) {
          console.error("[finance-assistant]", error);
          return Response.json(
            { message: "The assistant is unavailable right now." },
            { status: 503 },
          );
        }
        if (!user) return Response.json({ message: "Please sign in again." }, { status: 401 });
        const input = chatInputSchema.safeParse(await request.json().catch(() => null));
        if (!input.success)
          return Response.json({ message: "That message could not be sent." }, { status: 400 });

        let result: Awaited<ReturnType<typeof startAssistant>>;
        try {
          result = await startAssistant(input.data.messages, request.signal);
        } catch (error) {
          return Response.json({ message: aiErrorMessage(error) }, { status: 502 });
        }
        const encoder = new TextEncoder();
        const line = (l: ChatLine) => encoder.encode(JSON.stringify(l) + "\n");
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              for await (const part of result.fullStream) {
                if (part.type === "text-delta")
                  controller.enqueue(line({ type: "delta", text: part.text }));
                else if (part.type === "error") throw part.error;
              }
              controller.enqueue(line({ type: "done" }));
            } catch (error) {
              controller.enqueue(line({ type: "error", message: aiErrorMessage(error) }));
            }
            controller.close();
          },
        });
        return new Response(body, {
          headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "no-store",
          },
        });
      },
    },
  },
});
