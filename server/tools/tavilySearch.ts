/**
 * Genuine Real-Time Web Search Tool (Tavily Backend Integration)
 * - Uses process.env.TAVILY_API_KEY strictly server-side (never exposed to client/chat)
 * - Shared multi-user UTC daily & monthly usage persistence (.phoenix-data/tavily-usage.json)
 * - Shared normalized query response cache (LRU + TTL) so repeated searches do not re-bill Tavily
 * - Single-flight in-flight deduplication + FIFO concurrency semaphore queue for concurrent judges
 * - Strict 10-second timeout per outbound request and 1 automatic retry on transient errors
 * - Validates returned URLs (http/https only) and labels results "Verified information" with dates
 */

import fs from 'fs';
import path from 'path';

export const TAVILY_SEARCH_ENDPOINT = 'https://api.tavily.com/search';
export const TAVILY_TIMEOUT_MS = 10_000;
export const TAVILY_MAX_RETRIES = 1;
export const DEFAULT_TAVILY_DAILY_CAP = 30;
export const DEFAULT_TAVILY_MONTHLY_CAP = 900;
export const DEFAULT_TAVILY_CACHE_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_TAVILY_CACHE_MAX_ENTRIES = 250;
export const DEFAULT_TAVILY_MAX_CONCURRENCY = 2;
export const DEFAULT_TAVILY_MAX_QUEUE_SIZE = 24;
export const DEFAULT_TAVILY_QUEUE_WAIT_MS = 8_000;

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DEFAULT_DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', '.phoenix-data')
  : path.resolve(process.cwd(), '.phoenix-data');
const DEFAULT_USAGE_STORE_PATH = path.join(DEFAULT_DATA_DIR, 'tavily-usage.json');

export interface TavilySearchInput {
  query: string;
  maxResults?: number;
  searchDepth?: 'basic' | 'advanced';
  includeAnswer?: boolean;
  simulateFailure?:
    | 'timeout'
    | 'error'
    | 'cap'
    | 'monthly_cap'
    | 'queue_busy'
    | 'unconfigured';
}

export interface TavilySearchSourceItem {
  title: string;
  url: string;
  snippet: string;
  date: string;
  score?: number;
}

export interface TavilyDailyCapStatus {
  utcDate: string;
  used: number;
  limit: number;
  remaining: number;
}

export interface TavilyMonthlyCapStatus {
  utcMonth: string;
  used: number;
  limit: number;
  remaining: number;
}

export interface TavilyCacheMetrics {
  entries: number;
  hits: number;
  ttlMs: number;
}

export interface TavilyQueueMetrics {
  active: number;
  queued: number;
  maxConcurrency: number;
  maxQueueSize: number;
  queuedTotal: number;
  deduplicatedHits: number;
  rejected: number;
}

export interface TavilyHeaderDiagnostic {
  envVarName: 'TAVILY_API_KEY';
  headerName: 'x-api-key';
  tavilyKeyPresent: boolean;
  tavilyKeyFormatValid: boolean;
  keyFormatStatus: TavilyKeyFormatStatus;
  xApiKeyHeaderInjected: boolean;
  checkedAt: string;
}

export interface TavilySearchResult {
  tool: 'web_search';
  provider: 'tavily';
  ok: boolean;
  isFallback: boolean;
  sourceLabel: 'Verified information' | 'Awaiting external confirmation';
  query: string;
  answer?: string;
  results: TavilySearchSourceItem[];
  retrievedDate: string;
  attempts: number;
  requestSent: boolean;
  cached?: boolean;
  deduplicated?: boolean;
  queuedMs?: number;
  httpStatus: number | null;
  executionTimeMs: number;
  dailyCap: TavilyDailyCapStatus;
  monthlyCap: TavilyMonthlyCapStatus;
  headerDiagnostic: TavilyHeaderDiagnostic;
  shortNotice?: string;
  alternatives?: string[];
  internalError?: string;
  errorCategory?:
    | 'UNCONFIGURED'
    | 'DAILY_CAP_REACHED'
    | 'MONTHLY_CAP_REACHED'
    | 'QUEUE_BUSY'
    | 'TIMEOUT'
    | 'NETWORK_ERROR'
    | 'HTTP_ERROR'
    | 'INVALID_RESPONSE'
    | 'SIMULATED_FAILURE';
}

export interface TavilyLastTestResult {
  timestamp: string;
  query: string;
  ok: boolean;
  requestSent: boolean;
  httpStatus: number | null;
  reason: string;
  errorCategory?: TavilySearchResult['errorCategory'];
  resultsCount: number;
  executionTimeMs: number;
  source: 'live_search' | 'admin_test';
  xApiKeyHeaderInjected: boolean;
  tavilyKeyPresent: boolean;
  tavilyKeyFormatValid: boolean;
}

interface PersistedTavilyUsage {
  daily: { utcDate: string; used: number };
  monthly: { utcMonth: string; used: number };
  stats: {
    cacheHits: number;
    deduplicatedHits: number;
    queuedRequests: number;
    queueRejected: number;
  };
}

interface CachedTavilyEntry {
  expiresAt: number;
  storedAt: number;
  result: TavilySearchResult;
}

