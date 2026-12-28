/**
 * Genuine Real-Time External Data Tools (No API Key Required)
 * 1. exchange_rates — open.er-api.com/v6/latest/USD (24h backend cache, 10s timeout)
 * 2. country_data   — api.worldbank.org/v2 indicators for user's country (10s timeout)
 *
 * On failure or >10s timeout, both tools cleanly return a clearly labeled
 * "Estimated projection" fallback with zero technical errors exposed to customers.
 * Internal failure reasons are returned separately for admin dashboard logging.
 */

import { detectLocalContext } from './requirementExtractor';

export const REAL_DATA_TOOL_TIMEOUT_MS = 10_000;
export const EXCHANGE_RATE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface ExchangeRateEntry {
  currency: string;
  currencyName: string;
  ratePerUsd: number;
  usd10Equivalent: number;
  usd50Equivalent: number;
  usd100Equivalent: number;
}

export interface ExchangeRatesResult {
  tool: 'exchange_rates';
  sourceLabel: 'Verified information' | 'Estimated projection';
  isFallback: boolean;
  cached: boolean;
  cacheTtlHours: number;
  cacheExpiresAt?: string;
  baseCode: 'USD';
  source: string;
  providerUrl: string;
  creditLine: string;
  updateDate: string;
  targetCurrencies: string[];
  primaryTargetCurrency: string;
  rates: Record<string, number>;
  conversions: ExchangeRateEntry[];
  markdownSummary: string;
  executionTimeMs: number;
  timestamp: string;
  internalError?: string;
  errorCategory?: 'TIMEOUT' | 'NETWORK_ERROR' | 'INVALID_RESPONSE' | 'SIMULATED_FAILURE';
}

export interface WorldBankIndicatorValue {
  id: string;
  name: string;
  value: number | null;
  formattedValue: string;
  year: string;
  source: string;
  sourceLabel: 'Verified information' | 'Estimated projection';
}

export interface CountryDataResult {
  tool: 'country_data';
  sourceLabel: 'Verified information' | 'Estimated projection';
  isFallback: boolean;
  countryName: string;
  iso3: string;
  iso2: string;
  region: string;
  incomeLevel: string;
  capitalCity: string;
  source: string;
  sourceUrl: string;
  indicators: WorldBankIndicatorValue[];
  markdownSummary: string;
  executionTimeMs: number;
  timestamp: string;
  internalError?: string;
  errorCategory?: 'TIMEOUT' | 'NETWORK_ERROR' | 'INVALID_RESPONSE' | 'COUNTRY_NOT_FOUND' | 'SIMULATED_FAILURE';
}

interface CachedExchangeData {
  fetchedAt: number;
  expiresAt: number;
  updateDate: string;
  nextUpdateDate?: string;
  providerUrl: string;
  rates: Record<string, number>;
}

let exchangeRatesCache: CachedExchangeData | null = null;

export function clearExchangeRatesCacheForTests() {
  exchangeRatesCache = null;
}

export function getExchangeRatesCacheStatus() {
  if (!exchangeRatesCache) return { cached: false, expiresAt: null };
  const active = Date.now() < exchangeRatesCache.expiresAt;
  return {
    cached: active,
    fetchedAt: new Date(exchangeRatesCache.fetchedAt).toISOString(),
    expiresAt: new Date(exchangeRatesCache.expiresAt).toISOString(),
    updateDate: exchangeRatesCache.updateDate,
  };
}

export const CURRENCY_NAMES: Record<string, string> = {
  USD: 'US Dollar',
  GHS: 'Ghanaian Cedi',
  EUR: 'Euro',
  GBP: 'British Pound Sterling',
  NGN: 'Nigerian Naira',
  KES: 'Kenyan Shilling',
  ZAR: 'South African Rand',
  CAD: 'Canadian Dollar',
  AUD: 'Australian Dollar',
  INR: 'Indian Rupee',
  UGX: 'Ugandan Shilling',
  TZS: 'Tanzanian Shilling',
  RWF: 'Rwandan Franc',
  XOF: 'West African CFA Franc',
  XAF: 'Central African CFA Franc',
  JPY: 'Japanese Yen',
  CNY: 'Chinese Yuan',
  CHF: 'Swiss Franc',
  BRL: 'Brazilian Real',
  AED: 'UAE Dirham',
  EGP: 'Egyptian Pound',
  MAD: 'Moroccan Dirham',
  ETB: 'Ethiopian Birr',
  SGD: 'Singapore Dollar',
};

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  GHS: 'GH₵',
  EUR: '€',
  GBP: '£',
  NGN: '₦',
  KES: 'KSh',
  ZAR: 'R',
  CAD: 'CA$',
  AUD: 'A$',
  INR: '₹',
  UGX: 'USh',
  TZS: 'TSh',
  RWF: 'RF',
  XOF: 'CFA',
  XAF: 'FCFA',
  JPY: '¥',
  CNY: '¥',
  CHF: 'CHF ',
  BRL: 'R$',
  AED: 'AED ',
  EGP: 'E£',
  MAD: 'MAD ',
  ETB: 'Br',
  SGD: 'S$',
};

