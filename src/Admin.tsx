import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, Eye, EyeOff, LogOut, RefreshCw, Search } from 'lucide-react';
import './admin.css';

type Stats = { totalVisitors: number; totalVisits: number; todayNewVisitors: number; todayActiveVisitors: number };
type Visitor = { visitor_id: string; first_visit: string; last_visit: string; visit_count: number };
type VisitorPage = { visitors: Visitor[]; page: number; pageSize: number; total: number; totalPages: number };
type Sort = 'last_visit:desc' | 'last_visit:asc' | 'first_visit:desc' | 'first_visit:asc' | 'visit_count:desc' | 'visit_count:asc';

class RequestError extends Error { constructor(public status: number) { super('请求失败'); } }
async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(path, { ...options, credentials: 'same-origin', cache: 'no-store', headers: { 'X-Admin-Request': '1', ...options.headers } });
  if (!response.ok) throw new RequestError(response.status);
  return response;
}
const post = (path: string, body: object) => request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
function errorMessage(error: unknown) {
  if (error instanceof RequestError && error.status === 429) return '尝试次数过多，请稍后再试。';
  if (error instanceof RequestError && error.status === 400) return '请求参数无效，请检查输入。';
  return '请求失败，请检查网络后重试。';
}
export function formatAdminTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(date);
}

