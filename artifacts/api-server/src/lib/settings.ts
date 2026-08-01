
import { db } from "@workspace/db";

export async function getSettingRaw(key: string): Promise<string | null> {
  try {
    const row = await db.query.usersTable?.findFirst?.({ where: (s: any, { eq }: any) => eq(s.key, key) });
    return (row as any)?.value ?? null;
  } catch { return null; }
}

export async function setSettingRaw(key: string, value: string): Promise<void> {
  try {
    await (db.execute as any)?.(`INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2`, [key, value]);
  } catch { /* ignore */ }
}