export const COUNTRY_TO_CURRENCY: Record<string, string> = {
  Ghana: 'GHS',
  Nigeria: 'NGN',
  Kenya: 'KES',
  'South Africa': 'ZAR',
  'United Kingdom': 'GBP',
  UK: 'GBP',
  Canada: 'CAD',
  Australia: 'AUD',
  India: 'INR',
  Germany: 'EUR',
  France: 'EUR',
  Uganda: 'UGX',
  Tanzania: 'TZS',
  Rwanda: 'RWF',
  Senegal: 'XOF',
  Cameroon: 'XAF',
  Singapore: 'SGD',
  Japan: 'JPY',
  China: 'CNY',
  Brazil: 'BRL',
  UAE: 'AED',
  'United Arab Emirates': 'AED',
  Egypt: 'EGP',
  Ethiopia: 'ETB',
  Morocco: 'MAD',
  'United States': 'USD',
  USA: 'USD',
};

const ESTIMATED_FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  GHS: 12.0,
  EUR: 0.92,
  GBP: 0.78,
  NGN: 1400.0,
  KES: 130.0,
  ZAR: 18.0,
  CAD: 1.4,
  INR: 85.0,
  UGX: 3700.0,
  TZS: 2600.0,
  RWF: 1350.0,
  XOF: 605.0,
  XAF: 605.0,
  AUD: 1.52,
  SGD: 1.33,
};

