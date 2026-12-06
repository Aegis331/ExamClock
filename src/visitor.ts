const VISITOR_ID_KEY = 'exam_clock_visitor_id';
const LAST_VISIT_KEY = 'exam_clock_last_visit';
const VISIT_INTERVAL_MS = 30 * 60 * 1000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Best-effort statistics; never interfere with the clock. */
export async function recordVisit(): Promise<void> {
  try {
    let visitorId = localStorage.getItem(VISITOR_ID_KEY);
    if (!visitorId || !UUID_V4.test(visitorId)) {
      visitorId = crypto.randomUUID();
      if (!UUID_V4.test(visitorId)) return;
      localStorage.setItem(VISITOR_ID_KEY, visitorId);
      localStorage.removeItem(LAST_VISIT_KEY);
    }

    const now = Date.now();
    const savedTime = localStorage.getItem(LAST_VISIT_KEY);
    const lastVisit = savedTime === null ? NaN : Number(savedTime);
    if (Number.isFinite(lastVisit) && lastVisit <= now && now - lastVisit < VISIT_INTERVAL_MS) return;

    const response = await fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitor_id: visitorId }),
      credentials: 'omit',
      redirect: 'error',
    });
    // Vite's SPA fallback can return 200 HTML for an unavailable function.
    if (response.status === 204 && localStorage.getItem(VISITOR_ID_KEY) === visitorId) {
      const priorTime = Number(localStorage.getItem(LAST_VISIT_KEY));
      const finishedAt = Date.now();
      localStorage.setItem(LAST_VISIT_KEY, String(Number.isFinite(priorTime) ? Math.max(priorTime, finishedAt) : finishedAt));
    }
  } catch {
    // Analytics is optional, including when localStorage is blocked.
  }
}
