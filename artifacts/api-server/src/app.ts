import express, { type Express, type Request, type Response } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "path";
import fs from "fs";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Health endpoint (for watchdog + Replit deployment checks) ─────────────────
app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    uptime: process.uptime(),
    memory: Math.round(process.memoryUsage().rss / 1024 / 1024) + "MB",
    timestamp: new Date().toISOString(),
  });
});

// ── API routes ────────────────────────────────────────────────────────────────
app.use("/api", router);

// Clean 404 for any /api/* path that fell through the router.
// This prevents the SPA fallback from returning index.html for unmatched API calls.
app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: "Not found" });
});

// ── Mini-app static assets (production) ──────────────────────────────────────
// In dev, the Vite dev server (artifacts/ajike-miniapp workflow) handles this.
// In production (Replit), Express serves the Vite build output directly so we
// need only one process and one port.
const miniAppDist = path.join(process.cwd(), "artifacts/ajike-miniapp/dist/public");
if (fs.existsSync(miniAppDist)) {
  // Serve JS, CSS, images, etc.
  app.use(express.static(miniAppDist));

  // SPA fallback — wouter does client-side routing so any unmatched URL should
  // return index.html with 200 and let the React app handle it.
  app.use((_req: Request, res: Response) => {
    res.sendFile(path.join(miniAppDist, "index.html"));
  });
}

export default app;