const COUNTRY_ISO_MAP: Array<{
  pattern: RegExp;
  name: string;
  iso3: string;
  iso2: string;
  region: string;
  incomeLevel: string;
  capital: string;
}> = [
  { pattern: /\b(ghana|accra|kumasi|tamale|takoradi|cape\s+coast)\b/i, name: 'Ghana', iso3: 'GHA', iso2: 'GH', region: 'Sub-Saharan Africa', incomeLevel: 'Lower middle income', capital: 'Accra' },
  { pattern: /\b(nigeria|lagos|abuja|kano|ibadan)\b/i, name: 'Nigeria', iso3: 'NGA', iso2: 'NG', region: 'Sub-Saharan Africa', incomeLevel: 'Lower middle income', capital: 'Abuja' },
  { pattern: /\b(kenya|nairobi|mombasa)\b/i, name: 'Kenya', iso3: 'KEN', iso2: 'KE', region: 'Sub-Saharan Africa', incomeLevel: 'Lower middle income', capital: 'Nairobi' },
  { pattern: /\b(south\s+africa|johannesburg|cape\s+town|durban)\b/i, name: 'South Africa', iso3: 'ZAF', iso2: 'ZA', region: 'Sub-Saharan Africa', incomeLevel: 'Upper middle income', capital: 'Pretoria' },
  { pattern: /\b(united\s+states|u\.s\.a\.?|usa|new\s+york|san\s+francisco|austin)\b/i, name: 'United States', iso3: 'USA', iso2: 'US', region: 'North America', incomeLevel: 'High income', capital: 'Washington D.C.' },
  { pattern: /\b(united\s+kingdom|uk|london|manchester)\b/i, name: 'United Kingdom', iso3: 'GBR', iso2: 'GB', region: 'Europe & Central Asia', incomeLevel: 'High income', capital: 'London' },
  { pattern: /\b(canada|toronto|vancouver|montreal)\b/i, name: 'Canada', iso3: 'CAN', iso2: 'CA', region: 'North America', incomeLevel: 'High income', capital: 'Ottawa' },
  { pattern: /\b(india|mumbai|bengaluru|bangalore|delhi)\b/i, name: 'India', iso3: 'IND', iso2: 'IN', region: 'South Asia', incomeLevel: 'Lower middle income', capital: 'New Delhi' },
  { pattern: /\b(germany|berlin|munich|frankfurt)\b/i, name: 'Germany', iso3: 'DEU', iso2: 'DE', region: 'Europe & Central Asia', incomeLevel: 'High income', capital: 'Berlin' },
  { pattern: /\b(france|paris|lyon)\b/i, name: 'France', iso3: 'FRA', iso2: 'FR', region: 'Europe & Central Asia', incomeLevel: 'High income', capital: 'Paris' },
  { pattern: /\b(singapore)\b/i, name: 'Singapore', iso3: 'SGP', iso2: 'SG', region: 'East Asia & Pacific', incomeLevel: 'High income', capital: 'Singapore' },
  { pattern: /\b(australia|sydney|melbourne)\b/i, name: 'Australia', iso3: 'AUS', iso2: 'AU', region: 'East Asia & Pacific', incomeLevel: 'High income', capital: 'Canberra' },
  { pattern: /\b(uganda|kampala)\b/i, name: 'Uganda', iso3: 'UGA', iso2: 'UG', region: 'Sub-Saharan Africa', incomeLevel: 'Low income', capital: 'Kampala' },
  { pattern: /\b(tanzania|dar\s+es\s+salaam)\b/i, name: 'Tanzania', iso3: 'TZA', iso2: 'TZ', region: 'Sub-Saharan Africa', incomeLevel: 'Lower middle income', capital: 'Dodoma' },
  { pattern: /\b(rwanda|kigali)\b/i, name: 'Rwanda', iso3: 'RWA', iso2: 'RW', region: 'Sub-Saharan Africa', incomeLevel: 'Low income', capital: 'Kigali' },
  { pattern: /\b(senegal|dakar)\b/i, name: 'Senegal', iso3: 'SEN', iso2: 'SN', region: 'Sub-Saharan Africa', incomeLevel: 'Lower middle income', capital: 'Dakar' },
  { pattern: /\b(cameroon|yaounde|douala)\b/i, name: 'Cameroon', iso3: 'CMR', iso2: 'CM', region: 'Sub-Saharan Africa', incomeLevel: 'Lower middle income', capital: 'Yaounde' },
  { pattern: /\b(ethiopia|addis\s+ababa)\b/i, name: 'Ethiopia', iso3: 'ETH', iso2: 'ET', region: 'Sub-Saharan Africa', incomeLevel: 'Low income', capital: 'Addis Ababa' },
  { pattern: /\b(egypt|cairo)\b/i, name: 'Egypt, Arab Rep.', iso3: 'EGY', iso2: 'EG', region: 'Middle East & North Africa', incomeLevel: 'Lower middle income', capital: 'Cairo' },
  { pattern: /\b(morocco|casablanca|rabat)\b/i, name: 'Morocco', iso3: 'MAR', iso2: 'MA', region: 'Middle East & North Africa', incomeLevel: 'Lower middle income', capital: 'Rabat' },
  { pattern: /\b(brazil|sao\s+paulo|rio)\b/i, name: 'Brazil', iso3: 'BRA', iso2: 'BR', region: 'Latin America & Caribbean', incomeLevel: 'Upper middle income', capital: 'Brasilia' },
  { pattern: /\b(japan|tokyo)\b/i, name: 'Japan', iso3: 'JPN', iso2: 'JP', region: 'East Asia & Pacific', incomeLevel: 'High income', capital: 'Tokyo' },
  { pattern: /\b(mexico|mexico\s+city)\b/i, name: 'Mexico', iso3: 'MEX', iso2: 'MX', region: 'Latin America & Caribbean', incomeLevel: 'Upper middle income', capital: 'Mexico City' },
  { pattern: /\b(united\s+arab\s+emirates|uae|dubai|abu\s+dhabi)\b/i, name: 'United Arab Emirates', iso3: 'ARE', iso2: 'AE', region: 'Middle East & North Africa', incomeLevel: 'High income', capital: 'Abu Dhabi' },
];

