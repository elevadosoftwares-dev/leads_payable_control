// Password recovery: one-time reset links sent by email over SMTP (configured in .env).
// Without SMTP, users ask an admin, who sets a new password on the Users page.
import { lowerId, request, sql, withTransaction } from "./db.server";
import { hashPassword, newSessionToken, sha256Hex } from "./crypto.server";

const TOKEN_MINUTES = 60;
/** At most one reset email per account in this window, so the form cannot be used to spam. */
const RESEND_SECONDS = 60;

export function emailResetEnabled(): boolean {
  return !!process.env["SMTP_HOST"] && !!process.env["SMTP_FROM"];
}

async function sendResetEmail(to: string, name: string, link: string) {
  const nodemailer = await import("nodemailer");
  const port = Number(process.env["SMTP_PORT"] || 587);
  const transport = nodemailer.createTransport({
    host: process.env["SMTP_HOST"],
    port,
    secure: process.env["SMTP_SECURE"] ? process.env["SMTP_SECURE"] === "true" : port === 465,
    ...(process.env["SMTP_USER"]
      ? { auth: { user: process.env["SMTP_USER"], pass: process.env["SMTP_PASSWORD"] ?? "" } }
      : {}),
  });
  const greeting = name ? `Hello ${name},` : "Hello,";
  await transport.sendMail({
    from: process.env["SMTP_FROM"],
    to,
    subject: "Reset your Payable Control password",
    text: `${greeting}\n\nSomeone asked to reset the password for your Payable Control account. To choose a new password, open this link within ${TOKEN_MINUTES} minutes:\n\n${link}\n\nIf you did not ask for this, ignore this email; your password stays the same.\n`,
    html: `<p>${escapeHtml(greeting)}</p><p>Someone asked to reset the password for your Payable Control account. To choose a new password, open this link within ${TOKEN_MINUTES} minutes:</p><p><a href="${escapeHtml(link)}">Reset my password</a></p><p>If you did not ask for this, ignore this email; your password stays the same.</p>`,
  });
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Emails a reset link if the address belongs to a user. Always resolves the same way for unknown
 * addresses, so the form does not reveal which emails have accounts.
 */
export async function requestPasswordReset(email: string, origin: string): Promise<void> {
  if (!emailResetEnabled()) throw new Error("Password reset by email is not set up.");
  const { recordset } = await (
    await request()
  )
    .input("email", sql.NVarChar(320), email)
    .input("resend", sql.Int, RESEND_SECONDS)
    .query<{ id: string; full_name: string; recent: number }>(
      `SELECT u.id, u.full_name,
              (SELECT COUNT(*) FROM dbo.password_resets r
                WHERE r.user_id = u.id AND r.created_at > DATEADD(SECOND, -@resend, SYSUTCDATETIME())) AS recent
         FROM dbo.users u WHERE u.email = @email`,
    );
  const user = recordset[0];
  if (!user || user.recent > 0) return;

  const token = newSessionToken();
  await (
    await request()
  )
    .input("token_hash", sql.Char(64), sha256Hex(token))
    .input("user_id", sql.UniqueIdentifier, user.id)
    .input("minutes", sql.Int, TOKEN_MINUTES)
    .query(
      `DELETE FROM dbo.password_resets WHERE expires_at < SYSUTCDATETIME() OR used_at IS NOT NULL;
       INSERT INTO dbo.password_resets (token_hash, user_id, expires_at)
       VALUES (@token_hash, @user_id, DATEADD(MINUTE, @minutes, SYSUTCDATETIME()));`,
    );
  // The token is in the URL fragment, so it is never sent to the server in logs or Referer headers.
  const link = `${origin.replace(/\/+$/, "")}/reset-password#token=${encodeURIComponent(token)}`;
  try {
    await sendResetEmail(email, user.full_name, link);
  } catch (error) {
    console.error("[password-reset] Could not send the reset email:", error);
    throw new Error("Unable to send a reset link. Please try again later.");
  }
}

const VALID_TOKEN = `token_hash = @token_hash AND used_at IS NULL AND expires_at > SYSUTCDATETIME()`;

export async function isResetTokenValid(token: string): Promise<boolean> {
  const { recordset } = await (
    await request()
  )
    .input("token_hash", sql.Char(64), sha256Hex(token))
    .query(`SELECT 1 AS ok FROM dbo.password_resets WHERE ${VALID_TOKEN}`);
  return recordset.length > 0;
}

/** Sets the new password, uses up the link and signs the user out everywhere. */
export async function resetPasswordWithToken(token: string, password: string): Promise<void> {
  const passwordHash = await hashPassword(password);
  await withTransaction(async (tx) => {
    const { recordset } = await new sql.Request(tx)
      .input("token_hash", sql.Char(64), sha256Hex(token))
      .query<{ user_id: string }>(
        `UPDATE dbo.password_resets WITH (UPDLOCK, ROWLOCK) SET used_at = SYSUTCDATETIME()
         OUTPUT inserted.user_id WHERE ${VALID_TOKEN}`,
      );
    const userId = recordset[0]?.user_id;
    if (!userId) throw new Error("This reset link is invalid or has expired. Request a new link.");
    await setPassword(new sql.Request(tx), lowerId(userId), passwordHash);
  });
}

/** Changes a user's password and ends all of their sessions and outstanding reset links. */
export async function setPassword(req: sql.Request, userId: string, passwordHash: string) {
  const { recordset } = await req
    .input("user_id", sql.UniqueIdentifier, userId)
    .input("password_hash", sql.NVarChar(256), passwordHash)
    .query(
      `UPDATE dbo.users SET password_hash = @password_hash OUTPUT inserted.id WHERE id = @user_id;
       DELETE FROM dbo.sessions WHERE user_id = @user_id;
       DELETE FROM dbo.password_resets WHERE user_id = @user_id AND used_at IS NULL;`,
    );
  if (!recordset.length) throw new Error("User not found");
}
