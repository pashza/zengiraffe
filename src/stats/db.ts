/**
 * Local, exportable stats database.
 * Uses IndexedDB (browser) or Tauri OS data dir (desktop).
 * Retains rolling 1 year of per-minute aggregates.
 */

export interface SnapshotRecord {
  ts: number;
  score: number | null;
  smoothScore: number | null;
  forwardHead: number | null;
  headTilt: number | null;
  trunkLean: number | null;
  shoulderAsym: number | null;
  leanIn: number | null;
  focus: number | null;
  eyeStrain: number | null;
  tiredness: number | null;
  blinksPerMin: number | null;
  screenGazeSeconds: number | null;
  continuousWorkSeconds: number | null;
  personPresent: 0 | 1;
  alertPosture: 0 | 1;
  alertWellness: 0 | 1;
}

export interface DaySummary {
  date: string; // YYYY-MM-DD local
  minutes: number;
  avgScore: number | null;
  goodPct: number | null;
  slouchMinutes: number;
  avgFocus: number | null;
  peakFocusHour: number | null;
  avgEyeStrain: number | null;
  avgTiredness: number | null;
  alertsPosture: number;
  alertsWellness: number;
}

export interface FocusProfile {
  hour: number; // 0..23 local
  focusSum: number;
  focusSamples: number;
  postureSum: number;
  postureSamples: number;
  slouchMinutes: number;
  totalMinutes: number;
}

export type StatsExportFormat = 'json' | 'csv';

const DB_NAME = 'ZenGiraffeStats';
const DB_VERSION = 1;
const STORE = 'snapshots';
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

let db: IDBDatabase | null = null;

export async function openStatsDB(): Promise<IDBDatabase> {
  if (db && db.version) return db;
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    throw new Error('IndexedDB not available');
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const d = (e.target as IDBOpenDBRequest).result;
      if (!d.objectStoreNames.contains(STORE)) {
        const s = d.createObjectStore(STORE, { keyPath: 'ts' });
        s.createIndex('date', 'date', { unique: false });
      }
    };
    req.onsuccess = (e) => {
      db = (e.target as IDBOpenDBRequest).result;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

function localDate(ts: number): string {
  const d = new Date(ts);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function aggregate(rec: SnapshotRecord): SnapshotRecord & { date: string } {
  return { ...rec, date: localDate(rec.ts) };
}

export async function writeSnapshot(rec: SnapshotRecord): Promise<void> {
  const d = await openStatsDB();
  const tx = d.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  store.put(aggregate(rec));
  // prune older than 1 year
  const cutoff = Date.now() - YEAR_MS;
  store.delete(IDBKeyRange.upperBound(cutoff, true));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => resolve();
  });
}