function detectTargetCurrencies(text: string, explicitTargets?: string[]): string[] {
  const candidates = new Set<string>();
  if (Array.isArray(explicitTargets)) {
    for (const c of explicitTargets) {
      const upper = String(c || '').trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(upper) && upper !== 'USD') {
        candidates.add(upper);
      }
    }
  }

  const combined = String(text || '');
  const localCtx = detectLocalContext(combined);
  if (localCtx.country && COUNTRY_TO_CURRENCY[localCtx.country] && COUNTRY_TO_CURRENCY[localCtx.country] !== 'USD') {
    candidates.add(COUNTRY_TO_CURRENCY[localCtx.country]);
  }

  if (/\b(cedi|cedis|ghs)\b/i.test(combined)) candidates.add('GHS');
  if (/\b(naira|ngn)\b/i.test(combined)) candidates.add('NGN');
  if (/\b(shilling|kes)\b/i.test(combined)) candidates.add('KES');
  if (/\b(rand|zar)\b/i.test(combined)) candidates.add('ZAR');
  if (/\b(euro|euros|eur)\b|€/i.test(combined)) candidates.add('EUR');
  if (/\b(pound|pounds|sterling|gbp)\b|£/i.test(combined)) candidates.add('GBP');
  if (/\b(cad|canadian\s+dollar)\b/i.test(combined)) candidates.add('CAD');
  if (/\b(inr|rupee|rupees)\b/i.test(combined)) candidates.add('INR');
  if (/\b(aud|australian\s+dollar)\b/i.test(combined)) candidates.add('AUD');
  if (/\b(jpy|yen)\b/i.test(combined)) candidates.add('JPY');

  // Detect any explicit 3-letter known currency code
  for (const code of Object.keys(CURRENCY_NAMES)) {
    if (code === 'USD') continue;
    if (new RegExp(`\\b${code}\\b`).test(combined)) {
      candidates.add(code);
    }
  }

  if (candidates.size === 0) {
    candidates.add('EUR');
    candidates.add('GBP');
  } else {
    if (!candidates.has('EUR')) candidates.add('EUR');
    if (!candidates.has('GBP')) candidates.add('GBP');
  }

  return Array.from(candidates).slice(0, 5);
}

function buildConversionRows(
  targetCurrencies: string[],
  ratesMap: Record<string, number>
): ExchangeRateEntry[] {
  const rows: ExchangeRateEntry[] = [];
  for (const code of targetCurrencies) {
    const rate = ratesMap[code];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) continue;
    rows.push({
      currency: code,
      currencyName: CURRENCY_NAMES[code] || code,
      ratePerUsd: Number(rate.toFixed(4)),
      usd10Equivalent: Number((rate * 10).toFixed(2)),
      usd50Equivalent: Number((rate * 50).toFixed(2)),
      usd100Equivalent: Number((rate * 100).toFixed(2)),
    });
  }
  return rows;
}

function formatExchangeMarkdown(result: Omit<ExchangeRatesResult, 'markdownSummary'>): string {
  const labelBadge =
    result.sourceLabel === 'Verified information'
      ? '**Verified information**'
      : '**Estimated projection**';
  const rowsMd = result.conversions
    .map(
      (c) =>
        `| **${c.currency}** (${c.currencyName}) | **1 USD = ${c.ratePerUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${c.currency}** | ${c.usd10Equivalent.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c.currency} | ${c.usd50Equivalent.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c.currency} | ${c.usd100Equivalent.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c.currency} |`
    )
    .join('\n');

  const noticeLine = result.isFallback
    ? `> ${labelBadge}: Live exchange rates could not be reached within the response window, so PHOENIX used estimated reference rates to keep your plan moving without delay.`
    : `> ${labelBadge} · **Source:** ${result.source} · **Updated:** ${result.updateDate}${result.cached ? ' *(24-hour backend cache)*' : ''}`;

  return `# Currency Exchange Reference (Base: USD)

${noticeLine}

## USD Conversion Rates (${result.sourceLabel})
| Currency | Rate per $1 USD | $10 USD | $50 USD | $100 USD |
| :--- | :--- | :--- | :--- | :--- |
${rowsMd}

## Details & Attribution
- **Label:** ${result.sourceLabel}
- **Source:** ${result.source}
- **Last Updated:** ${result.updateDate}
- **Primary Pricing Note:** Use the ${result.sourceLabel} exchange rates above to convert baseline cost estimates into your target local currency (**${result.primaryTargetCurrency}**), keeping USD equivalents handy for international tools or suppliers.
- **Credit:** ${result.creditLine}
`;
}

async function fetchJsonWithDeadline(url: string, deadlineMs: number, signal?: AbortSignal): Promise<any> {
  const remaining = Math.max(250, deadlineMs - Date.now());
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(new Error(`Request timed out after ${REAL_DATA_TOOL_TIMEOUT_MS}ms`)), remaining);
  const onExternalAbort = () => controller.abort(new Error('Request aborted'));
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('Request aborted');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', 'User-Agent': 'PHOENIX-Agent/1.0' },
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} from ${new URL(url).hostname}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }
}

