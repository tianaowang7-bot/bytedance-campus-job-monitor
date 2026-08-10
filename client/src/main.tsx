import { StrictMode, useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { jobQuery } from "./query";
import {
  queryStaticJobs,
  type History,
  type JobsResult,
  type StaticData,
  type Stats,
  type SyncState,
} from "./static-data";
import "./styles.css";

const staticMode = import.meta.env.VITE_STATIC_MODE === "true";
let staticDataPromise: Promise<StaticData> | null = null;

const api = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, init);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.message ?? "请求失败");
  return payload;
};

const loadStaticData = () => {
  staticDataPromise ??= api<StaticData>(`${import.meta.env.BASE_URL}data/jobs.json`);
  return staticDataPromise;
};

export const formatTime = (value: string | null) =>
  value ? new Intl.DateTimeFormat("zh-CN", {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(value)) : "尚未完成";

const triggerLabel: Record<string, string> = { initial: "初始基线", manual: "手动检测", scheduled: "定时检测" };

function App() {
  const initial = useMemo(() => new URLSearchParams(location.search), []);
  const [keyword, setKeyword] = useState(initial.get("keyword") ?? "");
  const [city, setCity] = useState(initial.get("city") ?? "");
  const [category, setCategory] = useState(initial.get("category") ?? "");
  const [date, setDate] = useState(initial.get("date") ?? "");
  const [page, setPage] = useState(Number(initial.get("page") ?? 1));
  const [stats, setStats] = useState<Stats | null>(null);
  const [jobs, setJobs] = useState<JobsResult | null>(null);
  const [history, setHistory] = useState<History>({ runs: [], daily: [] });
  const [filters, setFilters] = useState<{ cities: string[]; categories: string[] }>({ cities: [], categories: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    if (staticMode) {
      const data = await loadStaticData();
      setStats({ ...data.stats, sync: { running: false } });
      setHistory(data.history);
      setFilters(data.filters);
      return;
    }
    const [nextStats, nextHistory, nextFilters] = await Promise.all([
      api<Stats>("/api/stats"), api<History>("/api/history"), api<typeof filters>("/api/filters"),
    ]);
    setStats(nextStats); setHistory(nextHistory); setFilters(nextFilters);
  }, []);

  const loadJobs = useCallback(async () => {
    const params = jobQuery({ page, keyword, city, category, date });
    const next = staticMode
      ? queryStaticJobs(await loadStaticData(), { page, keyword, city, category, date })
      : await api<JobsResult>(`/api/jobs?${params}`);
    setJobs(next);
    if (next.page !== page) setPage(next.page);
    globalThis.history.replaceState(null, "", `${location.pathname}?${params}`);
  }, [keyword, city, category, date, page]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadOverview(), loadJobs()])
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setLoading(false));
  }, [loadOverview, loadJobs]);

  useEffect(() => {
    if (staticMode || !stats?.sync.running) return;
    const timer = window.setInterval(async () => {
      const status = await api<SyncState>("/api/sync/current");
      if (!status.running) {
        window.clearInterval(timer);
        await Promise.all([loadOverview(), loadJobs()]);
      } else setStats((value) => value ? { ...value, sync: status } : value);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [stats?.sync.running, loadOverview, loadJobs]);

  const startSync = async () => {
    if (staticMode) {
      location.reload();
      return;
    }
    setError("");
    try {
      const result = await api<{ sync: SyncState }>("/api/sync", { method: "POST" });
      setStats((value) => value ? { ...value, sync: result.sync } : value);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "检测启动失败");
    }
  };

  const updateFilter = (setter: (value: string) => void, value: string) => {
    setter(value); setPage(1);
  };
  const maxTrend = Math.max(1, ...history.daily.map((item) => item.count));
  const empty = !loading && jobs?.total === 0;

  return (
    <main>
      <header className="topbar">
        <a className="brand" href={import.meta.env.BASE_URL} aria-label="届时首页"><span>届时</span><i /></a>
        <div className="source-note"><span className="live-dot" />数据源：字节跳动招聘官网</div>
      </header>

      <section className="intro">
        <div>
          <p className="eyebrow">2027 CAMPUS RECRUITMENT · BYTE<span>DANCE</span></p>
          <h1>校招岗位，<br />及时抵达。</h1>
        </div>
        <div className="intro-side">
          <p>完整追踪字节跳动 2027 届正式校园招聘。每天两次核验官网全量职位，保留每一次变化。</p>
          <button className="sync-button" onClick={startSync} disabled={stats?.sync.running}>
            <span className={stats?.sync.running ? "spinner" : "arrow"}>{stats?.sync.running ? "" : "↻"}</span>
            {stats?.sync.running ? "正在检测官网" : staticMode ? "刷新页面" : "立即检测"}
          </button>
        </div>
      </section>

      {error && <div className="notice error"><strong>请求未完成</strong><span>{error}</span><button onClick={() => location.reload()}>重试</button></div>}
      {stats?.lastFailure && (!stats.lastSuccessAt || stats.lastFailure.finished_at > stats.lastSuccessAt) && (
        <div className="notice warning"><strong>最近检测失败</strong><span>{stats.lastFailure.error}</span><time>{formatTime(stats.lastFailure.finished_at)}</time></div>
      )}

      <section className="metrics" aria-label="岗位概览">
        <article><span>在招岗位</span><strong>{stats?.active ?? "—"}</strong><small>当前官网有效职位</small></article>
        <article><span>今日新增</span><strong>{stats?.todayAdded ?? "—"}</strong><small>北京时间自然日</small></article>
        <article className="last-sync"><span>最后成功检测</span><strong>{formatTime(stats?.lastSuccessAt ?? null)}</strong><small>每日 09:00 / 18:00 自动执行</small></article>
      </section>

      <section className="monitor-grid">
        <div className="trend">
          <div className="section-title"><div><p>DISCOVERY PULSE</p><h2>新增趋势</h2></div><span>近 30 日</span></div>
          <div className="bars" aria-label="每日新增岗位柱状图">
            {(history.daily.length ? [...history.daily].reverse() : Array.from({ length: 14 }, (_, index) => ({ date: String(index), count: 0 }))).map((item) => (
              <button key={item.date} title={`${item.date}：${item.count} 个新增`} onClick={() => /^\d{4}/.test(item.date) && updateFilter(setDate, item.date)}>
                <i style={{ height: `${Math.max(4, item.count / maxTrend * 100)}%` }} />
              </button>
            ))}
          </div>
        </div>
        <div className="runs">
          <div className="section-title"><div><p>SYNC LOG</p><h2>检测记录</h2></div></div>
          <ol>
            {history.runs.slice(0, 4).map((run) => (
              <li key={run.id}>
                <i className={run.status} />
                <div><strong>{triggerLabel[run.trigger] ?? run.trigger}</strong><span>{run.status === "success" ? `读取 ${run.fetched_count} · 新增 ${run.added_count}` : run.error}</span></div>
                <time>{formatTime(run.started_at)}</time>
              </li>
            ))}
            {!history.runs.length && <li className="muted">完成首次检测后，这里会保留检测记录。</li>}
          </ol>
        </div>
      </section>

      <section className="jobs-section">
        <div className="jobs-heading">
          <div><p>ALL POSITIONS</p><h2>全部岗位 <sup>{jobs?.total ?? 0}</sup></h2></div>
          {date && <button className="date-chip" onClick={() => updateFilter(setDate, "")}>{date} 新增 ×</button>}
        </div>
        <div className="filters">
          <label className="search"><span>⌕</span><input value={keyword} onChange={(event) => updateFilter(setKeyword, event.target.value)} placeholder="搜索岗位、团队或关键词" /></label>
          <select value={city} onChange={(event) => updateFilter(setCity, event.target.value)}><option value="">全部城市</option>{filters.cities.map((value) => <option key={value}>{value}</option>)}</select>
          <select value={category} onChange={(event) => updateFilter(setCategory, event.target.value)}><option value="">全部职类</option>{filters.categories.map((value) => <option key={value}>{value}</option>)}</select>
        </div>

        <div className={`job-list ${loading ? "loading" : ""}`}>
          {jobs?.items.map((job) => (
            <a className="job-row" key={job.sourceJobId} href={job.officialUrl} target="_blank" rel="noopener noreferrer">
              <div className="job-main"><span className="category">{job.category || "其他"}{job.isNew ? <b>今日新增</b> : null}</span><h3>{job.title}</h3><p>{[job.businessUnit, job.project].filter(Boolean).join(" · ")}</p></div>
              <div className="job-place"><span>{job.city || "地点待定"}</span><small>{job.code ? `职位编号 ${job.code}` : `官网 ID ${job.sourceJobId}`}</small></div>
              <span className="outbound">查看官网 <b>↗</b></span>
            </a>
          ))}
          {empty && <div className="empty"><strong>{keyword || city || category || date ? "没有符合条件的岗位" : "尚无岗位数据"}</strong><p>{keyword || city || category || date ? "试试清除筛选条件。" : staticMode ? "公开数据暂未生成，请稍后刷新。" : "点击“立即检测”从官网建立首份基线。"}</p></div>}
        </div>

        {(jobs?.pages ?? 0) > 1 && <nav className="pagination">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
          <span>{page} / {jobs?.pages}</span>
          <button disabled={page >= (jobs?.pages ?? 1)} onClick={() => setPage(page + 1)}>下一页</button>
        </nav>}
      </section>

      <footer><span>届时 · BYTEDANCE CAMPUS MONITOR</span><p>非字节跳动官方产品 · 所有职位信息以官网为准</p></footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