export async function getSnapshots(
  fromTs?: number,
  toTs?: number,
): Promise<(SnapshotRecord & { date: string })[]> {
  const d = await openStatsDB();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    const range =
      fromTs != null && toTs != null
        ? IDBKeyRange.bound(fromTs, toTs, false, false)
        : fromTs != null
          ? IDBKeyRange.lowerBound(fromTs)
          : undefined;
    const req = range ? store.getAll(range) : store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function aggregateDays(rows: (SnapshotRecord & { date: string })[]): DaySummary[] {
  const byDay = new Map<string, {
    count: number; scoreSum: number; scoreN: number; good: number; slouch: number;
    focusSum: number; focusN: number; strainSum: number; strainN: number;
    tiredSum: number; tiredN: number; alertsP: number; alertsW: number;
    byHour: Map<number, { fSum: number; fN: number; sSum: number; sN: number; slouch: number; min: number }>;
  }>();
  for (const r of rows) {
    let day = byDay.get(r.date);
    if (!day) {
      day = {
        count: 0, scoreSum: 0, scoreN: 0, good: 0, slouch: 0,
        focusSum: 0, focusN: 0, strainSum: 0, strainN: 0,
        tiredSum: 0, tiredN: 0, alertsP: 0, alertsW: 0,
        byHour: new Map(),
      };
      byDay.set(r.date, day);
    }
    day.count += 1;
    if (r.score != null && r.personPresent) {
      day.scoreSum += r.score;
      day.scoreN += 1;
      if (r.score >= 65) day.good += 1;
      else day.slouch += 1;
    }
    if (r.focus != null) { day.focusSum += r.focus; day.focusN += 1; }
    if (r.eyeStrain != null) { day.strainSum += r.eyeStrain; day.strainN += 1; }
    if (r.tiredness != null) { day.tiredSum += r.tiredness; day.tiredN += 1; }
    day.alertsP += r.alertPosture;
    day.alertsW += r.alertWellness;
    const hour = new Date(r.ts).getHours();
    let h = day.byHour.get(hour);
    if (!h) {
      h = { fSum: 0, fN: 0, sSum: 0, sN: 0, slouch: 0, min: 0 };
      day.byHour.set(hour, h);
    }
    h.min += 1;
    if (r.focus != null) { h.fSum += r.focus; h.fN += 1; }
    if (r.score != null) { h.sSum += r.score; h.sN += 1; }
    if (r.score != null && r.score < 65) h.slouch += 1;
  }

  const out: DaySummary[] = [];
  for (const [date, d] of byDay) {
    let peakHour: number | null = null;
    let peakVal = -Infinity;
    for (const [h, v] of d.byHour) {
      const avg = v.fN > 0 ? v.fSum / v.fN : 0;
      if (avg > peakVal) { peakVal = avg; peakHour = h; }
    }
    out.push({
      date,
      minutes: d.count,
      avgScore: d.scoreN > 0 ? Math.round(d.scoreSum / d.scoreN) : null,
      goodPct: d.scoreN > 0 ? Math.round((d.good / d.scoreN) * 100) : null,
      slouchMinutes: d.slouch,
      avgFocus: d.focusN > 0 ? Math.round(d.focusSum / d.focusN) : null,
      peakFocusHour: peakHour,
      avgEyeStrain: d.strainN > 0 ? Math.round(d.strainSum / d.strainN) : null,
      avgTiredness: d.tiredN > 0 ? Math.round(d.tiredSum / d.tiredN) : null,
      alertsPosture: d.alertsP,
      alertsWellness: d.alertsW,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function aggregateProfile(rows: (SnapshotRecord & { date: string })[]): FocusProfile[] {
  const hours = new Map<number, FocusProfile>();
  for (let i = 0; i < 24; i++) {
    hours.set(i, { hour: i, focusSum: 0, focusSamples: 0, postureSum: 0, postureSamples: 0, slouchMinutes: 0, totalMinutes: 0 });
  }
  for (const r of rows) {
    const hour = new Date(r.ts).getHours();
    const p = hours.get(hour)!;
    p.totalMinutes += 1;
    if (r.focus != null) { p.focusSum += r.focus; p.focusSamples += 1; }
    if (r.score != null) { p.postureSum += r.score; p.postureSamples += 1; }
    if (r.score != null && r.score < 65) p.slouchMinutes += 1;
  }
  return Array.from(hours.values()).sort((a, b) => a.hour - b.hour);
}

export async function getDaySummaries(days = 365): Promise<DaySummary[]> {
  const from = Date.now() - days * 24 * 60 * 60 * 1000;
  return aggregateDays(await getSnapshots(from));
}

export async function getFocusProfile(days = 365): Promise<FocusProfile[]> {
  const from = Date.now() - days * 24 * 60 * 60 * 1000;
  return aggregateProfile(await getSnapshots(from));
}

export async function getStatsBundle(days = 365): Promise<{ days: DaySummary[]; profile: FocusProfile[] }> {
  const from = Date.now() - days * 24 * 60 * 60 * 1000;
  const rows = await getSnapshots(from);
  return { days: aggregateDays(rows), profile: aggregateProfile(rows) };
}

function escapeCsv(s: unknown): string {
  const v = s == null ? '' : String(s);
  return v.includes(',') || v.includes('"') || v.includes('\n') ? `"${v.replace(/"/g, '""')}"` : v;
}

export async function exportStats(format: StatsExportFormat, fromTs?: number, toTs?: number): Promise<{ blob: Blob; filename: string }> {
  const rows = await getSnapshots(fromTs, toTs);
  if (format === 'csv') {
    const keys: (keyof SnapshotRecord)[] = [
      'ts','score','smoothScore','forwardHead','headTilt','trunkLean','shoulderAsym','leanIn',
      'focus','eyeStrain','tiredness','blinksPerMin','screenGazeSeconds','continuousWorkSeconds',
      'personPresent','alertPosture','alertWellness',
    ];
    const header = keys.join(',');
    const lines = rows.map((r) => keys.map((k) => escapeCsv(r[k])).join(','));
    const csv = [header, ...lines].join('\n');
    return { blob: new Blob([csv], { type: 'text/csv' }), filename: `zen-giraffe-snapshots.csv` };
  }
  const payload = {
    exportedAt: Date.now(),
    app: 'Zen Giraffe',
    version: '0.2.0',
    count: rows.length,
    rows,
    summaries: aggregateDays(rows),
    focusProfile: aggregateProfile(rows),
  };
  return {
    blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    filename: `zen-giraffe-stats-${localDate(Date.now())}.json`,
  };
}

export async function clearStats(): Promise<void> {
  const d = await openStatsDB();
  const tx = d.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
