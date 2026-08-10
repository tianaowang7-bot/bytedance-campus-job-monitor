import { describe, expect, it } from "vitest";
import { queryStaticJobs, type Job, type StaticData } from "./static-data";

const makeJob = (id: string, overrides: Partial<Job> = {}): Job => ({
  sourceJobId: id,
  code: null,
  title: `岗位 ${id}`,
  city: "北京",
  category: "研发",
  businessUnit: "抖音",
  officialUrl: `https://jobs.bytedance.com/campus/position/${id}/detail`,
  project: "2027 届校园招聘",
  firstSeenAt: "2026-08-10T00:00:00.000Z",
  active: 1,
  missingCount: 0,
  isNew: 0,
  discoveryDate: null,
  ...overrides,
});

const data: StaticData = {
  schemaVersion: 1,
  generatedAt: "2026-08-10T00:00:00.000Z",
  stats: { total: 3, active: 3, todayAdded: 1, lastSuccessAt: null, lastFailure: null },
  history: { runs: [], daily: [] },
  filters: { cities: ["上海", "北京"], categories: ["产品", "研发"] },
  jobs: [
    makeJob("1", { title: "后端工程师", discoveryDate: "2026-08-10" }),
    makeJob("2", { city: "上海", category: "产品", title: "产品经理" }),
    makeJob("3", { title: "前端工程师" }),
  ],
};

describe("静态岗位查询", () => {
  it("在浏览器端组合搜索、筛选与分页", () => {
    expect(queryStaticJobs(data, { page: 1, keyword: "工程师", city: "北京", pageSize: 1 }))
      .toMatchObject({ total: 2, pages: 2, items: [{ sourceJobId: "1" }] });
    expect(queryStaticJobs(data, { page: 1, category: "产品" }).items[0].sourceJobId).toBe("2");
    expect(queryStaticJobs(data, { page: 1, date: "2026-08-10" }).items[0].sourceJobId).toBe("1");
  });
});