export interface ExchangeRatesInput {
  goal?: string;
  description?: string;
  targetCurrencies?: string[];
  bypassCache?: boolean;
  simulateFailure?: 'timeout' | 'error';
  timeoutMs?: number;
}

export async function executeExchangeRatesTool(
  input: ExchangeRatesInput = {}
): Promise<ExchangeRatesResult> {
  const start = performance.now();
  const timeoutMs = Math.min(REAL_DATA_TOOL_TIMEOUT_MS, Math.max(50, Number(input.timeoutMs) || REAL_DATA_TOOL_TIMEOUT_MS));
  const combinedText = `${input.goal || ''} ${input.description || ''}`;
  const targetCurrencies = detectTargetCurrencies(combinedText, input.targetCurrencies);
  const primaryTargetCurrency = targetCurrencies[0] || 'EUR';
  const creditLine = 'Rates By Exchange Rate API (https://www.exchangerate-api.com)';

  const buildFallback = (
    internalError: string,
    errorCategory: ExchangeRatesResult['errorCategory']
  ): ExchangeRatesResult => {
    const fallbackRates: Record<string, number> = { USD: 1 };
    for (const code of targetCurrencies) {
      fallbackRates[code] = ESTIMATED_FALLBACK_RATES[code] || 1;
    }
    const conversions = buildConversionRows(targetCurrencies, fallbackRates);
    const baseObj: Omit<ExchangeRatesResult, 'markdownSummary'> = {
      tool: 'exchange_rates',
      sourceLabel: 'Estimated projection',
      isFallback: true,
      cached: false,
      cacheTtlHours: 24,
      baseCode: 'USD',
      source: 'Estimated reference baseline (live rate service temporarily unavailable)',
      providerUrl: 'https://www.exchangerate-api.com',
      creditLine,
      updateDate: `Estimated reference (${new Date().toISOString().slice(0, 10)})`,
      targetCurrencies,
      primaryTargetCurrency,
      rates: fallbackRates,
      conversions,
      executionTimeMs: parseFloat((performance.now() - start).toFixed(2)),
      timestamp: new Date().toISOString(),
      internalError,
      errorCategory,
    };
    return {
      ...baseObj,
      markdownSummary: formatExchangeMarkdown(baseObj),
    };
  };

  if (input.simulateFailure === 'timeout') {
    return buildFallback(`Simulated timeout (> ${timeoutMs}ms) calling open.er-api.com`, 'TIMEOUT');
  }
  if (input.simulateFailure === 'error') {
    return buildFallback('Simulated upstream error from open.er-api.com', 'SIMULATED_FAILURE');
  }

  // Serve from 24-hour backend cache when valid
  if (!input.bypassCache && exchangeRatesCache && Date.now() < exchangeRatesCache.expiresAt) {
    const selectedRates: Record<string, number> = { USD: 1 };
    for (const code of targetCurrencies) {
      if (typeof exchangeRatesCache.rates[code] === 'number') {
        selectedRates[code] = exchangeRatesCache.rates[code];
      }
    }
    const conversions = buildConversionRows(targetCurrencies, exchangeRatesCache.rates);
    const baseObj: Omit<ExchangeRatesResult, 'markdownSummary'> = {
      tool: 'exchange_rates',
      sourceLabel: 'Verified information',
      isFallback: false,
      cached: true,
      cacheTtlHours: 24,
      cacheExpiresAt: new Date(exchangeRatesCache.expiresAt).toISOString(),
      baseCode: 'USD',
      source: 'open.er-api.com (ExchangeRate-API)',
      providerUrl: exchangeRatesCache.providerUrl,
      creditLine,
      updateDate: exchangeRatesCache.updateDate,
      targetCurrencies,
      primaryTargetCurrency,
      rates: selectedRates,
      conversions,
      executionTimeMs: parseFloat((performance.now() - start).toFixed(2)),
      timestamp: new Date().toISOString(),
    };
    return {
      ...baseObj,
      markdownSummary: formatExchangeMarkdown(baseObj),
    };
  }

  try {
    const deadline = Date.now() + timeoutMs;
    const data = await fetchJsonWithDeadline('https://open.er-api.com/v6/latest/USD', deadline);
    if (!data || data.result !== 'success' || !data.rates || typeof data.rates.USD !== 'number') {
      return buildFallback('open.er-api.com returned malformed or unsuccessful payload', 'INVALID_RESPONSE');
    }

    const now = Date.now();
    const updateDate = String(data.time_last_update_utc || new Date().toUTCString());
    const providerUrl = String(data.provider || 'https://www.exchangerate-api.com');
    exchangeRatesCache = {
      fetchedAt: now,
      expiresAt: now + EXCHANGE_RATE_CACHE_TTL_MS,
      updateDate,
      nextUpdateDate: data.time_next_update_utc ? String(data.time_next_update_utc) : undefined,
      providerUrl,
      rates: data.rates,
    };

    const selectedRates: Record<string, number> = { USD: 1 };
    for (const code of targetCurrencies) {
      if (typeof data.rates[code] === 'number') {
        selectedRates[code] = data.rates[code];
      }
    }
    const conversions = buildConversionRows(targetCurrencies, data.rates);
    const baseObj: Omit<ExchangeRatesResult, 'markdownSummary'> = {
      tool: 'exchange_rates',
      sourceLabel: 'Verified information',
      isFallback: false,
      cached: false,
      cacheTtlHours: 24,
      cacheExpiresAt: new Date(exchangeRatesCache.expiresAt).toISOString(),
      baseCode: 'USD',
      source: 'open.er-api.com (ExchangeRate-API)',
      providerUrl,
      creditLine,
      updateDate,
      targetCurrencies,
      primaryTargetCurrency,
      rates: selectedRates,
      conversions,
      executionTimeMs: parseFloat((performance.now() - start).toFixed(2)),
      timestamp: new Date().toISOString(),
    };
    return {
      ...baseObj,
      markdownSummary: formatExchangeMarkdown(baseObj),
    };
  } catch (err: any) {
    const msg = String(err?.message || err || 'Unknown exchange rate error');
    const isTimeout = /abort|timed?\s*out/i.test(msg);
    return buildFallback(msg, isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR');
  }
}

export interface CountryDataInput {
  country?: string;
  goal?: string;
  description?: string;
  clarificationAnswers?: Record<string, string>;
  simulateFailure?: 'timeout' | 'error';
  timeoutMs?: number;
}

function resolveStaticCountrySpec(text: string, explicitCountry?: string) {
  const probe = `${explicitCountry || ''} ${text || ''}`.trim();
  for (const spec of COUNTRY_ISO_MAP) {
    if (spec.pattern.test(probe)) {
      return spec;
    }
  }
  return null;
}

function formatWorldBankValue(indicatorId: string, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Not available';
  if (indicatorId === 'SP.POP.TOTL') {
    if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)} billion (${Math.round(value).toLocaleString('en-US')})`;
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)} million (${Math.round(value).toLocaleString('en-US')})`;
    return Math.round(value).toLocaleString('en-US');
  }
  if (indicatorId === 'NY.GDP.MKTP.CD') {
    if (value >= 1_000_000_000_000) return `$${(value / 1_000_000_000_000).toFixed(2)} trillion USD`;
    if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)} billion USD`;
    if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)} million USD`;
    return `$${Math.round(value).toLocaleString('en-US')} USD`;
  }
  if (indicatorId === 'NY.GDP.PCAP.CD') {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} USD`;
  }
  if (indicatorId === 'FP.CPI.TOTL.ZG') {
    return `${value.toFixed(1)}%`;
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatCountryMarkdown(result: Omit<CountryDataResult, 'markdownSummary'>): string {
  const badge =
    result.sourceLabel === 'Verified information'
      ? '**Verified information**'
      : '**Estimated projection**';
  const headerNotice = result.isFallback
    ? `> ${badge}: Live country statistics could not be retrieved within the response window, so PHOENIX included general estimated market indicators to keep your plan moving.`
    : `> ${badge} · **Source:** ${result.source}`;

  const rowsMd = result.indicators
    .map(
      (ind) =>
        `| **${ind.name}** | **${ind.formattedValue}** | ${ind.year} | ${ind.source} | ${ind.sourceLabel} |`
    )
    .join('\n');

  return `# Country Market Context: ${result.countryName}

