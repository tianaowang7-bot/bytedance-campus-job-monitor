export type SyncState = { running: boolean; trigger?: string; startedAt?: string };

export type Stats = {
  total: number;
  active: number;
  todayAdded: number;
  lastSuccessAt: string | null;
  lastFailure: { finished_at: string; error: string } | null;
  sync: SyncState;
};

export type Job = {
  sourceJobId: string;
  code: string | null;
  title: string;
  city: string;
  category: string;
  businessUnit: string;
  officialUrl: string;
  project: string;
  firstSeenAt: string;
  active: number;
  missingCount: number;
  isNew: number;
  discoveryDate: string | null;
};

export type JobsResult = {
  items: Job[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
};

export type History = {
  runs: Array<{
    id: number;
    trigger: string;
    started_at: string;
    finished_at?: string;
    status: string;
    fetched_count: number;
    added_count: number;
    updated_count?: number;
    missing_count?: number;
    error?: string;
  }>;
  daily: Array<{ date: string; count: number }>;
};

export type StaticData = {
  schemaVersion: 1;
  generatedAt: string;
  stats: Omit<Stats, "sync">;
  history: History;
  filters: { cities: string[]; categories: string[] };
  jobs: Job[];
};

export type StaticJobFilters = {
  keyword?: string;
  city?: string;
  category?: string;
  date?: string;
  page: number;
  pageSize?: number;
};

export function queryStaticJobs(data: StaticData, filters: StaticJobFilters): JobsResult {
  const keyword = filters.keyword?.trim().toLocaleLowerCase("zh-CN");
  const filtered = data.jobs.filter((job) => {
    if (job.active !== 1) return false;
    if (filters.city && job.city !== filters.city) return false;
    if (filters.category && job.category !== filters.category) return false;
    if (filters.date && job.discoveryDate !== filters.date) return false;
    if (!keyword) return true;
    return [job.title, job.businessUnit, job.project, job.city, job.category]
      .some((value) => value.toLocaleLowerCase("zh-CN").includes(keyword));
  });
  const pageSize = filters.pageSize ?? 20;
  const pages = Math.ceil(filtered.length / pageSize);
  const page = Math.min(Math.max(1, filters.page), Math.max(1, pages));
  const start = (page - 1) * pageSize;
  return {
    items: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    pages,
  };
}
