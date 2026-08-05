import { describe, expect, it } from "vitest";
import { jobQuery } from "./query";

describe("岗位查询参数", () => {
  it("保留有效筛选并忽略空值", () => {
    const query = jobQuery({ page: 2, keyword: "研发", city: "", category: "技术", date: "2026-08-05" });
    expect(query.get("page")).toBe("2");
    expect(query.get("keyword")).toBe("研发");
    expect(query.has("city")).toBe(false);
    expect(query.get("category")).toBe("技术");
    expect(query.get("date")).toBe("2026-08-05");
  });
});
