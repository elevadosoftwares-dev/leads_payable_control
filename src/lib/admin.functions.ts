import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth-middleware";

export type AppUser = {
  id: string;
  email: string;
  full_name: string;
  created_at: string;
  isAdmin: boolean;
};

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async (): Promise<AppUser[]> => {
    const { request, lowerId } = await import("@/server/db.server");
    const req = await request();
    const { recordset } = await req.query<{
      id: string;
      email: string;
      full_name: string;
      created_at: Date;
      is_admin: boolean;
    }>(`SELECT id, email, full_name, created_at, is_admin FROM dbo.users ORDER BY created_at`);
    return recordset.map((u) => ({
      id: lowerId(u.id),
      email: u.email,
      full_name: u.full_name,
      created_at: u.created_at.toISOString(),
      isAdmin: u.is_admin,
    }));
  });

export const createAppUser = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator((d: { email: string; password: string; fullName: string; role: "admin" | "user" }) => {
    if (!/^\S+@\S+\.\S+$/.test(d?.email ?? "")) throw new Error("Enter a valid email");
    if ((d.password ?? "").length < 8) throw new Error("Password must be at least 8 characters");
    if (d.role !== "admin" && d.role !== "user") throw new Error("Invalid role");
    return {
      email: d.email.trim().toLowerCase(),
      password: d.password,
      fullName: (d.fullName ?? "").trim().slice(0, 100),
      role: d.role,
    };
  })
  .handler(async ({ data }) => {
    const { request, sql, isDuplicateKeyError, lowerId } = await import("@/server/db.server");
    const { hashPassword } = await import("@/server/crypto.server");
    const req = await request();
    try {
      const { recordset } = await req
        .input("email", sql.NVarChar(320), data.email)
        .input("full_name", sql.NVarChar(100), data.fullName)
        .input("password_hash", sql.NVarChar(256), await hashPassword(data.password))
        .input("is_admin", sql.Bit, data.role === "admin")
        .query<{ id: string }>(
          `INSERT INTO dbo.users (email, full_name, password_hash, is_admin)
           OUTPUT inserted.id VALUES (@email, @full_name, @password_hash, @is_admin)`,
        );
      return { id: lowerId(recordset[0]!.id) };
    } catch (error) {
      if (isDuplicateKeyError(error))
        throw new Error("A user with this email address has already been registered");
      throw error;
    }
  });

const userIdSchema = z.object({ userId: z.string().uuid() });

export const deleteAppUser = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator((d: { userId: string }) => userIdSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (data.userId.toLowerCase() === context.user.userId)
      throw new Error("You can't delete your own account");
    const { request, sql } = await import("@/server/db.server");
    const req = await request();
    // Invoices, suppliers and approval history keep the user's id and name snapshot.
    await req
      .input("id", sql.UniqueIdentifier, data.userId)
      .query(`DELETE FROM dbo.users WHERE id = @id`);
    return { ok: true };
  });

/** Admin sets a new password for another user; that user is signed out everywhere. */
export const setAppUserPassword = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator((d: { userId: string; password: string }) =>
    z
      .object({
        userId: z.string().uuid(),
        password: z.string().min(8, "Password must be at least 8 characters").max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { request } = await import("@/server/db.server");
    const { hashPassword } = await import("@/server/crypto.server");
    const { setPassword } = await import("@/server/password-reset.server");
    await setPassword(await request(), data.userId, await hashPassword(data.password));
    return { ok: true };
  });

export const setAppUserRole = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .validator((d: { userId: string; admin: boolean }) =>
    z.object({ userId: z.string().uuid(), admin: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.userId.toLowerCase() === context.user.userId)
      throw new Error("You can't change your own role");
    const { request, sql } = await import("@/server/db.server");
    const req = await request();
    await req
      .input("id", sql.UniqueIdentifier, data.userId)
      .input("is_admin", sql.Bit, data.admin)
      .query(`UPDATE dbo.users SET is_admin = @is_admin WHERE id = @id`);
    return { ok: true };
  });
