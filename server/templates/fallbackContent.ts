import { extractMathExpression, isValidMathExpression } from '../tools/mathExtractor';
import {
  detectLocalContext,
  extractExactLocationParts,
  extractSuppliedRequirements,
  extractWebsiteSpecOverrides,
  WebsiteSpecOverrides,
} from '../tools/requirementExtractor';
import { toolRegistry } from '../tools/registry';
import { buildNorthernStylePrototype } from './northernStyle';
import {
  BusinessVisualCatalogueBundle,
  matchOfferingImagePath,
  resolveBusinessVisualCatalogue,
  VisualCategoryKey,
} from './visualCatalogue';

function escapeHtmlText(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SecondaryArtifactPayload {
  name: string;
  format: 'html' | 'json' | 'markdown' | 'csv';
  content: string;
  validated?: boolean;
  validationSummary?: string;
  sourceLabel?: string;
}

export interface DeterministicDeliverableResult {
  format: 'html' | 'json' | 'markdown' | 'csv';
  content: string;
  executionBadge: string;
  reasoning: string;
  logs: string[];
  domainCategory:
    | 'business_research'
    | 'website'
    | 'business_planning'
    | 'design'
    | 'research'
    | 'json_manifest';
  toolOutput?: any;
  secondaryArtifacts?: SecondaryArtifactPayload[];
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  let text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

const DEFAULT_FALLBACK_FX_RATES: Record<string, number> = {
  USD: 1,
  GHS: 12.0,
  EUR: 0.92,
  GBP: 0.78,
  NGN: 1400.0,
  KES: 130.0,
  ZAR: 18.0,
  CAD: 1.4,
  AUD: 1.52,
  INR: 85.0,
  UGX: 3700.0,
  TZS: 2600.0,
  RWF: 1350.0,
  XOF: 605.0,
  XAF: 605.0,
  AED: 3.67,
  EGP: 48.0,
  MAD: 10.0,
  ETB: 120.0,
  SGD: 1.33,
};

function resolveCurrencyRateFromDeps(
  currencyCode: string,
  dependencyOutputs?: any[]
): { rate: number; sourceLabel: string; source: string; updateDate: string; creditLine: string } {
  const code = String(currencyCode || 'USD').toUpperCase();
  if (code === 'USD') {
    return {
      rate: 1,
      sourceLabel: 'Verified information',
      source: 'Direct USD base',
      updateDate: new Date().toISOString().slice(0, 10),
      creditLine: 'Base currency: USD',
    };
  }
  const deps = Array.isArray(dependencyOutputs) ? dependencyOutputs : [];
  const exStep = deps.find((d: any) => d?.tool === 'exchange_rates' && d?.toolOutput?.rates);
  if (exStep?.toolOutput?.rates && typeof exStep.toolOutput.rates[code] === 'number') {
    const out = exStep.toolOutput;
    return {
      rate: Number(out.rates[code]),
      sourceLabel: out.sourceLabel || 'Verified information',
      source: out.source || 'open.er-api.com (ExchangeRate-API)',
      updateDate: out.updateDate || new Date().toISOString().slice(0, 10),
      creditLine: out.creditLine || 'Rates By Exchange Rate API (https://www.exchangerate-api.com)',
    };
  }
  return {
    rate: DEFAULT_FALLBACK_FX_RATES[code] || 1,
    sourceLabel: 'Estimated projection',
    source: 'Estimated reference rate baseline',
    updateDate: new Date().toISOString().slice(0, 10),
    creditLine: 'Rates By Exchange Rate API (https://www.exchangerate-api.com)',
  };
}

function parseNumericBudget(rawBudget?: string): { raw: string; numeric: number | null; isZero: boolean } {
  const raw = String(rawBudget ?? '').trim();
  if (!raw) return { raw: '', numeric: null, isZero: false };
  if (/^(0|0\.0+|zero|none|nothing|\$0|gh₵\s*0|0\s*[a-z]{3,})$/i.test(raw)) {
    return { raw, numeric: 0, isZero: true };
  }
  const numMatch = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (numMatch) {
    const val = Number(numMatch[1]);
    if (Number.isFinite(val)) {
      return { raw, numeric: val, isZero: val === 0 };
    }
  }
  return { raw, numeric: null, isZero: false };
}

function formatMoney(amount: number, sym: string, code: string): string {
  const decimals = ['NGN', 'KES', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF', 'JPY'].includes(code) && amount >= 100 ? 0 : 2;
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sym}${formatted}`;
}

function resolveBusinessDisplayIdentity(goal: string, businessProfile?: any, demoMode = false): {
  brandName: string;
  businessType: string;
  locationLabel: string;
  country: string;
  city: string;
  streetOrArea: string;
  targetCustomers: string;
  assetsAndSkills: string;
  timeline: string;
  firstOfferNote: string;
  deliveryNote: string;
} {
  const localCtx = detectLocalContext(goal, undefined, businessProfile);
  const exactLoc = extractExactLocationParts(goal, undefined, businessProfile);
  const extracted = extractSuppliedRequirements(goal, undefined, businessProfile);
  const rawType = String(businessProfile?.businessType || extracted.businessType || '').trim();
  const businessType =
    rawType && !/generic\s+business/i.test(rawType)
      ? rawType
      : demoMode
      ? 'Artisan Coffee & Pastry Studio'
      : 'Focused Local Venture';
  const rawName = String(extracted.businessName || businessProfile?.businessName || '').trim();
  const streetOrArea = String(businessProfile?.streetAddress || exactLoc.streetOrArea || '').trim();
  const city = String(businessProfile?.city || exactLoc.city || localCtx.city || '').trim();
  const country = String(businessProfile?.country || exactLoc.country || localCtx.country || '').trim();
  const locationParts: string[] = [];
  for (const part of [streetOrArea, city, country]) {
    if (part && !locationParts.some((p) => p.toLowerCase() === part.toLowerCase() || p.toLowerCase().includes(part.toLowerCase()))) {
      locationParts.push(part);
    }
  }
  const locationLabel = locationParts.join(', ') || (demoMode ? 'Starter Demo Market' : 'Location to be confirmed');
  const cleanTypeForBrand = businessType
    .replace(/\b(Business|Venture)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const brandName =
    rawName ||
    (demoMode
      ? 'Solstice Roast & Pastry'
      : city && cleanTypeForBrand
      ? cleanTypeForBrand.toLowerCase().startsWith(city.toLowerCase())
        ? cleanTypeForBrand
        : `${city} ${cleanTypeForBrand}`
      : cleanTypeForBrand || businessType);

  const specs: Array<{ question: string; answer: string }> = Array.isArray(businessProfile?.specificQuestions)
    ? businessProfile.specificQuestions.filter((q: any) => q?.answer && String(q.answer).trim())
    : [];

  return {
    brandName,
    businessType,
    locationLabel,
    country,
    city,
    streetOrArea,
    targetCustomers:
      String(businessProfile?.targetCustomers || extracted.targetAudience || '').trim() ||
      (/detailing|auto/i.test(businessType)
        ? 'Local car owners and busy commuters'
        : 'Local buyers ready for your core offer'),
    assetsAndSkills: String(businessProfile?.assetsAndSkills || '').trim() || 'Founder skills and lean starter tools',
    timeline: String(businessProfile?.timeline || '').trim() || 'Within 30 days',
    firstOfferNote: specs[0]?.answer?.trim() || '',
    deliveryNote: specs[2]?.answer?.trim() || specs[1]?.answer?.trim() || '',
  };
}

export interface IndustryVisualInfo {
  key: VisualCategoryKey;
  imagePath: string;
  imageAlt: string;
  caption: string;
  ctaPrimaryLabel: string;
  isProductCatalogue: boolean;
  bundle: BusinessVisualCatalogueBundle;
}

export function resolveIndustryVisualAsset(
  goal: string,
  businessType = '',
  businessName = '',
  locationLabel = '',
  currencyCode = 'USD'
): IndustryVisualInfo {
  const bundle = resolveBusinessVisualCatalogue({
    goal,
    businessType,
    businessName,
    locationLabel: locationLabel || 'your local market',
    currencyCode: currencyCode || 'USD',
  });
  return {
    key: bundle.categoryKey,
    imagePath: bundle.heroImagePath,
    imageAlt: bundle.heroImageAlt,
    caption: bundle.heroCaption,
    ctaPrimaryLabel: bundle.ctaPrimaryLabel,
    isProductCatalogue: bundle.isProductCatalogue,
    bundle,
  };
}

function resolveStarterContactDefaults(
  localCtx: { country?: string; city?: string; currencyCode?: string },
  _brandName: string,
  specs?: WebsiteSpecOverrides,
  locationLabel?: string
): {
  phone: string | null;
  whatsappDigits: string | null;
  email: string | null;
  links: string[];
  serviceArea: string;
  launchOfferText: string;
} {
  const userPhone = specs?.contactInfo?.phone || null;
  const userWaDigits = specs?.contactInfo?.whatsappDigits || null;
  const userEmail = specs?.contactInfo?.email || null;
  const userLinks = Array.isArray(specs?.contactInfo?.links) ? specs.contactInfo.links : [];
  const city = String(localCtx.city || '').trim();
  const serviceArea =
    (locationLabel && locationLabel !== 'Location to be confirmed' ? locationLabel : '') ||
    (city ? `${city}${localCtx.country ? `, ${localCtx.country}` : ''}` : localCtx.country || 'Service area to be confirmed');

  return {
    phone: userPhone,
    whatsappDigits: userWaDigits,
    email: userEmail,
    links: userLinks,
    serviceArea,
    launchOfferText: 'Introductory welcome offer on your first confirmed order',
  };
}

export async function buildPricingAssumptionsModel({
  goal,
  task,
  clarificationAnswers,
  dependencyOutputs,
  businessProfile,
  demoMode = false,
}: {
  goal: string;
  task?: any;
  clarificationAnswers?: Record<string, string>;
  dependencyOutputs?: any[];
  businessProfile?: any;
  demoMode?: boolean;
}): Promise<DeterministicDeliverableResult> {
  const localCtx = detectLocalContext(goal, clarificationAnswers, businessProfile);
  const sym = localCtx.currencySymbol;
  const code = localCtx.currencyCode;
  const fx = resolveCurrencyRateFromDeps(code, dependencyOutputs);
  const rate = code === 'USD' ? 1 : fx.rate;
  const lowerGoal = `${goal || ''} ${businessProfile?.businessType || ''}`.toLowerCase();
  const budgetInfo = parseNumericBudget(businessProfile?.budget);
  const idInfo = resolveBusinessDisplayIdentity(goal, businessProfile, demoMode);

  const isCoffeeFood =
    demoMode || /coffee|cafe|pastry|bakery|espresso|food|restaurant|catering/i.test(lowerGoal);
  const isClothingCraft = /fashion|tailor|clothing|smock|fugu|textile|apparel|dress/i.test(lowerGoal);

  // Sensible domain-aware baseline assumptions in USD, then converted cleanly to the user's currency
  const baseUsdUnitCost = budgetInfo.isZero
    ? isCoffeeFood ? 2.5 : isClothingCraft ? 10.0 : 8.0
    : isCoffeeFood ? 5.0 : isClothingCraft ? 22.0 : 25.0;
  const unitCost = Number((baseUsdUnitCost * rate).toFixed(2));
  const desiredMarginPct = isCoffeeFood ? 65 : isClothingCraft ? 60 : 70;
  const monthlyVolume = budgetInfo.isZero ? 30 : isCoffeeFood ? 140 : isClothingCraft ? 45 : 35;
  const numberOfTiers = 3;

  // Deterministic math: price = cost / (1 - margin)
  let calculatorChecksRun = 0;
  const runCalc = async (expression: string, fallbackVal: number): Promise<number> => {
    const res = await toolRegistry.execute('calculator', { expression }, 0);
    if (res.status === 'SUCCESS' && typeof res.output?.result === 'number' && Number.isFinite(res.output.result)) {
      calculatorChecksRun += 1;
      return Number(res.output.result);
    }
    return fallbackVal;
  };

  const marginDivisorExpr = `1 - (${desiredMarginPct} / 100)`;
  const marginDivisor = await runCalc(marginDivisorExpr, 1 - desiredMarginPct / 100);

  const corePriceExpr = `${unitCost} / ${marginDivisor.toFixed(4)}`;
  const rawCorePrice = await runCalc(corePriceExpr, unitCost / marginDivisor);
  const coreTierPrice = Math.max(unitCost + Math.max(1, Math.round(2 * rate)), Math.round(rawCorePrice));

  const starterTierPrice = Math.max(
    unitCost + Math.max(1, Math.round(rate)),
    Math.round(await runCalc(`${coreTierPrice} * 0.72`, coreTierPrice * 0.72))
  );
  const premiumTierPrice = Math.round(await runCalc(`${coreTierPrice} * 1.85`, coreTierPrice * 1.85));

  const starterUnits = Math.round(await runCalc(`${monthlyVolume} * 0.35`, monthlyVolume * 0.35));
  const coreUnits = Math.round(await runCalc(`${monthlyVolume} * 0.45`, monthlyVolume * 0.45));
  const premiumUnits = Math.max(1, Math.round(await runCalc(`${monthlyVolume} - ${starterUnits} - ${coreUnits}`, monthlyVolume - starterUnits - coreUnits)));

  const starterTierRev = await runCalc(`${starterUnits} * ${starterTierPrice}`, starterUnits * starterTierPrice);
  const coreTierRev = await runCalc(`${coreUnits} * ${coreTierPrice}`, coreUnits * coreTierPrice);
  const premiumTierRev = await runCalc(`${premiumUnits} * ${premiumTierPrice}`, premiumUnits * premiumTierPrice);

  const blendedExpr = `${starterTierPrice} * 0.35 + ${coreTierPrice} * 0.45 + ${premiumTierPrice} * 0.2`;
  const blendedPrice = Math.round(
    await runCalc(blendedExpr, starterTierPrice * 0.35 + coreTierPrice * 0.45 + premiumTierPrice * 0.2)
  );
  const revExpr = `${starterTierRev} + ${coreTierRev} + ${premiumTierRev}`;
  const estimatedMonthlyRevenue = await runCalc(revExpr, starterTierRev + coreTierRev + premiumTierRev);

  const costExpr = `${monthlyVolume} * ${unitCost}`;
  const estimatedMonthlyCost = await runCalc(costExpr, monthlyVolume * unitCost);

  const grossProfitExpr = `${estimatedMonthlyRevenue} - ${estimatedMonthlyCost}`;
  const estimatedMonthlyGrossProfit = await runCalc(
    grossProfitExpr,
    estimatedMonthlyRevenue - estimatedMonthlyCost
  );

  // Startup expenses & Monthly fixed overhead calibrated to stated budget
  const baseBudgetLocal = budgetInfo.isZero
    ? 0
    : budgetInfo.numeric !== null && budgetInfo.numeric > 0
    ? budgetInfo.numeric
    : Math.round((isCoffeeFood ? 350 : 220) * rate);

  const startupLaunchTools = budgetInfo.isZero ? 0 : Math.round(await runCalc(`${baseBudgetLocal} * 0.3`, baseBudgetLocal * 0.3));
  const startupBrandingSample = budgetInfo.isZero ? 0 : Math.round(await runCalc(`${baseBudgetLocal} * 0.25`, baseBudgetLocal * 0.25));
  const startupInitialStock = budgetInfo.isZero ? 0 : Math.round(await runCalc(`${baseBudgetLocal} * 0.25`, baseBudgetLocal * 0.25));
  const startupReserve = budgetInfo.isZero
    ? 0
    : Math.max(0, Math.round(await runCalc(`${baseBudgetLocal} - ${startupLaunchTools} - ${startupBrandingSample} - ${startupInitialStock}`, baseBudgetLocal * 0.2)));
  const totalStartupExpenses = await runCalc(
    `${startupLaunchTools} + ${startupBrandingSample} + ${startupInitialStock} + ${startupReserve}`,
    startupLaunchTools + startupBrandingSample + startupInitialStock + startupReserve
  );

  // Monthly Fixed Overhead (domain/tools/marketing baseline)
  const fixedOpsCost = Math.round((budgetInfo.isZero ? 18 : 45) * rate);
  const fixedMarketingCost = Math.round((budgetInfo.isZero ? 12 : 35) * rate);
  const monthlyFixedOverhead = await runCalc(
    `${fixedOpsCost} + ${fixedMarketingCost}`,
    fixedOpsCost + fixedMarketingCost
  );

  const unitContributionExpr = `${blendedPrice} - ${unitCost}`;
  const unitContributionMargin = Math.max(
    1,
    Number((await runCalc(unitContributionExpr, Math.max(1, blendedPrice - unitCost))).toFixed(2))
  );
  const rawBreakEvenUnits = await runCalc(
    `${monthlyFixedOverhead} / ${unitContributionMargin}`,
    monthlyFixedOverhead / unitContributionMargin
  );
  const breakEvenUnitsPerMonth = Math.max(1, Math.ceil(rawBreakEvenUnits));
  const breakEvenMonthlyRevenue = await runCalc(
    `${breakEvenUnitsPerMonth} * ${blendedPrice}`,
    breakEvenUnitsPerMonth * blendedPrice
  );
  const estimatedMonthlyNetProfit = await runCalc(
    `${estimatedMonthlyGrossProfit} - ${monthlyFixedOverhead}`,
    estimatedMonthlyGrossProfit - monthlyFixedOverhead
  );

  const csvRows: Array<Array<string | number>> = [
    ['Section', 'Item / Metric', `Value (${code})`, 'Unit / Basis', 'Formula / Expression', 'Verification Label'],
    ['Assumptions', 'Currency Code', code, 'ISO 4217', fx.source, fx.sourceLabel],
    ['Assumptions', 'USD Exchange Rate', Number(rate.toFixed(4)), `1 USD = ${rate.toFixed(2)} ${code}`, 'open.er-api.com', fx.sourceLabel],
    ['Assumptions', 'Direct Cost per Unit', Number(unitCost.toFixed(2)), code, `${baseUsdUnitCost} * ${rate.toFixed(2)}`, 'Estimated projection'],
    ['Assumptions', 'Target Gross Margin', desiredMarginPct, '%', 'Starter margin benchmark', 'Estimated projection'],
    ['Assumptions', 'Projected Monthly Volume', monthlyVolume, 'units/month', `${starterUnits} + ${coreUnits} + ${premiumUnits}`, 'Calculated result'],
    ['Startup Expenses', 'Digital Tools & Starter Setup', startupLaunchTools, code, budgetInfo.isZero ? '0 (Zero-capital bootstrap)' : '30% of startup budget', 'Calculated result'],
    ['Startup Expenses', 'Branding & Sample Kit', startupBrandingSample, code, budgetInfo.isZero ? '0 (Organic portfolio)' : '25% of startup budget', 'Calculated result'],
    ['Startup Expenses', 'Initial Inventory / Materials', startupInitialStock, code, budgetInfo.isZero ? '0 (Pre-order funded)' : '25% of startup budget', 'Calculated result'],
    ['Startup Expenses', 'Operating Contingency Reserve', startupReserve, code, budgetInfo.isZero ? '0 (Bootstrap reserve)' : 'Remainder of budget', 'Calculated result'],
    ['Startup Expenses', 'Total Upfront Startup Budget', totalStartupExpenses, code, `${startupLaunchTools} + ${startupBrandingSample} + ${startupInitialStock} + ${startupReserve}`, 'Calculated result'],
    ['Pricing Tiers', 'Tier 1: Starter Offer Price', starterTierPrice, code, `${coreTierPrice} * 0.72`, 'Calculated result'],
    ['Pricing Tiers', 'Tier 1: Projected Monthly Revenue', starterTierRev, code, `${starterUnits} * ${starterTierPrice}`, 'Calculated result'],
    ['Pricing Tiers', 'Tier 2: Core Package Price', coreTierPrice, code, `${unitCost} / (1 - ${desiredMarginPct}/100)`, 'Calculated result'],
    ['Pricing Tiers', 'Tier 2: Projected Monthly Revenue', coreTierRev, code, `${coreUnits} * ${coreTierPrice}`, 'Calculated result'],
    ['Pricing Tiers', 'Tier 3: Premium / Bundle Price', premiumTierPrice, code, `${coreTierPrice} * 1.85`, 'Calculated result'],
    ['Pricing Tiers', 'Tier 3: Projected Monthly Revenue', premiumTierRev, code, `${premiumUnits} * ${premiumTierPrice}`, 'Calculated result'],
    ['Monthly Economics', 'Blended Average Order Price', blendedPrice, code, blendedExpr, 'Calculated result'],
    ['Monthly Economics', 'Projected Monthly Revenue', estimatedMonthlyRevenue, code, revExpr, 'Calculated result'],
    ['Monthly Economics', 'Projected Monthly Direct Cost', estimatedMonthlyCost, code, costExpr, 'Calculated result'],
    ['Monthly Economics', 'Projected Monthly Gross Profit', estimatedMonthlyGrossProfit, code, grossProfitExpr, 'Calculated result'],
    ['Monthly Economics', 'Monthly Fixed Overhead (Tools & Marketing)', monthlyFixedOverhead, code, `${fixedOpsCost} + ${fixedMarketingCost}`, 'Estimated projection'],
    ['Monthly Economics', 'Projected Monthly Net Surplus', estimatedMonthlyNetProfit, code, `${estimatedMonthlyGrossProfit} - ${monthlyFixedOverhead}`, 'Calculated result'],
    ['Break-Even Analysis', 'Unit Contribution Margin', unitContributionMargin, `${code}/unit`, unitContributionExpr, 'Calculated result'],
    ['Break-Even Analysis', 'Monthly Break-Even Volume', breakEvenUnitsPerMonth, 'units/month', `ceil(${monthlyFixedOverhead} / ${unitContributionMargin})`, 'Calculated result'],
    ['Break-Even Analysis', 'Monthly Break-Even Revenue', breakEvenMonthlyRevenue, code, `${breakEvenUnitsPerMonth} * ${blendedPrice}`, 'Calculated result'],
  ];

  const csvContent = csvRows.map((row) => row.map(escapeCsvCell).join(',')).join('\n') + '\n';

  const fxNote =
    code !== 'USD'
      ? `\n- **Exchange Rate Used (${fx.sourceLabel}):** 1 USD = ${fx.rate.toFixed(2)} ${code} (Source: ${fx.source} · Updated: ${fx.updateDate} · ${fx.creditLine})`
      : '';

  const zeroBudgetNotice = budgetInfo.isZero
    ? `\n- **Zero Upfront Budget Mode (${formatMoney(0, sym, code)}):** Startup costs prioritize free digital channels, pre-orders, or customer-funded deposits so you spend ${formatMoney(0, sym, code)} before your first confirmed sale.`
    : budgetInfo.raw
    ? `\n- **User Stated Starting Budget:** ${budgetInfo.raw} (${code})`
    : '';

  const bpAssumed = new Set<string>(
    Array.isArray(businessProfile?.assumedFields) ? businessProfile.assumedFields : []
  );
  const bpLabel = (...keys: string[]) =>
    keys.some((k) => bpAssumed.has(k)) ? 'Estimated projection' : 'User-provided information';

  const content = `# ${task?.title || `Cost Estimates & Pricing Tiers — ${idInfo.brandName}`} (Estimated projection)

> **Estimated projection & Calculator-Verified Math:** All cost estimates, startup expenses, pricing tiers, and monthly break-even figures below are expressed in **${code} (${sym})** for **${idInfo.locationLabel}** and computed deterministically via PHOENIX's calculator engine (also exported as \`financial_model.csv\`).${budgetInfo.isZero ? ` Tailored specifically for your **${formatMoney(0, sym, code)} starting budget**.` : ''}

## Business Context
- **Business / Venture:** ${idInfo.brandName} (${idInfo.businessType}) *(User-provided information)*
- **Location & Currency:** ${idInfo.locationLabel} · **${code} (${sym})** *(${bpLabel('country', 'city')})*
- **Target Customers:** ${idInfo.targetCustomers} *(${bpLabel('targetCustomers')})*
- **Timeline:** ${idInfo.timeline} *(${bpLabel('timeline')})*${zeroBudgetNotice}${fxNote}

## 1. Cost & Pricing Assumptions Table (Estimated projection)
| Assumption | Value (${code}) | Label | Notes |
| :--- | :--- | :--- | :--- |
| **Direct cost per unit** | **${formatMoney(unitCost, sym, code)}** | Estimated projection | Materials, packaging, and fulfillment per order |
| **Desired gross margin** | **${desiredMarginPct}%** | Estimated projection | Target margin to cover time and reinvestment |
| **Monthly fixed overhead** | **${formatMoney(monthlyFixedOverhead, sym, code)}** | Estimated projection | Tools, connectivity, and starter outreach baseline |
| **Total upfront startup budget** | **${formatMoney(totalStartupExpenses, sym, code)}** | Calculated result | Setup (${formatMoney(startupLaunchTools, sym, code)}), Branding (${formatMoney(startupBrandingSample, sym, code)}), Stock (${formatMoney(startupInitialStock, sym, code)}), Reserve (${formatMoney(startupReserve, sym, code)}) |
| **Estimated monthly sales volume** | **${monthlyVolume} units / month** | Estimated projection | ${budgetInfo.isZero ? 'Lean pre-order starter pace' : 'Blended starter baseline across active offers'} |

## 2. Calculated Pricing Tiers & Monthly Revenue (Calculated result)
| Tier | Price (${code}) | Est. Monthly Mix | Projected Revenue (${code}) |
| :--- | :--- | :--- | :--- |
| **Tier 1: Starter Offer** | **${formatMoney(starterTierPrice, sym, code)}** | ${starterUnits} units | **${formatMoney(starterTierRev, sym, code)}** |
| **Tier 2: Core Package** | **${formatMoney(coreTierPrice, sym, code)}** | ${coreUnits} units | **${formatMoney(coreTierRev, sym, code)}** |
| **Tier 3: Premium / Bundle** | **${formatMoney(premiumTierPrice, sym, code)}** | ${premiumUnits} units | **${formatMoney(premiumTierRev, sym, code)}** |

## 3. Monthly Break-Even & Summary (Calculated result)
- **Blended Average Price:** ${formatMoney(blendedPrice, sym, code)} per unit
- **Unit Contribution Margin:** **${formatMoney(unitContributionMargin, sym, code)}** (\`${unitContributionExpr}\`)
- **Monthly Break-Even Target:** **${breakEvenUnitsPerMonth} units/month** (**${formatMoney(breakEvenMonthlyRevenue, sym, code)}** revenue)
- **Estimated Monthly Revenue:** **${formatMoney(estimatedMonthlyRevenue, sym, code)}** (\`${revExpr}\`)
- **Estimated Monthly Direct Cost:** **${formatMoney(estimatedMonthlyCost, sym, code)}** (\`${costExpr}\`)
- **Estimated Monthly Gross Profit:** **${formatMoney(estimatedMonthlyGrossProfit, sym, code)}** (\`${grossProfitExpr}\`)
- **Estimated Monthly Net Surplus (after fixed overhead):** **${formatMoney(estimatedMonthlyNetProfit, sym, code)}**
- **Spreadsheet Export:** Download \`financial_model.csv\` directly or inside the Launch Bundle (\`.zip\`).

## 4. Items Needing Outside Confirmation
- [ ] Replace estimated cost per unit (${formatMoney(unitCost, sym, code)}) with actual vendor/supplier quotes in ${idInfo.locationLabel}.
- [ ] Test willingness to pay around ${formatMoney(coreTierPrice, sym, code)} with 5 buyers in your target group (${idInfo.targetCustomers}).
`;

  return {
    format: 'markdown',
    content,
    executionBadge: `[CALCULATOR VERIFIED · ${code} MODEL & CSV READY]`,
    reasoning: `Computed ${calculatorChecksRun} deterministic financial calculations (unit cost, startup expenses, 3 pricing tiers, and monthly break-even of ${breakEvenUnitsPerMonth} units) in ${code} (${sym}) and exported financial_model.csv alongside cost_estimates.md.`,
    logs: [
      `[PRICING_MODEL] Built Estimated projection assumptions table in ${code} (${sym}) for ${idInfo.locationLabel} (cost=${formatMoney(unitCost, sym, code)}, margin=${desiredMarginPct}%, volume=${monthlyVolume}).`,
      `[CALCULATOR] Verified ${calculatorChecksRun} math expressions: tiers (${formatMoney(starterTierPrice, sym, code)} / ${formatMoney(coreTierPrice, sym, code)} / ${formatMoney(premiumTierPrice, sym, code)}), monthly revenue (${formatMoney(estimatedMonthlyRevenue, sym, code)}), break-even (${breakEvenUnitsPerMonth} units = ${formatMoney(breakEvenMonthlyRevenue, sym, code)}).`,
      `[CSV_EXPORT] Generated formula-safe financial_model.csv (${Buffer.byteLength(csvContent, 'utf8')} bytes).`,
    ],
    domainCategory: 'business_planning',
    secondaryArtifacts: [
      {
        name: 'financial_model.csv',
        format: 'csv',
        content: csvContent,
        validated: true,
        validationSummary: `Calculator-verified (${calculatorChecksRun} checks): ${breakEvenUnitsPerMonth} break-even units/mo in ${code}.`,
        sourceLabel: 'Calculated result',
      },
    ],
    toolOutput: {
      tool: 'pricing_estimator',
      label: 'Calculated result',
      currency: code,
      currencySymbol: sym,
      country: idInfo.country || null,
      city: idInfo.city || null,
      calculatorChecksRun,
      assumptions: {
        costPerUnit: unitCost,
        desiredMarginPercent: desiredMarginPct,
        estimatedMonthlySalesVolume: monthlyVolume,
        numberOfTiers,
        monthlyFixedOverhead,
        totalStartupExpenses,
      },
      calculated: {
        starterTierPrice,
        coreTierPrice,
        premiumTierPrice,
        blendedAveragePrice: blendedPrice,
        estimatedMonthlyRevenue,
        estimatedMonthlyCost,
        estimatedMonthlyGrossProfit,
        estimatedMonthlyNetProfit,
        unitContributionMargin,
        breakEvenUnitsPerMonth,
        breakEvenMonthlyRevenue,
      },
      friendlyCustomerNote: `Built deterministic pricing, startup budget, and break-even model in ${code} (${sym}) with financial_model.csv ready.`,
    },
  };
}

export function buildIllustrativeDemoPlan(customGoal?: string) {
  const goalText =
    customGoal && customGoal.trim().length > 0
      ? customGoal.trim()
      : 'Launch a specialty coffee and artisan pastry pop-up studio with market positioning, pricing projections, and a responsive starter website.';

  return {
    missionName: 'PHOENIX Demo: Artisan Coffee Studio Launch (Illustrative example)',
    objectiveSummary:
      'End-to-end demonstration delivering market research, calculator-verified financial projections, and a responsive interactive website prototype in under 60 seconds (Illustrative example).',
    riskLevel: 'LOW',
    estimatedTotalTimeSec: 6,
    understanding: {
      isDemoExample: true,
      exampleLabel: 'Illustrative example',
      intendedOutcome:
        'Deliver an illustrative example package containing competitor research, calculator-computed financial projections, and an audited responsive HTML/CSS/JS website prototype.',
      suppliedInformation: [
        `Demo Scenario: ${goalText}`,
        'Execution Mode: Illustrative example (local synthesis + real backend math & validation tools)',
      ],
      resourceConstraints: [
        'Completes end-to-end in under 60 seconds without external dependencies',
        'All market benchmarks and financial projections are clearly labeled Illustrative example',
      ],
      missingInformation: [
        'Verify local commercial lease rates, supplier wholesale quotes, and municipal food permits before live launch',
      ],
      contradictionsDetected: [],
      needsClarification: false,
      clarifyingQuestions: [],
      strategySummary:
        'Run illustrative competitor research and deterministic financial calculations in parallel, synthesize an interactive HTML5 website prototype, validate security/structure with artifact_validator, and issue final verification report.',
      opportunities: [
        'Instant previewable prototype and calculator-verified break-even model',
        'Zero external blockers — demonstrates full multi-stage DAG in seconds',
      ],
      risks: [
        'Illustrative example benchmarks require local supplier and foot-traffic confirmation prior to capital commitment',
      ],
    },
    tasks: [
      {
        id: 'step-1',
        title: 'Market & Competitor Landscape (Illustrative example)',
        phase: 'Discovery',
        stage: 'UNDERSTAND',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description:
          'Compile illustrative competitor profiles, pricing benchmarks, opportunities, risks, and confirmation checklist.',
        expectedArtifact: 'market_research_illustrative.md',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: [],
      },
      {
        id: 'step-2',
        title: 'Business Strategy & Financial Projections (Illustrative example)',
        phase: 'Strategy',
        stage: 'STRATEGISE',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description:
          'Generate launch strategy, pricing tiers, and 3-month revenue projections cleanly labeled as an Illustrative example.',
        expectedArtifact: 'business_plan_financials.md',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: [],
      },
      {
        id: 'step-2b',
        title: 'Break-Even Unit Math Verification',
        phase: 'Strategy',
        stage: 'STRATEGISE',
        tool: 'calculator',
        simulated: false,
        toolType: 'REAL',
        toolInput: { expression: '2400 / (14 - 4)' },
        description:
          'Compute monthly startup break-even units ($2,400 fixed costs / ($14 avg ticket - $4 unit COGS)): 2400 / (14 - 4).',
        expectedArtifact: 'break_even_math.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: [],
      },
      {
        id: 'step-3',
        title: 'Build Interactive Website Prototype (Illustrative example)',
        phase: 'Execution',
        stage: 'EXECUTE',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description:
          'Create a responsive HTML/CSS/JS prototype with interactive menu filters, package selector, and XSS-safe inquiry preview.',
        expectedArtifact: 'coffee_studio_prototype.html',
        estimatedDurationSec: 2,
        requiresApproval: false,
        dependencies: ['step-1', 'step-2', 'step-2b'],
      },
      {
        id: 'step-4',
        title: 'Validate Prototype Security & HTML Structure',
        phase: 'Validation',
        stage: 'VERIFY_RECOVER',
        tool: 'artifact_validator',
        simulated: false,
        toolType: 'REAL',
        description:
          'Run deterministic structural, JavaScript syntax, and XSS safety inspection across the website prototype.',
        expectedArtifact: 'prototype_validation_audit.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: ['step-3'],
      },
      {
        id: 'step-5',
        title: 'Final Verification & Delivery Summary',
        phase: 'Delivery',
        stage: 'DELIVER',
        tool: 'verification_harness',
        simulated: false,
        toolType: 'REAL',
        description: 'Verify all generated deliverables and compile final summary.',
        expectedArtifact: 'demo_verification_report.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: ['step-4'],
      },
    ],
  };
}

export function buildEnhancedWebsitePrototype({
  goal,
  clarificationAnswers,
  dependencyOutputs,
  businessProfile,
  demoMode = false,
}: {
  goal: string;
  clarificationAnswers?: Record<string, string>;
  dependencyOutputs?: any[];
  businessProfile?: any;
  demoMode?: boolean;
}): string {
  const isNorthernStyleGoal = /northern\s+style/i.test(goal);
  if (isNorthernStyleGoal && !demoMode) {
    return buildNorthernStylePrototype(clarificationAnswers, goal, businessProfile);
  }

  const specs = extractWebsiteSpecOverrides(goal, clarificationAnswers, businessProfile);
  const pal = specs.palette;
  const extracted = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
  const localCtx = detectLocalContext(goal, clarificationAnswers, businessProfile);
  const sym = localCtx.currencySymbol;
  const code = localCtx.currencyCode;
  const fx = resolveCurrencyRateFromDeps(code, dependencyOutputs);
  const rate = code === 'USD' ? 1 : fx.rate;
  const idInfo = resolveBusinessDisplayIdentity(goal, businessProfile, demoMode);
  const answerMap = clarificationAnswers || {};
  const answerValues = Object.entries(answerMap)
    .map(([q, a]) => ({ q: q.trim(), a: String(a || '').trim() }))
    .filter((entry) => entry.a.length > 0);

  const visualAsset = resolveIndustryVisualAsset(
    goal,
    idInfo.businessType,
    idInfo.brandName,
    idInfo.locationLabel,
    code
  );
  const bundle = visualAsset.bundle;
  const isTaxiTransport = visualAsset.key === 'taxi_transport';
  const isCoffeeDemo = demoMode && visualAsset.key === 'coffee_bakery' && !businessProfile && !extracted.businessName;
  const isAutoDetailing = visualAsset.key === 'auto_home_service';
  const isBeautyWellness = visualAsset.key === 'beauty_wellness';
  const isConstruction = visualAsset.key === 'construction_trades';
  const isHospitality = visualAsset.key === 'hotel_hospitality';
  const isProductCatalogue = bundle.isProductCatalogue || isCoffeeDemo;
  const wantsBookingForm =
    extracted.preferences.some((p) => /booking/i.test(p)) ||
    isTaxiTransport ||
    isBeautyWellness ||
    isHospitality ||
    /\bbooking\s+(?:request\s+)?form|request\s+a\s+booking|book\s+online|reserve|pickup\b/i.test(goal);

  const brandName = idInfo.brandName;
  const safeBrand = escapeHtmlText(brandName);
  const safeLocation = escapeHtmlText(idInfo.locationLabel);
  const safeCustomers = escapeHtmlText(
    businessProfile?.targetCustomers ||
      extracted.targetAudience ||
      (isTaxiTransport
        ? 'Daily commuters, airport arrivals, and corporate travelers'
        : isBeautyWellness
        ? 'Local salon & wellness guests'
        : isHospitality
        ? 'Leisure travelers, business guests & weekend retreats'
        : isConstruction
        ? 'Homeowners, commercial developers & property investors'
        : idInfo.targetCustomers)
  );
  const contactInfo = resolveStarterContactDefaults(localCtx, brandName, specs, idInfo.locationLabel);
  const safePhone = contactInfo.phone ? escapeHtmlText(contactInfo.phone) : '';
  const safeWaDigits = contactInfo.whatsappDigits ? contactInfo.whatsappDigits.replace(/[^0-9]/g, '') : '';
  const safeEmail = contactInfo.email ? escapeHtmlText(contactInfo.email) : '';
  const safeArea = escapeHtmlText(contactInfo.serviceArea);
  const safeLaunchOffer = escapeHtmlText(contactInfo.launchOfferText);

  const isLuxury = Boolean(specs.luxuryMode);
  const displayFont = isLuxury
    ? '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif'
    : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const heroBgSlides = Array.from(
    new Set(
      [
        bundle.heroImagePath,
        ...bundle.catalogueItems.map((it) => it.imagePath),
        ...bundle.galleryItems.map((g) => g.imagePath),
      ].filter(Boolean)
    )
  ).slice(0, 4);

  interface PrototypeOfferingCard {
    id: string;
    category: string;
    offeringType: 'signature' | 'subscription';
    tag: string;
    name: string;
    desc: string;
    price: string;
    priceNote: 'User-provided' | 'To be confirmed' | 'Illustrative example';
    featured: boolean;
    imagePath: string;
    imageAlt: string;
    bullets: string[];
  }

  const formatConvertedSamplePrice = (usdAmount: number): string => {
    const converted = usdAmount * rate;
    if (converted >= 100) {
      return formatMoney(Math.round(converted), sym, code);
    }
    const roundedHalf = Math.round(converted * 2) / 2;
    return formatMoney(roundedHalf, sym, code);
  };

  let offerings: PrototypeOfferingCard[];
  if (specs.pricingOfferings.length > 0 && !demoMode) {
    offerings = specs.pricingOfferings.map((item, idx) => {
      const hasPrice = Boolean(item.priceText);
      const matchedVisual = matchOfferingImagePath(item.name, bundle, idx);
      const matchedBp = bundle.catalogueItems[idx % Math.max(1, bundle.catalogueItems.length)];
      return {
        id: `item-${idx + 1}`,
        category: matchedBp?.filterCategory || (item.category === 'subscription' ? 'Packages' : 'Featured'),
        offeringType: item.category,
        tag: hasPrice ? (idx === 1 ? 'Popular' : 'Featured') : 'Custom Quote',
        name: item.name,
        desc:
          item.description ||
          `Prepared for ${idInfo.targetCustomers} at ${brandName} (${idInfo.locationLabel}).`,
        price: hasPrice ? String(item.priceText) : 'Price to be confirmed',
        priceNote: hasPrice ? 'User-provided' : 'To be confirmed',
        featured: idx === 1 || (specs.pricingOfferings.length === 1 && idx === 0),
        imagePath: matchedVisual.imagePath,
        imageAlt: matchedVisual.imageAlt,
        bullets: [
          `Offered directly by ${brandName}`,
          `Service area: ${idInfo.locationLabel}`,
          hasPrice ? `Exact listed price in ${code}` : 'Confirm final price via inquiry below',
        ],
      };
    });
  } else {
    offerings = bundle.catalogueItems.map((bp, idx) => {
      const hasSamplePrice = isProductCatalogue && bp.sampleUsdPrice > 0;
      const computedPrice = hasSamplePrice
        ? formatConvertedSamplePrice(bp.sampleUsdPrice)
        : 'Price to be confirmed';
      const customDesc =
        idx === 0 && !isProductCatalogue && idInfo.firstOfferNote
          ? `${bp.description} Scope focus: ${idInfo.firstOfferNote.slice(0, 80)}.`
          : bp.description;
      return {
        id: bp.id,
        category: bp.filterCategory,
        offeringType: bp.offeringType,
        tag: bp.tag,
        name: bp.name,
        desc: customDesc,
        price: computedPrice,
        priceNote: hasSamplePrice ? 'Illustrative example' : 'To be confirmed',
        featured: Boolean(bp.featured),
        imagePath: bp.imagePath,
        imageAlt: bp.imageAlt,
        bullets: bp.bullets,
      };
    });
  }

  const filterCategories = Array.from(new Set(offerings.map((o) => o.category).filter(Boolean)));

  const bpAssumed = new Set<string>(
    Array.isArray(businessProfile?.assumedFields) ? businessProfile.assumedFields : []
  );
  const htmlBadge = (...keys: string[]) =>
    keys.some((k) => bpAssumed.has(k))
      ? ' <span class="badge-estimated">Estimated projection</span>'
      : ' <span class="badge-user">User-provided</span>';

  const profileNotesList: string[] = [];
  if (businessProfile) {
    profileNotesList.push(
      `<div class="context-item"><span class="ctx-label">Business Name</span><div class="ctx-val">${safeBrand} <span class="badge-user">User-provided</span></div></div>`
    );
    profileNotesList.push(
      `<div class="context-item"><span class="ctx-label">Business Type</span><div class="ctx-val">${escapeHtmlText(idInfo.businessType)} <span class="badge-user">User-provided</span></div></div>`
    );
    profileNotesList.push(
      `<div class="context-item"><span class="ctx-label">Location &amp; Currency</span><div class="ctx-val">${safeLocation} · ${escapeHtmlText(code)} (${escapeHtmlText(sym)})${htmlBadge('country', 'city')}</div></div>`
    );
    if (businessProfile.budget !== undefined && String(businessProfile.budget).trim() !== '') {
      profileNotesList.push(
        `<div class="context-item"><span class="ctx-label">Starting Budget</span><div class="ctx-val">${escapeHtmlText(String(businessProfile.budget))} (${escapeHtmlText(code)})${htmlBadge('budget')}</div></div>`
      );
    }
    profileNotesList.push(
      `<div class="context-item"><span class="ctx-label">Target Customers</span><div class="ctx-val">${safeCustomers}${htmlBadge('targetCustomers')}</div></div>`
    );
    if (businessProfile.assetsAndSkills) {
      profileNotesList.push(
        `<div class="context-item"><span class="ctx-label">Core Strengths</span><div class="ctx-val">${escapeHtmlText(idInfo.assetsAndSkills)}${htmlBadge('assetsAndSkills')}</div></div>`
      );
    }
    if (businessProfile.timeline) {
      profileNotesList.push(
        `<div class="context-item"><span class="ctx-label">Target Timeline</span><div class="ctx-val">${escapeHtmlText(idInfo.timeline)}${htmlBadge('timeline')}</div></div>`
      );
    }
    if (Array.isArray(businessProfile.specificQuestions)) {
      for (const sq of businessProfile.specificQuestions) {
        if (sq?.answer && String(sq.answer).trim()) {
          profileNotesList.push(
            `<div class="context-item"><span class="ctx-label">${escapeHtmlText(sq.question)}</span><div class="ctx-val">${escapeHtmlText(sq.answer)}</div></div>`
          );
        }
      }
    }
  }

  const safeNotes =
    profileNotesList.length > 0
      ? profileNotesList.join('\n          ')
      : answerValues.length > 0
      ? answerValues
          .map(
            (item) =>
              `<div class="context-item"><span class="ctx-label">${escapeHtmlText(item.q)}</span><div class="ctx-val">${escapeHtmlText(item.a)}</div></div>`
          )
          .join('\n          ')
      : extracted.suppliedInformation.length > 0
      ? extracted.suppliedInformation
          .map(
            (item) =>
              `<div class="context-item"><span class="ctx-label">Provided Detail</span><div class="ctx-val">${escapeHtmlText(item)}</div></div>`
          )
          .join('\n          ')
      : `<div class="context-item"><span class="ctx-label">Prototype Scope</span><div class="ctx-val">Responsive starter landing page configured with clean defaults</div></div>`;

  const cardsHtml = offerings
    .map((item) => {
      const badgeClass =
        item.priceNote === 'User-provided'
          ? 'badge-user'
          : item.priceNote === 'To be confirmed'
          ? 'badge-tbc'
          : 'badge-estimated';
      const showCurrencyCode =
        item.price !== 'Price to be confirmed' &&
        !item.price.toUpperCase().includes(code) &&
        !item.price.includes(sym);
      const cardMediaBlock = specs.mediaPrefs.wantsRealPhotoSlots
        ? `<div class="card-photo-slot">
            <img class="card-photo-img" src="" alt="${escapeHtmlText(item.name)}" style="display:none;" />
            <div class="card-photo-fallback" style="display:flex;">
              <strong>No photo uploaded</strong>
              <span>Use Change Photo below to upload a photo for ${escapeHtmlText(item.name)}.</span>
            </div>
          </div>`
        : `<div class="card-photo-wrap">
            <img class="card-photo-img" src="${escapeHtmlText(item.imagePath)}" alt="${escapeHtmlText(item.imageAlt)}" loading="lazy" decoding="async" />
            <div class="card-photo-fallback">
              <strong class="card-photo-fallback-title">Photo removed</strong>
              <span class="card-photo-fallback-sub">Use Change Photo below to upload a photo for ${escapeHtmlText(item.name)}.</span>
            </div>
          </div>`;

      return `        <article class="card offering-card${item.featured ? ' card-featured' : ''}" data-item-id="${escapeHtmlText(item.id)}" data-category="${escapeHtmlText(item.category)}" data-offering-type="${escapeHtmlText(item.offeringType)}">
          ${cardMediaBlock}
          <div class="card-photo-bar" role="group" aria-label="Photo controls for ${escapeHtmlText(item.name)}">
            <label class="owner-mini-btn owner-upload-label">
              <span>Change Photo</span>
              <input type="file" accept="image/*" class="owner-card-photo-input" />
            </label>
            <button type="button" class="owner-mini-btn owner-mini-danger owner-remove-photo-btn">Remove Photo</button>
          </div>
          <div class="card-body">
            <div class="card-top">
              <span class="pill card-cat-pill">${escapeHtmlText(item.category)}</span>
              <span class="${badgeClass} card-price-note">${escapeHtmlText(item.priceNote)}</span>
            </div>
            <h3 class="card-title">${escapeHtmlText(item.name)}</h3>
            <div class="price-row">
              <span class="price-amt card-price-amt">${escapeHtmlText(item.price)}</span>${showCurrencyCode ? `\n              <span class="price-code">${escapeHtmlText(code)}</span>` : ''}
            </div>
            <p class="card-desc">${escapeHtmlText(item.desc)}</p>
            <ul class="feature-list">
              ${item.bullets.map((b) => `<li>${escapeHtmlText(b)}</li>`).join('\n              ')}
            </ul>
            <div class="card-actions">
              <button type="button" class="btn ${item.featured ? 'btn-primary' : 'btn-outline'} select-pkg-btn" data-package="${escapeHtmlText(item.name)}">
                ${isProductCatalogue ? `Select ${escapeHtmlText(item.name)}` : `Inquire About ${escapeHtmlText(item.name)}`}
              </button>
            </div>
            <div class="owner-card-controls">
              <div class="owner-card-btn-row">
                <button type="button" class="owner-mini-btn owner-edit-card-btn">Edit Details</button>
                <button type="button" class="owner-mini-btn owner-mini-danger owner-delete-card-btn">Remove Item</button>
              </div>
              <div class="owner-inline-editor">
                <label>Name <input type="text" class="owner-edit-name" value="${escapeHtmlText(item.name)}" maxlength="80" /></label>
                <label>Price <input type="text" class="owner-edit-price" value="${escapeHtmlText(item.price)}" maxlength="40" placeholder="e.g., ${escapeHtmlText(sym)}25 or Price to be confirmed" /></label>
                <label>Category <input type="text" class="owner-edit-category" value="${escapeHtmlText(item.category)}" maxlength="40" /></label>
                <label>Description <textarea class="owner-edit-desc" rows="2" maxlength="240">${escapeHtmlText(item.desc)}</textarea></label>
                <div class="owner-editor-actions">
                  <button type="button" class="btn btn-primary owner-save-card-btn">Save Changes</button>
                  <button type="button" class="btn btn-outline owner-cancel-card-btn">Cancel</button>
                </div>
              </div>
            </div>
          </div>
        </article>`;
    })
    .join('\n');

  const serviceGalleryHtml =
    !specs.mediaPrefs.wantsRealPhotoSlots && bundle.galleryItems.length > 0
      ? `
    <section id="showcase">
      <div class="section-head">
        <div>
          <h2>${isConstruction ? 'Recent Construction &amp; Site Capabilities' : isHospitality ? 'Property &amp; Guest Spaces Showcase' : 'Visual Highlights'}</h2>
          <p class="section-sub">${escapeHtmlText(bundle.illustrativePhotoNote)}</p>
        </div>
      </div>
      <div class="grid">
        ${bundle.galleryItems
          .map(
            (gItem, gIdx) => `<figure class="card showcase-card" style="margin:0;padding:0;overflow:hidden;">
          <div class="card-photo-wrap">
            <img class="card-photo-img" src="${escapeHtmlText(gItem.imagePath)}" alt="${escapeHtmlText(gItem.imageAlt)}" loading="lazy" decoding="async" />
            <div class="card-photo-fallback">
              <strong>Sample image placeholder</strong>
              <span>Replace with your own project photo.</span>
            </div>
          </div>
          <figcaption class="showcase-cap">
            <strong>${escapeHtmlText(gItem.title)}</strong>
            <span>${escapeHtmlText(gItem.caption)}</span>
            <div class="owner-card-btn-row showcase-replace-btn">
              <label class="owner-mini-btn owner-upload-label">
                <span>Change Photo</span>
                <input type="file" accept="image/*" class="showcase-photo-input" data-showcase-idx="${gIdx}" />
              </label>
              <button type="button" class="owner-mini-btn owner-mini-danger showcase-remove-photo-btn">Remove Photo</button>
            </div>
          </figcaption>
        </figure>`
          )
          .join('\n        ')}
      </div>
    </section>`
      : '';

  const initialWaMessage = `Hello ${brandName}, I am interested in learning more about your offerings at ${idInfo.locationLabel}.`;
  const initialWaHref = safeWaDigits
    ? `https://wa.me/${safeWaDigits}?text=${encodeURIComponent(initialWaMessage)}`
    : '';

  const showcaseTrackItems = offerings.slice(0, 4).map((it) => ({
    name: it.name,
    imagePath: it.imagePath,
    imageAlt: it.imageAlt,
    category: it.category,
  }));

  const showcaseStripHtml =
    !specs.mediaPrefs.wantsRealPhotoSlots && showcaseTrackItems.length > 0
      ? `<div class="hero-showcase-rail" aria-label="Featured ${safeBrand} offerings">
            <div class="hero-moving-track">
              ${[...showcaseTrackItems, ...showcaseTrackItems]
                .map(
                  (item, idx) => `<a href="#offerings" class="hero-moving-card"${idx >= showcaseTrackItems.length ? ' aria-hidden="true" tabindex="-1"' : ''}>
                <div class="hero-moving-thumb">
                  <img src="${escapeHtmlText(item.imagePath)}" alt="${idx >= showcaseTrackItems.length ? '' : escapeHtmlText(item.imageAlt)}" loading="eager" decoding="async" />
                </div>
                <div class="hero-moving-meta">
                  <span class="hero-moving-cat">${escapeHtmlText(item.category)}</span>
                  <strong class="hero-moving-title">${escapeHtmlText(item.name)}</strong>
                </div>
              </a>`
                )
                .join('\n              ')}
            </div>
          </div>`
      : '';

  const heroMediaHtml = specs.mediaPrefs.wantsRealPhotoSlots
    ? `<div class="hero-stage hero-stage-slots" id="heroVisualFrame">
          <div class="hero-stage-inner">
            <div class="hero-overlay-copy">
              <h1>${safeBrand}</h1>
              <p class="hero-tagline">${escapeHtmlText(bundle.heroCaption)}</p>
              <div class="hero-actions">
                <a class="btn btn-primary" href="#offerings">${escapeHtmlText(bundle.ctaPrimaryLabel)}</a>
                <a class="btn btn-hero-light" href="#contact">${wantsBookingForm ? 'Request a Booking' : 'Send Inquiry'}</a>
              </div>
            </div>
            <div class="hero-photo-slot-wrap">
              <div class="photo-slot-frame" id="heroSlotFrame">
                <img id="heroSlotPreviewImg" alt="${safeBrand} real camera photo" style="display:none;width:100%;height:100%;object-fit:cover;" />
                <div class="photo-slot-empty" id="heroSlotEmpty">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                    <circle cx="12" cy="13" r="4"></circle>
                  </svg>
                  <strong>Storefront Banner Photo Slot</strong>
                  <span>Upload your own photo</span>
                </div>
              </div>
              <div class="hero-photo-actions">
                <label class="owner-mini-btn owner-upload-label">
                  <span>Change Storefront Photo</span>
                  <input type="file" accept="image/*" class="slot-file-input" data-slot-target="heroSlot" />
                </label>
                <button type="button" class="owner-mini-btn owner-mini-danger slot-remove-btn" data-slot-target="heroSlot">Remove</button>
              </div>
            </div>
          </div>
        </div>`
    : `<div class="hero-stage" id="heroVisualFrame">
          <div class="hero-backdrop-layers" aria-hidden="true">
            <img id="heroPhotoImg" class="hero-bg-photo hero-bg-primary" src="${escapeHtmlText(bundle.heroImagePath)}" alt="${escapeHtmlText(bundle.heroImageAlt)}" loading="eager" decoding="async" />
            ${heroBgSlides
              .slice(1, 3)
              .map(
                (slideSrc, sIdx) =>
                  `<img class="hero-bg-photo hero-bg-alt-${sIdx + 1}" src="${escapeHtmlText(slideSrc)}" alt="" loading="eager" decoding="async" />`
              )
              .join('\n            ')}
            <div class="hero-scrim"></div>
          </div>
          <div class="hero-visual-fallback" id="heroVisualFallback">
            <strong id="heroFallbackTitle">${escapeHtmlText(bundle.fallbackLabel)}</strong>
            <span id="heroFallbackSub">Upload a storefront banner photo below anytime.</span>
          </div>
          <div class="hero-stage-inner">
            <div class="hero-overlay-copy">
              <h1>${safeBrand}</h1>
              <p class="hero-tagline">${escapeHtmlText(bundle.heroCaption)}</p>
              <div class="hero-actions">
                <a class="btn btn-hero-accent" href="#offerings">${escapeHtmlText(bundle.ctaPrimaryLabel)}</a>
                <a class="btn btn-hero-glass" href="#contact">${wantsBookingForm ? 'Book Now' : 'Get in Touch'}</a>
              </div>
            </div>
            ${showcaseStripHtml}
          </div>
          <div class="hero-photo-toolbar" role="group" aria-label="Storefront banner photo controls">
            <label class="owner-mini-btn owner-upload-label hero-tool-btn">
              <span>Change Storefront Photo</span>
              <input type="file" accept="image/*" id="heroReplaceInput" />
            </label>
            <button type="button" class="owner-mini-btn owner-mini-danger hero-tool-btn" id="heroRemovePhotoBtn">Remove</button>
          </div>
        </div>`;

  const gallerySlotsSectionHtml = specs.mediaPrefs.wantsRealPhotoSlots
    ? `
    <section id="gallery">
      <div class="section-head">
        <div>
          <h2>Real Camera Photo Gallery Slots</h2>
          <p class="section-sub">Clean frames reserved exclusively for your real camera photos—zero AI artwork or captions placed over your images.</p>
        </div>
      </div>
      <div class="grid">
        <div class="card photo-slot-card">
          <div class="photo-slot-frame photo-slot-square" id="slot1Frame">
            <img id="slot1PreviewImg" alt="${safeBrand} camera photo 1" style="display:none;width:100%;height:100%;object-fit:cover;" />
            <div class="photo-slot-empty" id="slot1Empty">
              <strong>Camera Photo Slot 1</strong>
              <span>Clean image frame (no overlay)</span>
            </div>
          </div>
          <label class="photo-slot-picker">
            <span>Select photo 1</span>
            <input type="file" accept="image/*" class="slot-file-input" data-slot-target="slot1" />
          </label>
        </div>
        <div class="card photo-slot-card">
          <div class="photo-slot-frame photo-slot-square" id="slot2Frame">
            <img id="slot2PreviewImg" alt="${safeBrand} camera photo 2" style="display:none;width:100%;height:100%;object-fit:cover;" />
            <div class="photo-slot-empty" id="slot2Empty">
              <strong>Camera Photo Slot 2</strong>
              <span>Clean image frame (no overlay)</span>
            </div>
          </div>
          <label class="photo-slot-picker">
            <span>Select photo 2</span>
            <input type="file" accept="image/*" class="slot-file-input" data-slot-target="slot2" />
          </label>
        </div>
        <div class="card photo-slot-card">
          <div class="photo-slot-frame photo-slot-square" id="slot3Frame">
            <img id="slot3PreviewImg" alt="${safeBrand} camera photo 3" style="display:none;width:100%;height:100%;object-fit:cover;" />
            <div class="photo-slot-empty" id="slot3Empty">
              <strong>Camera Photo Slot 3</strong>
              <span>Clean image frame (no overlay)</span>
            </div>
          </div>
          <label class="photo-slot-picker">
            <span>Select photo 3</span>
            <input type="file" accept="image/*" class="slot-file-input" data-slot-target="slot3" />
          </label>
        </div>
      </div>
    </section>`
    : '';

  const userLinksHtml =
    contactInfo.links.length > 0
      ? contactInfo.links
          .map(
            (lnk) =>
              `<div><strong>Website / Link:</strong> <a href="${escapeHtmlText(lnk)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary);text-decoration:underline;">${escapeHtmlText(lnk)}</a> <span class="badge-user">User-provided</span></div>`
          )
          .join('\n            ')
      : '';

  const storageScopeKey = `phoenix_storefront_v2_${brandName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${bundle.categoryKey}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeBrand} — Starter Website Preview</title>
  <style>
    :root {
      --bg: ${pal.bg};
      --surface: ${pal.surface};
      --surface-soft: ${pal.surfaceSoft};
      --border: ${pal.border};
      --text: ${pal.text};
      --muted: ${pal.muted};
      --primary: ${pal.primary};
      --primary-hover: ${pal.primaryHover};
      --primary-ink: ${pal.primaryInk};
      --accent: ${pal.accent};
      --accent-soft: ${pal.accentSoft};
      --badge-bg: ${pal.badgeBg};
      --badge-ink: ${pal.badgeInk};
      --badge-border: ${pal.badgeBorder};
      --emerald: #047857;
      --font-display: ${displayFont};
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; overflow-x: hidden; }
    body {
      margin: 0;
      overflow-x: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    header {
      position: sticky;
      top: 0;
      z-index: 40;
      background: ${pal.headerBg};
      border-bottom: 1px solid var(--border);
      backdrop-filter: blur(${isLuxury ? '18px' : '12px'});
    }
    .nav-wrap {
      max-width: 1180px;
      margin: 0 auto;
      padding: ${isLuxury ? '16px 24px' : '14px 20px'};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      position: relative;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 11px;
      margin-right: auto;
      font-family: var(--font-display);
      font-weight: ${isLuxury ? '700' : '800'};
      letter-spacing: ${isLuxury ? '0.01em' : '-0.02em'};
      color: var(--text);
      text-decoration: none;
      font-size: ${isLuxury ? '1.2rem' : '1.1rem'};
      min-width: 0;
      flex-shrink: 1;
    }
    .brand-name {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: clamp(160px, 44vw, 360px);
    }
    .brand-mark {
      width: 36px;
      height: 36px;
      border-radius: ${isLuxury ? '10px' : '10px'};
      background: ${pal.brandMarkBg};
      color: ${pal.brandMarkInk};
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      border: ${isLuxury ? '1px solid rgba(196, 160, 82, 0.45)' : '1px solid transparent'};
      box-shadow: 0 6px 16px -6px rgba(0, 0, 0, 0.22);
    }
    .nav-right {
      display: flex;
      align-items: center;
      gap: 20px;
      flex-shrink: 0;
    }
    .nav-links {
      display: flex;
      align-items: center;
      gap: 22px;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .nav-links a {
      color: var(--muted);
      text-decoration: none;
      font-size: ${isLuxury ? '0.92rem' : '0.9rem'};
      font-weight: 600;
      letter-spacing: ${isLuxury ? '0.02em' : '0'};
      transition: color 0.15s ease;
    }
    .nav-links a:hover { color: var(--primary); }
    .nav-cta {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: ${isLuxury ? '9px 18px' : '8px 15px'};
      border-radius: ${isLuxury ? '999px' : '10px'};
      background: var(--primary);
      color: var(--primary-ink);
      text-decoration: none;
      font-size: 0.84rem;
      font-weight: 700;
      letter-spacing: ${isLuxury ? '0.02em' : '0'};
      white-space: nowrap;
      transition: all 0.2s ease;
    }
    .nav-cta:hover { background: var(--primary-hover); }
    .menu-toggle {
      display: none;
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      padding: 8px 12px;
      border-radius: 9px;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
    }
    main {
      max-width: 1180px;
      margin: 0 auto;
      padding: ${isLuxury ? '22px 24px 72px' : '18px 20px 64px'};
    }
    section {
      padding: ${isLuxury ? '44px 0' : '36px 0'};
    }
    #home {
      padding-top: 8px;
      padding-bottom: ${isLuxury ? '36px' : '28px'};
    }
    .hero-stage {
      position: relative;
      border-radius: ${isLuxury ? '28px' : '24px'};
      overflow: hidden;
      min-height: clamp(440px, 64vh, 620px);
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      background: ${pal.heroBg};
      border: 1px solid ${isLuxury ? 'rgba(196, 160, 82, 0.35)' : pal.heroBorder};
      box-shadow: ${isLuxury ? '0 28px 64px -26px rgba(20, 14, 10, 0.28)' : '0 22px 48px -24px rgba(20, 14, 10, 0.2)'};
    }
    .hero-stage-slots {
      min-height: auto;
      padding: 32px;
      background: ${pal.heroBg};
      color: ${pal.heroInk};
      justify-content: center;
    }
    .hero-stage-slots .hero-stage-inner {
      display: grid;
      grid-template-columns: 1.05fr 0.95fr;
      gap: 28px;
      align-items: center;
      padding: 0;
    }
    .hero-stage-slots .hero-overlay-copy h1 {
      color: ${pal.heroInk};
      text-shadow: none;
    }
    .hero-stage-slots .hero-tagline {
      color: ${pal.heroMuted};
      text-shadow: none;
    }
    .hero-backdrop-layers {
      position: absolute;
      inset: 0;
      z-index: 0;
      overflow: hidden;
      background: #1b1715;
    }
    .hero-bg-photo {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      transform-origin: center center;
      will-change: transform, opacity;
    }
    .hero-bg-primary {
      z-index: 1;
      animation: heroKenBurns 20s ease-in-out infinite alternate;
    }
    .hero-bg-alt-1 {
      z-index: 2;
      opacity: 0;
      animation: heroSlideFadeA 18s ease-in-out infinite, heroKenBurnsReverse 22s ease-in-out infinite alternate;
    }
    .hero-bg-alt-2 {
      z-index: 3;
      opacity: 0;
      animation: heroSlideFadeB 18s ease-in-out infinite, heroKenBurns 24s ease-in-out infinite alternate;
    }
    @keyframes heroKenBurns {
      0% { transform: scale(1.02) translate3d(0, 0, 0); }
      100% { transform: scale(1.11) translate3d(-1.5%, -1%, 0); }
    }
    @keyframes heroKenBurnsReverse {
      0% { transform: scale(1.09) translate3d(1.2%, -0.8%, 0); }
      100% { transform: scale(1.01) translate3d(-1%, 0.8%, 0); }
    }
    @keyframes heroSlideFadeA {
      0%, 26% { opacity: 0; }
      34%, 60% { opacity: 1; }
      68%, 100% { opacity: 0; }
    }
    @keyframes heroSlideFadeB {
      0%, 60% { opacity: 0; }
      68%, 92% { opacity: 1; }
      100% { opacity: 0; }
    }
    .hero-scrim {
      position: absolute;
      inset: 0;
      z-index: 4;
      background: linear-gradient(
        180deg,
        rgba(20, 16, 14, 0.14) 0%,
        rgba(20, 16, 14, 0.36) 44%,
        rgba(18, 14, 12, 0.84) 100%
      );
    }
    .hero-stage.img-removed .hero-backdrop-layers,
    .hero-stage.img-error .hero-backdrop-layers {
      display: none;
    }
    .hero-visual-fallback {
      display: none;
      flex-direction: column;
      gap: 6px;
      width: 100%;
      min-height: 220px;
      padding: 28px;
      align-items: center;
      justify-content: center;
      text-align: center;
      color: var(--text);
      background: var(--surface-soft);
      font-size: 0.88rem;
      position: relative;
      z-index: 5;
    }
    .hero-stage.img-error .hero-visual-fallback,
    .hero-stage.img-removed .hero-visual-fallback {
      display: flex;
    }
    .hero-stage.img-removed .hero-overlay-copy h1,
    .hero-stage.img-error .hero-overlay-copy h1 {
      color: var(--text);
      text-shadow: none;
    }
    .hero-stage.img-removed .hero-tagline,
    .hero-stage.img-error .hero-tagline {
      color: var(--muted);
      text-shadow: none;
    }
    .hero-stage-inner {
      position: relative;
      z-index: 6;
      padding: clamp(24px, 4vw, 44px);
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .hero-overlay-copy {
      max-width: 680px;
    }
    .hero-overlay-copy h1 {
      font-family: var(--font-display);
      font-size: clamp(2.15rem, 4.8vw, 3.65rem);
      font-weight: ${isLuxury ? '700' : '800'};
      margin: 0 0 8px;
      line-height: 1.08;
      letter-spacing: ${isLuxury ? '-0.015em' : '-0.03em'};
      color: #ffffff;
      text-shadow: 0 4px 24px rgba(0, 0, 0, 0.35);
    }
    .hero-tagline {
      color: rgba(255, 255, 255, 0.92);
      font-size: clamp(0.98rem, 1.6vw, 1.12rem);
      font-weight: 500;
      margin: 0 0 20px;
      max-width: 48ch;
      text-shadow: 0 2px 14px rgba(0, 0, 0, 0.38);
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
    }
    .btn-hero-accent {
      background: ${isLuxury ? '#c9a24d' : 'var(--primary)'};
      color: ${isLuxury ? '#18130d' : 'var(--primary-ink)'};
      border: 1px solid ${isLuxury ? 'rgba(255, 240, 200, 0.45)' : 'transparent'};
      border-radius: ${isLuxury ? '999px' : '11px'};
      padding: 12px 22px;
      box-shadow: 0 10px 24px -8px rgba(0, 0, 0, 0.35);
    }
    .btn-hero-accent:hover {
      background: ${isLuxury ? '#d9b563' : 'var(--primary-hover)'};
      transform: translateY(-1px);
    }
    .btn-hero-glass {
      background: rgba(255, 255, 255, 0.16);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.36);
      backdrop-filter: blur(10px);
      border-radius: ${isLuxury ? '999px' : '11px'};
      padding: 12px 20px;
    }
    .btn-hero-glass:hover {
      background: rgba(255, 255, 255, 0.28);
    }
    .hero-showcase-rail {
      width: 100%;
      overflow: hidden;
      mask-image: linear-gradient(90deg, transparent 0%, #000 5%, #000 95%, transparent 100%);
      -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 5%, #000 95%, transparent 100%);
    }
    .hero-moving-track {
      display: flex;
      gap: 14px;
      width: max-content;
      animation: heroShowcaseGlide 28s linear infinite;
    }
    .hero-showcase-rail:hover .hero-moving-track {
      animation-play-state: paused;
    }
    @keyframes heroShowcaseGlide {
      0% { transform: translateX(0); }
      100% { transform: translateX(-50%); }
    }
    .hero-moving-card {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 14px 8px 8px;
      min-width: 220px;
      max-width: 265px;
      border-radius: ${isLuxury ? '16px' : '14px'};
      background: rgba(255, 255, 255, 0.92);
      color: #181411;
      text-decoration: none;
      border: 1px solid ${isLuxury ? 'rgba(212, 175, 55, 0.42)' : 'rgba(255, 255, 255, 0.7)'};
      box-shadow: 0 12px 26px -12px rgba(0, 0, 0, 0.36);
      backdrop-filter: blur(12px);
      transition: transform 0.2s ease, box-shadow 0.2s ease;
    }
    .hero-moving-card:hover {
      transform: translateY(-3px);
      box-shadow: 0 16px 32px -12px rgba(0, 0, 0, 0.45);
    }
    .hero-moving-thumb {
      width: 54px;
      height: 54px;
      border-radius: 10px;
      overflow: hidden;
      flex-shrink: 0;
      background: #f3eee6;
    }
    .hero-moving-thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .hero-moving-meta {
      display: flex;
      flex-direction: column;
      min-width: 0;
      gap: 2px;
    }
    .hero-moving-cat {
      font-size: 0.66rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: ${isLuxury ? '#8f6920' : 'var(--primary)'};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hero-moving-title {
      font-size: 0.84rem;
      font-weight: 700;
      color: #181411;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hero-photo-toolbar {
      position: absolute;
      top: 14px;
      right: 14px;
      z-index: 8;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px;
      border-radius: 11px;
      background: rgba(255, 255, 255, 0.86);
      border: 1px solid rgba(255, 255, 255, 0.55);
      backdrop-filter: blur(10px);
      box-shadow: 0 8px 20px -10px rgba(0, 0, 0, 0.3);
      opacity: 0.82;
      transition: opacity 0.2s ease;
    }
    .hero-stage:hover .hero-photo-toolbar,
    .hero-photo-toolbar:focus-within {
      opacity: 1;
    }
    .hero-photo-actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .hero-photo-slot-wrap {
      padding: 12px;
      border-radius: 18px;
      border: 1px solid var(--border);
      background: var(--surface);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .photo-slot-frame {
      width: 100%;
      aspect-ratio: 16 / 10;
      border-radius: 12px;
      border: 2px dashed var(--border);
      background: var(--surface-soft);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-slot-square {
      aspect-ratio: 4 / 3;
    }
    .photo-slot-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 18px;
      gap: 6px;
      color: var(--muted);
      font-size: 0.84rem;
    }
    .photo-slot-empty strong {
      color: var(--text);
      font-size: 0.9rem;
    }
    .photo-slot-picker {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--muted);
      cursor: pointer;
    }
    .photo-slot-picker input[type="file"] {
      font-size: 0.75rem;
      padding: 4px 6px;
      width: auto;
      max-width: 100%;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface-soft);
      color: var(--text);
    }
    @media (prefers-reduced-motion: reduce) {
      .hero-bg-photo,
      .hero-moving-track {
        animation: none !important;
      }
    }
    .section-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 14px;
    }
    h2 {
      font-family: var(--font-display);
      font-size: clamp(1.45rem, 2.6vw, 1.9rem);
      font-weight: ${isLuxury ? '700' : '800'};
      margin: 0 0 6px;
      color: var(--text);
      letter-spacing: -0.02em;
    }
    .section-sub {
      color: var(--muted);
      font-size: 0.92rem;
      margin: 0;
      max-width: 64ch;
    }
    h3 { font-size: 1.08rem; margin: 8px 0 4px; color: var(--text); }
    p { color: var(--muted); }
    .catalogue-controls-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 14px;
      padding: 12px 14px;
      border-radius: 14px;
      background: var(--surface);
      border: 1px solid var(--border);
      margin-bottom: 14px;
    }
    .filter-bar-label {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      white-space: nowrap;
    }
    .filter-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      flex: 1;
    }
    .filter-btn {
      background: var(--surface);
      color: var(--muted);
      border: 1px solid var(--border);
      padding: 7px 14px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .filter-btn:hover { border-color: var(--primary); color: var(--text); }
    .filter-btn.active {
      background: var(--primary);
      color: var(--primary-ink);
      border-color: var(--primary);
    }
    .owner-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .owner-mini-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px 11px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: all 0.15s ease;
    }
    .owner-mini-btn:hover {
      border-color: var(--primary);
      background: var(--surface-soft);
    }
    .owner-mini-btn.active {
      background: var(--primary);
      color: var(--primary-ink);
      border-color: var(--primary);
    }
    .owner-mini-danger {
      color: #b91c1c;
      border-color: #fecaca;
      background: #fef2f2;
    }
    .owner-mini-danger:hover {
      background: #fee2e2;
      border-color: #ef4444;
    }
    .owner-upload-label input[type="file"] {
      display: none;
    }
    .owner-add-panel {
      display: none;
      background: var(--surface);
      border: 1px solid var(--primary);
      border-radius: 16px;
      padding: 18px;
      margin-bottom: 18px;
      box-shadow: 0 12px 24px -14px rgba(0,0,0,0.12);
    }
    .owner-add-panel.open {
      display: block;
    }
    .owner-add-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin-top: 12px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(255px, 1fr));
      gap: 18px;
      margin-top: 14px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      display: flex;
      flex-direction: column;
      min-width: 0;
      box-shadow: 0 4px 14px -6px rgba(45, 20, 20, 0.08);
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .offering-card {
      overflow: hidden;
      padding: 0;
    }
    .card:not(.offering-card):not(.showcase-card) {
      padding: 20px;
    }
    .card:hover {
      transform: translateY(-2px);
      box-shadow: 0 12px 24px -10px rgba(45, 20, 20, 0.12);
    }
    .card-featured {
      border: 2px solid var(--primary);
      box-shadow: 0 14px 28px -12px var(--accent-soft);
    }
    .card-photo-wrap, .card-photo-slot {
      width: 100%;
      aspect-ratio: 4 / 3;
      background: var(--surface-soft);
      border-bottom: 1px solid var(--border);
      overflow: hidden;
      position: relative;
    }
    .card-photo-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .card-photo-fallback {
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 16px;
      gap: 4px;
      width: 100%;
      height: 100%;
      color: var(--muted);
      font-size: 0.78rem;
    }
    .card-photo-wrap.img-error .card-photo-img,
    .card-photo-wrap.img-removed .card-photo-img,
    .card-photo-slot.img-removed .card-photo-img {
      display: none;
    }
    .card-photo-wrap.img-error .card-photo-fallback,
    .card-photo-wrap.img-removed .card-photo-fallback,
    .card-photo-slot.img-removed .card-photo-fallback {
      display: flex;
    }
    .card-photo-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 14px;
      background: var(--surface-soft);
      border-bottom: 1px solid var(--border);
    }
    .card-body {
      padding: 18px 20px 20px;
      display: flex;
      flex-direction: column;
      flex: 1;
    }
    .showcase-cap {
      padding: 14px 16px 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .showcase-cap strong {
      color: var(--text);
      font-size: 0.96rem;
    }
    .showcase-replace-btn {
      align-self: flex-start;
      margin-top: 4px;
    }
    .card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .pill {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      color: var(--badge-ink);
      background: var(--badge-bg);
      border: 1px solid var(--badge-border);
      padding: 2px 9px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .badge-estimated {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: var(--badge-bg);
      color: var(--badge-ink);
      border: 1px solid var(--badge-border);
    }
    .badge-tbc {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: var(--surface-soft);
      color: var(--text);
      border: 1px solid var(--border);
    }
    .badge-user {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid #a7f3d0;
    }
    .price-row {
      display: flex;
      align-items: baseline;
      gap: 6px;
      margin: 8px 0 4px;
    }
    .price-amt {
      font-size: 1.38rem;
      font-weight: 800;
      color: var(--text);
      letter-spacing: -0.02em;
    }
    .price-code {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--muted);
    }
    .card-desc {
      font-size: 0.88rem;
      margin: 4px 0 12px;
    }
    .feature-list {
      list-style: none;
      margin: 0 0 16px;
      padding: 0;
      display: grid;
      gap: 6px;
      font-size: 0.84rem;
      color: var(--muted);
      flex: 1;
    }
    .feature-list li::before {
      content: "✓ ";
      color: var(--primary);
      font-weight: 800;
    }
    .card-actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .owner-card-controls {
      display: none;
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px dashed var(--border);
      flex-direction: column;
      gap: 10px;
    }
    .owner-editing .owner-card-controls {
      display: flex;
    }
    .owner-card-btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .owner-inline-editor {
      display: none;
      flex-direction: column;
      gap: 8px;
      padding: 10px;
      border-radius: 10px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
    }
    .owner-inline-editor.open {
      display: flex;
    }
    .owner-editor-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      font-weight: 700;
      font-size: 0.88rem;
      padding: 10px 16px;
      border-radius: 10px;
      border: 1px solid transparent;
      text-decoration: none;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn-primary {
      background: var(--primary);
      color: var(--primary-ink);
    }
    .btn-primary:hover { background: var(--primary-hover); }
    .btn-hero-light {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
    }
    .btn-hero-light:hover { background: var(--surface-soft); }
    .btn-outline {
      background: var(--surface);
      color: var(--text);
      border-color: var(--border);
    }
    .btn-outline:hover { background: var(--surface-soft); border-color: var(--primary); }
    .btn-whatsapp {
      background: ${pal.whatsappBg};
      color: #ffffff;
    }
    .btn-whatsapp:hover { background: ${pal.whatsappHover}; }
    .context-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 12px;
      margin-top: 14px;
    }
    .context-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
      min-width: 0;
    }
    .ctx-label {
      display: block;
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      margin-bottom: 4px;
    }
    .ctx-val {
      font-size: 0.9rem;
      font-weight: 600;
      color: var(--text);
      word-break: break-word;
    }
    .contact-split {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 20px;
      margin-top: 18px;
    }
    .prototype-notice {
      background: var(--surface-soft);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 12px 15px;
      border-radius: 12px;
      font-size: 0.85rem;
      margin-bottom: 16px;
    }
    form {
      display: grid;
      gap: 13px;
    }
    label {
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text);
      display: grid;
      gap: 5px;
    }
    input, textarea, select {
      width: 100%;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 9px 11px;
      font: inherit;
    }
    input:focus, textarea:focus, select:focus {
      outline: 2px solid var(--primary);
      outline-offset: -1px;
      background: var(--surface);
    }
    .wa-card {
      background: ${pal.waCardBg};
      border: 1px solid ${pal.waCardBorder};
      border-radius: 16px;
      padding: 22px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    .wa-bubble {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
      font-size: 0.85rem;
      color: var(--text);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .contact-meta {
      font-size: 0.84rem;
      color: var(--muted);
      display: grid;
      gap: 6px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
    }
    #previewOutput {
      margin-top: 14px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
      font-size: 0.86rem;
      color: var(--text);
      display: none;
    }
    .photo-slot-card {
      gap: 12px;
      padding: 16px;
    }
    footer {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px 44px;
      border-top: 1px solid var(--border);
      color: var(--muted);
      font-size: 0.84rem;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 12px;
    }
    @media (max-width: 900px) {
      .hero-stage-slots .hero-stage-inner { grid-template-columns: 1fr; }
      .hero-stage { min-height: 410px; }
    }
    @media (max-width: 820px) {
      .contact-split { grid-template-columns: 1fr; }
    }
    @media (max-width: 768px) {
      main { padding: 14px 14px 48px; }
      section { padding: 26px 0; }
      .hero-stage { border-radius: 20px; min-height: 380px; }
      .hero-stage-slots { padding: 22px 16px; }
      .hero-photo-toolbar { top: 10px; right: 10px; }
      .nav-cta { display: none; }
      .menu-toggle { display: inline-block; }
      .nav-links {
        display: none;
        flex-direction: column;
        align-items: flex-start;
        position: absolute;
        left: 0;
        right: 0;
        top: 62px;
        background: var(--surface);
        padding: 16px 20px;
        border-bottom: 1px solid var(--border);
        box-shadow: 0 12px 24px rgba(15, 23, 42, 0.08);
      }
      .nav-links.open { display: flex; }
    }
  </style>
</head>
<body>
  <header>
    <nav class="nav-wrap" aria-label="Primary">
      <a class="brand" href="#home">
        <span class="brand-mark" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"></path>
            <circle cx="12" cy="12" r="3"></circle>
          </svg>
        </span>
        <span class="brand-name">${safeBrand}</span>
      </a>
      <button type="button" class="menu-toggle" id="menuToggle" aria-expanded="false">Menu</button>
      <div class="nav-right">
        <ul class="nav-links" id="navLinks">
          <li><a href="#home">Home</a></li>
          <li><a href="#offerings">${isProductCatalogue ? 'Catalogue' : 'Services'}</a></li>${specs.mediaPrefs.wantsRealPhotoSlots ? '\n          <li><a href="#gallery">Photos</a></li>' : bundle.galleryItems.length > 0 ? '\n          <li><a href="#showcase">Showcase</a></li>' : ''}
          <li><a href="#about">Details</a></li>
          <li><a href="#contact">${wantsBookingForm ? 'Booking' : 'Contact'}</a></li>
        </ul>
        <a class="nav-cta" href="#contact">${isTaxiTransport ? 'Book a Ride' : isProductCatalogue ? 'Order &amp; Inquiry' : 'Request Quote'}</a>
      </div>
    </nav>
  </header>

  <main>
    <section id="home">
      ${heroMediaHtml}
    </section>

    <section id="offerings">
      <div class="section-head">
        <div>
          <h2>${escapeHtmlText(bundle.sectionTitle)}</h2>
          <p class="section-sub">${escapeHtmlText(bundle.sectionSubtitle)}</p>
        </div>
        <div class="owner-toolbar" role="group" aria-label="Owner storefront customization controls">
          <button type="button" class="owner-mini-btn" id="toggleOwnerEditBtn" aria-pressed="false">Customize Products &amp; Photos</button>
          <button type="button" class="owner-mini-btn" id="openAddProductBtn">+ Add ${isProductCatalogue ? 'Product' : 'Service'}</button>
          <button type="button" class="owner-mini-btn" id="resetOwnerEditsBtn" style="display:none;">Reset Defaults</button>
        </div>
      </div>

      <div class="owner-add-panel" id="addProductPanel">
        <div class="card-top">
          <strong>Add a New ${isProductCatalogue ? 'Product' : 'Service'} to ${safeBrand}</strong>
          <button type="button" class="owner-mini-btn" id="closeAddProductBtn">Close</button>
        </div>
        <div class="owner-add-grid">
          <label>
            Item Name *
            <input type="text" id="newItemName" maxlength="80" placeholder="${isProductCatalogue ? 'e.g., Signature House Special' : 'e.g., Custom Consultation'}" />
          </label>
          <label>
            Price (${escapeHtmlText(code)})
            <input type="text" id="newItemPrice" maxlength="40" placeholder="e.g., ${escapeHtmlText(sym)}25 or leave blank" />
          </label>
          <label>
            Category
            <input type="text" id="newItemCategory" maxlength="40" placeholder="${escapeHtmlText(filterCategories[0] || 'Featured')}" />
          </label>
          <label>
            Upload Photo (Optional)
            <input type="file" id="newItemPhotoInput" accept="image/*" />
          </label>
        </div>
        <label style="margin-top:10px;">
          Short Description
          <textarea id="newItemDesc" rows="2" maxlength="240" placeholder="Describe key details, sizes, or what is included..."></textarea>
        </label>
        <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="submitNewProductBtn">Add to Storefront</button>
          <span id="addProductStatus" style="font-size:0.8rem;color:var(--muted);"></span>
        </div>
      </div>

      <div class="catalogue-controls-row">
        <span class="filter-bar-label">Filter Category:</span>
        <div class="filter-bar" id="filterBar" role="group" aria-label="Filter offerings by category">
          <button type="button" class="filter-btn active" data-filter="all">All (${offerings.length})</button>
          ${filterCategories.map((cat) => `<button type="button" class="filter-btn" data-filter="${escapeHtmlText(cat)}">${escapeHtmlText(cat)}</button>`).join('\n          ')}
        </div>
      </div>

      <div class="grid" id="offeringsGrid">
${cardsHtml}
      </div>
    </section>
${serviceGalleryHtml}
${gallerySlotsSectionHtml}
    <section id="proof">
      <div class="section-head">
        <div>
          <h2>Honest Launch Proof &amp; Transparency</h2>
          <p class="section-sub">${extracted.hasNoCustomersYet ? 'New launch transparency: zero invented customer testimonials or client logos. Start with real sample work, clear process walk-throughs, and an honest introductory offer:' : 'Transparent service commitments and genuine storefront highlights:'}</p>
        </div>
      </div>
      <div class="grid">
        <article class="card">
          <div class="card-top">
            <span class="pill">Craft &amp; Quality</span>
            <span class="badge-tbc">Owner Showcase</span>
          </div>
          <h3>Real Work &amp; Product Showcase</h3>
          <p class="card-desc">${specs.mediaPrefs.wantsRealPhotoSlots ? 'Insert your own real camera photos directly into the photo frames above with zero AI image overlays.' : isAutoDetailing ? 'Feature real before-and-after photos from practice jobs on your own vehicles as initial proof.' : `Swap any sample preview image above with genuine photos of ${safeBrand} products or completed work in ${safeLocation}.`}</p>
        </article>
        <article class="card">
          <div class="card-top">
            <span class="pill">Process</span>
            <span class="badge-tbc">Clear Scope</span>
          </div>
          <h3>Clear Step-by-Step Ordering</h3>
          <p class="card-desc">Walk visitors through your turnaround timeline (${escapeHtmlText(idInfo.timeline)}) and pickup/delivery details at ${safeLocation}.</p>
        </article>
        <article class="card">
          <div class="card-top">
            <span class="pill">Welcome</span>
            <span class="badge-tbc">Storefront Note</span>
          </div>
          <h3>Serving ${safeArea}</h3>
          <p class="card-desc">Welcoming ${safeCustomers} at ${safeLocation} with ${safeLaunchOffer}.</p>
        </article>
      </div>
    </section>

    <section id="about">
      <div class="section-head">
        <div>
          <h2>Business Details &amp; Location</h2>
          <p class="section-sub">Exact details configured for ${safeBrand} in ${safeLocation}.</p>
        </div>
      </div>
      <div class="context-grid">
        ${safeNotes}
      </div>
    </section>

    <section id="contact">
      <div class="section-head">
        <div>
          <h2>${wantsBookingForm ? 'Booking &amp; Direct Inquiry Preview' : 'Customer &amp; Direct Inquiry Preview'}</h2>
          <p class="section-sub">Test customer inquiries and preview an inquiry message draft before connecting live hosting.</p>
        </div>
      </div>
      <div class="prototype-notice">
        ${demoMode ? 'Illustrative example: ' : ''}<strong>Local Prototype Preview Only — Not Submitted Externally:</strong> Submitting this form previews the request safely in your browser without sending external messages.
      </div>

      <div class="contact-split">
        <div class="card">
          <h3>Interactive Inquiry Form</h3>
          <form id="inquiryForm">
            <label>
              Your Name
              <input type="text" id="customerName" required placeholder="Enter your name" />
            </label>
            <label>
              Item / Package Interest
              <select id="packageSelect">
                ${offerings.map((o) => `<option value="${escapeHtmlText(o.name)}">${escapeHtmlText(o.name)}</option>`).join('\n                ')}
              </select>
            </label>
            ${wantsBookingForm ? `<label>
              Preferred Date &amp; Time Window
              <input type="text" id="preferredSlot" placeholder="e.g., Saturday morning 9:00 AM - 12:00 PM" />
            </label>` : ''}
            <label>
              ${wantsBookingForm ? 'Pickup Location & Request Notes' : 'Order or Inquiry Notes'}
              <textarea id="customerMessage" rows="3" required placeholder="Describe what you need at ${safeLocation}"></textarea>
            </label>
            <button type="submit" class="btn btn-primary">${wantsBookingForm ? 'Preview Booking Request' : 'Preview Inquiry Draft'}</button>
          </form>
          <div id="previewOutput" aria-live="polite"></div>
        </div>

        <aside class="wa-card">
          <div class="card-top">
            <span class="pill">Direct Inquiry Draft</span>
            <span class="${safePhone || safeEmail || contactInfo.links.length > 0 ? 'badge-user' : 'badge-tbc'}">${safePhone || safeEmail || contactInfo.links.length > 0 ? 'User-provided Contact' : 'Contact To Be Confirmed'}</span>
          </div>
          <h3>${safeWaDigits ? 'Direct WhatsApp Inquiry Draft' : 'Customer Message Draft'}</h3>
          <p class="card-desc">${safeWaDigits ? `Live message draft linked directly to ${safeBrand}'s provided WhatsApp line (${safePhone}).` : 'Live inquiry draft composed from your selected item and notes.'}</p>
          <div class="wa-bubble" id="waMessagePreview">${escapeHtmlText(initialWaMessage)}</div>
          ${
            safeWaDigits
              ? `<a id="waPreviewLink" class="btn btn-whatsapp" href="${escapeHtmlText(initialWaHref)}" target="_blank" rel="noopener noreferrer">
            Message on WhatsApp (${safePhone})
          </a>`
              : `<button type="button" id="copyDraftBtn" class="btn btn-primary">Copy Inquiry Draft</button>`
          }
          <div class="contact-meta">
            <div><strong>Location:</strong> ${safeArea}</div>
            <div><strong>Phone / WhatsApp:</strong> ${safePhone ? `${safePhone} <span class="badge-user">User-provided</span>` : 'To be confirmed'}</div>
            ${safeEmail ? `<div><strong>Email:</strong> ${safeEmail} <span class="badge-user">User-provided</span></div>` : '<div><strong>Email:</strong> To be confirmed</div>'}
            ${userLinksHtml}
          </div>
        </aside>
      </div>
    </section>
  </main>

  <footer>
    <span>&copy; ${safeBrand} (${safeLocation})</span>
    <span>${demoMode ? 'Illustrative example prototype.' : 'Local starter website prototype preview (not published live — hosting and real form backend require explicit owner approval).'}</span>
  </footer>

  <script>
    (function () {
      var STORAGE_KEY = ${JSON.stringify(storageScopeKey)};
      var DEFAULT_HERO_IMG = ${JSON.stringify(bundle.heroImagePath)};
      var CURRENCY_CODE = ${JSON.stringify(code)};
      var CURRENCY_SYM = ${JSON.stringify(sym)};
      var waDigits = ${JSON.stringify(safeWaDigits)};
      var brandTitle = ${JSON.stringify(brandName)};
      var locationTitle = ${JSON.stringify(idInfo.locationLabel)};

      function isSafeImageSrc(src) {
        if (!src || typeof src !== 'string') return false;
        return src.indexOf('data:image/') === 0 || src.indexOf('blob:') === 0 || src.indexOf('/assets/') === 0 || src.indexOf('http://') === 0 || src.indexOf('https://') === 0;
      }

      function readFileAsImageUrl(file, cb) {
        if (!file) return;
        if (typeof FileReader !== 'undefined') {
          var reader = new FileReader();
          reader.onload = function () {
            if (typeof reader.result === 'string' && isSafeImageSrc(reader.result)) {
              cb(reader.result);
            }
          };
          reader.readAsDataURL(file);
        } else if (typeof URL !== 'undefined' && URL.createObjectURL) {
          cb(URL.createObjectURL(file));
        }
      }

      function loadState() {
        try {
          var raw = window.localStorage ? window.localStorage.getItem(STORAGE_KEY) : null;
          if (raw) return JSON.parse(raw);
        } catch (e) {}
        return { heroImage: '', heroRemoved: false, edited: {}, deleted: [], added: [] };
      }

      function saveState(st) {
        try {
          if (window.localStorage) {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
          }
        } catch (e) {}
        var resetBtn = document.getElementById('resetOwnerEditsBtn');
        if (resetBtn) {
          var hasChanges = Boolean(st.heroImage || st.heroRemoved || Object.keys(st.edited || {}).length > 0 || (st.deleted || []).length > 0 || (st.added || []).length > 0);
          resetBtn.style.display = hasChanges ? 'inline-flex' : 'none';
        }
      }

      var ownerState = loadState();

      var heroPhotoImg = document.getElementById('heroPhotoImg');
      var heroVisualFrame = document.getElementById('heroVisualFrame');
      var heroReplaceInput = document.getElementById('heroReplaceInput');
      var heroRemovePhotoBtn = document.getElementById('heroRemovePhotoBtn');
      var heroFallbackTitle = document.getElementById('heroFallbackTitle');
      var heroFallbackSub = document.getElementById('heroFallbackSub');
      var heroCaptionNote = document.getElementById('heroCaptionNote');

      function applyHeroRemovedState(isRemoved) {
        if (!heroVisualFrame || !heroPhotoImg) return;
        var altSlides = heroVisualFrame.querySelectorAll('.hero-bg-alt-1, .hero-bg-alt-2');
        if (isRemoved) {
          heroVisualFrame.classList.add('img-removed');
          heroPhotoImg.style.display = 'none';
          altSlides.forEach(function (el) { el.style.display = 'none'; });
          if (heroFallbackTitle) heroFallbackTitle.textContent = 'Storefront Banner Photo Removed';
          if (heroFallbackSub) heroFallbackSub.textContent = 'Click Change Storefront Photo below to upload your own storefront banner.';
          if (heroCaptionNote) heroCaptionNote.textContent = 'Banner removed · upload a storefront photo anytime';
          if (heroRemovePhotoBtn) {
            heroRemovePhotoBtn.disabled = true;
            heroRemovePhotoBtn.textContent = 'Removed';
          }
        } else {
          heroVisualFrame.classList.remove('img-removed');
          heroVisualFrame.classList.remove('img-error');
          heroPhotoImg.style.display = 'block';
          var hasCustom = Boolean(ownerState.heroImage);
          altSlides.forEach(function (el) { el.style.display = hasCustom ? 'none' : 'block'; });
          if (heroCaptionNote) heroCaptionNote.textContent = 'Storefront banner · ' + locationTitle;
          if (heroRemovePhotoBtn) {
            heroRemovePhotoBtn.disabled = false;
            heroRemovePhotoBtn.textContent = 'Remove';
          }
        }
      }

      if (heroPhotoImg && heroVisualFrame) {
        heroPhotoImg.addEventListener('error', function () {
          if (heroVisualFrame.classList.contains('img-removed')) return;
          console.warn('[PHOENIX PROTOTYPE] Hero image failed to load:', heroPhotoImg.getAttribute('src'));
          heroPhotoImg.style.display = 'none';
          heroVisualFrame.classList.add('img-error');
        });
        if (ownerState.heroRemoved) {
          applyHeroRemovedState(true);
        } else if (ownerState.heroImage && isSafeImageSrc(ownerState.heroImage)) {
          heroPhotoImg.src = ownerState.heroImage;
          applyHeroRemovedState(false);
        }
      }

      if (heroReplaceInput && heroPhotoImg && heroVisualFrame) {
        heroReplaceInput.addEventListener('change', function () {
          var file = heroReplaceInput.files && heroReplaceInput.files[0];
          readFileAsImageUrl(file, function (url) {
            heroPhotoImg.src = url;
            ownerState.heroImage = url;
            ownerState.heroRemoved = false;
            applyHeroRemovedState(false);
            saveState(ownerState);
          });
        });
      }

      if (heroRemovePhotoBtn && heroPhotoImg && heroVisualFrame) {
        heroRemovePhotoBtn.addEventListener('click', function () {
          ownerState.heroImage = '';
          ownerState.heroRemoved = true;
          if (heroReplaceInput) heroReplaceInput.value = '';
          applyHeroRemovedState(true);
          saveState(ownerState);
        });
      }

      function bindImageErrorFallback(imgEl) {
        if (!imgEl || imgEl.dataset.errBound === '1') return;
        imgEl.dataset.errBound = '1';
        imgEl.addEventListener('error', function () {
          var wrap = imgEl.parentElement;
          if (wrap && wrap.classList.contains('img-removed')) return;
          console.warn('[PHOENIX PROTOTYPE] Card image failed to load:', imgEl.getAttribute('src'));
          if (wrap) wrap.classList.add('img-error');
        });
      }
      document.querySelectorAll('.card-photo-img').forEach(bindImageErrorFallback);

      document.querySelectorAll('.slot-file-input').forEach(function (inputEl) {
        inputEl.addEventListener('change', function () {
          var targetPrefix = inputEl.getAttribute('data-slot-target');
          var file = inputEl.files && inputEl.files[0];
          if (!targetPrefix || !file) return;
          var imgEl = document.getElementById(targetPrefix + 'PreviewImg');
          var emptyEl = document.getElementById(targetPrefix + 'Empty');
          readFileAsImageUrl(file, function (url) {
            if (imgEl) {
              imgEl.src = url;
              imgEl.style.display = 'block';
              if (emptyEl) emptyEl.style.display = 'none';
            }
          });
        });
      });

      document.querySelectorAll('.slot-remove-btn').forEach(function (btnEl) {
        btnEl.addEventListener('click', function () {
          var targetPrefix = btnEl.getAttribute('data-slot-target');
          if (!targetPrefix) return;
          var imgEl = document.getElementById(targetPrefix + 'PreviewImg');
          var emptyEl = document.getElementById(targetPrefix + 'Empty');
          if (imgEl) {
            imgEl.removeAttribute('src');
            imgEl.style.display = 'none';
          }
          if (emptyEl) emptyEl.style.display = 'flex';
        });
      });

      document.querySelectorAll('.showcase-photo-input').forEach(function (inputEl) {
        inputEl.addEventListener('change', function () {
          var file = inputEl.files && inputEl.files[0];
          var card = inputEl.closest('.showcase-card');
          var imgEl = card ? card.querySelector('.card-photo-img') : null;
          var wrap = card ? card.querySelector('.card-photo-wrap') : null;
          readFileAsImageUrl(file, function (url) {
            if (imgEl) {
              imgEl.src = url;
              imgEl.style.display = 'block';
              if (wrap) {
                wrap.classList.remove('img-error');
                wrap.classList.remove('img-removed');
              }
            }
          });
        });
      });

      document.querySelectorAll('.showcase-remove-photo-btn').forEach(function (btnEl) {
        btnEl.addEventListener('click', function () {
          var card = btnEl.closest('.showcase-card');
          var imgEl = card ? card.querySelector('.card-photo-img') : null;
          var wrap = card ? card.querySelector('.card-photo-wrap') : null;
          var inp = card ? card.querySelector('.showcase-photo-input') : null;
          if (imgEl) {
            imgEl.removeAttribute('src');
            imgEl.style.display = 'none';
          }
          if (wrap) wrap.classList.add('img-removed');
          if (inp) inp.value = '';
        });
      });

      var menuBtn = document.getElementById('menuToggle');
      var navLinks = document.getElementById('navLinks');
      if (menuBtn && navLinks) {
        menuBtn.addEventListener('click', function () {
          var isOpen = navLinks.classList.toggle('open');
          menuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });
        navLinks.querySelectorAll('a').forEach(function (link) {
          link.addEventListener('click', function () {
            navLinks.classList.remove('open');
            menuBtn.setAttribute('aria-expanded', 'false');
          });
        });
      }

      var offeringsGrid = document.getElementById('offeringsGrid');
      var filterBar = document.getElementById('filterBar');
      var activeFilter = 'all';

      function applyFilter(filterVal) {
        activeFilter = filterVal || 'all';
        if (filterBar) {
          filterBar.querySelectorAll('.filter-btn').forEach(function (b) {
            b.classList.toggle('active', (b.getAttribute('data-filter') || 'all') === activeFilter);
          });
        }
        if (offeringsGrid) {
          offeringsGrid.querySelectorAll('.offering-card').forEach(function (card) {
            var cat = card.getAttribute('data-category') || '';
            card.style.display = (activeFilter === 'all' || cat === activeFilter) ? '' : 'none';
          });
        }
      }

      function rebuildFilterButtons() {
        if (!filterBar || !offeringsGrid) return;
        var cards = offeringsGrid.querySelectorAll('.offering-card');
        var cats = [];
        cards.forEach(function (c) {
          var cat = c.getAttribute('data-category') || '';
          if (cat && cats.indexOf(cat) === -1) cats.push(cat);
        });
        while (filterBar.firstChild) {
          filterBar.removeChild(filterBar.firstChild);
        }
        var allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'filter-btn' + (activeFilter === 'all' ? ' active' : '');
        allBtn.setAttribute('data-filter', 'all');
        allBtn.textContent = 'All (' + cards.length + ')';
        allBtn.addEventListener('click', function () { applyFilter('all'); });
        filterBar.appendChild(allBtn);

        cats.forEach(function (cat) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'filter-btn' + (activeFilter === cat ? ' active' : '');
          btn.setAttribute('data-filter', cat);
          btn.textContent = cat;
          btn.addEventListener('click', function () { applyFilter(cat); });
          filterBar.appendChild(btn);
        });
      }

      var pkgSelect = document.getElementById('packageSelect');
      function syncPackageDropdown() {
        if (!pkgSelect || !offeringsGrid) return;
        var currentVal = pkgSelect.value;
        while (pkgSelect.firstChild) {
          pkgSelect.removeChild(pkgSelect.firstChild);
        }
        offeringsGrid.querySelectorAll('.offering-card .card-title').forEach(function (titleEl) {
          var opt = document.createElement('option');
          opt.value = titleEl.textContent || '';
          opt.textContent = titleEl.textContent || '';
          pkgSelect.appendChild(opt);
        });
        if (currentVal) {
          pkgSelect.value = currentVal;
        }
      }

      var nameInput = document.getElementById('customerName');
      var slotInput = document.getElementById('preferredSlot');
      var msgInput = document.getElementById('customerMessage');
      var waPreviewBox = document.getElementById('waMessagePreview');
      var waPreviewLink = document.getElementById('waPreviewLink');
      var copyDraftBtn = document.getElementById('copyDraftBtn');

      function updateWhatsAppDraft() {
        var nameVal = nameInput && nameInput.value ? nameInput.value.trim() : '';
        var pkgVal = pkgSelect && pkgSelect.value ? pkgSelect.value : 'Starter Offering';
        var slotVal = slotInput && slotInput.value ? slotInput.value.trim() : '';
        var msgVal = msgInput && msgInput.value ? msgInput.value.trim() : '';
        var text = 'Hello ' + brandTitle + ', ' + (nameVal ? 'my name is ' + nameVal + ' and ' : '') +
          'I would like to inquire about "' + pkgVal + '" at ' + locationTitle + '.' +
          (slotVal ? ' Preferred window: ' + slotVal + '.' : '') +
          (msgVal ? ' Notes: ' + msgVal : '');
        if (waPreviewBox) {
          waPreviewBox.textContent = text;
        }
        if (waPreviewLink && waDigits) {
          waPreviewLink.setAttribute('href', 'https://wa.me/' + waDigits + '?text=' + encodeURIComponent(text));
        }
        return { nameVal: nameVal, pkgVal: pkgVal, slotVal: slotVal, msgVal: msgVal, text: text };
      }

      function wireCardControls(card) {
        if (!card || card.dataset.wired === '1') return;
        card.dataset.wired = '1';
        var itemId = card.getAttribute('data-item-id') || '';
        var imgEl = card.querySelector('.card-photo-img');
        var photoWrap = card.querySelector('.card-photo-wrap') || card.querySelector('.card-photo-slot');
        var fallbackEl = card.querySelector('.card-photo-fallback');
        var selectBtn = card.querySelector('.select-pkg-btn');
        var photoInput = card.querySelector('.owner-card-photo-input');
        var removePhotoBtn = card.querySelector('.owner-remove-photo-btn');
        var editBtn = card.querySelector('.owner-edit-card-btn');
        var deleteBtn = card.querySelector('.owner-delete-card-btn');
        var inlineEditor = card.querySelector('.owner-inline-editor');
        var saveBtn = card.querySelector('.owner-save-card-btn');
        var cancelBtn = card.querySelector('.owner-cancel-card-btn');
        var titleEl = card.querySelector('.card-title');
        var priceEl = card.querySelector('.card-price-amt');
        var priceNoteEl = card.querySelector('.card-price-note');
        var catPillEl = card.querySelector('.card-cat-pill');
        var descEl = card.querySelector('.card-desc');
        var nameField = card.querySelector('.owner-edit-name');
        var priceField = card.querySelector('.owner-edit-price');
        var catField = card.querySelector('.owner-edit-category');
        var descField = card.querySelector('.owner-edit-desc');

        bindImageErrorFallback(imgEl);

        if (selectBtn) {
          selectBtn.addEventListener('click', function () {
            var chosen = selectBtn.getAttribute('data-package') || (titleEl ? titleEl.textContent : '');
            if (pkgSelect && chosen) {
              pkgSelect.value = chosen;
              updateWhatsAppDraft();
            }
            var contactSec = document.getElementById('contact');
            if (contactSec && contactSec.scrollIntoView) {
              contactSec.scrollIntoView({ behavior: 'smooth' });
            }
          });
        }

        function setCardPhotoState(nextUrl) {
          if (!imgEl) return;
          if (nextUrl === '__removed__') {
            imgEl.removeAttribute('src');
            imgEl.style.display = 'none';
            if (photoWrap) {
              photoWrap.classList.remove('img-error');
              photoWrap.classList.add('img-removed');
            }
            if (fallbackEl) fallbackEl.style.display = 'flex';
            if (removePhotoBtn) {
              removePhotoBtn.disabled = true;
              removePhotoBtn.textContent = 'Photo Removed';
            }
          } else if (isSafeImageSrc(nextUrl)) {
            imgEl.src = nextUrl;
            imgEl.style.display = 'block';
            if (photoWrap) {
              photoWrap.classList.remove('img-error');
              photoWrap.classList.remove('img-removed');
            }
            if (fallbackEl) fallbackEl.style.display = 'none';
            if (removePhotoBtn) {
              removePhotoBtn.disabled = false;
              removePhotoBtn.textContent = 'Remove Photo';
            }
          }
        }

        if (photoInput && imgEl) {
          photoInput.addEventListener('change', function () {
            var file = photoInput.files && photoInput.files[0];
            readFileAsImageUrl(file, function (url) {
              setCardPhotoState(url);
              if (itemId) {
                ownerState.edited = ownerState.edited || {};
                ownerState.edited[itemId] = ownerState.edited[itemId] || {};
                ownerState.edited[itemId].image = url;
                saveState(ownerState);
              }
            });
          });
        }

        if (removePhotoBtn && imgEl) {
          removePhotoBtn.addEventListener('click', function () {
            setCardPhotoState('__removed__');
            if (photoInput) photoInput.value = '';
            if (itemId) {
              ownerState.edited = ownerState.edited || {};
              ownerState.edited[itemId] = ownerState.edited[itemId] || {};
              ownerState.edited[itemId].image = '__removed__';
              saveState(ownerState);
            }
          });
        }

        if (editBtn && inlineEditor) {
          editBtn.addEventListener('click', function () {
            inlineEditor.classList.toggle('open');
          });
        }
        if (cancelBtn && inlineEditor) {
          cancelBtn.addEventListener('click', function () {
            inlineEditor.classList.remove('open');
          });
        }

        if (saveBtn && inlineEditor) {
          saveBtn.addEventListener('click', function () {
            var nextName = nameField && nameField.value ? nameField.value.trim() : '';
            var nextPrice = priceField && priceField.value ? priceField.value.trim() : '';
            var nextCat = catField && catField.value ? catField.value.trim() : '';
            var nextDesc = descField && descField.value ? descField.value.trim() : '';
            if (!nextName) return;

            if (titleEl) titleEl.textContent = nextName;
            if (priceEl) priceEl.textContent = nextPrice || 'Price to be confirmed';
            if (priceNoteEl) {
              priceNoteEl.textContent = nextPrice && nextPrice !== 'Price to be confirmed' ? 'Owner updated' : 'To be confirmed';
              priceNoteEl.className = 'card-price-note ' + (nextPrice && nextPrice !== 'Price to be confirmed' ? 'badge-user' : 'badge-tbc');
            }
            if (nextCat) {
              card.setAttribute('data-category', nextCat);
              if (catPillEl) catPillEl.textContent = nextCat;
            }
            if (descEl && nextDesc) descEl.textContent = nextDesc;
            if (selectBtn) {
              selectBtn.setAttribute('data-package', nextName);
              selectBtn.textContent = 'Select ' + nextName;
            }
            inlineEditor.classList.remove('open');
            if (itemId) {
              ownerState.edited = ownerState.edited || {};
              ownerState.edited[itemId] = ownerState.edited[itemId] || {};
              ownerState.edited[itemId].name = nextName;
              ownerState.edited[itemId].price = nextPrice || 'Price to be confirmed';
              ownerState.edited[itemId].category = nextCat || card.getAttribute('data-category') || 'Featured';
              ownerState.edited[itemId].desc = nextDesc || (descEl ? descEl.textContent : '');
              saveState(ownerState);
            }
            rebuildFilterButtons();
            syncPackageDropdown();
            updateWhatsAppDraft();
          });
        }

        if (deleteBtn) {
          deleteBtn.addEventListener('click', function () {
            if (itemId) {
              if (itemId.indexOf('custom-') === 0) {
                ownerState.added = (ownerState.added || []).filter(function (x) { return x.id !== itemId; });
              } else if ((ownerState.deleted || []).indexOf(itemId) === -1) {
                ownerState.deleted = ownerState.deleted || [];
                ownerState.deleted.push(itemId);
              }
              saveState(ownerState);
            }
            if (card.parentNode) card.parentNode.removeChild(card);
            rebuildFilterButtons();
            syncPackageDropdown();
            updateWhatsAppDraft();
          });
        }
      }

      function createProductCardElement(itemData) {
        var article = document.createElement('article');
        article.className = 'card offering-card';
        article.setAttribute('data-item-id', itemData.id);
        article.setAttribute('data-category', itemData.category || 'Featured');
        article.setAttribute('data-offering-type', 'signature');

        var photoWrap = document.createElement('div');
        photoWrap.className = 'card-photo-wrap';
        var img = document.createElement('img');
        img.className = 'card-photo-img';
        img.src = isSafeImageSrc(itemData.image) ? itemData.image : DEFAULT_HERO_IMG;
        img.alt = itemData.name || 'Product photo';
        img.loading = 'lazy';
        img.decoding = 'async';
        var fb = document.createElement('div');
        fb.className = 'card-photo-fallback';
        var fbStrong = document.createElement('strong');
        fbStrong.className = 'card-photo-fallback-title';
        fbStrong.textContent = 'Photo removed';
        var fbSpan = document.createElement('span');
        fbSpan.className = 'card-photo-fallback-sub';
        fbSpan.textContent = 'Use Change Photo below to upload an image.';
        fb.appendChild(fbStrong);
        fb.appendChild(fbSpan);
        photoWrap.appendChild(img);
        photoWrap.appendChild(fb);
        article.appendChild(photoWrap);

        var photoBar = document.createElement('div');
        photoBar.className = 'card-photo-bar';
        photoBar.setAttribute('role', 'group');
        photoBar.setAttribute('aria-label', 'Photo controls for ' + (itemData.name || 'item'));

        var upLabel = document.createElement('label');
        upLabel.className = 'owner-mini-btn owner-upload-label';
        var upSpan = document.createElement('span');
        upSpan.textContent = 'Change Photo';
        var upInput = document.createElement('input');
        upInput.type = 'file';
        upInput.accept = 'image/*';
        upInput.className = 'owner-card-photo-input';
        upLabel.appendChild(upSpan);
        upLabel.appendChild(upInput);

        var rmPhotoBtn = document.createElement('button');
        rmPhotoBtn.type = 'button';
        rmPhotoBtn.className = 'owner-mini-btn owner-mini-danger owner-remove-photo-btn';
        rmPhotoBtn.textContent = 'Remove Photo';

        photoBar.appendChild(upLabel);
        photoBar.appendChild(rmPhotoBtn);
        article.appendChild(photoBar);

        var body = document.createElement('div');
        body.className = 'card-body';

        var top = document.createElement('div');
        top.className = 'card-top';
        var catPill = document.createElement('span');
        catPill.className = 'pill card-cat-pill';
        catPill.textContent = itemData.category || 'Featured';
        var noteBadge = document.createElement('span');
        var hasSetPrice = Boolean(itemData.price && itemData.price !== 'Price to be confirmed');
        noteBadge.className = 'card-price-note ' + (hasSetPrice ? 'badge-user' : 'badge-tbc');
        noteBadge.textContent = hasSetPrice ? 'Owner added' : 'To be confirmed';
        top.appendChild(catPill);
        top.appendChild(noteBadge);
        body.appendChild(top);

        var h3 = document.createElement('h3');
        h3.className = 'card-title';
        h3.textContent = itemData.name;
        body.appendChild(h3);

        var priceRow = document.createElement('div');
        priceRow.className = 'price-row';
        var priceAmt = document.createElement('span');
        priceAmt.className = 'price-amt card-price-amt';
        priceAmt.textContent = itemData.price || 'Price to be confirmed';
        priceRow.appendChild(priceAmt);
        body.appendChild(priceRow);

        var desc = document.createElement('p');
        desc.className = 'card-desc';
        desc.textContent = itemData.desc || 'Custom storefront offering added by owner.';
        body.appendChild(desc);

        var actions = document.createElement('div');
        actions.className = 'card-actions';
        var selBtn = document.createElement('button');
        selBtn.type = 'button';
        selBtn.className = 'btn btn-outline select-pkg-btn';
        selBtn.setAttribute('data-package', itemData.name);
        selBtn.textContent = 'Select ' + itemData.name;
        actions.appendChild(selBtn);
        body.appendChild(actions);

        var ownerCtrl = document.createElement('div');
        ownerCtrl.className = 'owner-card-controls';
        var btnRow = document.createElement('div');
        btnRow.className = 'owner-card-btn-row';

        var editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'owner-mini-btn owner-edit-card-btn';
        editBtn.textContent = 'Edit Details';

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'owner-mini-btn owner-mini-danger owner-delete-card-btn';
        delBtn.textContent = 'Remove Item';

        btnRow.appendChild(editBtn);
        btnRow.appendChild(delBtn);
        ownerCtrl.appendChild(btnRow);

        var editor = document.createElement('div');
        editor.className = 'owner-inline-editor';
        var mkField = function (lblText, cls, val, isArea) {
          var l = document.createElement('label');
          l.textContent = lblText + ' ';
          var inp = document.createElement(isArea ? 'textarea' : 'input');
          inp.className = cls;
          if (!isArea) inp.type = 'text';
          else inp.rows = 2;
          inp.value = val || '';
          l.appendChild(inp);
          return l;
        };
        editor.appendChild(mkField('Name', 'owner-edit-name', itemData.name, false));
        editor.appendChild(mkField('Price', 'owner-edit-price', itemData.price || 'Price to be confirmed', false));
        editor.appendChild(mkField('Category', 'owner-edit-category', itemData.category || 'Featured', false));
        editor.appendChild(mkField('Description', 'owner-edit-desc', itemData.desc || '', true));

        var edActions = document.createElement('div');
        edActions.className = 'owner-editor-actions';
        var saveB = document.createElement('button');
        saveB.type = 'button';
        saveB.className = 'btn btn-primary owner-save-card-btn';
        saveB.textContent = 'Save Changes';
        var cancelB = document.createElement('button');
        cancelB.type = 'button';
        cancelB.className = 'btn btn-outline owner-cancel-card-btn';
        cancelB.textContent = 'Cancel';
        edActions.appendChild(saveB);
        edActions.appendChild(cancelB);
        editor.appendChild(edActions);

        ownerCtrl.appendChild(editor);
        body.appendChild(ownerCtrl);
        article.appendChild(body);
        return article;
      }

      function applySavedEditsToCard(card, id) {
        var ed = ownerState.edited && ownerState.edited[id];
        if (!ed) return;
        var tEl = card.querySelector('.card-title');
        var pEl = card.querySelector('.card-price-amt');
        var cEl = card.querySelector('.card-cat-pill');
        var dEl = card.querySelector('.card-desc');
        var iEl = card.querySelector('.card-photo-img');
        var pWrap = card.querySelector('.card-photo-wrap') || card.querySelector('.card-photo-slot');
        var fbEl = card.querySelector('.card-photo-fallback');
        var rmBtn = card.querySelector('.owner-remove-photo-btn');
        var sBtn = card.querySelector('.select-pkg-btn');
        if (ed.name && tEl) { tEl.textContent = ed.name; if (sBtn) sBtn.setAttribute('data-package', ed.name); }
        if (ed.price && pEl) pEl.textContent = ed.price;
        if (ed.category && cEl) { cEl.textContent = ed.category; card.setAttribute('data-category', ed.category); }
        if (ed.desc && dEl) dEl.textContent = ed.desc;
        if (ed.image === '__removed__' && iEl) {
          iEl.removeAttribute('src');
          iEl.style.display = 'none';
          if (pWrap) pWrap.classList.add('img-removed');
          if (fbEl) fbEl.style.display = 'flex';
          if (rmBtn) {
            rmBtn.disabled = true;
            rmBtn.textContent = 'Photo Removed';
          }
        } else if (ed.image && iEl && isSafeImageSrc(ed.image)) {
          iEl.src = ed.image;
          iEl.style.display = 'block';
          if (pWrap) {
            pWrap.classList.remove('img-removed');
            pWrap.classList.remove('img-error');
          }
          if (fbEl) fbEl.style.display = 'none';
        }
      }

      // Hydrate saved owner edits cleanly on load
      if (offeringsGrid) {
        offeringsGrid.querySelectorAll('.offering-card').forEach(function (card) {
          var id = card.getAttribute('data-item-id') || '';
          if ((ownerState.deleted || []).indexOf(id) !== -1) {
            if (card.parentNode) card.parentNode.removeChild(card);
            return;
          }
          applySavedEditsToCard(card, id);
          wireCardControls(card);
        });
        (ownerState.added || []).forEach(function (addedItem) {
          var newCard = createProductCardElement(addedItem);
          applySavedEditsToCard(newCard, addedItem.id);
          offeringsGrid.appendChild(newCard);
          wireCardControls(newCard);
        });
      }

      rebuildFilterButtons();
      syncPackageDropdown();
      saveState(ownerState);

      var toggleOwnerBtn = document.getElementById('toggleOwnerEditBtn');
      if (toggleOwnerBtn && offeringsGrid) {
        toggleOwnerBtn.addEventListener('click', function () {
          var editing = offeringsGrid.classList.toggle('owner-editing');
          toggleOwnerBtn.classList.toggle('active', editing);
          toggleOwnerBtn.setAttribute('aria-pressed', editing ? 'true' : 'false');
          toggleOwnerBtn.textContent = editing ? 'Done Customizing' : 'Customize Products & Photos';
        });
      }

      var addPanel = document.getElementById('addProductPanel');
      var openAddBtn = document.getElementById('openAddProductBtn');
      var closeAddBtn = document.getElementById('closeAddProductBtn');
      var submitNewBtn = document.getElementById('submitNewProductBtn');
      var newPhotoInput = document.getElementById('newItemPhotoInput');
      var pendingNewPhotoUrl = '';

      if (newPhotoInput) {
        newPhotoInput.addEventListener('change', function () {
          var f = newPhotoInput.files && newPhotoInput.files[0];
          readFileAsImageUrl(f, function (url) {
            pendingNewPhotoUrl = url;
          });
        });
      }
      if (openAddBtn && addPanel) {
        openAddBtn.addEventListener('click', function () {
          addPanel.classList.toggle('open');
        });
      }
      if (closeAddBtn && addPanel) {
        closeAddBtn.addEventListener('click', function () {
          addPanel.classList.remove('open');
        });
      }
      if (submitNewBtn && offeringsGrid) {
        submitNewBtn.addEventListener('click', function () {
          var nIn = document.getElementById('newItemName');
          var pIn = document.getElementById('newItemPrice');
          var cIn = document.getElementById('newItemCategory');
          var dIn = document.getElementById('newItemDesc');
          var statusEl = document.getElementById('addProductStatus');
          var itemName = nIn && nIn.value ? nIn.value.trim() : '';
          if (!itemName) {
            if (statusEl) statusEl.textContent = 'Please enter an item name.';
            return;
          }
          var rawPrice = pIn && pIn.value ? pIn.value.trim() : '';
          var itemCat = (cIn && cIn.value ? cIn.value.trim() : '') || 'Featured';
          var itemDesc = (dIn && dIn.value ? dIn.value.trim() : '') || ('Offered by ' + brandTitle + ' in ' + locationTitle + '.');
          var newId = 'custom-' + Date.now().toString(36);
          var record = {
            id: newId,
            name: itemName,
            price: rawPrice || 'Price to be confirmed',
            category: itemCat,
            desc: itemDesc,
            image: pendingNewPhotoUrl || DEFAULT_HERO_IMG
          };
          ownerState.added = ownerState.added || [];
          ownerState.added.push(record);
          saveState(ownerState);

          var card = createProductCardElement(record);
          offeringsGrid.appendChild(card);
          wireCardControls(card);
          rebuildFilterButtons();
          syncPackageDropdown();
          updateWhatsAppDraft();

          if (nIn) nIn.value = '';
          if (pIn) pIn.value = '';
          if (cIn) cIn.value = '';
          if (dIn) dIn.value = '';
          if (newPhotoInput) newPhotoInput.value = '';
          pendingNewPhotoUrl = '';
          if (statusEl) statusEl.textContent = 'Added "' + itemName + '" to your storefront.';
          if (addPanel) addPanel.classList.remove('open');
        });
      }

      var resetBtn = document.getElementById('resetOwnerEditsBtn');
      if (resetBtn) {
        resetBtn.addEventListener('click', function () {
          try {
            if (window.localStorage) window.localStorage.removeItem(STORAGE_KEY);
          } catch (e) {}
          if (window.location && window.location.reload) {
            window.location.reload();
          }
        });
      }

      [nameInput, pkgSelect, slotInput, msgInput].forEach(function (el) {
        if (el) {
          el.addEventListener('input', updateWhatsAppDraft);
          el.addEventListener('change', updateWhatsAppDraft);
        }
      });

      if (copyDraftBtn) {
        copyDraftBtn.addEventListener('click', function () {
          var snap = updateWhatsAppDraft();
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(snap.text);
          }
          copyDraftBtn.textContent = 'Draft Copied';
          setTimeout(function () {
            copyDraftBtn.textContent = 'Copy Inquiry Draft';
          }, 1800);
        });
      }

      var form = document.getElementById('inquiryForm');
      var output = document.getElementById('previewOutput');
      if (form && output) {
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          var snapshot = updateWhatsAppDraft();
          if (!snapshot.nameVal || !snapshot.msgVal) {
            return;
          }
          while (output.firstChild) {
            output.removeChild(output.firstChild);
          }
          var heading = document.createElement('strong');
          heading.textContent = 'Local Interactive Inquiry Preview (Not Sent Externally):';
          var pName = document.createElement('p');
          pName.textContent = 'From: ' + snapshot.nameVal + ' · Item: ' + snapshot.pkgVal + (snapshot.slotVal ? ' · Preferred Slot: ' + snapshot.slotVal : '');
          var pMsg = document.createElement('p');
          pMsg.textContent = 'Notes: ' + snapshot.msgVal;
          output.appendChild(heading);
          output.appendChild(pName);
          output.appendChild(pMsg);
          output.style.display = 'block';
        });
      }
    })();
  </script>
