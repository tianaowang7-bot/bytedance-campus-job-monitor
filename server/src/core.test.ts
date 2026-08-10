import { describe, expect, it } from "vitest";
import request from "supertest";
import { Repository } from "./db.js";
import { SyncService } from "./sync.js";
import { createApp } from "./app.js";
import { isTargetJob, normalizeJob } from "./sources/bytedance.js";
import { createStaticData, restoreStaticData } from "./static-data.js";
import type { SourceJob } from "./types.js";

const raw = {
  id: "123",
  title: "后端研发工程师",
  city_info: [{ name: "北京" }],
  job_category: { name: "研发" },
  job_subject: { name: { zh_cn: "2027 届校园招聘" } },
  recruit_type: { name: "正式", parent: { name: "校招" } },
};

const job = (id: string, title = `岗位 ${id}`): SourceJob => ({
  ...normalizeJob({ ...raw, id, title }),
  rawPayload: { ...raw, id, title },
});

describe("职位标准化与范围", () => {
  it("只识别 2027 校招并生成官网链接", () => {
    expect(isTargetJob(raw)).toBe(true);
    expect(isTargetJob({ ...raw, job_subject: { name: { zh_cn: "2026 届校园招聘" } } })).toBe(false);
    const normalized = normalizeJob(raw);
    expect(normalized.sourceJobId).toBe("123");
    expect(normalized.city).toBe("北京");
    expect(normalized.officialUrl).toBe("https://jobs.bytedance.com/campus/position/123/detail");
  });
});

describe("同步差分", () => {
  it("首次建立基线，第二次只记录新增，并保护缺失岗位", async () => {
    const repository = new Repository(":memory:");
    let snapshot = [job("1"), job("2")];
    const sync = new SyncService(repository, async () => snapshot);

    const first = await sync.run("initial");
    expect(first.added).toBe(0);
    expect(repository.stats().todayAdded).toBe(0);

    snapshot = [job("1", "岗位 1 更新"), job("2"), job("3")];
    const second = await sync.run("manual");
    expect(second.added).toBe(1);
    expect(second.updated).toBe(1);
    expect(repository.stats().todayAdded).toBe(1);

    snapshot = [job("1", "岗位 1 更新"), job("3")];
    const third = await sync.run("manual");
    expect(third.missing).toBe(1);
    expect(repository.job("2")).toMatchObject({ active: 1, missingCount: 1 });
    repository.close();
  });

  it("失败同步不覆盖现有快照", async () => {
    const repository = new Repository(":memory:");
    const good = new SyncService(repository, async () => [job("1")]);
    await good.run("initial");
    const failing = new SyncService(repository, async () => { throw new Error("官网超时"); });
    const result = await failing.run("manual");
    expect(result.status).toBe("failed");
    expect(repository.stats().active).toBe(1);
    repository.close();
  });
});

describe("静态数据", () => {
  it("导出公开字段，并可恢复下一次同步所需的基线", async () => {
    const source = new Repository(":memory:");
    await new SyncService(source, async () => [job("1"), job("2")]).run("initial");
    const data = createStaticData(source);
    expect(data.jobs).toHaveLength(2);
    expect(JSON.stringify(data)).not.toContain("rawPayload");

    const restored = new Repository(":memory:");
    restoreStaticData(restored, data);
    const result = await new SyncService(restored, async () => [job("1"), job("2"), job("3")]).run("scheduled");
    expect(result).toMatchObject({ status: "success", added: 1 });
    expect(restored.stats().active).toBe(3);
    source.close();
    restored.close();
  });
});

describe("API", () => {
  it("校验分页参数，并阻止并发手动同步", async () => {
    const repository = new Repository(":memory:");
    let release!: () => void;
    const sync = new SyncService(repository, () => new Promise((resolve) => {
      release = () => resolve([job("1")]);
    }));
    const app = createApp(repository, sync);
    await request(app).get("/api/jobs?page=0").expect(400);
    await request(app).post("/api/sync").expect(202);
    await request(app).post("/api/sync").expect(409);
    release();
    await new Promise((resolve) => setTimeout(resolve, 10));
    repository.close();
  });
});
