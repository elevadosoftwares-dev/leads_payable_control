import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const tokenSchema = z.string().min(20).max(200);

/** Whether reset links can be emailed (SMTP configured); otherwise users ask an admin. */
export const getRecoveryOptions = createServerFn({ method: "GET" }).handler(async () => {
  const { emailResetEnabled } = await import("@/server/password-reset.server");
  return { email: emailResetEnabled() };
});

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator((input: { email: string }) =>
    z.object({ email: z.string().trim().toLowerCase().email().max(320) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { requestPasswordReset: send } = await import("@/server/password-reset.server");
    // APP_URL is the site's public address. Set it in production so links never depend on the
    // request's Host header.
    const origin = process.env["APP_URL"] || new URL(getRequest().url).origin;
    await send(data.email, origin);
    return { ok: true };
  });

export const checkResetToken = createServerFn({ method: "POST" })
  .validator((input: { token: string }) => z.object({ token: tokenSchema }).parse(input))
  .handler(async ({ data }) => {
    const { isResetTokenValid } = await import("@/server/password-reset.server");
    return { valid: await isResetTokenValid(data.token) };
  });

export const resetPassword = createServerFn({ method: "POST" })
  .validator((input: { token: string; password: string }) =>
    z
      .object({
        token: tokenSchema,
        password: z.string().min(8, "Use at least 8 characters.").max(200),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { resetPasswordWithToken } = await import("@/server/password-reset.server");
    await resetPasswordWithToken(data.token, data.password);
    return { ok: true };
  });
