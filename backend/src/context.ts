import type { Config } from "./config.js";
import type { Db } from "./db.js";
import type { TableHub } from "./realtime.js";

export interface AppContext {
  config: Config;
  db: Db;
  hub: TableHub;
}