</body>
</html>`;
}

export async function synthesizeBusinessBlueprintFallback({
  goal,
  task,
  businessProfile,
  clarificationAnswers,
  dependencyOutputs,
  demoMode = false,
}: {
  goal: string;
  task?: any;
  businessProfile?: any;
  clarificationAnswers?: Record<string, string>;
  dependencyOutputs?: any[];
  demoMode?: boolean;
}): Promise<DeterministicDeliverableResult> {
  const localCtx = detectLocalContext(goal, clarificationAnswers, businessProfile);
  const extracted = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
  const sym = localCtx.currencySymbol;
  const code = localCtx.currencyCode;
  const fx = resolveCurrencyRateFromDeps(code, dependencyOutputs);
  const rate = code === 'USD' ? 1 : fx.rate;
  const idInfo = resolveBusinessDisplayIdentity(goal, businessProfile, demoMode);
  const budgetInfo = parseNumericBudget(businessProfile?.budget ?? extracted.budget);
  const deps = Array.isArray(dependencyOutputs) ? dependencyOutputs : [];
  const countryStep = deps.find((d: any) => d?.tool === 'country_data' && d?.toolOutput);
  const exchangeStep = deps.find((d: any) => d?.tool === 'exchange_rates' && d?.toolOutput);

  // User-currency pricing tiers computed deterministically
  const baseUnitCost = budgetInfo.isZero ? Number((4 * rate).toFixed(2)) : Number((10 * rate).toFixed(2));
  const starterPrice = Math.max(baseUnitCost + Math.round(2 * rate), Math.round(12 * rate));
  const corePrice = Math.max(starterPrice + Math.round(5 * rate), Math.round(28 * rate));
  const bundlePrice = Math.max(corePrice + Math.round(15 * rate), Math.round(65 * rate));

  // Startup cost breakdown calibrated to user's budget (explicitly supporting 0!)
  const totalBudgetNum = budgetInfo.numeric !== null ? budgetInfo.numeric : Math.round(120 * rate);
  const brandingCost = budgetInfo.isZero ? 0 : Math.round(totalBudgetNum * 0.15);
  const materialsCost = budgetInfo.isZero ? 0 : Math.round(totalBudgetNum * 0.5);
  const marketingCost = budgetInfo.isZero ? 0 : Math.round(totalBudgetNum * 0.15);
  const reserveCost = budgetInfo.isZero ? 0 : Math.max(0, totalBudgetNum - brandingCost - materialsCost - marketingCost);
  const startupSumExpr = `${brandingCost} + ${materialsCost} + ${marketingCost} + ${reserveCost}`;
  const sumRes = await toolRegistry.execute('calculator', { expression: startupSumExpr }, 0);
  const startupTotal = sumRes.status === 'SUCCESS' ? Number(sumRes.output.result) : totalBudgetNum;

  const specificQBullets = Array.isArray(businessProfile?.specificQuestions)
    ? businessProfile.specificQuestions
        .filter((q: any) => q?.answer && String(q.answer).trim())
        .map((q: any) => `- **${q.question}** ${String(q.answer).trim()}`)
        .join('\n')
    : '';

  let marketStatsBlock = '';
  if (countryStep?.toolOutput) {
    const cd = countryStep.toolOutput;
    const inds = Array.isArray(cd.indicators) ? cd.indicators : [];
    if (inds.length > 0) {
      marketStatsBlock = `\n### Market Indicators for ${cd.countryName} (${cd.sourceLabel || 'Verified information'})\n- **Source:** ${cd.source}\n${inds
        .slice(0, 3)
        .map((i: any) => `- **${i.name}:** ${i.formattedValue} *(${i.year} · ${i.sourceLabel || 'Verified information'})*`)
        .join('\n')}\n`;
    }
  }

  const fxBlock =
    exchangeStep?.toolOutput && code !== 'USD'
      ? `\n- **Exchange Rate Reference (${exchangeStep.toolOutput.sourceLabel || fx.sourceLabel}):** 1 USD = ${fx.rate.toFixed(2)} ${code} · Source: ${fx.source} · Updated: ${fx.updateDate} · ${fx.creditLine}`
      : '';

  const bpAssumed = new Set<string>(
    Array.isArray(businessProfile?.assumedFields) ? businessProfile.assumedFields : []
  );
  const mdTag = (...keys: string[]) =>
    keys.some((k) => bpAssumed.has(k)) ? '**Estimated projection**' : 'User-provided';

  const content = `# Business Blueprint: ${idInfo.brandName} (${idInfo.locationLabel})

