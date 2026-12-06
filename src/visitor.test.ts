import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordVisit } from './visitor';

const id = '123e4567-e89b-42d3-a456-426614174000';
const otherId = '123e4567-e89b-42d3-a456-426614174001';
const idKey = 'exam_clock_visitor_id';
const timeKey = 'exam_clock_last_visit';

function setup(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const randomUUID = vi.fn().mockReturnValue(id);
  const fetch = vi.fn().mockResolvedValue({ status: 204 });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('crypto', { randomUUID });
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(Date, 'now').mockReturnValue(2_000_000);
  return { values, storage, randomUUID, fetch };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('匿名访问记录', () => {
  it('首次生成 ID、提交并在成功后保存计数时间', async () => {
    const { values, randomUUID, fetch } = setup();
    await recordVisit();
    expect(values.get(idKey)).toBe(id);
    expect(randomUUID).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('/api/visit', expect.objectContaining({
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitor_id: id }),
    }));
    expect(values.get(timeKey)).toBe('2000000');
  });

  it('刷新复用 ID，30 分钟内不重复提交，边界后再次提交', async () => {
    const { values, randomUUID, fetch } = setup({ [idKey]: id, [timeKey]: '2000000' });
    vi.mocked(Date.now).mockReturnValue(3_799_999);
    await recordVisit();
    expect(fetch).not.toHaveBeenCalled();
    vi.mocked(Date.now).mockReturnValue(3_800_000);
    await recordVisit();
    expect(fetch).toHaveBeenCalledOnce();
    expect(randomUUID).not.toHaveBeenCalled();
    expect(values.get(idKey)).toBe(id);
  });

  it('独立存储生成独立 ID，并替换损坏的旧 ID', async () => {
    const { values, randomUUID, fetch } = setup({ [idKey]: 'invalid', [timeKey]: '2000000' });
    randomUUID.mockReturnValue(otherId);
    await recordVisit();
    expect(values.get(idKey)).toBe(otherId);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('请求失败时不保存冷却时间，以便下次重新尝试', async () => {
    const { values, fetch } = setup();
    fetch.mockResolvedValueOnce({ status: 503 });
    await recordVisit();
    expect(values.has(timeKey)).toBe(false);
    fetch.mockRejectedValueOnce(new Error('offline'));
    await expect(recordVisit()).resolves.toBeUndefined();
    expect(values.has(timeKey)).toBe(false);
    await recordVisit();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(values.get(timeKey)).toBe('2000000');
  });

  it('以成功响应时刻开始 30 分钟冷却', async () => {
    const { values, fetch } = setup();
    let resolveRequest!: (value: { status: number }) => void;
    fetch.mockImplementationOnce(() => new Promise(resolve => { resolveRequest = resolve; }));
    const pending = recordVisit();
    vi.mocked(Date.now).mockReturnValue(2_120_000);
    resolveRequest({ status: 204 });
    await pending;
    expect(values.get(timeKey)).toBe('2120000');
    vi.mocked(Date.now).mockReturnValue(3_800_000);
    await recordVisit();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('并发请求响应时不会把已保存的冷却时间倒退', async () => {
    const { values, fetch } = setup({ [idKey]: id });
    let finishFirst!: (value: { status: number }) => void;
    let finishSecond!: (value: { status: number }) => void;
    fetch.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
    fetch.mockImplementationOnce(() => new Promise(resolve => { finishSecond = resolve; }));
    const first = recordVisit();
    const second = recordVisit();
    vi.mocked(Date.now).mockReturnValue(2_200_000);
    finishSecond({ status: 204 });
    await second;
    vi.mocked(Date.now).mockReturnValue(2_100_000);
    finishFirst({ status: 204 });
    await first;
    expect(values.get(timeKey)).toBe('2200000');
  });

  it('存储受限或 UUID 不可用时静默跳过', async () => {
    const { storage, fetch } = setup();
    storage.setItem = () => { throw new Error('blocked'); };
    await expect(recordVisit()).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    vi.stubGlobal('crypto', {});
    await expect(recordVisit()).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});
