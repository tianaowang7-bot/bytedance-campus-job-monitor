import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Repository } from "./db.js";

const runSchema = z.object({
  id: z.number().int(),
  trigger: z.string(),
  started_at: z.string(),
  finished_at: z.string().nullish(),
  status: z.string(),
  fetched_count: z.number().default(0),
  added_count: z.number().default(0),
  updated_count: z.number().default(0),
  missing_count: z.number().default(0),
  error: z.string().nullish(),
});

const jobSchema = z.object({
  sourceJobId: z.string().min(1),
  code: z.string().nullable(),
  title: z.string(),
  city: z.string(),
  category: z.string(),
  businessUnit: z.string(),
  officialUrl: z.string().url(),
  project: z.string(),
  firstSeenAt: z.string(),
  active: z.number().int().min(0).max(1),
  missingCount: z.number().int().min(0),
  isNew: z.number().int().min(0).max(1),
  discoveryDate: z.string().nullable(),
});

export const staticDataSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  stats: z.object({
    total: z.number(),
    active: z.number(),
    todayAdded: z.number(),
    lastSuccessAt: z.string().nullable(),
    lastFailure: z.object({ finished_at: z.string(), error: z.string() }).nullable(),
  }),
  history: z.object({
    runs: z.array(runSchema),
    daily: z.array(z.object({ date: z.string(), count: z.number() })),
  }),
  filters: z.object({
    cities: z.array(z.string()),
    categories: z.array(z.string()),
  }),
  jobs: z.array(jobSchema),
});

export type StaticData = z.infer<typeof staticDataSchema>;

export function createStaticData(repository: Repository): StaticData {
  const jobs = repository.db.prepare(`
    SELECT source_job_id sourceJobId, code, title, city, category,
      business_unit businessUnit, official_url officialUrl, project,
      first_seen_at firstSeenAt, active, missing_count missingCount,
      EXISTS(
        SELECT 1 FROM job_discoveries d WHERE d.job_id=jobs.source_job_id
        AND d.is_baseline=0 AND date(d.discovered_at, '+8 hours')=date('now', '+8 hours')
      ) isNew,
      (
        SELECT date(d.discovered_at, '+8 hours') FROM job_discoveries d
        WHERE d.job_id=jobs.source_job_id AND d.is_baseline=0 LIMIT 1
      ) discoveryDate
    FROM jobs
    ORDER BY active DESC, first_seen_at DESC, source_job_id
  `).all();
  return staticDataSchema.parse({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    stats: repository.stats(),
    history: repository.history(30),
    filters: repository.filters(),
    jobs,
  });
}

export function writeStaticData(repository: Repository, filename: string) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, `${JSON.stringify(createStaticData(repository))}\n`, "utf8");
}

export function restoreStaticData(repository: Repository, input: unknown) {
  const data = staticDataSchema.parse(input);
  const count = repository.db.prepare("SELECT COUNT(*) count FROM jobs").get() as { count: number };
  if (count.count > 0) throw new Error("仅允许向空数据库恢复静态基线");

  repository.db.exec("BEGIN IMMEDIATE");
  try {
    const insertRun = repository.db.prepare(`
      INSERT INTO sync_runs(
        id, trigger, started_at, finished_at, status, fetched_count,
        added_count, updated_count, missing_count, error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const run of [...data.history.runs].reverse()) {
      insertRun.run(
        run.id, run.trigger, run.started_at, run.finished_at ?? null, run.status,
        run.fetched_count, run.added_count, run.updated_count, run.missing_count, run.error ?? null,
      );
    }
    let baselineRun = repository.db.prepare("SELECT id FROM sync_runs ORDER BY id LIMIT 1").get() as
      { id: number } | undefined;
    if (!baselineRun) {
      const result = repository.db.prepare(`
        INSERT INTO sync_runs(trigger, started_at, finished_at, status, fetched_count, added_count)
        VALUES ('initial', ?, ?, 'success', ?, 0)
      `).run(data.generatedAt, data.generatedAt, data.jobs.length);
      baselineRun = { id: Number(result.lastInsertRowid) };
    }

    const insertJob = repository.db.prepare(`
      INSERT INTO jobs(
        source_job_id, code, title, city, category, business_unit, description,
        requirements, official_url, project, source_updated_at, first_seen_at,
        last_seen_at, updated_at, active, missing_count, raw_payload
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
    `);
    const insertDiscovery = repository.db.prepare(`
      INSERT INTO job_discoveries(job_id, run_id, discovered_at, is_baseline)
      VALUES (?, ?, ?, ?)
    `);
    for (const job of data.jobs) {
      insertJob.run(
        job.sourceJobId, job.code, job.title, job.city, job.category, job.businessUnit,
        job.officialUrl, job.project, job.firstSeenAt, data.generatedAt, data.generatedAt,
        job.active, job.missingCount, JSON.stringify(job),
      );
      const discoveredAt = job.discoveryDate
        ? `${job.discoveryDate}T00:00:00+08:00`
        : job.firstSeenAt;
      insertDiscovery.run(job.sourceJobId, baselineRun.id, discoveredAt, job.discoveryDate ? 0 : 1);
    }
    repository.db.exec("COMMIT");
  } catch (error) {
    repository.db.exec("ROLLBACK");
    throw error;
  }
}
