import cors from "cors";
import express from "express";
import { z } from "zod";
import { config } from "./config.js";
import type { Repository } from "./db.js";
import type { SyncService } from "./sync.js";

const querySchema = z.object({
  keyword: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(["active", "closed", "all"]).default("active"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function createApp(repository: Repository, sync: SyncService) {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.clientOrigin }));
  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ ok: true, service: "campus-job-monitor" });
  });

  app.get("/api/stats", (_request, response) => {
    response.json({ ...repository.stats(), sync: sync.status() });
  });

  app.get("/api/jobs", (request, response) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      response.status(400).json({ code: "INVALID_QUERY", message: "筛选参数不合法", issues: parsed.error.issues });
      return;
    }
    response.json(repository.jobs(parsed.data));
  });

  app.get("/api/jobs/:id", (request, response) => {
    const job = repository.job(request.params.id);
    if (!job) {
      response.status(404).json({ code: "JOB_NOT_FOUND", message: "未找到该岗位" });
      return;
    }
    response.json(job);
  });

  app.get("/api/history", (request, response) => {
    const limit = z.coerce.number().int().min(1).max(100).catch(30).parse(request.query.limit);
    response.json(repository.history(limit));
  });

  app.get("/api/filters", (_request, response) => {
    response.json(repository.filters());
  });

  app.get("/api/sync/current", (_request, response) => {
    response.json(sync.status());
  });

  app.post("/api/sync", (_request, response) => {
    if (sync.status().running) {
      response.status(409).json({ code: "SYNC_IN_PROGRESS", message: "已有检测任务正在运行", sync: sync.status() });
      return;
    }
    void sync.run("manual");
    response.status(202).json({ message: "检测已开始", sync: sync.status() });
  });

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    console.error(error);
    response.status(500).json({ code: "INTERNAL_ERROR", message: "服务暂时不可用" });
  });
  return app;
}
