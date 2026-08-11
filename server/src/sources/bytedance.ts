import { chromium, type Page } from "playwright-core";
import { config } from "../config.js";
import type { SourceJob } from "../types.js";

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function stringValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (isRecord(value)) {
    for (const key of ["zh_cn", "i18n", "name", "title", "label", "text", "value"]) {
      const candidate = value[key];
      if (typeof candidate === "string") return candidate.trim();
      if (isRecord(candidate)) {
        const nested = stringValue(candidate);
        if (nested) return nested;
      }
    }
  }
  return "";
}

function joined(value: unknown): string {
  if (Array.isArray(value)) return value.map(stringValue).filter(Boolean).join("、");
  return stringValue(value);
}

function first(record: JsonRecord, keys: string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
}

function findJobList(payload: unknown): JsonRecord[] | null {
  if (Array.isArray(payload) && payload.every(isRecord)) return payload;
  if (!isRecord(payload)) return null;
  for (const key of ["job_post_list", "job_list", "position_list", "positions", "list"]) {
    const value = payload[key];
    if (Array.isArray(value) && value.every(isRecord)) return value;
  }
  for (const key of ["data", "result"]) {
    const nested = findJobList(payload[key]);
    if (nested) return nested;
  }
  return null;
}

function findTotal(payload: unknown): number | null {
  if (!isRecord(payload)) return null;
  for (const key of ["count", "total", "total_count"]) {
    if (typeof payload[key] === "number") return payload[key];
  }
  for (const key of ["data", "result"]) {
    const nested = findTotal(payload[key]);
    if (nested !== null) return nested;
  }
  return null;
}

export function isTargetJob(raw: JsonRecord): boolean {
  const subject = JSON.stringify(first(raw, ["job_subject", "subject", "project"]));
  const recruitType = JSON.stringify(first(raw, ["recruit_type", "recruitment_type"]));
  return /2027|27届/.test(subject) &&
    /校招|校园|campus/i.test(`${subject} ${recruitType}`) &&
    /正式|regular/i.test(recruitType);
}

export function normalizeJob(raw: JsonRecord): SourceJob {
  const id = stringValue(first(raw, ["id", "job_post_id", "position_id", "job_id"]));
  const title = stringValue(first(raw, ["title", "job_title", "name"]));
  const project = joined(first(raw, [
    "recruitment_name", "recruitment", "job_subject", "subject_name", "subject", "project_name", "project",
  ]));
  const locations = first(raw, ["city_info", "city_list", "location_list", "locations", "location"]);
  const city = joined(locations) || stringValue(first(raw, ["city", "city_name"]));
  const category = joined(first(raw, [
    "job_category", "job_category_name", "category", "category_name", "job_type",
  ]));
  const businessUnit = joined(first(raw, [
    "business_unit", "business_unit_name", "department", "team", "brand_name",
  ]));
  const code = stringValue(first(raw, ["job_code", "code", "short_id"])) || null;
  const officialUrl = `https://jobs.bytedance.com/campus/position/${encodeURIComponent(id)}/detail`;
  if (!id || !title) throw new Error("官网职位缺少稳定 ID 或标题");
  if (new URL(officialUrl).hostname !== "jobs.bytedance.com") throw new Error("职位链接域名不合法");
  return {
    sourceJobId: id,
    code,
    title,
    city,
    category,
    businessUnit,
    description: stringValue(first(raw, ["description", "job_description"])) || null,
    requirements: stringValue(first(raw, ["requirement", "requirements", "job_requirement"])) || null,
    officialUrl,
    project: project || "2027 届校园招聘",
    sourceUpdatedAt: stringValue(first(raw, ["updated_at", "update_time"])) || null,
    rawPayload: raw,
  };
}

async function waitForJobs(page: Page) {
  const response = await page.waitForResponse(
    (candidate) =>
      /\/api\/v1\/search\/job\/posts/i.test(candidate.url()) &&
      candidate.request().method() !== "OPTIONS",
    { timeout: config.timeoutMs },
  );
  return response.json() as Promise<unknown>;
}