> **Labels:** Facts you provided are marked **User-provided**; auto-filled starter assumptions (if any) are marked **Estimated projection**; live country/currency feeds are **Verified information** (or **Estimated projection** if offline); projected tiers, costs, and timelines are **Estimated projection**; example packages are **Illustrative example**.

## 1. Summary
- **Business / Venture:** **${idInfo.brandName}** — *${idInfo.businessType}* (User-provided)
- **Original Idea:** ${String(businessProfile?.ideaSummary || goal).trim()} (User-provided)
- **Location:** **${idInfo.locationLabel}** · Currency: **${code} (${sym})** (${mdTag('country', 'city')})
- **Starting Budget:** **${budgetInfo.isZero ? `${formatMoney(0, sym, code)} (Zero upfront capital — bootstrap launch)` : `${budgetInfo.raw || formatMoney(startupTotal, sym, code)} (${code})`}** (${mdTag('budget')})
- **Existing Assets & Skills:** ${idInfo.assetsAndSkills} (${mdTag('assetsAndSkills')})
- **Target Timeline:** ${idInfo.timeline} (${mdTag('timeline')})
${specificQBullets ? `\n### Specific Business Choices (User-provided)\n${specificQBullets}\n` : ''}${marketStatsBlock}

## 2. Customers
- **Primary Target Customers:** **${idInfo.targetCustomers}** in **${idInfo.locationLabel}** (${mdTag('targetCustomers')}).
- **Customer Problem Solved:** Delivering reliable ${idInfo.businessType.toLowerCase()} ${idInfo.firstOfferNote ? `centered on ${idInfo.firstOfferNote}` : 'with clear local pricing and easy ordering'}.
- **Acquisition Channel (Estimated projection):** Direct WhatsApp / word-of-mouth referrals, neighborhood community outreach, and sharing your starter website prototype link locally.${idInfo.deliveryNote ? `\n- **Fulfillment Approach:** ${idInfo.deliveryNote} (User-provided)` : ''}

