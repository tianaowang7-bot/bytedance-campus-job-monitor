import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { Repository } from "./db.js";
import { restoreStaticData } from "./static-data.js";

const input = process.argv[2];
if (!input) throw new Error("用法：npm run restore:static -- <jobs.json>");

const root = path.resolve(import.meta.dirname, "../..");
const filename = path.resolve(root, input);
const repository = new Repository(config.databasePath);
try {
  restoreStaticData(repository, JSON.parse(fs.readFileSync(filename, "utf8")));
  console.log(`已从静态数据恢复同步基线：${filename}`);
} finally {
  repository.close();
}
