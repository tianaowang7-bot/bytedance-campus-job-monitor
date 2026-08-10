import path from "node:path";
import { config } from "./config.js";
import { Repository } from "./db.js";
import { writeStaticData } from "./static-data.js";

const root = path.resolve(import.meta.dirname, "../..");
const output = path.resolve(root, process.argv[2] ?? "client/public/data/jobs.json");
const repository = new Repository(config.databasePath);
try {
  writeStaticData(repository, output);
  console.log(`静态数据已导出：${output}`);
} finally {
  repository.close();
}