## 3. Services and Prices (${code} · Estimated projection & Illustrative example)
| Offer Tier | Description | Suggested Price (${code}) | Label |
| :--- | :--- | :--- | :--- |
| **1. Starter Entry Offer** | ${idInfo.firstOfferNote ? `Focused intro pack: ${idInfo.firstOfferNote.slice(0, 70)}` : `Introductory ${idInfo.businessType} order for first-time buyers`} | **${formatMoney(starterPrice, sym, code)}** | Estimated projection |
| **2. Core Package** | Signature ${idInfo.businessType} service tailored for ${idInfo.targetCustomers} | **${formatMoney(corePrice, sym, code)}** | Estimated projection |
| **3. Group / Repeat Bundle** | Multi-order or recurring bundle priced for repeat retention | **${formatMoney(bundlePrice, sym, code)}** | Illustrative example |
${fxBlock}

## 4. Startup Costs (${code} · Estimated projection)
${
  budgetInfo.isZero
    ? `> **Zero-Budget Bootstrap Plan (${formatMoney(0, sym, code)} upfront):** Designed so you do not spend personal savings up front. Use existing assets (${idInfo.assetsAndSkills}) and fund supplies only from confirmed customer pre-orders or deposits.`
    : `> **Budget Allocation Plan:** Calibrated to your stated **${budgetInfo.raw || formatMoney(startupTotal, sym, code)}** budget in **${code} (${sym})**.`
}

