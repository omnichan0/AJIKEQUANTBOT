import { defineConfig } from "drizzle-kit";
import path from "path";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

const rawUrl = process.env.DATABASE_URL!;
// drizzle-kit needs sslmode in the URL itself; append if not already present
const dbUrl =
  rawUrl.includes("sslmode=") || rawUrl.includes("ssl=")
    ? rawUrl
    : rawUrl + (rawUrl.includes("?") ? "&" : "?") + "sslmode=require";

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  dbCredentials: {
    url: dbUrl,
  },
});