interface QueueWaiter {
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function getUsageStorePath(): string {
  const custom = (process.env.TAVILY_USAGE_STORE_PATH || '').trim();
  return custom ? path.resolve(custom) : DEFAULT_USAGE_STORE_PATH;
}

function getCurrentUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function getCurrentUtcMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function createFreshUsageState(): PersistedTavilyUsage {
  return {
    daily: { utcDate: getCurrentUtcDate(), used: 0 },
    monthly: { utcMonth: getCurrentUtcMonth(), used: 0 },
    stats: {
      cacheHits: 0,
      deduplicatedHits: 0,
      queuedRequests: 0,
      queueRejected: 0,
    },
  };
}

let usageState: PersistedTavilyUsage | null = null;
let loadedUsagePath: string | null = null;
let lastTestResult: TavilyLastTestResult | null = null;

const searchResponseCache = new Map<string, CachedTavilyEntry>();
const inFlightRequests = new Map<string, Promise<TavilySearchResult>>();
let activeRequests = 0;
const pendingQueue: QueueWaiter[] = [];

function ensureUsageLoaded(): PersistedTavilyUsage {
  const targetPath = getUsageStorePath();
  if (usageState && loadedUsagePath === targetPath) {
    return usageState;
  }

  let loaded = createFreshUsageState();
  try {
    if (fs.existsSync(targetPath)) {
      const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      const todayUtc = getCurrentUtcDate();
      const monthUtc = getCurrentUtcMonth();
      const dailyUsed =
        raw?.daily?.utcDate === todayUtc && Number.isFinite(Number(raw?.daily?.used))
          ? Math.max(0, Math.floor(Number(raw.daily.used)))
          : 0;
      const monthlyUsed =
        raw?.monthly?.utcMonth === monthUtc && Number.isFinite(Number(raw?.monthly?.used))
          ? Math.max(0, Math.floor(Number(raw.monthly.used)))
          : 0;
      loaded = {
        daily: { utcDate: todayUtc, used: dailyUsed },
        monthly: { utcMonth: monthUtc, used: monthlyUsed },
        stats: {
          cacheHits: Math.max(0, Math.floor(Number(raw?.stats?.cacheHits) || 0)),
          deduplicatedHits: Math.max(0, Math.floor(Number(raw?.stats?.deduplicatedHits) || 0)),
          queuedRequests: Math.max(0, Math.floor(Number(raw?.stats?.queuedRequests) || 0)),
          queueRejected: Math.max(0, Math.floor(Number(raw?.stats?.queueRejected) || 0)),
        },
      };
    }
  } catch {
    loaded = createFreshUsageState();
  }

  usageState = loaded;
  loadedUsagePath = targetPath;
  return usageState;
}

function persistUsageState(): void {
  if (!usageState) return;
  const targetPath = getUsageStorePath();
  try {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmpPath = `${targetPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(usageState, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, targetPath);
  } catch (err: any) {
    console.warn('[TAVILY_USAGE_PERSIST_WARN]', err?.message || 'Unable to persist Tavily usage');
  }
}

const warnedInvalidEnvVars = new Set<string>();

export function parseBoundedIntEnv(
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = process.env[name];
  if (raw === undefined || raw === null) return fallback;
  const cleaned = String(raw).trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!cleaned) return fallback;
  const parsed = Number(cleaned);
  if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
    return Math.floor(parsed);
  }
  if (!warnedInvalidEnvVars.has(name)) {
    warnedInvalidEnvVars.add(name);
    console.warn(
      '[TAVILY_CONFIG_WARN]',
      JSON.stringify({
        envVar: name,
        reason: `Invalid numeric value; using default ${fallback} (expected ${min}..${max}).`,
        fallback,
      })
    );
  }
  return fallback;
}

export function getEffectiveTavilyConfig(): {
  dailyCap: number;
  monthlyCap: number;
  cacheTtlMs: number;
  maxConcurrency: number;
  maxQueueSize: number;
  queueWaitMs: number;
} {
  return {
    dailyCap: getEffectiveDailyCap(),
    monthlyCap: getEffectiveMonthlyCap(),
    cacheTtlMs: getEffectiveCacheTtlMs(),
    maxConcurrency: getEffectiveMaxConcurrency(),
    maxQueueSize: getEffectiveMaxQueueSize(),
    queueWaitMs: getEffectiveQueueWaitMs(),
  };
}

function getEffectiveDailyCap(): number {
  return parseBoundedIntEnv('TAVILY_DAILY_CAP', DEFAULT_TAVILY_DAILY_CAP, 1, 100_000);
}

function getEffectiveMonthlyCap(): number {
  return parseBoundedIntEnv('TAVILY_MONTHLY_CAP', DEFAULT_TAVILY_MONTHLY_CAP, 1, 1_000_000);
}

function getEffectiveCacheTtlMs(): number {
  return parseBoundedIntEnv(
    'TAVILY_CACHE_TTL_MS',
    DEFAULT_TAVILY_CACHE_TTL_MS,
    1_000,
    24 * 60 * 60 * 1000
  );
}

function getEffectiveMaxConcurrency(): number {
  return parseBoundedIntEnv('TAVILY_MAX_CONCURRENCY', DEFAULT_TAVILY_MAX_CONCURRENCY, 1, 16);
}

function getEffectiveMaxQueueSize(): number {
  return parseBoundedIntEnv('TAVILY_MAX_QUEUE_SIZE', DEFAULT_TAVILY_MAX_QUEUE_SIZE, 1, 200);
}

function getEffectiveQueueWaitMs(): number {
  return parseBoundedIntEnv('TAVILY_QUEUE_WAIT_MS', DEFAULT_TAVILY_QUEUE_WAIT_MS, 100, 30_000);
}

function syncUsageWindows(): PersistedTavilyUsage {
  const state = ensureUsageLoaded();
  const todayUtc = getCurrentUtcDate();
  const monthUtc = getCurrentUtcMonth();
  let changed = false;

  if (state.daily.utcDate !== todayUtc) {
    state.daily = { utcDate: todayUtc, used: 0 };
    changed = true;
  }
  if (state.monthly.utcMonth !== monthUtc) {
    state.monthly = { utcMonth: monthUtc, used: 0 };
    changed = true;
  }
  if (changed) {
    persistUsageState();
  }
  return state;
}

function pruneExpiredCache(): void {
  const now = Date.now();
  for (const [key, entry] of searchResponseCache.entries()) {
    if (now >= entry.expiresAt) {
      searchResponseCache.delete(key);
    }
  }
}

export type TavilyKeyFormatStatus =
  | 'unset'
  | 'placeholder_or_malformed'
  | 'missing_tvly_prefix'
  | 'tvly_format_ok';

export function normalizeTavilyApiKey(raw: string | undefined): {
  apiKey: string;
  formatStatus: TavilyKeyFormatStatus;
} {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/^Bearer\s+/i, '')
    .replace(/[\r\n]+/g, '')
    .trim();

  if (!cleaned) {
    return { apiKey: '', formatStatus: 'unset' };
  }
  if (
    /^(my_|your_|replace|placeholder|changeme|example|none|null|undefined)/i.test(cleaned) ||
    /^tvly-(my_|your_|replace|placeholder|changeme|example|test_placeholder)/i.test(cleaned) ||
    /\s/.test(cleaned)
  ) {
    return { apiKey: '', formatStatus: 'placeholder_or_malformed' };
  }
  if (!/^tvly-/i.test(cleaned)) {
    return { apiKey: cleaned, formatStatus: 'missing_tvly_prefix' };
  }
  if (!/^tvly-[a-zA-Z0-9._-]{6,}$/i.test(cleaned)) {
    return { apiKey: '', formatStatus: 'placeholder_or_malformed' };
  }
  return { apiKey: cleaned, formatStatus: 'tvly_format_ok' };
}

export function buildTavilyRequestHeaders(apiKey: string): {
  headers: Record<string, string>;
  xApiKeyHeaderInjected: boolean;
} {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey) {
    headers['x-api-key'] = apiKey;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  const injectedValue = headers['x-api-key'];
  const xApiKeyHeaderInjected = Boolean(
    typeof injectedValue === 'string' &&
      injectedValue.length > 0 &&
      apiKey.length > 0 &&
      injectedValue === apiKey
  );
  return { headers, xApiKeyHeaderInjected };
}

export function getTavilyKeyDiagnostic(options?: {
  xApiKeyHeaderInjected?: boolean;
}): TavilyHeaderDiagnostic {
  const { apiKey, formatStatus } = normalizeTavilyApiKey(process.env.TAVILY_API_KEY);
  const tavilyKeyPresent = Boolean(apiKey);
  const tavilyKeyFormatValid = formatStatus === 'tvly_format_ok';
  const { xApiKeyHeaderInjected: dryRunInjected } = buildTavilyRequestHeaders(apiKey);

  return {
    envVarName: 'TAVILY_API_KEY',
    headerName: 'x-api-key',
    tavilyKeyPresent,
    tavilyKeyFormatValid,
    keyFormatStatus: formatStatus,
    xApiKeyHeaderInjected:
      typeof options?.xApiKeyHeaderInjected === 'boolean'
        ? options.xApiKeyHeaderInjected
        : tavilyKeyPresent && dryRunInjected,
    checkedAt: new Date().toISOString(),
  };
}

export function getTavilyDailyStatus(): TavilyDailyCapStatus & {
  configured: boolean;
  envVarName: 'TAVILY_API_KEY';
  endpoint: string;
  authHeaderMode: 'x-api-key + Authorization: Bearer + body api_key';
  keyFormatStatus: TavilyKeyFormatStatus;
  headerDiagnostic: TavilyHeaderDiagnostic;
  monthly: TavilyMonthlyCapStatus;
  cache: TavilyCacheMetrics;
  queue: TavilyQueueMetrics;
  lastTestResult: TavilyLastTestResult | null;
} {
  const state = syncUsageWindows();
  pruneExpiredCache();
  const dailyLimit = getEffectiveDailyCap();
  const monthlyLimit = getEffectiveMonthlyCap();
  const dailyUsed = state.daily.used;
  const monthlyUsed = state.monthly.used;
  const { apiKey, formatStatus } = normalizeTavilyApiKey(process.env.TAVILY_API_KEY);
  const headerDiagnostic = getTavilyKeyDiagnostic();

  return {
    configured: Boolean(apiKey),
    envVarName: 'TAVILY_API_KEY',
    endpoint: TAVILY_SEARCH_ENDPOINT,
    authHeaderMode: 'x-api-key + Authorization: Bearer + body api_key',
    keyFormatStatus: formatStatus,
    headerDiagnostic,
    utcDate: state.daily.utcDate,
    used: dailyUsed,
    limit: dailyLimit,
    remaining: Math.max(0, dailyLimit - dailyUsed),
    monthly: {
      utcMonth: state.monthly.utcMonth,
      used: monthlyUsed,
      limit: monthlyLimit,
      remaining: Math.max(0, monthlyLimit - monthlyUsed),
    },
    cache: {
      entries: searchResponseCache.size,
      hits: state.stats.cacheHits,
      ttlMs: getEffectiveCacheTtlMs(),
    },
    queue: {
      active: activeRequests,
      queued: pendingQueue.length,
      maxConcurrency: getEffectiveMaxConcurrency(),
      maxQueueSize: getEffectiveMaxQueueSize(),
      queuedTotal: state.stats.queuedRequests,
      deduplicatedHits: state.stats.deduplicatedHits,
      rejected: state.stats.queueRejected,
    },
    lastTestResult,
  };
}

export function resetTavilyDailyUsageForTests(options?: { removeStoreFile?: boolean }): void {
  usageState = createFreshUsageState();
  loadedUsagePath = getUsageStorePath();
  lastTestResult = null;
  searchResponseCache.clear();
  inFlightRequests.clear();
  while (pendingQueue.length > 0) {
    const waiter = pendingQueue.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('Tavily queue reset for tests.'));
    }
  }
  activeRequests = 0;
  if (options?.removeStoreFile) {
    try {
      const targetPath = getUsageStorePath();
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // Ignore cleanup errors
    }
  } else {
    persistUsageState();
  }
}

export function sanitizePublicHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeDateLabel(rawDate: unknown, fallbackDate: string): string {
  if (typeof rawDate === 'string' && rawDate.trim()) {
    const clean = rawDate.trim();
    const parsed = new Date(clean);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
      return clean.slice(0, 10);
    }
  }
  return fallbackDate;
}

const DEFAULT_SEARCH_ALTERNATIVES = [
  'Check official government, registry, or company websites directly.',
  'Paste a specific link or document excerpt here so PHOENIX can review it with you.',
  'Ask for general background guidance (clearly labeled as unverified against live search).',
];

function buildCapSnapshots() {
  const status = getTavilyDailyStatus();
  return {
    dailyCap: {
      utcDate: status.utcDate,
      used: status.used,
      limit: status.limit,
      remaining: status.remaining,
    },
    monthlyCap: {
      utcMonth: status.monthly.utcMonth,
      used: status.monthly.used,
      limit: status.monthly.limit,
      remaining: status.monthly.remaining,
    },
  };
}

function buildUnavailableResult(params: {
  query: string;
  retrievedDate: string;
  attempts: number;
  requestSent?: boolean;
  httpStatus?: number | null;
  executionTimeMs: number;
  shortNotice: string;
  internalError: string;
  errorCategory: TavilySearchResult['errorCategory'];
  headerDiagnostic?: TavilyHeaderDiagnostic;
}): TavilySearchResult {
  const caps = buildCapSnapshots();
  return {
    tool: 'web_search',
    provider: 'tavily',
    ok: false,
    isFallback: true,
    sourceLabel: 'Awaiting external confirmation',
    query: params.query,
    results: [],
    retrievedDate: params.retrievedDate,
    attempts: params.attempts,
    requestSent: Boolean(params.requestSent),
    httpStatus: params.httpStatus ?? null,
    executionTimeMs: params.executionTimeMs,
    dailyCap: caps.dailyCap,
    monthlyCap: caps.monthlyCap,
    headerDiagnostic:
      params.headerDiagnostic ||
      getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false }),
    shortNotice: params.shortNotice,
    alternatives: DEFAULT_SEARCH_ALTERNATIVES,
    internalError: params.internalError,
    errorCategory: params.errorCategory,
  };
}

function recordDiagnostic(entry: TavilyLastTestResult): void {
  lastTestResult = entry;
  if (!entry.ok) {
    console.warn('[TAVILY_SEARCH_DIAGNOSTIC]', {
      source: entry.source,
      query: entry.query,
      requestSent: entry.requestSent,
      httpStatus: entry.httpStatus,
      errorCategory: entry.errorCategory,
      reason: entry.reason,
      executionTimeMs: entry.executionTimeMs,
    });
  }
}

function buildNormalizedCacheKey(
  cleanQuery: string,
  searchDepth: 'basic' | 'advanced',
  maxResults: number,
  includeAnswer: boolean
): string {
  const normQuery = cleanQuery.toLowerCase().replace(/\s+/g, ' ').trim();
  return `${normQuery}::${searchDepth}::${maxResults}::${includeAnswer ? '1' : '0'}`;
}

function setCacheEntry(cacheKey: string, result: TavilySearchResult): void {
  pruneExpiredCache();
  if (searchResponseCache.has(cacheKey)) {
    searchResponseCache.delete(cacheKey);
  }
  while (searchResponseCache.size >= DEFAULT_TAVILY_CACHE_MAX_ENTRIES) {
    const oldestKey = searchResponseCache.keys().next().value;
    if (!oldestKey) break;
    searchResponseCache.delete(oldestKey);
  }
  searchResponseCache.set(cacheKey, {
    storedAt: Date.now(),
    expiresAt: Date.now() + getEffectiveCacheTtlMs(),
    result,
  });
}

async function acquireQueueSlot(): Promise<{ queuedMs: number }> {
  const maxConcurrency = getEffectiveMaxConcurrency();
  if (activeRequests < maxConcurrency) {
    activeRequests += 1;
    return { queuedMs: 0 };
  }

  const state = syncUsageWindows();
  const maxQueueSize = getEffectiveMaxQueueSize();
  if (pendingQueue.length >= maxQueueSize) {
    state.stats.queueRejected += 1;
    persistUsageState();
    throw new Error('QUEUE_FULL');
  }

  state.stats.queuedRequests += 1;
  persistUsageState();
  const queuedAt = performance.now();
  const queueWaitMs = getEffectiveQueueWaitMs();

  await new Promise<void>((resolve, reject) => {
    const waiter: QueueWaiter = {
      resolve: () => {
        clearTimeout(waiter.timer);
        resolve();
      },
      reject: (err: Error) => {
        clearTimeout(waiter.timer);
        reject(err);
      },
      timer: setTimeout(() => {
        const idx = pendingQueue.indexOf(waiter);
        if (idx !== -1) pendingQueue.splice(idx, 1);
        const s = syncUsageWindows();
        s.stats.queueRejected += 1;
        persistUsageState();
        reject(new Error('QUEUE_TIMEOUT'));
      }, queueWaitMs),
    };
    pendingQueue.push(waiter);
  });

  return { queuedMs: parseFloat((performance.now() - queuedAt).toFixed(2)) };
}

function releaseQueueSlot(): void {
  const next = pendingQueue.shift();
  if (next) {
    next.resolve();
    return;
  }
  activeRequests = Math.max(0, activeRequests - 1);
}

export async function executeTavilySearchTool(
  input: TavilySearchInput,
  options?: {
    diagnosticSource?: 'live_search' | 'admin_test';
    bypassCache?: boolean;
    fetchImpl?: typeof fetch;
  }
): Promise<TavilySearchResult> {
  const startedAt = performance.now();
  const cleanQuery = String(input?.query || '').trim().slice(0, 400);
  const retrievedDate = getCurrentUtcDate();
  const diagnosticSource = options?.diagnosticSource || 'live_search';
  const fetchFn = options?.fetchImpl || globalThis.fetch;

  if (!cleanQuery) {
    return buildUnavailableResult({
      query: '',
      retrievedDate,
      attempts: 0,
      requestSent: false,
      httpStatus: null,
      executionTimeMs: 0,
      shortNotice: 'Live web search needs a specific question or search query.',
      internalError: 'Empty web search query.',
      errorCategory: 'INVALID_RESPONSE',
    });
  }

  // Deterministic non-production simulation hooks for automated regression testing
  if (process.env.NODE_ENV !== 'production' && input.simulateFailure) {
    if (input.simulateFailure === 'unconfigured') {
      return buildUnavailableResult({
        query: cleanQuery,
        retrievedDate,
        attempts: 0,
        requestSent: false,
        httpStatus: null,
        executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
        shortNotice: 'Live web search is unavailable right now.',
        internalError: 'Simulated unconfigured TAVILY_API_KEY.',
        errorCategory: 'UNCONFIGURED',
      });
    }
    if (input.simulateFailure === 'cap') {
      const caps = buildCapSnapshots();
      return {
        tool: 'web_search',
        provider: 'tavily',
        ok: false,
        isFallback: true,
        sourceLabel: 'Awaiting external confirmation',
        query: cleanQuery,
        results: [],
        retrievedDate,
        attempts: 0,
        requestSent: false,
        httpStatus: null,
        executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
        dailyCap: {
          utcDate: caps.dailyCap.utcDate,
          used: caps.dailyCap.limit,
          limit: caps.dailyCap.limit,
          remaining: 0,
        },
        monthlyCap: caps.monthlyCap,
        headerDiagnostic: getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false }),
        shortNotice: 'Daily live web search limit reached for today.',
        alternatives: DEFAULT_SEARCH_ALTERNATIVES,
        internalError: `Daily Tavily search cap (${caps.dailyCap.limit}/day) reached (simulated).`,
        errorCategory: 'DAILY_CAP_REACHED',
      };
    }
    if (input.simulateFailure === 'monthly_cap') {
      const caps = buildCapSnapshots();
      return {
        tool: 'web_search',
        provider: 'tavily',
        ok: false,
        isFallback: true,
        sourceLabel: 'Awaiting external confirmation',
        query: cleanQuery,
        results: [],
        retrievedDate,
        attempts: 0,
        requestSent: false,
        httpStatus: null,
        executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
        dailyCap: caps.dailyCap,
        monthlyCap: {
          utcMonth: caps.monthlyCap.utcMonth,
          used: caps.monthlyCap.limit,
          limit: caps.monthlyCap.limit,
          remaining: 0,
        },
        headerDiagnostic: getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false }),
        shortNotice: 'Monthly live web search limit reached.',
        alternatives: DEFAULT_SEARCH_ALTERNATIVES,
        internalError: `Monthly Tavily search cap (${caps.monthlyCap.limit}/month) reached (simulated).`,
        errorCategory: 'MONTHLY_CAP_REACHED',
      };
    }
    if (input.simulateFailure === 'queue_busy') {
      return buildUnavailableResult({
        query: cleanQuery,
        retrievedDate,
        attempts: 0,
        requestSent: false,
        httpStatus: null,
        executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
        shortNotice: 'Live web search is busy right now. Please try again in a moment.',
        internalError: 'Simulated Tavily concurrency queue saturation.',
        errorCategory: 'QUEUE_BUSY',
      });
    }
    if (input.simulateFailure === 'timeout' || input.simulateFailure === 'error') {
      const attempts = 1 + TAVILY_MAX_RETRIES;
      return buildUnavailableResult({
        query: cleanQuery,
        retrievedDate,
        attempts,
        executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
        shortNotice: 'Live web search is unavailable right now.',
        internalError:
          input.simulateFailure === 'timeout'
            ? `Simulated Tavily 10s timeout across ${attempts} attempt(s).`
            : `Simulated Tavily network error across ${attempts} attempt(s).`,
        errorCategory: input.simulateFailure === 'timeout' ? 'TIMEOUT' : 'SIMULATED_FAILURE',
      });
    }
  }

  const { apiKey, formatStatus } = normalizeTavilyApiKey(process.env.TAVILY_API_KEY);
  const keyFormatValid = formatStatus === 'tvly_format_ok';
  if (!apiKey) {
    const reasonText =
      formatStatus === 'placeholder_or_malformed'
        ? 'TAVILY_API_KEY contains a placeholder or malformed value in server environment.'
        : 'TAVILY_API_KEY is not configured in server environment.';
    const diag = getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false });
    const res = buildUnavailableResult({
      query: cleanQuery,
      retrievedDate,
      attempts: 0,
      requestSent: false,
      httpStatus: null,
      executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
      shortNotice: 'Live web search is unavailable right now.',
      internalError: reasonText,
      errorCategory: 'UNCONFIGURED',
      headerDiagnostic: diag,
    });
    recordDiagnostic({
      timestamp: new Date().toISOString(),
      query: cleanQuery,
      ok: false,
      requestSent: false,
      httpStatus: null,
      reason: reasonText,
      errorCategory: 'UNCONFIGURED',
      resultsCount: 0,
      executionTimeMs: res.executionTimeMs,
      source: diagnosticSource,
      xApiKeyHeaderInjected: false,
      tavilyKeyPresent: false,
      tavilyKeyFormatValid: false,
    });
    return res;
  }

  const maxResults = Math.min(8, Math.max(1, Number(input.maxResults) || 5));
  const searchDepth = input.searchDepth === 'advanced' ? 'advanced' : 'basic';
  const includeAnswer = input.includeAnswer !== false;
  const cacheKey = buildNormalizedCacheKey(cleanQuery, searchDepth, maxResults, includeAnswer);

  // 1. Shared normalized query cache (never consumes daily/monthly quota)
  if (!options?.bypassCache) {
    pruneExpiredCache();
    const cachedEntry = searchResponseCache.get(cacheKey);
    if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
      const state = syncUsageWindows();
      state.stats.cacheHits += 1;
      persistUsageState();
      const caps = buildCapSnapshots();
      const executionTimeMs = parseFloat((performance.now() - startedAt).toFixed(2));
      const cachedHeaderDiag = getTavilyKeyDiagnostic({
        xApiKeyHeaderInjected: Boolean(cachedEntry.result.headerDiagnostic?.xApiKeyHeaderInjected),
      });
      const cloned: TavilySearchResult = {
        ...cachedEntry.result,
        results: cachedEntry.result.results.map((r) => ({ ...r })),
        cached: true,
        deduplicated: false,
        requestSent: false,
        attempts: 0,
        executionTimeMs,
        dailyCap: caps.dailyCap,
        monthlyCap: caps.monthlyCap,
        headerDiagnostic: cachedHeaderDiag,
      };
      recordDiagnostic({
        timestamp: new Date().toISOString(),
        query: cleanQuery,
        ok: true,
        requestSent: false,
        httpStatus: cachedEntry.result.httpStatus,
        reason: `Served ${cloned.results.length} result(s) from shared query cache`,
        resultsCount: cloned.results.length,
        executionTimeMs,
        source: diagnosticSource,
        xApiKeyHeaderInjected: cachedHeaderDiag.xApiKeyHeaderInjected,
        tavilyKeyPresent: cachedHeaderDiag.tavilyKeyPresent,
        tavilyKeyFormatValid: cachedHeaderDiag.tavilyKeyFormatValid,
      });
      return cloned;
    }
  }

  // 2. Single-flight in-flight deduplication for concurrent identical queries
  if (!options?.bypassCache) {
    const existingFlight = inFlightRequests.get(cacheKey);
    if (existingFlight) {
      const sharedResult = await existingFlight;
      const state = syncUsageWindows();
      state.stats.deduplicatedHits += 1;
      persistUsageState();
      const caps = buildCapSnapshots();
      return {
        ...sharedResult,
        results: sharedResult.results.map((r) => ({ ...r })),
        deduplicated: true,
        cached: false,
        executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
        dailyCap: caps.dailyCap,
        monthlyCap: caps.monthlyCap,
      };
    }
  }

  // 3. Enforce shared UTC daily and monthly caps before queueing
  const stateBefore = syncUsageWindows();
  const dailyLimit = getEffectiveDailyCap();
  const monthlyLimit = getEffectiveMonthlyCap();

  if (stateBefore.monthly.used >= monthlyLimit) {
    const diag = getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false });
    const res = buildUnavailableResult({
      query: cleanQuery,
      retrievedDate,
      attempts: 0,
      requestSent: false,
      httpStatus: null,
      executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
      shortNotice: 'Monthly live web search limit reached.',
      internalError: `Tavily monthly cap reached (${stateBefore.monthly.used}/${monthlyLimit} on ${stateBefore.monthly.utcMonth}).`,
      errorCategory: 'MONTHLY_CAP_REACHED',
      headerDiagnostic: diag,
    });
    recordDiagnostic({
      timestamp: new Date().toISOString(),
      query: cleanQuery,
      ok: false,
      requestSent: false,
      httpStatus: null,
      reason: res.internalError || 'Monthly Tavily search cap reached.',
      errorCategory: 'MONTHLY_CAP_REACHED',
      resultsCount: 0,
      executionTimeMs: res.executionTimeMs,
      source: diagnosticSource,
      xApiKeyHeaderInjected: false,
      tavilyKeyPresent: diag.tavilyKeyPresent,
      tavilyKeyFormatValid: diag.tavilyKeyFormatValid,
    });
    return res;
  }

  if (stateBefore.daily.used >= dailyLimit) {
    const diag = getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false });
    const res = buildUnavailableResult({
      query: cleanQuery,
      retrievedDate,
      attempts: 0,
      requestSent: false,
      httpStatus: null,
      executionTimeMs: parseFloat((performance.now() - startedAt).toFixed(2)),
      shortNotice: 'Daily live web search limit reached for today.',
      internalError: `Tavily daily cap reached (${stateBefore.daily.used}/${dailyLimit} on ${stateBefore.daily.utcDate}).`,
      errorCategory: 'DAILY_CAP_REACHED',
      headerDiagnostic: diag,
    });
    recordDiagnostic({
      timestamp: new Date().toISOString(),
      query: cleanQuery,
      ok: false,
      requestSent: false,
      httpStatus: null,
      reason: res.internalError || 'Daily Tavily search cap reached.',
      errorCategory: 'DAILY_CAP_REACHED',
      resultsCount: 0,
      executionTimeMs: res.executionTimeMs,
      source: diagnosticSource,
      xApiKeyHeaderInjected: false,
      tavilyKeyPresent: diag.tavilyKeyPresent,
      tavilyKeyFormatValid: diag.tavilyKeyFormatValid,
    });
    return res;
  }

  // 4. Execute through concurrency queue + single-flight tracker
  const runSearchPromise = (async (): Promise<TavilySearchResult> => {
    let slotAcquired = false;
    let queuedMs = 0;

    try {
      const slot = await acquireQueueSlot();
      slotAcquired = true;
      queuedMs = slot.queuedMs;
    } catch (queueErr: any) {
      const msg = String(queueErr?.message || 'QUEUE_BUSY');
      const executionTimeMs = parseFloat((performance.now() - startedAt).toFixed(2));
      const internalError =
        msg === 'QUEUE_FULL'
          ? `Tavily concurrency queue is full (${getEffectiveMaxQueueSize()} waiting).`
          : `Tavily queue wait exceeded ${getEffectiveQueueWaitMs()}ms.`;
      const diag = getTavilyKeyDiagnostic({ xApiKeyHeaderInjected: false });
      const res = buildUnavailableResult({
        query: cleanQuery,
        retrievedDate,
        attempts: 0,
        requestSent: false,
        httpStatus: null,
        executionTimeMs,
        shortNotice: 'Live web search is busy right now. Please try again in a moment.',
        internalError,
        errorCategory: 'QUEUE_BUSY',
        headerDiagnostic: diag,
      });
      recordDiagnostic({
        timestamp: new Date().toISOString(),
        query: cleanQuery,
        ok: false,
        requestSent: false,
        httpStatus: null,
        reason: internalError,
        errorCategory: 'QUEUE_BUSY',
        resultsCount: 0,
        executionTimeMs,
        source: diagnosticSource,
        xApiKeyHeaderInjected: false,
        tavilyKeyPresent: diag.tavilyKeyPresent,
        tavilyKeyFormatValid: diag.tavilyKeyFormatValid,
      });
      return res;
    }

    try {
      let attempts = 0;
      let requestSent = false;
      let lastHttpStatus: number | null = null;
      let lastErrorMsg = 'Tavily search failed.';
      let lastCategory: TavilySearchResult['errorCategory'] = 'NETWORK_ERROR';
      let lastXApiKeyHeaderInjected = false;

      while (attempts <= TAVILY_MAX_RETRIES) {
        attempts += 1;
        const currentState = syncUsageWindows();
        if (currentState.monthly.used >= getEffectiveMonthlyCap()) {
          lastErrorMsg = `Tavily monthly cap reached (${currentState.monthly.used}/${getEffectiveMonthlyCap()}).`;
          lastCategory = 'MONTHLY_CAP_REACHED';
          break;
        }
        if (currentState.daily.used >= getEffectiveDailyCap()) {
          lastErrorMsg = `Tavily daily cap reached (${currentState.daily.used}/${getEffectiveDailyCap()}).`;
          lastCategory = 'DAILY_CAP_REACHED';
          break;
        }
        // Increment & persist daily and monthly counters atomically prior to external call
        currentState.daily.used += 1;
        currentState.monthly.used += 1;
        persistUsageState();

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TAVILY_TIMEOUT_MS);

        try {
          const { headers: requestHeaders, xApiKeyHeaderInjected } =
            buildTavilyRequestHeaders(apiKey);
          lastXApiKeyHeaderInjected = xApiKeyHeaderInjected;
          requestSent = true;
          const response = await fetchFn(TAVILY_SEARCH_ENDPOINT, {
            method: 'POST',
            signal: controller.signal,
            headers: requestHeaders,
            body: JSON.stringify({
              api_key: apiKey,
              query: cleanQuery,
              search_depth: searchDepth,
              max_results: maxResults,
              include_answer: includeAnswer,
              include_raw_content: false,
            }),
          });

          clearTimeout(timer);
          lastHttpStatus = response.status;

          if (!response.ok) {
            let errorDetail = '';
            try {
              const errBody: any = await response.json();
              const rawDetail =
                errBody?.detail?.error || errBody?.error || errBody?.message || '';
              if (typeof rawDetail === 'string' && rawDetail.trim()) {
                errorDetail = rawDetail
                  .replace(/tvly-[a-zA-Z0-9_-]+/g, '[redacted]')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 160);
              }
            } catch {
              // Ignore non-JSON error body
            }
            lastCategory = 'HTTP_ERROR';
            lastErrorMsg = `Tavily HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}${
              errorDetail ? ` — ${errorDetail}` : ''
            }`.trim();
            // Do not burn search quota or retry on permanent auth rejections (401/403)
            if (response.status === 401 || response.status === 403) {
              const rollbackState = syncUsageWindows();
              rollbackState.daily.used = Math.max(0, rollbackState.daily.used - 1);
              rollbackState.monthly.used = Math.max(0, rollbackState.monthly.used - 1);
              persistUsageState();
              break;
            }
            if (response.status === 432 || response.status === 433) {
              break;
            }
            continue;
          }

          const payload: any = await response.json();
          const rawResults = Array.isArray(payload?.results) ? payload.results : [];
          const seenUrls = new Set<string>();
          const normalizedResults: TavilySearchSourceItem[] = [];

          for (const item of rawResults) {
            const safeUrl = sanitizePublicHttpUrl(item?.url);
            if (!safeUrl || seenUrls.has(safeUrl)) continue;
            seenUrls.add(safeUrl);
            const title = String(item?.title || safeUrl).replace(/\s+/g, ' ').trim().slice(0, 180);
            const snippet = String(item?.content || item?.snippet || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 420);
            const date = normalizeDateLabel(item?.published_date, retrievedDate);
            normalizedResults.push({
              title,
              url: safeUrl,
              snippet,
              date,
              score: typeof item?.score === 'number' ? item.score : undefined,
            });
          }

          const capsAfter = buildCapSnapshots();
          const executionTimeMs = parseFloat((performance.now() - startedAt).toFixed(2));
          const headerDiagnostic = getTavilyKeyDiagnostic({
            xApiKeyHeaderInjected: lastXApiKeyHeaderInjected,
          });
          recordDiagnostic({
            timestamp: new Date().toISOString(),
            query: cleanQuery,
            ok: true,
            requestSent: true,
            httpStatus: response.status,
            reason:
              normalizedResults.length > 0
                ? `Returned ${normalizedResults.length} verified result(s)`
                : 'HTTP 200 with 0 results',
            resultsCount: normalizedResults.length,
            executionTimeMs,
            source: diagnosticSource,
            xApiKeyHeaderInjected: lastXApiKeyHeaderInjected,
            tavilyKeyPresent: headerDiagnostic.tavilyKeyPresent,
            tavilyKeyFormatValid: keyFormatValid,
          });

          const successResult: TavilySearchResult = {
            tool: 'web_search',
            provider: 'tavily',
            ok: true,
            isFallback: false,
            sourceLabel: normalizedResults.length > 0 ? 'Verified information' : 'Awaiting external confirmation',
            query: cleanQuery,
            answer: typeof payload?.answer === 'string' && payload.answer.trim() ? payload.answer.trim() : undefined,
            results: normalizedResults,
            retrievedDate,
            attempts,
            requestSent: true,
            cached: false,
            deduplicated: false,
            queuedMs,
            httpStatus: response.status,
            executionTimeMs,
            dailyCap: capsAfter.dailyCap,
            monthlyCap: capsAfter.monthlyCap,
            headerDiagnostic,
          };

          if (!options?.bypassCache) {
            setCacheEntry(cacheKey, successResult);
          }

          return successResult;
        } catch (err: any) {
          clearTimeout(timer);
          const isAbort = err?.name === 'AbortError' || /abort|timeout/i.test(String(err?.message || ''));
          lastCategory = isAbort ? 'TIMEOUT' : 'NETWORK_ERROR';
          lastErrorMsg = isAbort
            ? `Tavily request timed out after ${TAVILY_TIMEOUT_MS}ms`
            : String(err?.message || 'Tavily network failure')
                .replace(/tvly-[a-zA-Z0-9_-]+/g, '[redacted]')
                .slice(0, 180);
        }
      }

      const executionTimeMs = parseFloat((performance.now() - startedAt).toFixed(2));
      const headerDiagnostic = getTavilyKeyDiagnostic({
        xApiKeyHeaderInjected: lastXApiKeyHeaderInjected,
      });
      console.error(
        '[TAVILY_API_ERROR]',
        JSON.stringify({
          service: 'tavily',
          status: lastHttpStatus ?? 502,
          category: lastCategory,
          reason: lastErrorMsg,
          attempts,
          requestSent,
          keyPresent: headerDiagnostic.tavilyKeyPresent,
          keyFormatValid,
          timestamp: new Date().toISOString(),
        })
      );

      recordDiagnostic({
        timestamp: new Date().toISOString(),
        query: cleanQuery,
        ok: false,
        requestSent,
        httpStatus: lastHttpStatus,
        reason: lastErrorMsg,
        errorCategory: lastCategory,
        resultsCount: 0,
        executionTimeMs,
        source: diagnosticSource,
        xApiKeyHeaderInjected: lastXApiKeyHeaderInjected,
        tavilyKeyPresent: headerDiagnostic.tavilyKeyPresent,
        tavilyKeyFormatValid: keyFormatValid,
      });

      return buildUnavailableResult({
        query: cleanQuery,
        retrievedDate,
        attempts,
        requestSent,
        httpStatus: lastHttpStatus,
        executionTimeMs,
        shortNotice:
          lastCategory === 'MONTHLY_CAP_REACHED'
            ? 'Monthly live web search limit reached.'
            : lastCategory === 'DAILY_CAP_REACHED'
            ? 'Daily live web search limit reached for today.'
            : 'Live web search is unavailable right now.',
        internalError: lastErrorMsg,
        errorCategory: lastCategory,
        headerDiagnostic,
      });
    } finally {
      if (slotAcquired) {
        releaseQueueSlot();
      }
    }
  })();

  if (!options?.bypassCache) {
    inFlightRequests.set(cacheKey, runSearchPromise);
  }
  try {
    return await runSearchPromise;
  } finally {
    if (!options?.bypassCache && inFlightRequests.get(cacheKey) === runSearchPromise) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

export interface MissionSearchLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'REASONING' | 'EXEC' | 'SUCCESS' | 'WARN';
  stage: string;
  title: string;
  message: string;
  stepId?: string;
  simulated: false;
  toolType: 'REAL';
  payload?: Record<string, any>;
}

export function buildTavilySearchLogs(result: {
  query: string;
  ok: boolean;
  isFallback?: boolean;
  provider?: string;
  cached?: boolean;
  deduplicated?: boolean;
  answer?: string;
  results?: Array<{ title?: string; url?: string; uri?: string; date?: string; snippet?: string }>;
  retrievedDate?: string;
  executionTimeMs?: number;
  dailyCap?: { used: number; limit: number };
  monthlyCap?: { used: number; limit: number };
  headerDiagnostic?: TavilyHeaderDiagnostic;
  shortNotice?: string;
  errorCategory?: string;
}): string[] {
  const provider = result.provider || 'tavily';
  const results = Array.isArray(result.results) ? result.results : [];
  const retrievedDate = result.retrievedDate || new Date().toISOString().slice(0, 10);
  const modeFlags = [
    result.cached ? 'cached' : null,
    result.deduplicated ? 'deduplicated' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const logs: string[] = [
    `[TAVILY_QUERY] Query: "${result.query}" (provider: ${provider}${modeFlags ? `, ${modeFlags}` : ''})`,
  ];

  if (result.headerDiagnostic) {
    logs.push(
      `[TAVILY_DIAGNOSTIC] TAVILY_API_KEY present=${result.headerDiagnostic.tavilyKeyPresent} formatValid=${result.headerDiagnostic.tavilyKeyFormatValid} (${result.headerDiagnostic.keyFormatStatus}) xApiKeyHeaderInjected=${result.headerDiagnostic.xApiKeyHeaderInjected}`
    );
  }

  if (result.ok) {
    const capParts: string[] = [];
    if (result.dailyCap) capParts.push(`daily: ${result.dailyCap.used}/${result.dailyCap.limit}`);
    if (result.monthlyCap) capParts.push(`monthly: ${result.monthlyCap.used}/${result.monthlyCap.limit}`);
    const capText = capParts.length > 0 ? ` (${capParts.join(', ')})` : '';
    const hasSources = results.length > 0;
    logs.push(
      `[TAVILY_SEARCH] ${hasSources ? 'Verified information' : 'Search completed'}: ${results.length} source(s) retrieved on ${retrievedDate} in ${result.executionTimeMs ?? 0}ms${capText}.`
    );
    if (result.answer && result.answer.trim()) {
      logs.push(`[TAVILY_ANSWER] ${result.answer.replace(/\s+/g, ' ').trim().slice(0, 320)}`);
    }
    results.forEach((item, idx) => {
      const link = item.url || item.uri || '';
      const dateLabel = item.date || retrievedDate;
      const snippet = item.snippet
        ? ` | ${String(item.snippet).replace(/\s+/g, ' ').trim().slice(0, 180)}`
        : '';
      logs.push(
        `[TAVILY_RESULT ${idx + 1}] ${item.title || link || 'Result'} (${dateLabel}) — ${link}${snippet}`
      );
    });
  } else {
    logs.push(
      `[TAVILY_FALLBACK] ${result.shortNotice || 'Live Tavily web search unavailable.'} (${result.errorCategory || 'FALLBACK'})`
    );
  }

  return logs;
}

export function buildTavilyMissionLogEntries(params: {
  query: string;
  results: Array<{ title?: string; url?: string; uri?: string; date?: string; snippet?: string }>;
  answer?: string;
  retrievedDate?: string;
  executionTimeMs?: number;
  stepId?: string;
  stage?: string;
  provider?: string;
  isFallback?: boolean;
  cached?: boolean;
  deduplicated?: boolean;
  shortNotice?: string;
  dailyCap?: { used: number; limit: number };
  monthlyCap?: { used: number; limit: number };
}): MissionSearchLogEntry[] {
  const nowEpoch = Date.now();
  const timestamp = new Date(nowEpoch).toLocaleTimeString();
  const stage = params.stage || 'EXECUTE';
  const provider = params.provider || 'tavily';
  const retrievedDate = params.retrievedDate || new Date(nowEpoch).toISOString().slice(0, 10);
  const results = Array.isArray(params.results) ? params.results : [];
  const capSummary = [
    params.dailyCap ? `daily ${params.dailyCap.used}/${params.dailyCap.limit}` : null,
    params.monthlyCap ? `monthly ${params.monthlyCap.used}/${params.monthlyCap.limit}` : null,
    params.cached ? 'cached' : null,
    params.deduplicated ? 'deduplicated' : null,
  ]
    .filter(Boolean)
    .join(', ');

  const entries: MissionSearchLogEntry[] = [
    {
      id: `log-tavily-query-${nowEpoch}`,
      timestamp,
      level: 'EXEC',
      stage,
      title: 'Web Search Query Dispatched',
      message: `Triggered ${provider} search for "${params.query}" (${results.length} result(s) mapped${capSummary ? `, ${capSummary}` : ''}).`,
      stepId: params.stepId,
      simulated: false,
      toolType: 'REAL',
      payload: {
        provider,
        query: params.query,
        retrievedDate,
        executionTimeMs: params.executionTimeMs,
        resultCount: results.length,
        cached: Boolean(params.cached),
        deduplicated: Boolean(params.deduplicated),
      },
    },
  ];

  if (params.isFallback && results.length === 0) {
    entries.push({
      id: `log-tavily-fallback-${nowEpoch}-0`,
      timestamp,
      level: 'WARN',
      stage,
      title: 'Web Search Fallback',
      message: params.shortNotice || `Live search unavailable for "${params.query}"; switched to fallback path.`,
      stepId: params.stepId,
      simulated: false,
      toolType: 'REAL',
      payload: { provider, query: params.query, isFallback: true },
    });
    return entries;
  }

  if (params.answer && params.answer.trim()) {
    entries.push({
      id: `log-tavily-answer-${nowEpoch}`,
      timestamp,
      level: 'REASONING',
      stage,
      title: 'Tavily Search Summary',
      message: params.answer.replace(/\s+/g, ' ').trim().slice(0, 400),
      stepId: params.stepId,
      simulated: false,
      toolType: 'REAL',
      payload: { provider, query: params.query, retrievedDate },
    });
  }

  results.forEach((item, idx) => {
    const link = item.url || item.uri || '';
    const title = item.title || link || `Result ${idx + 1}`;
    const dateLabel = item.date || retrievedDate;
    const snippet = item.snippet ? String(item.snippet).replace(/\s+/g, ' ').trim().slice(0, 220) : '';
    entries.push({
      id: `log-tavily-res-${nowEpoch}-${idx}`,
      timestamp,
      level: 'INFO',
      stage,
      title: `Search Result ${idx + 1} [Verified information]`,
      message: `${title} (${dateLabel}) — ${link}${snippet ? ` | ${snippet}` : ''}`,
      stepId: params.stepId,
      simulated: false,
      toolType: 'REAL',
      payload: {
        provider,
        query: params.query,
        title,
        url: link,
        date: dateLabel,
        snippet,
        sourceLabel: 'Verified information',
      },
    });
  });

  return entries;
}