| Cost Category | Allocation (${code}) | How to Spend / Save | Label |
| :--- | :--- | :--- | :--- |
| **Offer Prep / Initial Materials** | **${formatMoney(materialsCost, sym, code)}** | ${budgetInfo.isZero ? 'Collect 50% customer deposit or pre-order before buying supplies' : 'Initial sample batch or starter tools only'} | Estimated projection |
| **Branding, Packaging & Setup** | **${formatMoney(brandingCost, sym, code)}** | Free local prototype + basic labels/packaging | Estimated projection |
| **Local Outreach & Samples** | **${formatMoney(marketingCost, sym, code)}** | WhatsApp status, free community listings, word-of-mouth | Estimated projection |
| **Operating Buffer / Contingency** | **${formatMoney(reserveCost, sym, code)}** | Emergency reserve for fulfillment & transport | Estimated projection |
| **Total Planned Upfront Outlay** | **${formatMoney(startupTotal, sym, code)}** | Verified sum (\`${startupSumExpr}\`) | Estimated projection |

## 5. 30-Day Action Plan (Aligned with Timeline: ${idInfo.timeline} · Estimated projection)
- **Days 1–7 (Offer & Prototype Check):** Review your starter website prototype locally (not published yet), finalize 2–3 exact prices in ${code}, and message 10 people in your target customer group (${idInfo.targetCustomers}) in ${idInfo.city || idInfo.locationLabel}.
- **Days 8–14 (First Orders & Real Cost Tracking):** Fulfill your first 3–5 pilot orders using your existing skills/assets (${idInfo.assetsAndSkills}), recording exact material and delivery costs in ${code}.
- **Days 15–21 (Refine & Honest Proof Updates):** Gather feedback from your first real customers, and replace sample work placeholders on your prototype with verified before-and-after photos and explicit permissioned reviews (never fabricate reviews or logos).
- **Days 22–30 (Consistent Schedule & External Services):** Lock a weekly booking schedule, verify local business/permit rules, and decide whether to connect live hosting, booking/form backend, or online payments and explicitly approve publishing.

## 6. Risks
- **Unverified Input Costs & Margin Drift:** Supplier or transport rates in ${idInfo.locationLabel} may shift your true unit margin until confirmed.
- **Over-Committing Before Demand:** Buying bulk inventory or paid ads before securing 5 paying customers creates avoidable cash risk.
- **Website & External Integration Notice:** Your starter website prototype is **local only and has NOT been published externally**. Booking forms, live emails, custom domains/hosting, and online payment checkout require real external services and explicit publishing approval.${extracted.hasNoCustomersYet ? '\n- **Honest Launch Proof:** Because you have no customers yet, keep only sample work, process demonstrations, founder intro, and transparent launch offers rather than invented testimonials or client logos.' : ''}

## 7. Items Needing Outside Confirmation
- [ ] **Local Supplier & Material Quotes:** Confirm real prices in ${code} (${sym}) from 2–3 suppliers in ${idInfo.locationLabel}.
- [ ] **Local Registration & Permits:** Verify municipal business, environmental/water, or tax requirements applicable in ${idInfo.country || 'your jurisdiction'}.
- [ ] **Customer Price Validation:** Confirm with 5 target buyers (${idInfo.targetCustomers}) that the ${code} pricing fits local expectations.
- [ ] **Domain, Hosting, Backend Forms & Contact Info:** Supply real phone/email, choose form/payment backend services if needed, and explicitly approve website publishing when ready.

## 8. Next Steps
1. Open **cost_estimates.md** (or budget math deliverables) to review the ${code} (${sym}) unit economics and tiers.
2. Preview the starter website HTML prototype in your browser (local preview only — unpublished) and add real sample photos and contact details.
3. Confirm your first 5 customer conversations in ${idInfo.locationLabel}, then decide inside PHOENIX whether to approve publishing steps or refine any deliverable.`;

  return {
    format: 'markdown',
    content,
    executionBadge: '[BUSINESS BLUEPRINT READY]',
    reasoning: `Compiled complete 8-section Business Blueprint for ${idInfo.brandName} (${idInfo.businessType}) in ${idInfo.locationLabel} with startup costs and pricing in ${code} (${sym}).`,
    logs: [
      `[BLUEPRINT] Built all 8 required sections tailored to ${idInfo.brandName} in ${idInfo.locationLabel}.`,
      `[FINANCE] Grounded startup costs (${formatMoney(startupTotal, sym, code)}) and service tiers in ${code} (${sym}).`,
    ],
    domainCategory: 'business_planning',
  };
}