export function LoginForm({ onLogin, busy, error }: { onLogin: (password: string) => void; busy: boolean; error: string }) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  return <main className="admin-login"><div className="admin-login-card"><div className="admin-mark" aria-hidden="true">◷</div><div className="admin-kicker">EXAM CLOCK</div><h1>管理员身份验证</h1><p>请输入管理员密码以继续。</p><form onSubmit={event => { event.preventDefault(); onLogin(password); }}><label htmlFor="admin-password">管理员密码</label><div className="admin-password"><input id="admin-password" type={visible ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required /><button type="button" className="admin-icon-button" aria-label={visible ? '隐藏密码' : '显示密码'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>{error && <p className="admin-error" role="alert">{error}</p>}<button className="admin-primary" type="submit" disabled={busy}>{busy ? '验证中…' : '登录'}</button></form></div></main>;
}

export default function Admin() {
  const [auth, setAuth] = useState<'checking' | 'login' | 'ready' | 'error'>('checking');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const checkSession = useCallback(async () => {
    setAuth('checking');
    try { await request('/api/admin/session'); setAuth('ready'); }
    catch (err) { if (err instanceof RequestError && err.status === 401) setAuth('login'); else { setError(errorMessage(err)); setAuth('error'); } }
  }, []);
  useEffect(() => { void checkSession(); }, [checkSession]);
  const login = async (password: string) => {
    setBusy(true); setError('');
    try { await post('/api/admin/login', { password }); setAuth('ready'); }
    catch (err) { setError(err instanceof RequestError && err.status === 401 ? '密码错误，请重试。' : errorMessage(err)); }
    finally { setBusy(false); }
  };
  const logout = async () => {
    setBusy(true); setError('');
    try { await post('/api/admin/logout', {}); setAuth('login'); }
    catch (err) { if (err instanceof RequestError && err.status === 401) setAuth('login'); else setError(errorMessage(err)); }
    finally { setBusy(false); }
  };
  const onUnauthorized = useCallback(() => { setError('会话已失效，请重新登录。'); setAuth('login'); }, []);
  return <div className="admin-app">{auth === 'checking' ? <main className="admin-center" role="status">正在验证会话…</main> : auth === 'error' ? <main className="admin-center"><p role="alert">{error}</p><button className="admin-secondary" onClick={() => void checkSession()}>重试</button></main> : auth === 'login' ? <LoginForm onLogin={password => void login(password)} busy={busy} error={error} /> : <Dashboard onLogout={() => void logout()} logoutBusy={busy} logoutError={error} onUnauthorized={onUnauthorized} />}</div>;
}

function Dashboard({ onLogout, logoutBusy, logoutError, onUnauthorized }: { onLogout: () => void; logoutBusy: boolean; logoutError: string; onUnauthorized: () => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsError, setStatsError] = useState('');
  const [statsLoading, setStatsLoading] = useState(true);
  const [result, setResult] = useState<VisitorPage | null>(null);
  const [listError, setListError] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('last_visit:desc');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [copied, setCopied] = useState('');
  const [sortField, order] = sort.split(':');
  const params = new URLSearchParams({ q: query, sort: sortField, order });
  const filter = params.toString();
  useEffect(() => {
    let active = true; setStatsLoading(true); setStatsError('');
    request('/api/admin/stats').then(response => response.json()).then((data: Stats) => { if (active) setStats(data); }).catch(err => { if (!active) return; if (err instanceof RequestError && err.status === 401) onUnauthorized(); else setStatsError(errorMessage(err)); }).finally(() => { if (active) setStatsLoading(false); });
    return () => { active = false; };
  }, [refresh, onUnauthorized]);
  useEffect(() => {
    let active = true; setListLoading(true); setListError('');
    request(`/api/admin/visitors?${filter}&page=${page}&pageSize=20`).then(response => response.json()).then((data: VisitorPage) => { if (active) setResult(data); }).catch(err => { if (!active) return; if (err instanceof RequestError && err.status === 401) onUnauthorized(); else setListError(errorMessage(err)); }).finally(() => { if (active) setListLoading(false); });
    return () => { active = false; };
  }, [filter, page, refresh, onUnauthorized]);
  const exportCsv = async () => {
    setExporting(true); setActionMessage('');
    try {
      const response = await request(`/api/admin/export?${filter}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = 'examclock-visitors.csv'; link.click(); URL.revokeObjectURL(url);
    } catch (err) { if (err instanceof RequestError && err.status === 401) onUnauthorized(); else setActionMessage(errorMessage(err)); }
    finally { setExporting(false); }
  };
  const copy = async (id: string) => {
    try { await navigator.clipboard.writeText(id); setCopied(id); setActionMessage('UUID 已复制。'); }
    catch { setActionMessage('复制失败，请手动选择 UUID。'); }
  };
  return <><header className="admin-header"><div><span className="admin-header-mark">◷</span><strong>ExamClock <span>Admin</span></strong></div><button className="admin-secondary" onClick={onLogout} disabled={logoutBusy}><LogOut size={16} /> 退出登录</button></header><main className="admin-content"><div className="admin-title"><div><div className="admin-kicker">VISITOR OVERVIEW</div><h1>访客概览</h1><p>时间按 UTC+8 展示，记录反映计数访问。</p></div><button className="admin-secondary" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={16} /> 刷新数据</button></div>{logoutError && <p className="admin-error" role="alert">{logoutError}</p>}<section className="admin-stats" aria-label="访客统计">{[['独立访客总数', stats?.totalVisitors], ['累计访问次数', stats?.totalVisits], ['今日新增访客', stats?.todayNewVisitors], ['今日有计数记录的访客', stats?.todayActiveVisitors]].map(([label, value]) => <article className="admin-stat" key={label}><span>{label}</span><strong>{statsLoading ? '—' : statsError ? '—' : Number(value ?? 0).toLocaleString('zh-CN')}</strong></article>)}</section>{statsError && <p className="admin-error" role="alert">统计数据：{statsError}</p>}<section className="admin-records"><div className="admin-records-heading"><div><div className="admin-kicker">VISITOR RECORDS</div><h2>访客记录</h2></div><button className="admin-secondary" onClick={() => void exportCsv()} disabled={exporting}><Download size={16} /> {exporting ? '导出中…' : '导出 CSV'}</button></div><div className="admin-tools"><form onSubmit={event => { event.preventDefault(); setPage(1); setQuery(searchInput.trim()); }}><label className="admin-sr-only" htmlFor="admin-search">搜索访客 UUID</label><input id="admin-search" value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder="搜索访客 UUID" /><button type="submit" aria-label="搜索"><Search size={17} /></button></form><label className="admin-sort">排序 <select value={sort} onChange={event => { setPage(1); setSort(event.target.value as Sort); }}><option value="last_visit:desc">最近访问：从近到远</option><option value="last_visit:asc">最近访问：从远到近</option><option value="first_visit:desc">首次访问：从近到远</option><option value="first_visit:asc">首次访问：从远到近</option><option value="visit_count:desc">访问次数：从多到少</option><option value="visit_count:asc">访问次数：从少到多</option></select></label></div>{actionMessage && <p className="admin-action-message" role="status">{actionMessage}</p>}{listLoading ? <div className="admin-state" role="status">正在加载访客记录…</div> : listError ? <div className="admin-state" role="alert">{listError}<button className="admin-inline" onClick={() => setRefresh(value => value + 1)}>重试</button></div> : !result?.visitors.length ? <div className="admin-state">暂无访客记录</div> : <><div className="admin-table-wrap"><table><thead><tr><th>访客 UUID</th><th>首次访问</th><th>最近计数访问</th><th>访问次数</th></tr></thead><tbody>{result.visitors.map(visitor => <tr key={visitor.visitor_id}><td><span className="admin-uuid">{visitor.visitor_id}</span><button className="admin-copy" title="复制 UUID" aria-label={`复制 UUID ${visitor.visitor_id}`} onClick={() => void copy(visitor.visitor_id)}>{copied === visitor.visitor_id ? <Check size={15} /> : <Copy size={15} />}</button></td><td>{formatAdminTime(visitor.first_visit)}</td><td>{formatAdminTime(visitor.last_visit)}</td><td>{visitor.visit_count.toLocaleString('zh-CN')}</td></tr>)}</tbody></table></div><div className="admin-pagination"><span>共 {result.total.toLocaleString('zh-CN')} 条 · 第 {result.page} / {Math.max(1, result.totalPages)} 页</span><div><button className="admin-secondary" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button><button className="admin-secondary" disabled={page >= result.totalPages} onClick={() => setPage(value => value + 1)}>下一页</button></div></div></>}</section></main></>;
}
