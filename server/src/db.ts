import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type { SourceJob, Trigger } from "./types.js";

export interface JobQuery {
  keyword?: string;
  city?: string;
  category?: string;
  date?: string;
  status?: "active" | "closed" | "all";
  page: number;
  pageSize: number;
}

export class Repository {
  readonly db: DatabaseSync;

  constructor(filename: string) {
    if (filename !== ":memory:") fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        source_job_id TEXT PRIMARY KEY, code TEXT, title TEXT NOT NULL, city TEXT NOT NULL,
        category TEXT NOT NULL, business_unit TEXT NOT NULL, description TEXT, requirements TEXT,
        official_url TEXT NOT NULL, project TEXT NOT NULL, source_updated_at TEXT,
        first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1, missing_count INTEGER NOT NULL DEFAULT 0,
        raw_payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, trigger TEXT NOT NULL, started_at TEXT NOT NULL,
        finished_at TEXT, status TEXT NOT NULL, fetched_count INTEGER DEFAULT 0,
        added_count INTEGER DEFAULT 0, updated_count INTEGER DEFAULT 0, missing_count INTEGER DEFAULT 0,
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS job_discoveries (
        job_id TEXT PRIMARY KEY REFERENCES jobs(source_job_id), run_id INTEGER NOT NULL REFERENCES sync_runs(id),
        discovered_at TEXT NOT NULL, is_baseline INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_jobs_filters ON jobs(active, city, category);
      CREATE INDEX IF NOT EXISTS idx_runs_started ON sync_runs(started_at DESC);
    `);
  }

  startRun(trigger: Trigger) {
    const result = this.db
      .prepare("INSERT INTO sync_runs(trigger, started_at, status) VALUES (?, ?, 'running')")
      .run(trigger, new Date().toISOString());
    return Number(result.lastInsertRowid);
  }

  failRun(runId: number, error: string) {
    this.db
      .prepare("UPDATE sync_runs SET status='failed', finished_at=?, error=? WHERE id=?")
      .run(new Date().toISOString(), error, runId);
  }

  activeCount() {
    return Number((this.db.prepare("SELECT COUNT(*) count FROM jobs WHERE active=1").get() as { count: number }).count);
  }

  applySnapshot(runId: number, jobs: SourceJob[], missingRunsToClose: number) {
    const now = new Date().toISOString();
    const previous = new Map(
      (this.db.prepare("SELECT source_job_id, raw_payload FROM jobs").all() as Array<{
        source_job_id: string;
        raw_payload: string;
      }>).map((row) => [row.source_job_id, row.raw_payload]),
    );
    const baseline = previous.size === 0;
    const seen = new Set(jobs.map((job) => job.sourceJobId));
    let added = 0;
    let updated = 0;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const insert = this.db.prepare(`
        INSERT INTO jobs(source_job_id, code, title, city, category, business_unit, description,
          requirements, official_url, project, source_updated_at, first_seen_at, last_seen_at,
          updated_at, active, missing_count, raw_payload)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
      `);
      const update = this.db.prepare(`
        UPDATE jobs SET code=?, title=?, city=?, category=?, business_unit=?, description=?,
          requirements=?, official_url=?, project=?, source_updated_at=?, last_seen_at=?, updated_at=?,
          active=1, missing_count=0, raw_payload=? WHERE source_job_id=?
      `);
      const discovery = this.db.prepare(
        "INSERT INTO job_discoveries(job_id, run_id, discovered_at, is_baseline) VALUES (?, ?, ?, ?)",
      );
      for (const job of jobs) {
        const raw = JSON.stringify(job.rawPayload);
        if (!previous.has(job.sourceJobId)) {
          insert.run(
            job.sourceJobId, job.code, job.title, job.city, job.category, job.businessUnit,
            job.description, job.requirements, job.officialUrl, job.project, job.sourceUpdatedAt,
            now, now, now, raw,
          );
          discovery.run(job.sourceJobId, runId, now, baseline ? 1 : 0);
          added++;
        } else {
          update.run(
            job.code, job.title, job.city, job.category, job.businessUnit, job.description,
            job.requirements, job.officialUrl, job.project, job.sourceUpdatedAt, now, now, raw,
            job.sourceJobId,
          );
          if (previous.get(job.sourceJobId) !== raw) updated++;
        }
      }
      const missingIds = [...previous.keys()].filter((id) => !seen.has(id));
      const markMissing = this.db.prepare(
        "UPDATE jobs SET missing_count=missing_count+1, active=CASE WHEN missing_count+1>=? THEN 0 ELSE active END, updated_at=? WHERE source_job_id=?",
      );
      for (const id of missingIds) markMissing.run(missingRunsToClose, now, id);
      this.db.prepare(`
        UPDATE sync_runs SET status='success', finished_at=?, fetched_count=?, added_count=?,
          updated_count=?, missing_count=? WHERE id=?
      `).run(now, jobs.length, baseline ? 0 : added, updated, missingIds.length, runId);
      this.db.exec("COMMIT");
      return { added: baseline ? 0 : added, updated, missing: missingIds.length };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  stats() {
    const counts = this.db.prepare(`
      SELECT COUNT(*) total,
        SUM(CASE WHEN active=1 THEN 1 ELSE 0 END) active,
        SUM(CASE WHEN source_job_id IN (
          SELECT job_id FROM job_discoveries WHERE is_baseline=0
          AND date(discovered_at, '+8 hours')=date('now', '+8 hours')
        ) THEN 1 ELSE 0 END) today_added
      FROM jobs
    `).get() as { total: number; active: number; today_added: number };
    const lastSuccess = this.db.prepare(
      "SELECT finished_at FROM sync_runs WHERE status='success' ORDER BY id DESC LIMIT 1",
    ).get() as { finished_at: string } | undefined;
    const lastFailure = this.db.prepare(
      "SELECT finished_at, error FROM sync_runs WHERE status='failed' ORDER BY id DESC LIMIT 1",
    ).get() as { finished_at: string; error: string } | undefined;
    return {
      total: counts.total ?? 0,
      active: counts.active ?? 0,
      todayAdded: counts.today_added ?? 0,
      lastSuccessAt: lastSuccess?.finished_at ?? null,
      lastFailure: lastFailure ?? null,
    };
  }

  jobs(query: JobQuery) {
    const where: string[] = [];
    const params: Array<string | number | null> = [];
    if (query.keyword) {
      where.push("(title LIKE ? OR business_unit LIKE ? OR description LIKE ?)");
      const value = `%${query.keyword}%`;
      params.push(value, value, value);
    }
    if (query.city) { where.push("city=?"); params.push(query.city); }
    if (query.category) { where.push("category=?"); params.push(query.category); }
    if (query.date) {
      where.push("source_job_id IN (SELECT job_id FROM job_discoveries WHERE date(discovered_at, '+8 hours')=?)");
      params.push(query.date);
    }
    if (query.status !== "all") { where.push("active=?"); params.push(query.status === "active" ? 1 : 0); }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = Number((this.db.prepare(`SELECT COUNT(*) count FROM jobs ${clause}`).get(...params) as { count: number }).count);
    const rows = this.db.prepare(`
      SELECT source_job_id sourceJobId, code, title, city, category, business_unit businessUnit,
        official_url officialUrl, project, first_seen_at firstSeenAt, last_seen_at lastSeenAt,
        active, missing_count missingCount,
        EXISTS(SELECT 1 FROM job_discoveries d WHERE d.job_id=jobs.source_job_id
          AND d.is_baseline=0 AND date(d.discovered_at, '+8 hours')=date('now', '+8 hours')) isNew
      FROM jobs ${clause} ORDER BY active DESC, first_seen_at DESC, source_job_id
      LIMIT ? OFFSET ?
    `).all(...params, query.pageSize, (query.page - 1) * query.pageSize);
    return { items: rows, total, page: query.page, pageSize: query.pageSize, pages: Math.ceil(total / query.pageSize) };
  }

  job(id: string) {
    return this.db.prepare(`
      SELECT source_job_id sourceJobId, code, title, city, category, business_unit businessUnit,
        description, requirements, official_url officialUrl, project,
        source_updated_at sourceUpdatedAt, first_seen_at firstSeenAt, last_seen_at lastSeenAt,
        active, missing_count missingCount
      FROM jobs WHERE source_job_id=?
    `).get(id);
  }

  filters() {
    const cities = (this.db.prepare("SELECT DISTINCT city value FROM jobs WHERE active=1 AND city<>'' ORDER BY city").all() as Array<{ value: string }>).map((x) => x.value);
    const categories = (this.db.prepare("SELECT DISTINCT category value FROM jobs WHERE active=1 AND category<>'' ORDER BY category").all() as Array<{ value: string }>).map((x) => x.value);
    return { cities, categories };
  }

  history(limit = 30) {
    const runs = this.db.prepare("SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?").all(limit);
    const daily = this.db.prepare(`
      SELECT date(discovered_at, '+8 hours') date, COUNT(*) count FROM job_discoveries
      WHERE is_baseline=0 GROUP BY date ORDER BY date DESC LIMIT 30
    `).all();
    return { runs, daily };
  }

  close() {
    this.db.close();
  }
}