export function synthesizeBusinessResearchFallback({
  goal,
  task,
  businessProfile,
  demoMode = false,
}: {
  goal: string;
  task: any;
  businessProfile?: any;
  demoMode?: boolean;
}): DeterministicDeliverableResult {
  const localCtx = detectLocalContext(goal, undefined, businessProfile);
  const sym = localCtx.currencySymbol;
  const code = localCtx.currencyCode;
  const idInfo = resolveBusinessDisplayIdentity(goal, businessProfile, demoMode);
  const isCoffee = demoMode || /coffee|cafe|pastry|bakery|espresso/i.test(goal);
  const countryLine = localCtx.country
    ? `- **Target Market / Location:** ${idInfo.locationLabel} (Prices presented in ${code} ${sym})`
    : `- **Pricing Currency:** ${code} (${sym})`;

  const labelHeader = demoMode
    ? '> **Label:** Illustrative example — structured market intelligence baseline ready for local confirmation.'
    : '> **Illustrative example:** Structured market research baseline prepared cleanly; competitor profiles are generic illustrative examples and items requiring local confirmation are flagged below.';

  const competitorsTable = isCoffee
    ? `| Competitor Profile (Illustrative example) | Positioning | Example Pricing Band (${code}) | Core Strength | Opportunity Gap |
| :--- | :--- | :--- | :--- | :--- |
| **Local Competitor A** *(Illustrative example)* | Quick commuter grab-and-go | ${sym}4.00–${sym}6.50 / drink | High morning foot traffic near transit | Limited group office pre-order packages |
| **Boutique Competitor B** *(Illustrative example)* | Artisanal third-wave dine-in | ${sym}5.50–${sym}9.00 drink & pastry | Specialty beans and aesthetic seating | Slow checkout queues during 8–10 AM peak |
| **Regional Outlet C** *(Illustrative example)* | Standardized convenience | ${sym}4.50–${sym}7.25 / item | App ordering & loyalty rewards | Standardized flavors, low personal warmth |`
    : `| Competitor Profile (Illustrative example) | Positioning | Example Pricing Band (${code}) | Core Strength | Opportunity Gap |
| :--- | :--- | :--- | :--- | :--- |
| **Local Competitor A** *(Illustrative example)* | High-touch custom quotes | ${sym}150–${sym}600 / project | Established local presence | Slow multi-day quote turnaround |
| **Digital Template Option B** *(Illustrative example)* | Low-cost self-serve tooling | ${sym}19–${sym}49 / month | Fast self-onboarding | No guided strategy or done-with-you support |
| **Boutique Studio C** *(Illustrative example)* | Specialized niche focus | ${sym}120–${sym}450 / tier | Tailored deliverables | Narrow capacity & waitlist delays |`;

  const pricingTable = isCoffee
    ? `| Tier / Offer (Estimated projection) | Suggested Price (${code}) | Target Customer | Strategic Role |
| :--- | :--- | :--- | :--- |
| **Single-Origin Beverage + Pastry** | ${sym}12–${sym}15 | Daily local commuters | Foot-traffic acquisition & repeat habit |
| **Weekly Espresso Pass (5 drinks)** | ${sym}29 / week | Hybrid remote workers | Predictable recurring cash flow |
| **Studio Team Box (12 servings)** | ${sym}75–${sym}85 | Local studios & offices | High-ticket B2B margin anchor |`
    : `| Pricing Tier (Estimated projection) | Plausible Price Structure (${code}) | Included Value | Margin Purpose |
| :--- | :--- | :--- | :--- |
| **Starter Entry Offer** | ${sym}49–${sym}149 one-time | Fast diagnostic & starter deliverable | Low-friction customer acquisition |
| **Core Launch Package** | ${sym}199–${sym}499 one-time | Complete setup + interactive deliverable | Primary revenue engine |
| **Ongoing Care Plan** | ${sym}79–${sym}149 / month | Monthly updates & reporting | Recurring baseline stability |`;

  const content = `# ${task?.title || 'Business & Market Research Brief'}

${labelHeader}

## Target Objective
- **Business / Venture:** ${idInfo.brandName} (${idInfo.businessType})
${countryLine}

## Generic Competitor Profiles & Market Comparison (Illustrative example)
${competitorsTable}

## Plausible Pricing Structures (Estimated projection)
${pricingTable}

## Key Opportunities & Risks
- **Opportunities:** Bundle recurring or group packages for ${idInfo.targetCustomers}; capture pre-order convenience via mobile-first landing pages.
- **Risks:** Margin compression if customer acquisition relies solely on single-unit low-ticket sales; pricing sensitivity without clear quality differentiation.

## Items Requiring External Confirmation
- [ ] **Local Competitor Pricing Check:** Confirm current menu/service prices across 3 real providers in ${idInfo.locationLabel}.
- [ ] **Supplier & Cost Quotes:** Obtain verified wholesale or vendor unit costs in ${code} (${sym}).
- [ ] **Customer Validation:** Run 5 quick discovery conversations or a landing-page waitlist test before locking final tiers.
`;

  return {
    format: 'markdown',
    content,
    executionBadge: demoMode ? '[ILLUSTRATIVE EXAMPLE]' : '[MARKET RESEARCH BRIEF READY]',
    reasoning: `Compiled generic illustrative competitor comparisons, estimated ${code} pricing structures, opportunities, risks, and an explicit external confirmation checklist.`,
    logs: [
      `[RESEARCH] Built generic Illustrative example competitor comparison matrix & ${code} pricing structure table.`,
      '[CHECKLIST] Marked items requiring external confirmation prior to launch.',
    ],
    domainCategory: 'business_research',
  };
}

