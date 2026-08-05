export type Trigger = "initial" | "manual" | "scheduled";

export interface SourceJob {
  sourceJobId: string;
  code: string | null;
  title: string;
  city: string;
  category: string;
  businessUnit: string;
  description: string | null;
  requirements: string | null;
  officialUrl: string;
  project: string;
  sourceUpdatedAt: string | null;
  rawPayload: unknown;
}

export interface SyncResult {
  runId: number;
  status: "success" | "failed";
  fetched: number;
  added: number;
  updated: number;
  missing: number;
  error?: string;
}

export interface CurrentSync {
  running: boolean;
  trigger?: Trigger;
  startedAt?: string;
}