${headerNotice}

## Country Overview (${result.sourceLabel})
- **Country:** ${result.countryName} (${result.iso3})
- **Region:** ${result.region}
- **Income Level:** ${result.incomeLevel}
- **Capital City:** ${result.capitalCity}

## Key Development & Economic Indicators (${result.sourceLabel})
| Indicator | Value | Year | Source | Label |
| :--- | :--- | :--- | :--- | :--- |
${rowsMd}

## Attribution
- **Source:** ${result.source}
- **Reference:** ${result.sourceUrl}
`;
}

const WORLD_BANK_INDICATORS: Array<{ id: string; label: string; fallback: { value: number; formatted: string; year: string } }> = [
  { id: 'SP.POP.TOTL', label: 'Population, total', fallback: { value: 34_000_000, formatted: '~34 million (estimate)', year: 'Estimated' } },
  { id: 'NY.GDP.PCAP.CD', label: 'GDP per capita (current US$)', fallback: { value: 2_500, formatted: '~$2,500 USD (estimate)', year: 'Estimated' } },
  { id: 'NY.GDP.MKTP.CD', label: 'GDP (current US$)', fallback: { value: 80_000_000_000, formatted: '~$80 billion USD (estimate)', year: 'Estimated' } },
  { id: 'FP.CPI.TOTL.ZG', label: 'Inflation, consumer prices (annual %)', fallback: { value: 15.0, formatted: '~15.0% (estimate)', year: 'Estimated' } },
];

export async function executeCountryDataTool(
  input: CountryDataInput = {}
): Promise<CountryDataResult> {
  const start = performance.now();
  const timeoutMs = Math.min(REAL_DATA_TOOL_TIMEOUT_MS, Math.max(50, Number(input.timeoutMs) || REAL_DATA_TOOL_TIMEOUT_MS));
  const answersText = input.clarificationAnswers
    ? Object.values(input.clarificationAnswers).join(' ')
    : '';
  const combinedText = `${input.country || ''} ${input.goal || ''} ${input.description || ''} ${answersText}`.trim();
  const staticMatch = resolveStaticCountrySpec(combinedText, input.country);
  const localCtx = detectLocalContext(combinedText, input.clarificationAnswers);

  const fallbackCountryName = staticMatch?.name || localCtx.country || input.country || 'Target Market';
  const fallbackIso3 = staticMatch?.iso3 || 'WLD';
  const fallbackIso2 = staticMatch?.iso2 || '1W';

  const buildFallback = (
    internalError: string,
    errorCategory: CountryDataResult['errorCategory']
  ): CountryDataResult => {
    const indicators: WorldBankIndicatorValue[] = WORLD_BANK_INDICATORS.map((spec) => ({
      id: spec.id,
      name: spec.label,
      value: null,
      formattedValue: spec.fallback.formatted,
      year: spec.fallback.year,
      source: 'Estimated reference baseline',
      sourceLabel: 'Estimated projection',
    }));

    const baseObj: Omit<CountryDataResult, 'markdownSummary'> = {
      tool: 'country_data',
      sourceLabel: 'Estimated projection',
      isFallback: true,
      countryName: fallbackCountryName,
      iso3: fallbackIso3,
      iso2: fallbackIso2,
      region: staticMatch?.region || 'Regional estimate',
      incomeLevel: staticMatch?.incomeLevel || 'Estimated market tier',
      capitalCity: staticMatch?.capital || 'N/A',
      source: 'Estimated reference baseline (World Bank data temporarily unavailable)',
      sourceUrl: `https://data.worldbank.org/country/${fallbackIso3}`,
      indicators,
      executionTimeMs: parseFloat((performance.now() - start).toFixed(2)),
      timestamp: new Date().toISOString(),
      internalError,
      errorCategory,
    };
    return {
      ...baseObj,
      markdownSummary: formatCountryMarkdown(baseObj),
    };
  };

  if (input.simulateFailure === 'timeout') {
    return buildFallback(`Simulated timeout (> ${timeoutMs}ms) calling api.worldbank.org`, 'TIMEOUT');
  }
  if (input.simulateFailure === 'error') {
    return buildFallback('Simulated upstream error from api.worldbank.org', 'SIMULATED_FAILURE');
  }

  const deadline = Date.now() + timeoutMs;

  try {
    let resolvedIso3 = staticMatch?.iso3;
    let resolvedName = staticMatch?.name;
    let resolvedIso2 = staticMatch?.iso2;

    // If country wasn't in the quick static map, attempt a fast World Bank country directory lookup
    if (!resolvedIso3 && (input.country || localCtx.country)) {
      const targetName = String(input.country || localCtx.country).trim().toLowerCase();
      const directoryJson = await fetchJsonWithDeadline(
        'https://api.worldbank.org/v2/country?format=json&per_page=300',
        deadline
      );
      const rows = Array.isArray(directoryJson) && Array.isArray(directoryJson[1]) ? directoryJson[1] : [];
      const found = rows.find(
        (r: any) =>
          String(r?.name || '').toLowerCase() === targetName ||
          String(r?.name || '').toLowerCase().includes(targetName) ||
          String(r?.id || '').toLowerCase() === targetName ||
          String(r?.iso2Code || '').toLowerCase() === targetName
      );
      if (found?.id) {
        resolvedIso3 = String(found.id);
        resolvedName = String(found.name);
        resolvedIso2 = String(found.iso2Code || '');
      }
    }

    if (!resolvedIso3) {
      return buildFallback('No target country detected in goal or task input', 'COUNTRY_NOT_FOUND');
    }

    const masterController = new AbortController();
    const remainingMs = Math.max(250, deadline - Date.now());
    const masterTimer = setTimeout(
      () => masterController.abort(new Error(`World Bank call exceeded ${timeoutMs}ms timeout`)),
      remainingMs
    );

    let profileJson: any = null;
    let indicatorJsons: Array<{ spec: (typeof WORLD_BANK_INDICATORS)[number]; payload: any }> = [];

    try {
      const profilePromise = fetchJsonWithDeadline(
        `https://api.worldbank.org/v2/country/${encodeURIComponent(resolvedIso3)}?format=json`,
        deadline,
        masterController.signal
      ).catch(() => null);

      const indicatorPromises = WORLD_BANK_INDICATORS.map(async (spec) => {
        try {
          const payload = await fetchJsonWithDeadline(
            `https://api.worldbank.org/v2/country/${encodeURIComponent(resolvedIso3!)}/indicator/${spec.id}?format=json&mrnev=1`,
            deadline,
            masterController.signal
          );
          return { spec, payload };
        } catch {
          return { spec, payload: null };
        }
      });

      const [pJson, ...indResults] = await Promise.all([profilePromise, ...indicatorPromises]);
      profileJson = pJson;
      indicatorJsons = indResults;
    } finally {
      clearTimeout(masterTimer);
    }

    const countryMeta =
      Array.isArray(profileJson) && Array.isArray(profileJson[1]) && profileJson[1][0]
        ? profileJson[1][0]
        : null;

    const extractedIndicators: WorldBankIndicatorValue[] = [];
    for (const item of indicatorJsons) {
      const dataArr =
        Array.isArray(item.payload) && Array.isArray(item.payload[1]) ? item.payload[1] : [];
      const row = dataArr.find((entry: any) => entry && entry.value !== null && entry.value !== undefined);
      if (row) {
        const numericVal = typeof row.value === 'number' ? row.value : Number(row.value);
        extractedIndicators.push({
          id: item.spec.id,
          name: String(row.indicator?.value || item.spec.label),
          value: Number.isFinite(numericVal) ? numericVal : null,
          formattedValue: formatWorldBankValue(
            item.spec.id,
            Number.isFinite(numericVal) ? numericVal : null
          ),
          year: String(row.date || 'Recent'),
          source: 'World Bank (api.worldbank.org)',
          sourceLabel: 'Verified information',
        });
      }
    }

    if (extractedIndicators.length === 0) {
      return buildFallback(
        `World Bank API returned zero valid indicator values for ${resolvedIso3}`,
        'INVALID_RESPONSE'
      );
    }

    const baseObj: Omit<CountryDataResult, 'markdownSummary'> = {
      tool: 'country_data',
      sourceLabel: 'Verified information',
      isFallback: false,
      countryName: String(countryMeta?.name || resolvedName || fallbackCountryName),
      iso3: String(countryMeta?.id || resolvedIso3),
      iso2: String(countryMeta?.iso2Code || resolvedIso2 || fallbackIso2),
      region: String(countryMeta?.region?.value || staticMatch?.region || 'World Bank Region').trim(),
      incomeLevel: String(countryMeta?.incomeLevel?.value || staticMatch?.incomeLevel || 'N/A').trim(),
      capitalCity: String(countryMeta?.capitalCity || staticMatch?.capital || 'N/A').trim(),
      source: 'World Bank Open Data API (api.worldbank.org)',
      sourceUrl: `https://data.worldbank.org/country/${String(countryMeta?.id || resolvedIso3)}`,
      indicators: extractedIndicators,
      executionTimeMs: parseFloat((performance.now() - start).toFixed(2)),
      timestamp: new Date().toISOString(),
    };

    return {
      ...baseObj,
      markdownSummary: formatCountryMarkdown(baseObj),
    };
  } catch (err: any) {
    const msg = String(err?.message || err || 'Unknown World Bank API error');
    const isTimeout = /abort|timed?\s*out/i.test(msg);
    return buildFallback(msg, isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR');
  }
}
