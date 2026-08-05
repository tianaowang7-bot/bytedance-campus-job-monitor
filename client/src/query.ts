export interface JobFilters {
  page: number;
  keyword?: string;
  city?: string;
  category?: string;
  date?: string;
}

export function jobQuery(filters: JobFilters) {
  const params = new URLSearchParams({ page: String(filters.page), pageSize: "20" });
  for (const key of ["keyword", "city", "category", "date"] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  return params;
}
