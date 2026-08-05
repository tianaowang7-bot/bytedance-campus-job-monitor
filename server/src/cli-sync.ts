import { config } from "./config.js";
import { Repository } from "./db.js";
import { SyncService } from "./sync.js";

const repository = new Repository(config.databasePath);
const service = new SyncService(repository);
const result = await service.run(repository.activeCount() === 0 ? "initial" : "manual");
console.log(JSON.stringify(result, null, 2));
repository.close();
if (result.status === "failed") process.exitCode = 1;
