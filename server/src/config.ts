import "dotenv/config";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");

export const config = {
  port: Number(process.env.PORT ?? 4100),
  databasePath: path.resolve(root, process.env.DATABASE_PATH ?? "server/data/jobs.db"),
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
  chromePath:
    process.env.CHROME_EXECUTABLE_PATH ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  jobsUrl: process.env.BYTEDANCE_JOBS_URL ?? "https://jobs.bytedance.com/campus/position",
  syncCron: process.env.SYNC_CRON ?? "0 9,18 * * *",
  timezone: process.env.SYNC_TIMEZONE ?? "Asia/Shanghai",
  timeoutMs: Number(process.env.REQUEST_TIMEOUT_MS ?? 120_000),
  dropThreshold: Number(process.env.DROP_THRESHOLD ?? 0.45),
  missingRunsToClose: Number(process.env.MISSING_RUNS_TO_CLOSE ?? 3),
};