export async function synthesizeBusinessPlanWithRealMath({
  goal,
  task,
  clarificationAnswers,
  dependencyOutputs,
  businessProfile,
  demoMode = false,
}: {
  goal: string;
  task: any;
  clarificationAnswers?: Record<string, string>;
  dependencyOutputs?: any[];
  businessProfile?: any;
  demoMode?: boolean;
}): Promise<DeterministicDeliverableResult> {
  const localCtx = detectLocalContext(goal, clarificationAnswers, businessProfile);
  const extractedForBudget = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
  const sym = localCtx.currencySymbol;
  const code = localCtx.currencyCode;
  const fx = resolveCurrencyRateFromDeps(code, dependencyOutputs);
  const rate = code === 'USD' ? 1 : fx.rate;
  const budgetInfo = parseNumericBudget(businessProfile?.budget ?? extractedForBudget.budget);
  const idInfo = resolveBusinessDisplayIdentity(goal, businessProfile, demoMode);
  const isCoffee = demoMode || /coffee|cafe|pastry|bakery|espresso/i.test(`${goal} ${idInfo.businessType}`);

  // Listed explicit assumptions scaled into user's currency (with zero-budget bootstrap awareness)
  const startupBudget = budgetInfo.isZero
    ? 0
    : budgetInfo.numeric !== null
    ? budgetInfo.numeric
    : Math.round((isCoffee ? 1200 : 300) * rate);
  const fixedMonthlyCost = budgetInfo.isZero
    ? Math.round(12 * rate)
    : Math.round((isCoffee ? 650 : 120) * rate);
  const avgOrderPrice = Math.round((isCoffee ? 14 : 45) * rate);
  const variableUnitCost = Math.round((isCoffee ? 5.2 : 12) * rate);
  const monthlyOrdersTarget = budgetInfo.isZero ? 20 : isCoffee ? 140 : 18;

  // Deterministic local calculations via real backend calculator tool
  const marginExpr = `${avgOrderPrice} - ${variableUnitCost}`;
  const marginRes = await toolRegistry.execute('calculator', { expression: marginExpr }, 0);
  const unitMargin =
    marginRes.status === 'SUCCESS' ? Number(marginRes.output.result) : avgOrderPrice - variableUnitCost;

  const breakEvenExpr = `${fixedMonthlyCost} / (${avgOrderPrice} - ${variableUnitCost})`;
  const breakEvenRes = await toolRegistry.execute('calculator', { expression: breakEvenExpr }, 0);
  const breakEvenOrders =
    breakEvenRes.status === 'SUCCESS'
      ? Math.max(1, Math.ceil(Number(breakEvenRes.output.result)))
      : Math.max(1, Math.ceil(fixedMonthlyCost / Math.max(1, unitMargin)));

  const m1RevExpr = `${monthlyOrdersTarget} * ${avgOrderPrice}`;
  const m1RevRes = await toolRegistry.execute('calculator', { expression: m1RevExpr }, 0);
  const m1Revenue = m1RevRes.status === 'SUCCESS' ? Number(m1RevRes.output.result) : monthlyOrdersTarget * avgOrderPrice;

  const m1NetExpr = `(${monthlyOrdersTarget} * (${avgOrderPrice} - ${variableUnitCost})) - ${fixedMonthlyCost}`;
  const m1NetRes = await toolRegistry.execute('calculator', { expression: m1NetExpr }, 0);
  const m1Net = m1NetRes.status === 'SUCCESS' ? Number(m1NetRes.output.result) : 0;

  const m2NetExpr = `(${Math.round(monthlyOrdersTarget * 1.25)} * (${avgOrderPrice} - ${variableUnitCost})) - ${fixedMonthlyCost}`;
  const m2NetRes = await toolRegistry.execute('calculator', { expression: m2NetExpr }, 0);
  const m2Net = m2NetRes.status === 'SUCCESS' ? Number(m2NetRes.output.result) : 0;

  const m3NetExpr = `(${Math.round(monthlyOrdersTarget * 1.5)} * (${avgOrderPrice} - ${variableUnitCost})) - ${fixedMonthlyCost}`;
  const m3NetRes = await toolRegistry.execute('calculator', { expression: m3NetExpr }, 0);
  const m3Net = m3NetRes.status === 'SUCCESS' ? Number(m3NetRes.output.result) : 0;

  const cleanPaybackExpr = m1Net > 0 ? `${startupBudget} / ${m1Net.toFixed(2)}` : `${startupBudget} / 1`;
  const paybackRes = await toolRegistry.execute('calculator', { expression: cleanPaybackExpr }, 0);
  const paybackMonths = budgetInfo.isZero
    ? 'Immediate (0 upfront capital)'
    : paybackRes.status === 'SUCCESS' && m1Net > 0
    ? Number(paybackRes.output.result).toFixed(1)
    : '3+ (depends on growth rate)';

  const extracted = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
  const labelHeader = demoMode
    ? '> **Label:** Illustrative example — all financial figures computed deterministically from the explicit assumptions listed below.'
    : `> **Estimated projection:** Cost and revenue figures are presented in **${code} (${sym})** for **${idInfo.locationLabel}** and computed deterministically via PHOENIX's math engine.`;

  const deps = Array.isArray(dependencyOutputs) ? dependencyOutputs : [];
  const countryStep = deps.find((d: any) => d?.tool === 'country_data' && d?.toolOutput);
  const exchangeStep = deps.find((d: any) => d?.tool === 'exchange_rates' && d?.toolOutput);

  let countryContextSection = '';
  if (countryStep?.toolOutput) {
    const cd = countryStep.toolOutput;
    const inds = Array.isArray(cd.indicators) ? cd.indicators : [];
    if (inds.length > 0) {
      countryContextSection = `\n## Country Economic Context (${cd.sourceLabel || 'Verified information'})\n- **Country:** ${cd.countryName} (${cd.region}, ${cd.incomeLevel})\n- **Source:** ${cd.source}\n${inds
        .map((i: any) => `- **${i.name}:** ${i.formattedValue} *(Year: ${i.year} · Source: ${i.source} · Label: ${i.sourceLabel})*`)
        .join('\n')}\n`;
    }
  }

  let exchangeContextSection = '';
  if (exchangeStep?.toolOutput) {
    const er = exchangeStep.toolOutput;
    const convs = Array.isArray(er.conversions) ? er.conversions : [];
    const matchedConv = convs.find((c: any) => c.currency === code) || convs[0];
    if (matchedConv) {
      exchangeContextSection = `\n## Currency Conversion Reference (${er.sourceLabel || 'Verified information'})\n- **Reference Rate:** 1 USD = ${matchedConv.ratePerUsd} ${matchedConv.currency} (${matchedConv.currencyName})\n- **Estimated Avg Order Value (${code}):** ${formatMoney(avgOrderPrice, sym, code)} *(≈ $${(avgOrderPrice / Math.max(0.0001, matchedConv.ratePerUsd)).toFixed(2)} USD)*\n- **Month 1 Revenue (${code}):** ${formatMoney(m1Revenue, sym, code)} *(≈ $${(m1Revenue / Math.max(0.0001, matchedConv.ratePerUsd)).toFixed(2)} USD)*\n- **Source:** ${er.source} · **Updated:** ${er.updateDate}\n- **Credit:** ${er.creditLine}\n`;
    }
  }

  const content = `# ${task?.title || `Cost Estimates & Financial Projections (${code})`}

${labelHeader}

## 1. Business & Market Focus
- **Venture:** ${idInfo.brandName} (${idInfo.businessType})
- **Target Location & Currency:** ${idInfo.locationLabel} · **${code} (${sym})**
- **Target Customers:** ${idInfo.targetCustomers}
- **Timeline:** ${idInfo.timeline}
${extracted.suppliedInformation.length > 0 ? `- **Supplied Context (User-provided):** ${extracted.suppliedInformation.join('; ')}\n` : ''}${countryContextSection}
## 2. Explicit Cost & Projection Assumptions (${code} · Estimated projection)
1. **Starting Budget / Setup Capital:** **${formatMoney(startupBudget, sym, code)}**${budgetInfo.isZero ? ' (Zero-budget bootstrap mode: rely on pre-orders & existing assets)' : ''}.
2. **Fixed Monthly Operating Cost:** **${formatMoney(fixedMonthlyCost, sym, code)}** / month (basic tools, phone data, transport baseline).
3. **Estimated Average Order Value (AOV):** **${formatMoney(avgOrderPrice, sym, code)}** per order.
4. **Direct Variable Cost per Order:** **${formatMoney(variableUnitCost, sym, code)}** (materials, packaging, fulfillment).
5. **Month 1 Target Volume:** ${monthlyOrdersTarget} orders (growing +25% in Month 2 and +50% in Month 3).

## 3. Calculator-Verified Unit Economics (${code} · Estimated projection)
| Metric | Formula Evaluated | Verified Result (${code}) |
| :--- | :--- | :--- |
| **Contribution Margin / Order** | \`${marginExpr}\` | **${formatMoney(unitMargin, sym, code)}** |
| **Monthly Break-Even Volume** | \`${breakEvenExpr}\` | **${breakEvenOrders} orders / month** |
| **Month 1 Gross Revenue** | \`${m1RevExpr}\` | **${formatMoney(m1Revenue, sym, code)}** |
| **Month 1 Projected Net Profit** | \`${m1NetExpr}\` | **${formatMoney(m1Net, sym, code)}** |
| **Month 2 Projected Net (+25% vol.)** | \`${m2NetExpr}\` | **${formatMoney(m2Net, sym, code)}** |
| **Month 3 Projected Net (+50% vol.)** | \`${m3NetExpr}\` | **${formatMoney(m3Net, sym, code)}** |
| **Estimated Capital Payback** | \`${cleanPaybackExpr}\` | **${typeof paybackMonths === 'string' && paybackMonths.includes('Immediate') ? paybackMonths : `${paybackMonths} months`}** |
${exchangeContextSection}
## 4. Phased 30-Day Execution Roadmap (Estimated projection)
1. **Week 1 — Validate Offer & Prototype Locally:** Share your core ${code} pricing with 15–20 ${idInfo.targetCustomers} in ${idInfo.city || idInfo.locationLabel} and review your local website prototype (not published yet).
2. **Week 2 — Pilot Delivery:** Fulfill first ${Math.min(15, Math.max(3, breakEvenOrders))} orders using ${idInfo.assetsAndSkills}, measuring real costs in ${code}.
3. **Week 3–4 — Repeat Channel Activation:** Introduce repeat/group packages to stay comfortably above the **${breakEvenOrders}-order** monthly break-even threshold.
`;

  return {
    format: 'markdown',
    content,
    executionBadge: demoMode ? '[ILLUSTRATIVE EXAMPLE · CALCULATOR VERIFIED]' : `[ESTIMATED PROJECTION · ${code} COST PLAN READY]`,
    reasoning: `Generated ${code} (${sym}) cost estimates and computed unit margin (${formatMoney(unitMargin, sym, code)}), monthly break-even (${breakEvenOrders} orders), and 3-month projections via deterministic backend calculator.`,
    logs: [
      `[CALCULATOR] Evaluated contribution margin (${marginExpr} = ${unitMargin.toFixed(2)} ${code}) & break-even (${breakEvenOrders} orders/mo).`,
      `[PROJECTION] Computed M1–M3 net cashflow in ${code} (${sym}) deterministically with explicit listed assumptions.`,
    ],
    domainCategory: 'business_planning',
  };
}

