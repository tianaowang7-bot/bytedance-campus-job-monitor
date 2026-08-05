import path from "node:path";
import fs from "node:fs";
import cron from "node-cron";
import express from "express";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { Repository } from "./db.js";
import { SyncService } from "./sync.js";

const repository = new Repository(config.databasePath);
const sync = new SyncService(repository);
const app = createApp(repository, sync);
const clientDist = path.resolve(import.meta.dirname, "../../client/dist");

if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("/{*path}", (_request, response) => response.sendFile(path.join(clientDist, "index.html")));
}

cron.schedule(
  config.syncCron,
  () => {
    if (!sync.status().running) void sync.run("scheduled");
  },
  { timezone: config.timezone, name: "bytedance-campus-sync" },
);

app.listen(config.port, () => {
  console.log(`字节 2027 校招监控已启动：http://localhost:${config.port}`);
  console.log(`定时检测：${config.syncCron} (${config.timezone})`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    repository.close();
    process.exit(0);
  });
}
