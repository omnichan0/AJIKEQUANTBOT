export function isAdminId(telegramId: number): boolean {
  const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
  return !!adminId && Number(adminId) === telegramId;
}