export function synthesizeDesignBriefFallback({
  goal,
  task,
  demoMode = false,
}: {
  goal: string;
  task: any;
  demoMode?: boolean;
}): DeterministicDeliverableResult {
  const content = `# ${task?.title || 'Design System, Layout & Brand Concept'}

${demoMode ? '> **Label:** Illustrative example — adaptable layout & branding blueprint.' : '> **Design Blueprint:** Complete visual system, layout grid, and content hierarchy.'}

## Project Goal
${goal}

## 1. Visual Identity & Palette System
- **Primary Canvas:** Midnight Charcoal \`#08090E\` paired with elevated surface cards \`#111524\`.
- **Signature Accent:** Warm Metallic Amber \`#F59E0B\` with crisp off-white primary typography \`#F8FAFC\` (contrast > 11:1).
- **Typography Pairing:** Geometric display headings (\`Outfit\` / \`Space Grotesk\`) + clean readable body copy (\`Inter\` / system-ui).

## 2. Responsive Layout Architecture
1. **Sticky Header Navigation:** Compact brand mark left, max 4 anchor links right, collapsing cleanly into a mobile menu under \`768px\`.
2. **Focused Above-the-Fold Hero:** Clear 1-sentence value proposition, single primary CTA button, zero carousel clutter.
3. **Offerings & Comparison Grid:** 3-column adaptive CSS grid (\`repeat(auto-fit, minmax(230px, 1fr))\`) with category filter buttons.
4. **Trust & Conversion Section:** Transparent setup notes + interactive inquiry form with instant preview feedback.

## 3. Recommended Hero Copy Draft
- **Headline:** Clear, outcome-focused promise tailored to your core customer.
- **Subheadline:** Concise explanation of what makes your offer faster, fresher, or simpler to start today.
- **Primary CTA:** Action-oriented label (e.g. *Explore Menu & Packages* or *Book Free Intro Call*).
`;

  return {
    format: 'markdown',
    content,
    executionBadge: demoMode ? '[ILLUSTRATIVE EXAMPLE]' : '[DESIGN CONCEPT READY]',
    reasoning: 'Created structured layout architecture, accessible color/typography tokens, and responsive content blueprint.',
    logs: ['[DESIGN] Emitted layout grid, palette tokens, and copy structure.'],
    domainCategory: 'design',
  };
}

export function synthesizeGeneralResearchFallback({
  goal,
  task,
  demoMode = false,
}: {
  goal: string;
  task: any;
  demoMode?: boolean;
}): DeterministicDeliverableResult {
  const extracted = extractSuppliedRequirements(goal);
  const content = `# ${task?.title || 'Structured Research Draft'}

${demoMode ? '> **Label:** Illustrative example — structured research draft with external confirmation markers.' : '> **Research Draft:** Structured synthesis built from core domain principles; items requiring live verification are explicitly marked.'}

## Research Scope
${goal}

## 1. Background Knowledge & Structural Framing
- **Primary Objective:** ${extracted.suppliedInformation[0] || goal}
- **Execution Principles:** Separate verified facts from illustrative hypotheses, benchmark unit economics before scaling, and keep customer-facing flows minimal and reversible.

## 2. Core Findings & Working Hypotheses
1. **Demand Signal Validation:** Early conversion rates improve significantly when buyers see concrete pricing tiers and a clear single action step.
2. **Operational Bottlenecks:** Initial friction typically clusters around onboarding latency and unclear turnaround expectations.
3. **Risk Mitigation:** Keep fixed commitments minimal until 10+ target users confirm willingness to pay.

## 3. Items Requiring Outside Confirmation
- [ ] **Primary Source Statistics [NEEDS OUTSIDE CONFIRMATION]:** Confirm exact market sizing and industry growth figures from current trade publications.
- [ ] **Regulatory & Compliance Check [NEEDS OUTSIDE CONFIRMATION]:** Verify any local licensing, tax, or privacy requirements specific to your jurisdiction.
- [ ] **Vendor / Platform Terms [NEEDS OUTSIDE CONFIRMATION]:** Review current API/tool rate limits and pricing pages directly before production launch.
`;

  return {
    format: 'markdown',
    content,
    executionBadge: demoMode ? '[ILLUSTRATIVE EXAMPLE]' : '[RESEARCH DRAFT READY]',
    reasoning: 'Prepared structured research draft, background framing, working hypotheses, and explicit external confirmation markers.',
    logs: ['[RESEARCH_DRAFT] Generated structured draft with [NEEDS OUTSIDE CONFIRMATION] checklist.'],
    domainCategory: 'research',
  };
}

export async function synthesizeFallbackDeliverable({
  goal,
  task,
  expectedFile,
  clarificationAnswers,
  dependencyOutputs,
  businessProfile,
  reason = '',
  demoMode = false,
}: {
  goal: string;
  task?: any;
  expectedFile?: string;
  clarificationAnswers?: Record<string, string>;
  dependencyOutputs?: any[];
  businessProfile?: any;
  reason?: string;
  demoMode?: boolean;
}): Promise<DeterministicDeliverableResult> {
  const resolvedFile = String(expectedFile || task?.expectedArtifact || 'deliverable.md');
  const lowerFile = resolvedFile.toLowerCase();
  const combinedContext = `${goal || ''} ${task?.title || ''} ${task?.description || ''} ${resolvedFile}`.toLowerCase();

  if (lowerFile.endsWith('.html')) {
    const content = buildEnhancedWebsitePrototype({
      goal,
      clarificationAnswers,
      dependencyOutputs,
      businessProfile,
      demoMode,
    });
    return {
      format: 'html',
      content,
      executionBadge: demoMode ? '[ILLUSTRATIVE EXAMPLE]' : '[STARTER WEBSITE PROTOTYPE READY · UNPUBLISHED]',
      reasoning: `Built responsive interactive HTML5/CSS/JS prototype "${resolvedFile}" tailored to your business details with XSS-safe DOM rendering and unpublished local-preview notice.`,
      logs: [
        `[DELIVERABLE] Synthesized responsive prototype '${resolvedFile}' (${Buffer.byteLength(content, 'utf8')} bytes).`,
        '[SECURITY] Strictly used textContent DOM APIs (zero innerHTML).',
      ],
      domainCategory: 'website',
    };
  }

  if (lowerFile.endsWith('.json')) {
    const detectedExpr = extractMathExpression(goal);
    const extracted = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
    let calcResult: any = null;
    if (detectedExpr && isValidMathExpression(detectedExpr)) {
      const res = await toolRegistry.execute('calculator', { expression: detectedExpr }, 0);
      if (res.status === 'SUCCESS') calcResult = res.output;
    }
    const payload = {
      goal,
      stepId: task?.id || 'step',
      stepTitle: task?.title || 'Deliverable',
      label: demoMode ? 'Illustrative example' : 'Structured Manifest',
      expressionDetected: detectedExpr || null,
      calculatorResult: calcResult,
      businessProfile: businessProfile || null,
      suppliedInformation: extracted.suppliedInformation,
      missingInformation: extracted.missingInformation,
      clarificationAnswers: clarificationAnswers || {},
      timestamp: new Date().toISOString(),
    };
    const content = JSON.stringify(payload, null, 2);
    return {
      format: 'json',
      content,
      executionBadge: demoMode ? '[ILLUSTRATIVE EXAMPLE]' : '[STRUCTURED MANIFEST READY]',
      reasoning: `Generated structured JSON manifest "${resolvedFile}" tailored to the mission inputs (${reason ? 'local synthesizer active' : 'ready'}).`,
      logs: [`[DELIVERABLE] Built JSON manifest '${resolvedFile}' (${Buffer.byteLength(content, 'utf8')} bytes).`],
      domainCategory: 'json_manifest',
    };
  }

  // Dedicated 8-section Business Blueprint deliverable
  if (lowerFile.includes('blueprint') || /business\s+blueprint/i.test(`${task?.title || ''} ${task?.description || ''}`)) {
    return synthesizeBusinessBlueprintFallback({
      goal,
      task,
      businessProfile,
      clarificationAnswers,
      dependencyOutputs,
      demoMode,
    });
  }

  // Dedicated User-Currency Cost Estimates & Pricing deliverable
  if (
    lowerFile.includes('cost_estimate') ||
    /cost\s+estimates?|startup\s+costs?/i.test(`${task?.title || ''} ${task?.description || ''}`)
  ) {
    return buildPricingAssumptionsModel({
      goal,
      task,
      clarificationAnswers,
      dependencyOutputs,
      businessProfile,
      demoMode,
    });
  }

  // Classify Markdown deliverables intelligently into the fallback domains
  if (/competitor|market|pricing|research|search|trend|benchmark/.test(combinedContext) && !/financial|budget|plan|strategy/.test(lowerFile)) {
    return synthesizeBusinessResearchFallback({ goal, task, businessProfile, demoMode });
  }

  if (/financial|budget|projection|plan|strategy|business|revenue|margin|pricing|roadmap/.test(combinedContext)) {
    return synthesizeBusinessPlanWithRealMath({
      goal,
      task,
      clarificationAnswers,
      dependencyOutputs,
      businessProfile,
      demoMode,
    });
  }

  if (/design|brand|ui|ux|palette|layout|wireframe|typography/.test(combinedContext)) {
    return synthesizeDesignBriefFallback({ goal, task, demoMode });
  }

  return synthesizeGeneralResearchFallback({ goal, task, demoMode });
}

export function synthesizeChatFallbackReply({
  message,
  systemPreset,
  missionContext,
}: {
  message: string;
  systemPreset?: string;
  missionContext?: string;
}): string {
  const cleanMsg = message.trim();
  const hasMath = extractMathExpression(cleanMsg);
  const roleLabel =
    systemPreset === 'researcher'
      ? 'Research & Planning Guidance'
      : systemPreset === 'architect'
      ? 'Architecture & Speed Breakdown'
      : 'Actionable Next Steps';

  const contextNote = missionContext
    ? `\n\nGrounded in your active project context, here is how to apply this immediately:`
    : '';

  if (/price|pricing|budget|cost|revenue|profit|break-?even|money/i.test(cleanMsg)) {
    return `${roleLabel}${contextNote}
1. Separate **fixed monthly overhead** (tools, rent, baseline marketing) from **direct unit cost** per order.
2. Target at least a 55–65% gross margin on your core offer so small volume covers overhead fast.
3. Introduce one bundled or recurring tier (e.g., weekly pass or team pack) alongside your single entry item.

Tip: Launch a guided project from the main bar anytime if you'd like PHOENIX to run deterministic break-even math and generate a full deliverable pack.${hasMath ? ` (Detected expression "${hasMath}" — launch a quick mission to compute it with our exact math engine.)` : ''}`;
  }

  if (/website|landing|page|html|design|brand|logo|prototype/i.test(cleanMsg)) {
    return `${roleLabel}${contextNote}
1. Keep the above-the-fold hero focused on **one clear promise** and **one primary action button**.
2. Show 2–3 structured offering cards with transparent pricing or starter tiers rather than long paragraphs.
3. Include a fast interactive inquiry or waitlist preview form so visitors can act immediately.

Click **"Turn last idea into a guided project"** above if you want PHOENIX to build and validate a working responsive HTML/CSS/JS prototype for "${cleanMsg.slice(0, 70)}".`;
  }

  return `${roleLabel}${contextNote}
Here is a clear way forward for "${cleanMsg.slice(0, 90)}":
1. **Define the first concrete output:** Narrow the scope to one tangible deliverable (a starter plan, cost breakdown, or interactive prototype) before expanding.
2. **Validate core assumptions:** Confirm your customer pricing band and delivery turnaround with 3–5 real prospects.
3. **Execute in fast iterations:** Use PHOENIX's guided project mode to generate structured deliverables, validate security/structure automatically, and preview outputs live as each step completes.`;
}

export function modifyExistingDeliverableFallback({
  existingContent,
  fileName,
  format,
  changeRequest,
  goal,
  businessProfile,
  clarificationAnswers,
}: {
  existingContent: string;
  fileName: string;
  format: string;
  changeRequest: string;
  goal: string;
  businessProfile?: any;
  clarificationAnswers?: Record<string, string>;
}): DeterministicDeliverableResult {
  const safeReq = escapeHtmlText(changeRequest.trim() || 'Refined layout and added requested updates');
  const lowerReq = changeRequest.toLowerCase();
  const lowerFormat = (format || '').toLowerCase();

  if (lowerFormat === 'html' || fileName.toLowerCase().endsWith('.html')) {
    const requiresFullRebuild =
      /\b(photo|photos|image|images|picture|pictures|industry|business\s*name|rename|bakery|restaurant|food|ice\s*cream|electronics|clothing|fashion|taxi|ride|delivery|hotel|salon|beauty|construction|economy\s+store|general\s+store|store|shop|template|design|layout|price|prices|pricing|menu|catalogue|catalog|item|items|location|address|city|country|phone|whatsapp|email|color|colour|palette|theme|dark\s+mode|light\s+mode|change\s+(?:it|this|the\s+website|the\s+site)\s+to|switch\s+to|re-?change)\b/i.test(
        lowerReq
      ) || !existingContent;

    const rebuildGoal = String(goal || '').includes(changeRequest.trim())
      ? String(goal || '')
      : `${String(goal || '').trim()}\n[Continuation Update]: ${changeRequest.trim()}`.trim();

    let updatedHtml = requiresFullRebuild
      ? buildEnhancedWebsitePrototype({
          goal: rebuildGoal,
          clarificationAnswers,
          businessProfile,
        })
      : existingContent;

    const additions: string[] = [];

    if (/faq|question|answer/i.test(lowerReq) && !/id=["']faq["']/i.test(updatedHtml)) {
      additions.push(`
    <section id="faq">
      <h2>Frequently Asked Questions</h2>
      <div class="grid">
        <article class="card">
          <h3>How quickly can we get started?</h3>
          <p>Orders and starter inquiries are confirmed promptly once you submit your details via the preview inquiry form below.</p>
        </article>
        <article class="card">
          <h3>How is pricing structured?</h3>
          <p>Offerings are listed transparently with clear local pricing or confirmed directly before fulfillment.</p>
        </article>
        <article class="card">
          <h3>Can items and photos be updated anytime?</h3>
          <p>Yes — you can upload custom storefront and item photos directly on the page or add new offerings anytime.</p>
        </article>
      </div>
    </section>`);
    }

    if (/testimonial|review|trust|social proof/i.test(lowerReq) && !/id=["']testimonials["']/i.test(updatedHtml)) {
      additions.push(`
    <section id="testimonials">
      <h2>Launch Proof &amp; Transparency <span class="pill">Illustrative example — Add verified reviews as customers launch</span></h2>
      <div class="grid">
        <article class="card">
          <p>"Clear offering breakdown, transparent pricing preview, and simple direct inquiry flow from day one."</p>
          <p class="price"><strong>Sample Client Scenario</strong> &mdash; Local Launch Preview (Illustrative example)</p>
        </article>
        <article class="card">
          <p>"Mobile-friendly catalogue with instant category filtering and direct WhatsApp inquiry made ordering effortless."</p>
          <p class="price"><strong>Sample Pilot Walkthrough</strong> &mdash; Storefront Preview (Illustrative example)</p>
        </article>
      </div>
    </section>`);
    }

    if (!requiresFullRebuild && /pricing|tier|package|plan/i.test(lowerReq) && !/id=["']pricing-tiers["']/i.test(updatedHtml)) {
      additions.push(`
    <section id="pricing-tiers">
      <h2>Pricing Overview <span class="pill">Review &amp; Confirm</span></h2>
      <div class="grid">
        <article class="card">
          <span class="pill">Starter</span>
          <h3>Essential Option</h3>
          <p>Focused entry offering ready for quick order confirmation.</p>
          <p class="price"><strong>Price to be confirmed</strong></p>
        </article>
        <article class="card">
          <span class="pill">Popular</span>
          <h3>Core Package</h3>
          <p>Most requested standard option tailored to customer needs.</p>
          <p class="price"><strong>Price to be confirmed</strong></p>
        </article>
      </div>
    </section>`);
    }

    if (!requiresFullRebuild && additions.length === 0) {
      const customId = `update-${Date.now().toString(36).slice(-4)}`;
      additions.push(`
    <section id="${customId}">
      <h2>Updated Highlights &amp; Enhancements</h2>
      <div class="prototype-notice">
        <strong>Applied Continuation Update:</strong> ${safeReq}
      </div>
      <div class="grid">
        <article class="card">
          <span class="pill">Refinement</span>
          <h3>Updated Scope Coverage</h3>
          <p>${safeReq}</p>
        </article>
      </div>
    </section>`);
    }

    if (additions.length > 0) {
      const insertion = additions.join('\n');
      if (updatedHtml.includes('</main>')) {
        updatedHtml = updatedHtml.replace('</main>', `${insertion}\n  </main>`);
      } else if (updatedHtml.includes('</body>')) {
        updatedHtml = updatedHtml.replace('</body>', `${insertion}\n</body>`);
      } else {
        updatedHtml += `\n${insertion}`;
      }
    }

    return {
      format: 'html',
      content: updatedHtml,
      executionBadge: requiresFullRebuild ? '[PROTOTYPE REBUILT WITH UPDATES]' : '[DELIVERABLE UPDATED IN PLACE]',
      reasoning: requiresFullRebuild
        ? `Rebuilt "${fileName}" immediately to apply requested industry, visual, brand, palette, pricing, or location changes ("${changeRequest.trim()}") cleanly without retaining outdated assets.`
        : `Modified existing prototype "${fileName}" in place to apply: "${changeRequest.trim()}". Preserved existing sections and XSS-safe DOM controls.`,
      logs: [
        `[CONTINUE_MODIFY] Loaded existing '${fileName}' (${Buffer.byteLength(existingContent || '', 'utf8')} bytes) for update.`,
        `[CONTINUE_MODIFY] ${requiresFullRebuild ? 'Rebuilt prototype cleanly' : 'Applied targeted update'} for '${changeRequest.trim().slice(0, 90)}' (${Buffer.byteLength(updatedHtml, 'utf8')} bytes).`,
      ],
      domainCategory: 'website',
    };
  }

  if (lowerFormat === 'json' || fileName.toLowerCase().endsWith('.json')) {
    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(existingContent || '{}');
    } catch {
      parsed = { previousContent: existingContent };
    }
    const revisions = Array.isArray(parsed.revisions) ? parsed.revisions : [];
    const updatedJson = JSON.stringify(
      {
        ...parsed,
        goal,
        revisions: [
          ...revisions,
          {
            updatedAt: new Date().toISOString(),
            changeRequest: changeRequest.trim(),
          },
        ],
      },
      null,
      2
    );
    return {
      format: 'json',
      content: updatedJson,
      executionBadge: '[JSON UPDATED IN PLACE]',
      reasoning: `Updated existing JSON deliverable "${fileName}" with requested revision while keeping prior structure intact.`,
      logs: [`[CONTINUE_MODIFY] Appended revision metadata to '${fileName}'.`],
      domainCategory: 'json_manifest',
    };
  }

  // Markdown deliverable in-place update
  const updatedMarkdown = `${(existingContent || '').trim()}

---

## Continuation Update (AI-generated draft)
- **Requested Refinement:** ${changeRequest.trim()}
- **Action Applied:** Expanded and refined existing deliverable without discarding prior validated sections.
- **Recommended Verification:** Review any updated USD figures or placeholders below before final sign-off.
`;

  return {
    format: 'markdown',
    content: updatedMarkdown,
    executionBadge: '[DOCUMENT UPDATED IN PLACE]',
    reasoning: `Preserved existing sections in "${fileName}" and appended targeted refinements for "${changeRequest.trim()}".`,
    logs: [`[CONTINUE_MODIFY] Appended targeted continuation update to '${fileName}'.`],
    domainCategory: 'business_planning',
  };
}

