import { config } from "./config.js";
import type { Repository } from "./db.js";
import { fetchByteDanceJobs } from "./sources/bytedance.js";
import type { CurrentSync, SourceJob, SyncResult, Trigger } from "./types.js";

type Fetcher = () => Promise<SourceJob[]>;

export class SyncService {
  private current: CurrentSync = { running: false };

  constructor(
    private readonly repository: Repository,
    private readonly fetcher: Fetcher = fetchByteDanceJobs,
  ) {}

  status(): CurrentSync {
    return { ...this.current };
  }

  async run(trigger: Trigger): Promise<SyncResult> {
    if (this.current.running) {
      throw Object.assign(new Error("已有检测任务正在运行"), { code: "SYNC_IN_PROGRESS" });
    }
    this.current = { running: true, trigger, startedAt: new Date().toISOString() };
    const runId = this.repository.startRun(trigger);
    try {
      const jobs = await this.fetcher();
      const previousCount = this.repository.activeCount();
      if (jobs.length === 0) throw new Error("官网返回零个目标岗位");
      if (
        previousCount > 0 &&
        jobs.length < previousCount * (1 - config.dropThreshold)
      ) {
        throw new Error(
          `异常熔断：岗位数由 ${previousCount} 降至 ${jobs.length}，超过阈值 ${Math.round(config.dropThreshold * 100)}%`,
        );
      }
      const counts = this.repository.applySnapshot(runId, jobs, config.missingRunsToClose);
      return { runId, status: "success", fetched: jobs.length, ...counts };
    } catch (error) {
      const message = error instanceof Error ? error.message : "未知同步错误";
      this.repository.failRun(runId, message);
      return { runId, status: "failed", fetched: 0, added: 0, updated: 0, missing: 0, error: message };
    } finally {
      this.current = { running: false };
    }
  }
}