async function waitForFilters(page: Page) {
  const response = await page.waitForResponse(
    (candidate) => /\/api\/v1\/config\/job\/filters\/3/i.test(candidate.url()),
    { timeout: config.timeoutMs },
  );
  return response.json() as Promise<unknown>;
}

function targetSubjectNames(payload: unknown): string[] {
  if (!isRecord(payload) || !isRecord(payload.data)) return [];
  const subjects = payload.data.job_subject_list;
  if (!Array.isArray(subjects)) return [];
  return subjects.filter(isRecord).filter((subject) => {
    const name = stringValue(subject.name);
    const group = stringValue(subject.subject_group_info);
    return /2027|27届/.test(name) && /校招|校园/.test(name) && /正式|regular/i.test(group);
  }).map((subject) => stringValue(subject.name));
}

export async function fetchByteDanceJobs(): Promise<SourceJob[]> {
  const browser = await chromium.launch({
    executablePath: config.chromePath,
    headless: true,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
    ],
  });
  try {
    const context = await browser.newContext({ locale: "zh-CN", timezoneId: config.timezone });
    const page = await context.newPage();
    const filtersPromise = waitForFilters(page);
    const initialJobsPromise = waitForJobs(page);
    await page.goto(config.jobsUrl, { waitUntil: "domcontentloaded", timeout: config.timeoutMs });
    await initialJobsPromise;
    const subjectNames = targetSubjectNames(await filtersPromise);
    if (subjectNames.length === 0) throw new Error("官网筛选项中未找到 2027 届正式校招项目");

    let selectedPayload: unknown = null;
    for (const name of subjectNames) {
      const option = page.getByText(name, { exact: true }).first();
      if (await option.count() === 0) throw new Error(`官网页面缺少校招项目筛选项：${name}`);
      const jobsPromise = waitForJobs(page);
      await option.click();
      selectedPayload = await jobsPromise;
    }

    const firstPage = findJobList(selectedPayload);
    const expected = findTotal(selectedPayload);
    if (!firstPage || expected === null || firstPage.length === 0) {
      throw new Error("官网职位 API 响应结构不符合预期或返回零个职位");
    }
    const all: JsonRecord[] = [...firstPage];
    const pageSize = firstPage.length;
    const pageCount = Math.ceil(expected / pageSize);
    for (let pageNumber = 2; pageNumber <= pageCount; pageNumber++) {
      const links = page.locator("a.atsx-pagination-item-link");
      if (await links.count() === 0) throw new Error(`官网分页在第 ${pageNumber} 页前中断`);
      let list: JsonRecord[] | null = null;
      for (let attempt = 0; attempt < 3 && (!list || list.length === 0); attempt++) {
        if (attempt > 0) {
          const previousJobs = waitForJobs(page);
          await links.first().click();
          await previousJobs;
        }
        const jobsPromise = waitForJobs(page);
        await links.last().click();
        list = findJobList(await jobsPromise);
      }
      if (!list || list.length === 0) throw new Error(`官网第 ${pageNumber} 页连续三次响应为空`);
      all.push(...list);
    }

    const targets = all.filter(isTargetJob);
    const jobs = new Map<string, SourceJob>();
    for (const raw of targets) {
      const job = normalizeJob(raw);
      const existing = jobs.get(job.sourceJobId);
      if (existing && JSON.stringify(existing.rawPayload) !== JSON.stringify(job.rawPayload)) {
        throw new Error(`职位 ${job.sourceJobId} 在官网响应中存在冲突数据`);
      }
      jobs.set(job.sourceJobId, job);
    }
    if (jobs.size === 0) {
      throw new Error(`官网返回 ${all.length} 个职位，但未识别到 2027 届校园招聘职位`);
    }
    if (all.length !== expected) {
      throw new Error(`官网分页不完整：预期 ${expected}，实际 ${all.length}`);
    }
    return [...jobs.values()];
  } finally {
    await browser.close();
  }
}
