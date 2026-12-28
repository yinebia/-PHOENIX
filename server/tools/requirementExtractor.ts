/**
 * Deterministic Requirement & Contradiction Extractor
 * Ensures user-supplied details (including country/region and USD currency)
 * are preserved and NEVER falsely reported as missing, while surfacing genuine
 * missing fields and contradictory instructions cleanly.
 */

export interface ExtractedRequirements {
  suppliedInformation: string[];
  missingInformation: string[];
  contradictionsDetected: string[];
  businessName?: string;
  businessType?: string;
  country?: string;
  currency?: string;
  budget?: string;
  targetAudience?: string;
  preferences: string[];
  hasNoCustomersYet: boolean;
  hasProductCatalogue: boolean;
  isWebsiteGoal: boolean;
  isNorthernStyle: boolean;
}

export interface LocalContextInfo {
  country?: string;
  city?: string;
  currencyCode: string;
  currencySymbol: string;
}

export interface WebsitePaletteTokens {
  isDark: boolean;
  requestedColorNames: string[];
  bg: string;
  surface: string;
  surfaceSoft: string;
  border: string;
  text: string;
  muted: string;
  headerBg: string;
  heroBg: string;
  heroInk: string;
  heroMuted: string;
  heroBorder: string;
  heroNoticeBg: string;
  heroNoticeInk: string;
  heroNoticeBorder: string;
  primary: string;
  primaryHover: string;
  primaryInk: string;
  accent: string;
  accentSoft: string;
  badgeBg: string;
  badgeInk: string;
  badgeBorder: string;
  brandMarkBg: string;
  brandMarkInk: string;
  whatsappBg: string;
  whatsappHover: string;
  waCardBg: string;
  waCardBorder: string;
}

export interface UserSuppliedOffering {
  name: string;
  priceText: string | null;
  numericAmount: number | null;
  currencyCode?: string;
  description?: string;
  category: 'signature' | 'subscription';
  isUserSupplied: boolean;
}

export interface WebsiteSpecOverrides {
  explicitDarkMode: boolean;
  requestedColors: string[];
  palette: WebsitePaletteTokens;
  exactLocation?: string;
  streetOrArea?: string;
  city?: string;
  country?: string;
  contactInfo: {
    phone?: string;
    whatsappDigits?: string;
    email?: string;
    links: string[];
    hasAnyContact: boolean;
  };
  pricingOfferings: UserSuppliedOffering[];
  mentionsUnpricedItems: boolean;
  mediaPrefs: {
    wantsRealPhotoSlots: boolean;
    noImageOverlays: boolean;
  };
  luxuryMode: boolean;
}

const KNOWN_COUNTRIES = [
  'Ghana',
  'Nigeria',
  'Kenya',
  'South Africa',
  'United States',
  'USA',
  'United Kingdom',
  'UK',
  'Canada',
  'Germany',
  'France',
  'India',
  'Singapore',
  'Australia',
  'Uganda',
  'Tanzania',
  'Rwanda',
  'Senegal',
  'Cameroon',
  'United Arab Emirates',
  'UAE',
  'Egypt',
  'Morocco',
  'Ethiopia',
  'Brazil',
  'Japan',
  'Mexico',
];

const COUNTRY_TO_CURRENCY_LOCAL: Record<string, string> = {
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
  Mexico: 'MXN',
  'United States': 'USD',
  USA: 'USD',
};

const CURRENCY_SYMBOLS_LOCAL: Record<string, string> = {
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
  MXN: 'MX$',
};

const COUNTRY_CITY_MAP: Array<[RegExp, string, RegExp?]> = [
  [
    /\b(ghana|accra|kumasi|tamale|takoradi|cape\s+coast|bolgatanga|wa|sunyani|ho|koforidua|tema|techiman|obuasi|tarkwa|bawku|navrongo|hohoe|nkawkaw|wenchi|damongo|nalerigu|goaso|dambai|kasoa|winneba|elmina)\b/i,
    'Ghana',
    /\b(bolgatanga|accra|kumasi|tamale|takoradi|cape\s+coast|sunyani|koforidua|tema|techiman|obuasi|tarkwa|bawku|navrongo|hohoe|nkawkaw|wenchi|damongo|nalerigu|goaso|dambai|kasoa|winneba|elmina|wa|ho)\b/i,
  ],
  [
    /\b(nigeria|lagos|abuja|kano|ibadan|port\s+harcourt|enugu|benin\s+city|owerri|calabar|jos|kaduna|abeokuta)\b/i,
    'Nigeria',
    /\b(lagos|abuja|kano|ibadan|port\s+harcourt|enugu|benin\s+city|owerri|calabar|jos|kaduna|abeokuta)\b/i,
  ],
  [/\b(kenya|nairobi|mombasa|kisumu|nakuru|eldoret)\b/i, 'Kenya', /\b(nairobi|mombasa|kisumu|nakuru|eldoret)\b/i],
  [/\b(south\s+africa|johannesburg|cape\s+town|durban|pretoria|bloemfontein|polokwane)\b/i, 'South Africa', /\b(johannesburg|cape\s+town|durban|pretoria|bloemfontein|polokwane)\b/i],
  [/\b(united\s+states|u\.s\.a\.?|usa|new\s+york|san\s+francisco|austin|chicago|los\s+angeles|miami|seattle|boston|atlanta|houston|dallas)\b/i, 'United States', /\b(new\s+york|san\s+francisco|austin|chicago|los\s+angeles|miami|seattle|boston|atlanta|houston|dallas)\b/i],
  [/\b(united\s+kingdom|uk|london|manchester|birmingham|leeds|bristol|edinburgh|glasgow)\b/i, 'United Kingdom', /\b(london|manchester|birmingham|leeds|bristol|edinburgh|glasgow)\b/i],
  [/\b(canada|toronto|vancouver|montreal|ottawa|calgary)\b/i, 'Canada', /\b(toronto|vancouver|montreal|ottawa|calgary)\b/i],
  [/\b(india|mumbai|bengaluru|bangalore|delhi|hyderabad|chennai|pune)\b/i, 'India', /\b(mumbai|bengaluru|bangalore|delhi|hyderabad|chennai|pune)\b/i],
  [/\b(germany|berlin|munich|frankfurt|hamburg)\b/i, 'Germany', /\b(berlin|munich|frankfurt|hamburg)\b/i],
  [/\b(france|paris|lyon|marseille)\b/i, 'France', /\b(paris|lyon|marseille)\b/i],
  [/\b(singapore)\b/i, 'Singapore', /\b(singapore)\b/i],
  [/\b(australia|sydney|melbourne|brisbane|perth)\b/i, 'Australia', /\b(sydney|melbourne|brisbane|perth)\b/i],
  [/\b(uganda|kampala|entebbe)\b/i, 'Uganda', /\b(kampala|entebbe)\b/i],
  [/\b(tanzania|dar\s+es\s+salaam|arusha)\b/i, 'Tanzania', /\b(dar\s+es\s+salaam|arusha)\b/i],
  [/\b(rwanda|kigali)\b/i, 'Rwanda', /\b(kigali)\b/i],
  [/\b(senegal|dakar)\b/i, 'Senegal', /\b(dakar)\b/i],
  [/\b(cameroon|yaounde|douala)\b/i, 'Cameroon', /\b(yaounde|douala)\b/i],
  [/\b(united\s+arab\s+emirates|uae|dubai|abu\s+dhabi)\b/i, 'United Arab Emirates', /\b(dubai|abu\s+dhabi)\b/i],
  [/\b(egypt|cairo|alexandria)\b/i, 'Egypt', /\b(cairo|alexandria)\b/i],
  [/\b(morocco|casablanca|rabat|marrakech)\b/i, 'Morocco', /\b(casablanca|rabat|marrakech)\b/i],
  [/\b(ethiopia|addis\s+ababa)\b/i, 'Ethiopia', /\b(addis\s+ababa)\b/i],
  [/\b(brazil|sao\s+paulo|rio)\b/i, 'Brazil', /\b(sao\s+paulo|rio)\b/i],
  [/\b(japan|tokyo|osaka)\b/i, 'Japan', /\b(tokyo|osaka)\b/i],
];

export function resolveCurrencyForLocation(country?: string, textHint = ''): {
  currencyCode: string;
  currencySymbol: string;
} {
  const combined = `${country || ''} ${textHint || ''}`;

  // Explicit currency mentions take precedence
  if (/\b(GHS|cedis?|gh\s*cedis?)\b|GH₵|₵/i.test(combined)) return { currencyCode: 'GHS', currencySymbol: 'GH₵' };
  if (/\b(NGN|naira)\b|₦/i.test(combined)) return { currencyCode: 'NGN', currencySymbol: '₦' };
  if (/\b(KES|shillings?)\b/i.test(combined)) return { currencyCode: 'KES', currencySymbol: 'KSh' };
  if (/\b(ZAR|rand)\b/i.test(combined)) return { currencyCode: 'ZAR', currencySymbol: 'R' };
  if (/\bEUR\b|€/i.test(combined)) return { currencyCode: 'EUR', currencySymbol: '€' };
  if (/\b(GBP|pounds?|sterling)\b|£/i.test(combined)) return { currencyCode: 'GBP', currencySymbol: '£' };
  if (/\b(INR|rupees?)\b|₹/i.test(combined)) return { currencyCode: 'INR', currencySymbol: '₹' };
  if (/\bCAD\b|CA\$/i.test(combined)) return { currencyCode: 'CAD', currencySymbol: 'CA$' };
  if (/\bAUD\b|A\$/i.test(combined)) return { currencyCode: 'AUD', currencySymbol: 'A$' };
  if (/\bUGX\b/i.test(combined)) return { currencyCode: 'UGX', currencySymbol: 'USh' };
  if (/\bTZS\b/i.test(combined)) return { currencyCode: 'TZS', currencySymbol: 'TSh' };
  if (/\bRWF\b/i.test(combined)) return { currencyCode: 'RWF', currencySymbol: 'RF' };
  if (/\bXOF\b/i.test(combined)) return { currencyCode: 'XOF', currencySymbol: 'CFA' };
  if (/\bAED\b/i.test(combined)) return { currencyCode: 'AED', currencySymbol: 'AED ' };

  if (country) {
    const normalizedKey = Object.keys(COUNTRY_TO_CURRENCY_LOCAL).find(
      (k) => k.toLowerCase() === country.trim().toLowerCase()
    );
    if (normalizedKey) {
      const code = COUNTRY_TO_CURRENCY_LOCAL[normalizedKey];
      return { currencyCode: code, currencySymbol: CURRENCY_SYMBOLS_LOCAL[code] || `${code} ` };
    }
  }

  return { currencyCode: 'USD', currencySymbol: '$' };
}

export function splitUpdateSegmentsNewestFirst(rawText: string): string[] {
  const text = String(rawText || '').trim();
  if (!text) return [];
  const parts = text
    .split(/(?=\[(?:Continuation Update|Update|Revision|Correction|User Update Instruction)\]\s*:)/i)
    .map((p) =>
      p
        .replace(/^\[(?:Continuation Update|Update|Revision|Correction|User Update Instruction)\]\s*:\s*/i, '')
        .trim()
    )
    .filter(Boolean);
  if (parts.length <= 1) return parts;
  return parts.reverse();
}

export function extractLatestInstructionSlice(rawText: string): string {
  const segments = splitUpdateSegmentsNewestFirst(rawText);
  return segments[0] || String(rawText || '').trim();
}

export function stripNegatedAndReplacedClauses(text: string): string {
  return String(text || '')
    .replace(
      /\b(?:re-?change|change|switch|convert|turn|transform)\s+(?:the\s+|this\s+|my\s+|our\s+|it\s+)?(?:[a-z0-9\s-]{0,28}?\s+)?from\s+[^.!?\n,;]+?(?=\s+(?:to|into)\b)/gi,
      ' change '
    )
    .replace(
      /\b(?:instead\s+of|rather\s+than|not\s+(?:a|an|the)?|never|no\s+longer|don'?t\s+(?:use|make|keep)|remove\s+(?:the\s+|old\s+)?)\s+[a-z0-9&\s-]{2,36}?(?=\s*(?:,|;|with\b|to\b|into\b|\band\b|$|\n|\.|!|\?))/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractIndustrySwitchTargetPhrase(text: string): string | null {
  const m = String(text || '').match(
    /\b(?:re-?change|change|switch|convert|turn|transform|make|update|set)\s+(?:the\s+|this\s+|my\s+|our\s+|it\s+|this\s+website\s+|the\s+website\s+)?(?:(?:[a-z0-9-]+\s+){0,3})?(?:website|site|prototype|page|template|industry|business|company|store|shop|it)\s*(?:from\s+[^.!?\n]+?\s+)?(?:to|into)\s+([^.!?\n]+)/i
  );
  if (!m?.[1]) return null;
  const target = m[1].trim();
  if (
    /^(?:pink|cream|warm\s+cream|terracotta|rose|blue|green|sage|mint|gold|amber|yellow|peach|coral|lavender|purple|burgundy|brown|dark|light|#[0-9a-f]{3,6})\b/i.test(
      target
    )
  ) {
    return null;
  }
  return target;
}

function extractLocationFromSingleSlice(sourceSlice: string): {
  streetOrArea?: string;
  city?: string;
  country?: string;
} {
  const slice = String(sourceSlice || '').trim();
  if (!slice) return {};
  let country: string | undefined;
  let city: string | undefined;

  for (const [regex, mappedCountry, cityRegex] of COUNTRY_CITY_MAP) {
    if (regex.test(slice)) {
      country = mappedCountry;
      if (cityRegex) {
        const cm = slice.match(cityRegex);
        if (cm?.[1]) {
          city = cm[1]
            .split(/\s+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ');
        }
      }
      break;
    }
  }

  if (!country) {
    for (const c of KNOWN_COUNTRIES) {
      const escaped = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(slice)) {
        country = c;
        break;
      }
    }
  }

  let streetOrArea: string | undefined;
  const streetPatterns = [
    /\b(?:on|at|along|near|located\s+(?:at|on)|address(?:\s+(?:is|to))?\s*:?)\s+([A-Z0-9][A-Za-z0-9'\-.\s]{1,42}?\b(?:Street|St\.?|Road|Rd\.?|Avenue|Ave\.?|Lane|Ln\.?|Drive|Dr\.?|Boulevard|Blvd\.?|Close|Crescent|Way|Junction|Square|Plaza|Estate|Quarter|Highway)\b)/,
    /\b([A-Z][A-Za-z0-9'\-]+(?:\s+[A-Z0-9][A-Za-z0-9'\-]+){0,3}\s+(?:Street|Road|Avenue|Lane|Drive|Boulevard|Close|Crescent|Junction|Estate|Highway))\b/,
  ];
  for (const rx of streetPatterns) {
    const m = slice.match(rx);
    if (m?.[1]) {
      const cleanedStreet = m[1].replace(/^[\s,.;:]+|[\s,.;:]+$/g, '').trim();
      if (cleanedStreet.length >= 4 && cleanedStreet.length <= 64) {
        streetOrArea = cleanedStreet;
        break;
      }
    }
  }

  if (!city) {
    const cityCommaCountry = slice.match(
      /,\s*([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+)?)\s*,\s*(?:Ghana|Nigeria|Kenya|South Africa|United States|USA|United Kingdom|UK|Canada|Uganda|Tanzania|Rwanda)\b/
    );
    if (cityCommaCountry?.[1] && cityCommaCountry[1].toLowerCase() !== (streetOrArea || '').toLowerCase()) {
      city = cityCommaCountry[1].trim();
    } else {
      const inCityCountry = slice.match(
        /\b(?:in|to|around|across|serving)\s+([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+)?)\s*,\s*(?:Ghana|Nigeria|Kenya|South Africa|United States|USA|United Kingdom|UK|Canada|Uganda|Tanzania|Rwanda)\b/
      );
      if (inCityCountry?.[1]) {
        city = inCityCountry[1].trim();
      }
    }
  }

  return { streetOrArea, city, country };
}

export function extractExactLocationParts(
  rawText: string,
  clarificationAnswers?: Record<string, string>,
  businessProfile?: any
): {
  streetOrArea?: string;
  city?: string;
  country?: string;
  exactLocation?: string;
} {
  const answersJoined = clarificationAnswers
    ? Object.values(clarificationAnswers)
        .filter(Boolean)
        .join(' | ')
    : '';
  const profileStreet =
    typeof businessProfile?.streetAddress === 'string' && businessProfile.streetAddress.trim()
      ? businessProfile.streetAddress.trim()
      : undefined;
  const profileCity =
    typeof businessProfile?.city === 'string' && businessProfile.city.trim()
      ? businessProfile.city.trim()
      : undefined;
  const profileCountry =
    typeof businessProfile?.country === 'string' && businessProfile.country.trim()
      ? businessProfile.country.trim()
      : undefined;

  const segments = splitUpdateSegmentsNewestFirst(rawText);
  const updateSegments = segments.length > 1 ? segments.slice(0, -1) : [];

  let updateStreet: string | undefined;
  let updateCity: string | undefined;
  let updateCountry: string | undefined;

  // Check newest continuation/update directives FIRST so a city/street/country change overrides old businessProfile
  for (const seg of updateSegments) {
    const parsed = extractLocationFromSingleSlice(seg);
    if (!updateCountry && parsed.country) updateCountry = parsed.country;
    if (!updateCity && parsed.city) updateCity = parsed.city;
    if (!updateStreet && parsed.streetOrArea) updateStreet = parsed.streetOrArea;
  }

  const baseText = segments[segments.length - 1] || rawText || '';
  const baseParsed = extractLocationFromSingleSlice(`${baseText} ${answersJoined}`);

  const country = updateCountry || profileCountry || baseParsed.country;
  const city = updateCity || profileCity || baseParsed.city;
  const streetOrArea = updateStreet || profileStreet || baseParsed.streetOrArea;

  const parts: string[] = [];
  const pushUnique = (val?: string) => {
    if (!val) return;
    const trimmed = val.trim();
    if (!trimmed) return;
    const low = trimmed.toLowerCase();
    if (!parts.some((p) => p.toLowerCase() === low || p.toLowerCase().includes(low))) {
      parts.push(trimmed);
    }
  };
  pushUnique(streetOrArea);
  pushUnique(city);
  pushUnique(country);

  return {
    streetOrArea,
    city,
    country,
    exactLocation: parts.length > 0 ? parts.join(', ') : undefined,
  };
}

export function detectLocalContext(
  goal: string,
  clarificationAnswers?: Record<string, string>,
  businessProfile?: any
): LocalContextInfo {
  const answersJoined = clarificationAnswers
    ? Object.values(clarificationAnswers).join(' ')
    : '';
  const exactLoc = extractExactLocationParts(goal, clarificationAnswers, businessProfile);
  const combined = `${exactLoc.country || ''} ${exactLoc.city || ''} ${goal || ''} ${answersJoined}`;

  if (businessProfile?.currencyCode && businessProfile?.currencySymbol) {
    return {
      country: exactLoc.country,
      city: exactLoc.city,
      currencyCode: String(businessProfile.currencyCode),
      currencySymbol: String(businessProfile.currencySymbol),
    };
  }

  const resolvedCurr = resolveCurrencyForLocation(exactLoc.country, combined);
  return {
    country: exactLoc.country,
    city: exactLoc.city,
    currencyCode: resolvedCurr.currencyCode,
    currencySymbol: resolvedCurr.currencySymbol,
  };
}

const CANONICAL_INDUSTRY_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:ice\s*cream|gelato|sorbet|frozen\s+yogurt|sundae|paletas?|scoop\s+shop)\b/i, 'Ice Cream Shop'],
  [/\b(?:bakery|bakeshop|bake\s+shop|custom\s+cakes?|pastry|pastries|cupcakes?|croissants?|bakes?|baking|confectionery)\b/i, 'Bakery & Pastry Business'],
  [/\b(?:coffee\s+shop|cafe|espresso\s+bar)\b/i, 'Coffee Shop & Cafe'],
  [/\b(?:catering|meal\s+prep)\b/i, 'Catering Service'],
  [/\b(?:restaurant|bistro|eatery|diner|food\s+truck|food\s+(?:business|store|shop|service|delivery|brand)|grill|kitchen|meals?|dishes)\b/i, 'Restaurant & Food Service'],
  [/\b(?:electronics?(?:\s+(?:shop|store))?|smartphones?|mobile\s+phones?|phone\s+shop|laptops?|computers?|televisions?|smart\s*tv|tv\s+shop|gadgets?|appliances?|tech\s+(?:store|shop))\b/i, 'Electronics & Tech Store'],
  [/\b(?:tailor(?:ing)?|fashion|clothing|clothes|apparel|boutique|smocks?|fugu|textiles?|footwear|handbags?)\b/i, 'Fashion & Apparel Brand'],
  [/\b(?:barber|hair\s+salon|braiding|beauty\s+salon|nail\s+salon|skincare|spa)\b/i, 'Beauty & Hair Salon'],
  [/\b(?:construction|contractor|building\s+(?:company|firm|services?)|civil\s+engineering|renovation|architecture|roofing|masonry)\b/i, 'Construction & Building Company'],
  [/\b(?:hotel|resort|guesthouse|guest\s+house|lodge|motel|hostel|hospitality|bed\s+and\s+breakfast)\b/i, 'Hotel & Hospitality'],
  [/\b(?:car\s*wash|auto\s*detailing|mobile\s+detailing|vehicle\s+detailing)\b/i, 'Mobile Auto Detailing Service'],
  [/\b(?:airport\s+transfer|airport\s+shuttle)\b/i, 'Taxi & Airport Transfer Service'],
  [/\b(?:taxi|cab|ride[-\s]?hail(?:ing)?|chauffeur|private\s+hire\s+car)\b/i, 'Taxi Service'],
  [/\b(?:cleaning\s+(?:service|business|company)|house\s+cleaning|janitorial)\b/i, 'Cleaning Service'],
  [/\b(?:laundry|dry\s+cleaning)\b/i, 'Laundry Service'],
  [/\b(?:courier|logistics|dispatch|freight|parcel\s+delivery|package\s+delivery|delivery\s+(?:company|service|business|fleet|app|rider|driver))\b/i, 'Delivery & Logistics Service'],
  [/\b(?:plumbing|electrician|electrical|handyman|appliance\s+repair|carpentry)\b/i, 'Home Repair & Trade Service'],
  [/\b(?:tutoring|coaching|training\s+(?:center|academy)|online\s+courses?)\b/i, 'Tutoring & Coaching Service'],
  [/\b(?:real\s+estate|property\s+management|rentals?)\b/i, 'Real Estate Service'],
  [/\b(?:fitness|gym|personal\s+trainer|yoga|pilates)\b/i, 'Fitness & Wellness Studio'],
  [/\b(?:pharmacy|clinic|dental|healthcare|telemedicine)\b/i, 'Healthcare & Clinic Service'],
  [/\b(?:recruit(?:ment|ing)|staffing\s+agency|talent\s+group|hr\s+agency)\b/i, 'Recruitment & Talent Agency'],
  [/\b(?:economy\s+store|general\s+store|grocery(?:\s+store)?|supermarket|mini[-\s]?mart|provision\s+store|variety\s+store|discount\s+store|department\s+store|e-?commerce|online\s+store|retail\s+(?:shop|store)|general\s+merchandise|(?:my|a|an|the)\s+(?:store|shop))\b/i, 'Retail & Economy Store'],
];

function toTitleCaseBrand(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((w) => {
      if (/^[A-Z0-9&'\-]{2,}$/.test(w)) return w;
      if (/^(?:and|of|the|for|in|at|by|on)$/i.test(w)) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ')
    .replace(/^(?:and|of|the|for|in|at|by|on)\b/i, (m) => m.charAt(0).toUpperCase() + m.slice(1));
}

export function isInvalidExtractedBrandName(cand: string): boolean {
  const c = cand.trim().toLowerCase();
  if (!c || c.length < 2 || c.length > 48) return true;
  if (
    /^(?:a|an|the|my|our|your|this|that)\s+(?:business|website|company|taxi|bakery|salon|shop|store|service|landing\s+page)$/i.test(
      c
    )
  ) {
    return true;
  }
  if (
    /^(?:my\s+business|your\s+business|small\s+business|new\s+business|starter\s+website|landing\s+page|taxi\s+business|taxi\s+service|local\s+business|phoenix|website|site|homepage|webpage|company|business|service|luxury|luxurious|quality|premium|high[-\s]?end|modern|responsive|prototype|pink|warm\s+cream|terracotta|rose\s*gold|real\s+camera\s+photos|photo\s+slots)$/i.test(
      c
    )
  ) {
    return true;
  }
  if (/^(?:a|an|the)?\s*(?:luxury|luxurious|quality|premium|high[-\s]?end|modern|responsive)\s+(?:website|site|prototype|storefront|landing\s+page|business)$/i.test(c)) {
    return true;
  }
  if (/\b(?:i\s+want|help\s+me|build\s+a|create\s+a|website\s+for|street|road|avenue)\b/i.test(c)) return true;
  if (KNOWN_COUNTRIES.some((kc) => kc.toLowerCase() === c)) return true;
  if (/^(?:accra|kumasi|tamale|bolgatanga|lagos|abuja|nairobi|london|new\s+york|cape\s+town|dubai)$/i.test(c)) {
    return true;
  }
  return false;
}

export function cleanExtractedIndustryLabel(raw: string): string | undefined {
  let cleaned = String(raw || '')
    .replace(/^(?:i(?:'m|\s+am)?\s+(?:starting|opening|launching|running|building|creating)\s+)/i, '')
    .replace(/^(?:it'?s\s+|we\s+are\s+|my\s+(?:business|company)\s+is\s+|for\s+)/i, '')
    .replace(/^(?:a|an|the|my|our)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .trim();
  if (!cleaned || cleaned.length < 3 || cleaned.length > 52) return undefined;
  if (
    /\b(?:company\s+name\s+is|business\s+name\s+is|brand\s+name\s+is|called|named|i\s+want\s+to|help\s+me|build\s+(?:a|me)|create\s+(?:a|me)|please|what\s+should|how\s+do)\b/i.test(
      cleaned
    )
  ) {
    return undefined;
  }
  if (cleaned.split(/\s+/).length > 5) return undefined;
  if (/^(?:my\s+business|business|startup|company|website|starter\s+website|prototype)$/i.test(cleaned)) {
    return undefined;
  }
  return toTitleCaseBrand(cleaned);
}

function extractCleanBusinessIdentityFromSlice(rawSlice: string): {
  businessName?: string;
  businessType?: string;
} {
  const g = String(rawSlice || '').trim();
  if (!g) return {};

  let businessName: string | undefined;
  if (/northern\s+style/i.test(g)) {
    businessName = 'Northern Style';
  } else {
    const cleanBrandCapture = (raw: string): string => {
      let s = raw
        .replace(/^["'\s:]+|["'\s]+$/g, '')
        .split(
          /\s*(?:[,.;!?\n]|\b(?:and\s+(?:it|we|i|the|a|an|our|my|use|sell|keep|include|add|make|update|change|set)|which|that|who|using|offering|selling|featuring|with\s+(?:a|an|the|pink|warm|cream|terracotta|rose|dark|light|blue|green|sage|mint|gold|peach|lavender|purple|burgundy|brown|colors?|palette|theme|prices?|real|photos?|images?|template|layout|luxury|luxurious|quality|premium|high[-\s]?end|animated|moving)|located\s+(?:in|at|on)|based\s+in|operating\s+in|on\s+[A-Z0-9][A-Za-z0-9'\-\s]+(?:Street|Road|Avenue|Lane|Drive)|in\s+(?:Ghana|Nigeria|Kenya|South Africa|Accra|Kumasi|Tamale|Bolgatanga|Lagos|Abuja|Nairobi|London|Dubai|New York|USA|UK|Canada)|a\s+[a-z]+\s+(?:business|service|company|shop|store|salon|studio|cafe|bakery|restaurant)|for\s+(?:my|a|an|the))\b)/i
        )[0]
        .trim();
      s = s.replace(/^(?:called|named|is|the|to|as)\s+/i, '').trim();
      const words = s.split(/\s+/).filter(Boolean).slice(0, 5);
      const joined = words.join(' ');
      return joined ? toTitleCaseBrand(joined) : '';
    };

    const explicitNamePatterns = [
      /\b(?:re-?name|rename)\s+(?:it|this|the\s+(?:website|site|web\s*site|page|homepage|business|company|brand|store|shop))?\s*(?:to|as)\s+["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,5})["']?/i,
      /\b(?:change|update|set)\s+(?:the\s+|my\s+|our\s+)?(?:business|company|brand|venture|startup|shop|store|website|site|web\s*site|page|homepage)\s+name\s+(?:from\s+[^.!?\n]+?\s+)?to\s+["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,5})["']?/i,
      /\bname\s+of\s+(?:the\s+|my\s+|our\s+)?(?:website|site|web\s*site|page|homepage|business|company|brand|shop|store|project)\s+(?:is|will\s+be|should\s+be|:)\s*["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,5})["']?/i,
      /\b(?:my\s+|the\s+|our\s+|new\s+)?(?:company|business|brand|venture|startup|shop|store|agency|salon|studio|cafe|bakery|pastry\s+shop|restaurant|group|website|site|web\s*site|page|homepage|platform|domain|storefront)\s+name\s+(?:is|will\s+be|should\s+be|to|:)\s*["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,5})["']?/i,
      /\b(?:[Ww]ebsite|[Ss]ite|[Ww]eb\s*[Ss]ite|[Pp]age|[Hh]omepage|[Bb]usiness|[Cc]ompany|[Bb]rand|[Ss]hop|[Ss]tore)\s+[Nn]ame\s+["']?([A-Z][A-Za-z0-9&'’\-]*(?:\s+(?:&|and|of|the|[A-Z][A-Za-z0-9&'’\-]*)){0,4})["']?/,
      /\b(?:website|site|web\s*site|page|homepage)\s+(?:is\s+)?(?:called|named)\s+["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,5})["']?/i,
      /\b(?:called|named)\s+["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,5})["']?/i,
      /\bbrand\s*(?:name)?\s*(?:is|to|:)\s*["']?([A-Za-z0-9&'’\-]+(?:\s+[A-Za-z0-9&'’\-]+){0,4})["']?/i,
    ];
    for (const rx of explicitNamePatterns) {
      const m = g.match(rx);
      if (m?.[1]) {
        const cand = cleanBrandCapture(m[1]);
        if (cand && !isInvalidExtractedBrandName(cand)) {
          businessName = cand;
          break;
        }
      }
    }

    if (!businessName) {
      const forProperNounMatch = g.match(
        /\b(?:website|site|landing\s+page|homepage|storefront|app|plan|budget|profile|business|company|branding)\s+for\s+["']?([A-Z][A-Za-z0-9&'’\-]+(?:\s+[A-Z0-9&][A-Za-z0-9&'’\-]+){0,4})["']?(?=\s*(?:,|on\s+|at\s+|in\s+|with\s+|using\s+|:|—|-|\(|$|\band\b|\ba\b|\ban\b|\bwhich\b|\bthat\b))/
      );
      const commaIntroProperNounMatch = g.match(
        /^\s*["']?([A-Z][A-Za-z0-9&'’\-]+(?:\s+[A-Z][A-Za-z0-9&'’\-]+){0,3})["']?\s*,\s*(?:a|an)\s+[a-z][a-z\s-]{2,36}(?:business|company|service|shop|studio|bakery|cafe|salon)\b/
      );
      const titledEntityMatch = g.match(
        /\b([A-Z][A-Za-z0-9'’\-]+(?:\s+[A-Z][A-Za-z0-9'’\-]+){1,3}\s+(?:Group|Bakery|Pastries|Cakes|Kitchen|Studio|Salon|Enterprises|Ventures|Foods|Motors|Services|Boutique|Clinic|Academy|Hub))\b/
      );
      const rawCandidate =
        forProperNounMatch?.[1]?.trim() ||
        commaIntroProperNounMatch?.[1]?.trim() ||
        titledEntityMatch?.[1]?.trim();
      if (rawCandidate) {
        const cand = cleanBrandCapture(rawCandidate);
        if (cand && !isInvalidExtractedBrandName(cand)) {
          businessName = cand;
        }
      }
    }
  }

  let businessType: string | undefined;
  const textWithoutNameClause = g.replace(
    /\b(?:my\s+|the\s+|our\s+|new\s+)?(?:company|business|brand|store|shop|website|site|web\s*site|page|homepage|platform|domain|storefront)\s+name\s+(?:is|to|:)\s*[^,.;!\n]+|\b(?:called|named|re-?name(?:d)?\s+(?:it|this|to)?)\s+[^,.;!\n]+/gi,
    ' '
  );
  const targetSwitchPhrase = extractIndustrySwitchTargetPhrase(textWithoutNameClause);
  const scanSources = [
    targetSwitchPhrase,
    stripNegatedAndReplacedClauses(textWithoutNameClause),
    stripNegatedAndReplacedClauses(g),
  ].filter((s): s is string => Boolean(s && s.trim()));

  for (const src of scanSources) {
    for (const [pattern, canonicalLabel] of CANONICAL_INDUSTRY_PATTERNS) {
      if (pattern.test(src)) {
        businessType = canonicalLabel;
        break;
      }
    }
    if (businessType) break;
  }

  if (!businessType) {
    const typeMatch =
      textWithoutNameClause.match(
        /\b(?:a|an)\s+([a-z][a-z0-9\s-]{1,28}?\s+(?:business|company|service|services|shop|store|cafe|bakery|restaurant|salon|studio|clinic|fleet|agency|brand|firm|farm))\b/i
      ) ||
      textWithoutNameClause.match(
        /\b(?:starting|launching|opening|running|building)\s+(?:a|an|my)?\s*([a-z][a-z0-9\s-]{1,28}?\s+(?:business|company|service|services|shop|store|cafe|bakery|restaurant|salon|studio|clinic|fleet|agency|brand|firm|farm))\b/i
      );
    if (typeMatch?.[1]) {
      const cleaned = cleanExtractedIndustryLabel(typeMatch[1]);
      if (cleaned && (!businessName || cleaned.toLowerCase() !== businessName.toLowerCase())) {
        businessType = cleaned;
      }
    }
  }

  return { businessName, businessType };
}

export function extractCleanBusinessIdentity(rawText: string): {
  businessName?: string;
  businessType?: string;
} {
  const segments = splitUpdateSegmentsNewestFirst(rawText);
  if (segments.length === 0) return {};

  let businessName: string | undefined;
  let businessType: string | undefined;

  for (const seg of segments) {
    const parsed = extractCleanBusinessIdentityFromSlice(seg);
    if (!businessName && parsed.businessName) businessName = parsed.businessName;
    if (!businessType && parsed.businessType) businessType = parsed.businessType;
    if (businessName && businessType) break;
  }

  return { businessName, businessType };
}

export function extractUpdateOnlyIdentity(rawText: string): {
  businessName?: string;
  businessType?: string;
} {
  const segments = splitUpdateSegmentsNewestFirst(rawText);
  if (segments.length <= 1) return {};
  let businessName: string | undefined;
  let businessType: string | undefined;
  for (const seg of segments.slice(0, -1)) {
    const parsed = extractCleanBusinessIdentityFromSlice(seg);
    if (!businessName && parsed.businessName) businessName = parsed.businessName;
    if (!businessType && parsed.businessType) businessType = parsed.businessType;
    if (businessName && businessType) break;
  }
  return { businessName, businessType };
}

interface ColorFamilySpec {
  key: string;
  label: string;
  regex: RegExp;
  bg: string;
  surfaceSoft: string;
  border: string;
  text: string;
  muted: string;
  heroBg: string;
  primary: string;
  primaryHover: string;
  primaryInk: string;
  accent: string;
  accentSoft: string;
  badgeBg: string;
  badgeInk: string;
  badgeBorder: string;
  brandMarkBg: string;
}

const COLOR_FAMILY_SPECS: ColorFamilySpec[] = [
  {
    key: 'pink',
    label: 'Pink',
    regex: /\b(?:soft\s+pink|pastel\s+pink|dusty\s+pink|hot\s+pink|blush(?:\s+pink)?|pink)\b/i,
    bg: '#fdf2f6',
    surfaceSoft: '#fce7f0',
    border: '#f3cad9',
    text: '#3b1526',
    muted: '#6e3b52',
    heroBg: 'linear-gradient(135deg, #fff6f9 0%, #fce7f0 58%, #fadbe7 100%)',
    primary: '#be3b6e',
    primaryHover: '#9f2c59',
    primaryInk: '#ffffff',
    accent: '#db6b92',
    accentSoft: 'rgba(190, 59, 110, 0.12)',
    badgeBg: '#fce7f3',
    badgeInk: '#831843',
    badgeBorder: '#f5b8d1',
    brandMarkBg: 'linear-gradient(135deg, #be3b6e 0%, #e17499 100%)',
  },
  {
    key: 'warm cream',
    label: 'Warm Cream',
    regex: /\b(?:warm\s+cream|cream|ivory|off[-\s]?white|linen|oatmeal)\b/i,
    bg: '#fdf8f1',
    surfaceSoft: '#f8efe2',
    border: '#e9d8c3',
    text: '#322217',
    muted: '#665040',
    heroBg: 'linear-gradient(135deg, #fffcf7 0%, #f9efe1 60%, #f4e4cf 100%)',
    primary: '#9a5430',
    primaryHover: '#7d4123',
    primaryInk: '#ffffff',
    accent: '#c27b52',
    accentSoft: 'rgba(154, 84, 48, 0.11)',
    badgeBg: '#faeedc',
    badgeInk: '#783f1c',
    badgeBorder: '#e5caa8',
    brandMarkBg: 'linear-gradient(135deg, #b0633b 0%, #d49468 100%)',
  },
  {
    key: 'terracotta',
    label: 'Terracotta',
    regex: /\b(?:terracotta|clay|burnt\s+sienna|rust)\b/i,
    bg: '#fdf6f2',
    surfaceSoft: '#fae8df',
    border: '#ebc9b9',
    text: '#381d15',
    muted: '#6c4335',
    heroBg: 'linear-gradient(135deg, #fff9f5 0%, #fbece4 58%, #f6dcd0 100%)',
    primary: '#b84c32',
    primaryHover: '#983b25',
    primaryInk: '#ffffff',
    accent: '#cf6d50',
    accentSoft: 'rgba(184, 76, 50, 0.12)',
    badgeBg: '#fce9e1',
    badgeInk: '#8a321c',
    badgeBorder: '#eebfae',
    brandMarkBg: 'linear-gradient(135deg, #b84c32 0%, #d97a5f 100%)',
  },
  {
    key: 'rose-gold',
    label: 'Rose Gold',
    regex: /\b(?:rose[-\s]?gold)\b/i,
    bg: '#fcf5f4',
    surfaceSoft: '#f9e9e7',
    border: '#ebd0cc',
    text: '#381f22',
    muted: '#6b474b',
    heroBg: 'linear-gradient(135deg, #fff9f8 0%, #faeae7 58%, #f3d9d4 100%)',
    primary: '#a6575c',
    primaryHover: '#8a4448',
    primaryInk: '#ffffff',
    accent: '#c9867d',
    accentSoft: 'rgba(166, 87, 92, 0.12)',
    badgeBg: '#faebe9',
    badgeInk: '#7f3c41',
    badgeBorder: '#e8c2be',
    brandMarkBg: 'linear-gradient(135deg, #a6575c 0%, #d49b90 100%)',
  },
  {
    key: 'sage',
    label: 'Sage & Mint',
    regex: /\b(?:sage|mint|emerald|forest\s+green|olive|green)\b/i,
    bg: '#f4faf6',
    surfaceSoft: '#e6f4ec',
    border: '#c7e5d4',
    text: '#102a1e',
    muted: '#3c5d4c',
    heroBg: 'linear-gradient(135deg, #f9fdfb 0%, #eaf6ef 58%, #dcf0e4 100%)',
    primary: '#0f766e',
    primaryHover: '#115e59',
    primaryInk: '#ffffff',
    accent: '#15803d',
    accentSoft: 'rgba(15, 118, 110, 0.11)',
    badgeBg: '#e6f7ef',
    badgeInk: '#065f46',
    badgeBorder: '#a7e3c9',
    brandMarkBg: 'linear-gradient(135deg, #0f766e 0%, #22a07a 100%)',
  },
  {
    key: 'peach',
    label: 'Peach & Coral',
    regex: /\b(?:peach|coral|apricot|salmon)\b/i,
    bg: '#fff7f3',
    surfaceSoft: '#ffebe2',
    border: '#f7d1c0',
    text: '#381f16',
    muted: '#6c4637',
    heroBg: 'linear-gradient(135deg, #fffaf7 0%, #ffede4 58%, #ffe0d1 100%)',
    primary: '#c85038',
    primaryHover: '#a93f29',
    primaryInk: '#ffffff',
    accent: '#e27b5c',
    accentSoft: 'rgba(200, 80, 56, 0.12)',
    badgeBg: '#ffece4',
    badgeInk: '#943521',
    badgeBorder: '#f6c2ad',
    brandMarkBg: 'linear-gradient(135deg, #c85038 0%, #eb8a6c 100%)',
  },
  {
    key: 'gold',
    label: 'Warm Gold',
    regex: /\b(?:gold|amber|honey|yellow|mustard)\b/i,
    bg: '#fffcf3',
    surfaceSoft: '#fef4da',
    border: '#f3dfab',
    text: '#2d200a',
    muted: '#614b26',
    heroBg: 'linear-gradient(135deg, #fffdf7 0%, #fef6de 58%, #fcecc4 100%)',
    primary: '#b45309',
    primaryHover: '#92400e',
    primaryInk: '#ffffff',
    accent: '#d97706',
    accentSoft: 'rgba(180, 83, 9, 0.12)',
    badgeBg: '#fef3c7',
    badgeInk: '#92400e',
    badgeBorder: '#fcd34d',
    brandMarkBg: 'linear-gradient(135deg, #b45309 0%, #e59a1a 100%)',
  },
  {
    key: 'blue',
    label: 'Blue & Sky',
    regex: /\b(?:sky\s+blue|royal\s+blue|cobalt|navy|teal|turquoise|blue)\b/i,
    bg: '#f5f9ff',
    surfaceSoft: '#e8f1ff',
    border: '#cbdcf7',
    text: '#0f213d',
    muted: '#3e5678',
    heroBg: 'linear-gradient(135deg, #fafcff 0%, #ebf3ff 58%, #dceaff 100%)',
    primary: '#1d4ed8',
    primaryHover: '#1e40af',
    primaryInk: '#ffffff',
    accent: '#0284c7',
    accentSoft: 'rgba(29, 78, 216, 0.11)',
    badgeBg: '#e8f1ff',
    badgeInk: '#1e3a8a',
    badgeBorder: '#bfdbfe',
    brandMarkBg: 'linear-gradient(135deg, #1d4ed8 0%, #0ea5e9 100%)',
  },
  {
    key: 'lavender',
    label: 'Lavender & Plum',
    regex: /\b(?:lavender|lilac|plum|violet|purple|mauve)\b/i,
    bg: '#faf6fe',
    surfaceSoft: '#f2e8fc',
    border: '#dfd0f5',
    text: '#2a1642',
    muted: '#573d75',
    heroBg: 'linear-gradient(135deg, #fcfaff 0%, #f3eafd 58%, #e9dbfa 100%)',
    primary: '#7e22ce',
    primaryHover: '#6b21a8',
    primaryInk: '#ffffff',
    accent: '#a855f7',
    accentSoft: 'rgba(126, 34, 206, 0.11)',
    badgeBg: '#f3e8ff',
    badgeInk: '#581c87',
    badgeBorder: '#d8b4fe',
    brandMarkBg: 'linear-gradient(135deg, #7e22ce 0%, #b46ef7 100%)',
  },
  {
    key: 'burgundy',
    label: 'Burgundy & Wine',
    regex: /\b(?:burgundy|wine|maroon|berry|crimson)\b/i,
    bg: '#fcf5f7',
    surfaceSoft: '#f9e6eb',
    border: '#ebd0d7',
    text: '#36131c',
    muted: '#6b3845',
    heroBg: 'linear-gradient(135deg, #fff9fa 0%, #fae8ed 58%, #f3d6de 100%)',
    primary: '#9f1239',
    primaryHover: '#881337',
    primaryInk: '#ffffff',
    accent: '#be123c',
    accentSoft: 'rgba(159, 18, 57, 0.12)',
    badgeBg: '#ffe4e6',
    badgeInk: '#881337',
    badgeBorder: '#fecdd3',
    brandMarkBg: 'linear-gradient(135deg, #9f1239 0%, #d44d6b 100%)',
  },
  {
    key: 'brown',
    label: 'Cocoa & Mocha',
    regex: /\b(?:chocolate|cocoa|mocha|espresso|brown|caramel|taupe|beige|sand)\b/i,
    bg: '#faf6f2',
    surfaceSoft: '#f2e9e0',
    border: '#e2d2c3',
    text: '#2d1c12',
    muted: '#614737',
    heroBg: 'linear-gradient(135deg, #fffcf9 0%, #f5ece3 58%, #ecded0 100%)',
    primary: '#7c4a2d',
    primaryHover: '#613821',
    primaryInk: '#ffffff',
    accent: '#a46b46',
    accentSoft: 'rgba(124, 74, 45, 0.12)',
    badgeBg: '#f4eae1',
    badgeInk: '#5c331c',
    badgeBorder: '#dec6b2',
    brandMarkBg: 'linear-gradient(135deg, #7c4a2d 0%, #b37852 100%)',
  },
];

export function resolveWebsitePalette(
  rawText: string,
  explicitDarkMode: boolean,
  luxuryMode = false
): WebsitePaletteTokens {
  const textLower = String(rawText || '').toLowerCase();
  const colorScanText = textLower.replace(/\bice[-\s]+cream\b/g, ' ');
  const matchedSpecs: ColorFamilySpec[] = [];
  const textWithoutRoseGold = colorScanText.replace(/\brose[-\s]?gold\b/g, ' ');
  for (const spec of COLOR_FAMILY_SPECS) {
    const scanTarget = spec.key === 'gold' ? textWithoutRoseGold : colorScanText;
    if (spec.regex.test(scanTarget)) {
      matchedSpecs.push(spec);
    }
  }
  const hexMatches = Array.from(new Set(String(rawText || '').match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) || []));
  const requestedColorNames = [
    ...matchedSpecs.map((s) => s.label),
    ...hexMatches,
  ];
  if (requestedColorNames.length === 0 && /\b(?:white|bright|light\s+theme|light\s+mode)\b/i.test(textLower)) {
    requestedColorNames.push('Clean White');
  }

  if (explicitDarkMode) {
    const accentHex = hexMatches[0] || matchedSpecs[0]?.accent || (luxuryMode ? '#d4af37' : '#f59e0b');
    const primaryHex = hexMatches[0] || matchedSpecs[0]?.primary || (luxuryMode ? '#c59b27' : '#d97706');
    return {
      isDark: true,
      requestedColorNames: requestedColorNames.length > 0 ? requestedColorNames : [luxuryMode ? 'Luxury Dark' : 'Dark Theme'],
      bg: luxuryMode ? '#0b0a09' : '#0b0e17',
      surface: luxuryMode ? '#141210' : '#141926',
      surfaceSoft: luxuryMode ? '#1d1915' : '#1c2233',
      border: luxuryMode ? '#332b20' : '#2c354c',
      text: '#f8fafc',
      muted: luxuryMode ? '#d6cfc4' : '#cbd5e1',
      headerBg: luxuryMode ? 'rgba(11, 10, 9, 0.92)' : 'rgba(11, 14, 23, 0.94)',
      heroBg: luxuryMode ? 'linear-gradient(135deg, #110f0d 0%, #1c1813 100%)' : 'linear-gradient(135deg, #111626 0%, #1b2236 100%)',
      heroInk: '#f8fafc',
      heroMuted: luxuryMode ? '#d6cfc4' : '#cbd5e1',
      heroBorder: luxuryMode ? 'rgba(212, 175, 55, 0.28)' : 'rgba(255, 255, 255, 0.14)',
      heroNoticeBg: 'rgba(255, 255, 255, 0.06)',
      heroNoticeInk: '#fde68a',
      heroNoticeBorder: 'rgba(251, 191, 36, 0.35)',
      primary: primaryHex,
      primaryHover: accentHex,
      primaryInk: luxuryMode ? '#0b0a09' : '#ffffff',
      accent: accentHex,
      accentSoft: 'rgba(245, 158, 11, 0.16)',
      badgeBg: 'rgba(251, 191, 36, 0.16)',
      badgeInk: '#fde68a',
      badgeBorder: 'rgba(251, 191, 36, 0.42)',
      brandMarkBg: `linear-gradient(135deg, ${primaryHex} 0%, ${accentHex} 100%)`,
      brandMarkInk: luxuryMode ? '#0b0a09' : '#ffffff',
      whatsappBg: '#059669',
      whatsappHover: '#047857',
      waCardBg: 'linear-gradient(180deg, #132524 0%, #141926 100%)',
      waCardBorder: '#234c43',
    };
  }

  // Blend multi-color requests cleanly while keeping light backgrounds and >= 4.5:1 text contrast
  const primarySpec = matchedSpecs.find((s) => s.key === 'terracotta') || matchedSpecs[0];
  const baseBgSpec = matchedSpecs.find((s) => s.key === 'warm cream') || matchedSpecs.find((s) => s.key === 'pink') || matchedSpecs[0];
  const accentSpec = matchedSpecs.find((s) => s.key === 'rose-gold') || matchedSpecs[1] || primarySpec;
  const pinkSpec = matchedSpecs.find((s) => s.key === 'pink');

  if (!primarySpec && hexMatches.length === 0) {
    if (luxuryMode) {
      // Luxury Editorial Alabaster & Brushed Gold default palette
      return {
        isDark: false,
        requestedColorNames: requestedColorNames.length > 0 ? requestedColorNames : ['Luxury Alabaster & Brass'],
        bg: '#faf8f4',
        surface: '#ffffff',
        surfaceSoft: '#f3eee4',
        border: '#e5dccb',
        text: '#1c1814',
        muted: '#5e5347',
        headerBg: 'rgba(250, 248, 244, 0.92)',
        heroBg: 'linear-gradient(135deg, #fbf9f5 0%, #f3ece0 100%)',
        heroInk: '#1c1814',
        heroMuted: '#5e5347',
        heroBorder: '#dfd3be',
        heroNoticeBg: '#f6f1e7',
        heroNoticeInk: '#6b4f1d',
        heroNoticeBorder: '#dcc9a3',
        primary: '#1f1b18',
        primaryHover: '#352e28',
        primaryInk: '#faf8f4',
        accent: '#b0883c',
        accentSoft: 'rgba(176, 136, 60, 0.14)',
        badgeBg: '#f5efe2',
        badgeInk: '#6b4f1d',
        badgeBorder: '#dfd0af',
        brandMarkBg: 'linear-gradient(135deg, #1f1b18 0%, #8c6a2b 100%)',
        brandMarkInk: '#faf8f4',
        whatsappBg: '#059669',
        whatsappHover: '#047857',
        waCardBg: 'linear-gradient(180deg, #f7f4ed 0%, #ffffff 100%)',
        waCardBorder: '#e2d7c2',
      };
    }
    // Clean default LIGHT theme — never unrequested dark/black backgrounds
    return {
      isDark: false,
      requestedColorNames: [],
      bg: '#f8fafc',
      surface: '#ffffff',
      surfaceSoft: '#f1f5f9',
      border: '#e2e8f0',
      text: '#0f172a',
      muted: '#475569',
      headerBg: 'rgba(255, 255, 255, 0.94)',
      heroBg: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 58%, #fef3c7 100%)',
      heroInk: '#0f172a',
      heroMuted: '#475569',
      heroBorder: '#e2e8f0',
      heroNoticeBg: '#fffbeb',
      heroNoticeInk: '#78350f',
      heroNoticeBorder: '#fde68a',
      primary: '#b45309',
      primaryHover: '#92400e',
      primaryInk: '#ffffff',
      accent: '#d97706',
      accentSoft: 'rgba(217, 119, 6, 0.12)',
      badgeBg: '#fef3c7',
      badgeInk: '#92400e',
      badgeBorder: '#fcd34d',
      brandMarkBg: 'linear-gradient(135deg, #b45309 0%, #d97706 100%)',
      brandMarkInk: '#ffffff',
      whatsappBg: '#059669',
      whatsappHover: '#047857',
      waCardBg: 'linear-gradient(180deg, #ecfdf5 0%, #ffffff 100%)',
      waCardBorder: '#a7f3d0',
    };
  }

  const chosenBg = baseBgSpec?.bg || '#fdf8f5';
  const chosenSurfaceSoft = pinkSpec?.surfaceSoft || baseBgSpec?.surfaceSoft || primarySpec?.surfaceSoft || '#fce7f0';
  const chosenBorder = accentSpec?.border || primarySpec?.border || '#ead2cc';
  const chosenText = primarySpec?.text || baseBgSpec?.text || '#381d18';
  const chosenMuted = primarySpec?.muted || baseBgSpec?.muted || '#6b443a';
  const chosenPrimary = primarySpec?.primary || hexMatches[0] || '#b84c32';
  const chosenPrimaryHover = primarySpec?.primaryHover || '#983b25';
  const chosenAccent = accentSpec?.accent || hexMatches[1] || primarySpec?.accent || '#c9867d';
  const chosenHeroBg =
    pinkSpec && baseBgSpec && pinkSpec !== baseBgSpec
      ? `linear-gradient(135deg, ${baseBgSpec.bg} 0%, ${pinkSpec.surfaceSoft} 56%, ${accentSpec?.surfaceSoft || pinkSpec.surfaceSoft} 100%)`
      : baseBgSpec?.heroBg || primarySpec?.heroBg || 'linear-gradient(135deg, #fffaf6 0%, #fce7f0 100%)';

  return {
    isDark: false,
    requestedColorNames,
    bg: chosenBg,
    surface: '#ffffff',
    surfaceSoft: chosenSurfaceSoft,
    border: chosenBorder,
    text: chosenText,
    muted: chosenMuted,
    headerBg: 'rgba(255, 252, 250, 0.94)',
    heroBg: chosenHeroBg,
    heroInk: chosenText,
    heroMuted: chosenMuted,
    heroBorder: chosenBorder,
    heroNoticeBg: chosenSurfaceSoft,
    heroNoticeInk: chosenText,
    heroNoticeBorder: chosenBorder,
    primary: chosenPrimary,
    primaryHover: chosenPrimaryHover,
    primaryInk: '#ffffff',
    accent: chosenAccent,
    accentSoft: primarySpec?.accentSoft || 'rgba(184, 76, 50, 0.12)',
    badgeBg: pinkSpec?.badgeBg || primarySpec?.badgeBg || '#fce7f3',
    badgeInk: pinkSpec?.badgeInk || primarySpec?.badgeInk || chosenText,
    badgeBorder: pinkSpec?.badgeBorder || primarySpec?.badgeBorder || chosenBorder,
    brandMarkBg: `linear-gradient(135deg, ${chosenPrimary} 0%, ${chosenAccent} 100%)`,
    brandMarkInk: '#ffffff',
    whatsappBg: chosenPrimary,
    whatsappHover: chosenPrimaryHover,
    waCardBg: `linear-gradient(180deg, ${chosenSurfaceSoft} 0%, #ffffff 100%)`,
    waCardBorder: chosenBorder,
  };
}

export function extractUserPricingOfferings(
  rawText: string,
  currencyCode: string,
  currencySymbol: string
): { offerings: UserSuppliedOffering[]; mentionsUnpricedItems: boolean } {
  const source = String(rawText || '').trim();
  if (!source) return { offerings: [], mentionsUnpricedItems: false };

  const segments = splitUpdateSegmentsNewestFirst(source);
  const orderedSegments = segments.length > 0 ? segments : [source];
  const latestIndustry = orderedSegments[0]
    ? extractCleanBusinessIdentityFromSlice(orderedSegments[0]).businessType
    : undefined;

  const offerings: UserSuppliedOffering[] = [];
  const seenNames = new Set<string>();
  let mentionsUnpricedItems = false;

  const pushOffering = (
    rawName: string,
    priceText: string | null,
    numericAmount: number | null
  ) => {
    let cleanName = rawName
      .replace(/^(?:we\s+(?:sell|offer|bake|make|have|provide)|i\s+(?:sell|offer|bake|make|have|provide)|items?(?:\s+are|\s+include)?|menu(?:\s+includes?)?|packages?(?:\s+are|\s+include)?|products?(?:\s+are|\s+include)?|services?(?:\s+are|\s+include)?|update|change|set|and|with|also|plus|including|like|such\s+as)\s+/i, '')
      .replace(/\b(?:price\s+(?:of|for)|cost\s+(?:of|for))\s+/i, '')
      .replace(/^[\s\-–—:•*,]+|[\s\-–—:•*,]+$/g, '')
      .trim();
    if (!cleanName || cleanName.length < 2 || cleanName.length > 64) return;
    if (/^(?:price|prices|pricing|budget|ghs|usd|cedis?|total|shipping|delivery|contact|whatsapp|email|it|them)$/i.test(cleanName)) {
      return;
    }
    const words = cleanName.split(/\s+/);
    if (words.length > 8) {
      cleanName = words.slice(-4).join(' ');
    }
    const key = cleanName.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);
    const isSub = /\b(weekly|monthly|plan|subscription|retainer|membership|pass|catering|corporate|full[-\s]?day)\b/i.test(
      cleanName
    );
    offerings.push({
      name: toTitleCaseBrand(cleanName),
      priceText,
      numericAmount,
      currencyCode: priceText ? currencyCode : undefined,
      category: isSub ? 'subscription' : 'signature',
      isUserSupplied: true,
    });
  };

  for (let idx = 0; idx < orderedSegments.length; idx += 1) {
    const seg = orderedSegments[idx];
    // If the user switched industry in a newer segment, never carry old-industry offerings forward
    if (idx > 0 && latestIndustry) {
      const segIndustry = extractCleanBusinessIdentityFromSlice(seg).businessType;
      if (segIndustry && segIndustry !== latestIndustry) {
        break;
      }
    }

    // Strip phone numbers and startup budget clauses so they are never mistaken for product prices
    const sanitized = seg
      .replace(/\+\d[\d\s\-()]{6,18}\d/g, ' ')
      .replace(/\b(?:budget(?:\s+is|\s+of)?|capital(?:\s+of)?|start(?:ing)?\s+with)\s+[^,.;!\n]+/gi, ' ');

    if (
      /\b(?:price\s+to\s+be\s+confirmed|to\s+be\s+confirmed|price\s+tbd|tbc|ask\s+for\s+price|custom\s+quote|without\s+(?:a\s+)?price)\b/i.test(
        seg
      )
    ) {
      mentionsUnpricedItems = true;
    }

    // Pattern 1: "<Item Name> -/:/at/for/is/to (GHS/₵/$ 120 or 120 GHS)"
    const priceToken =
      '(?:(?:GH₵|GHS|US\\$|USD|NGN|KES|ZAR|GBP|EUR|₵|\\$|€|£|₦)\\s*\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?\\s*(?:GHS|USD|NGN|KES|ZAR|GBP|EUR|cedis?|gh\\s*cedis?|₵|dollars?|pounds?|euros?))';
    const pricedItemRx = new RegExp(
      `([A-Za-z][A-Za-z0-9&'\\-/\\s]{1,42}?)\\s*(?:[-–—:=]|\\bat\\b|\\bfor\\b|\\bis\\b|\\bto\\b|\\()?\\s*(${priceToken})\\)?`,
      'gi'
    );
    let m: RegExpExecArray | null;
    while ((m = pricedItemRx.exec(sanitized)) !== null) {
      const rawName = (m[1] || '').trim();
      const rawPrice = (m[2] || '').replace(/[,.;:]+$/g, '').trim();
      if (/\b(?:budget|phone|whatsapp|number|street|located|website|color|palette|photo)\b/i.test(rawName)) {
        continue;
      }
      const numMatch = rawPrice.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
      const numVal = numMatch ? Number(numMatch[1]) : null;
      if (rawName && rawPrice) {
        const formattedPrice = /\b(?:GHS|USD|NGN|KES|ZAR|GBP|EUR|cedis?)\b|GH₵|₵|\$|€|£|₦/i.test(rawPrice)
          ? rawPrice.replace(/\s+/g, ' ').replace(/[,.;:]+$/g, '').trim()
          : `${currencySymbol}${rawPrice}`;
        pushOffering(rawName, formattedPrice, Number.isFinite(numVal) ? numVal : null);
      }
    }

    // Pattern 2: "<Item Name> (price to be confirmed / ask for price / tbc / custom quote)"
    const unpricedItemRx =
      /([A-Za-z][A-Za-z0-9&'\-/\s]{1,42}?)\s*(?:\(|[-–—:])\s*(?:price\s+to\s+be\s+confirmed|to\s+be\s+confirmed|price\s+tbd|tbc|ask\s+for\s+price|custom\s+quote|price\s+on\s+request)\)?/gi;
    while ((m = unpricedItemRx.exec(sanitized)) !== null) {
      mentionsUnpricedItems = true;
      pushOffering((m[1] || '').trim(), null, null);
    }

    // Pattern 3: Items listed in explicit menu/items/products/services clauses without prices
    const listClauseRx = /\b(?:we\s+(?:sell|offer|make|bake|provide)|menu(?:\s+includes?)?|items?(?:\s+include)?|products?(?:\s+include)?|offerings?(?:\s+include)?|services?(?:\s+include)?)\s*[:\-]?\s*([^\n.;!?]+)/gi;
    while ((m = listClauseRx.exec(sanitized)) !== null) {
      const chunk = (m[1] || '').trim();
      const parts = chunk.split(/\s*(?:,|&|\band\b)\s*/i);
      for (const part of parts) {
        const cleanedPart = part.replace(/\([^)]*\)/g, '').trim();
        if (!cleanedPart || /\d/.test(cleanedPart) || cleanedPart.length < 3 || cleanedPart.length > 40) continue;
        if (/\b(?:price|color|theme|street|photo|whatsapp|email|ghana|bolgatanga)\b/i.test(cleanedPart)) continue;
        if (!seenNames.has(cleanedPart.toLowerCase())) {
          pushOffering(cleanedPart, null, null);
        }
      }
    }
  }

  return { offerings: offerings.slice(0, 8), mentionsUnpricedItems };
}

export function extractWebsiteSpecOverrides(
  rawText: string,
  clarificationAnswers?: Record<string, string>,
  businessProfile?: any
): WebsiteSpecOverrides {
  const answersText = clarificationAnswers
    ? Object.entries(clarificationAnswers)
        .filter(([, v]) => v && v.trim())
        .map(([q, a]) => `${q}: ${a.trim()}`)
        .join(' | ')
    : '';
  const profileExtras = businessProfile
    ? [
        businessProfile.ideaSummary,
        businessProfile.businessName,
        businessProfile.businessType,
        businessProfile.country,
        businessProfile.city,
        businessProfile.streetAddress,
        businessProfile.phone,
        businessProfile.whatsapp,
        businessProfile.email,
        businessProfile.colorPalette,
        ...(Array.isArray(businessProfile.specificQuestions)
          ? businessProfile.specificQuestions.map((q: any) => `${q.question || ''}: ${q.answer || ''}`)
          : []),
      ]
        .filter(Boolean)
        .join(' | ')
    : '';
  const combined = `${rawText || ''}\n${answersText}\n${profileExtras}`.trim();
  const combinedLower = combined.toLowerCase();

  // 1. Strict Dark Mode & Latest Color Override Gate: scan newest update segments first
  const segmentsNewestFirst = splitUpdateSegmentsNewestFirst(rawText);
  const darkRx = /\b(dark\s+mode|dark\s+theme|dark\s+background|black\s+background|night\s+theme|midnight\s+theme|obsidian\s+theme|use\s+dark\s+colors?)\b/i;
  const lightRx = /\b(?:no|never|avoid|without|don'?t\s+use|not)\s+(?:a\s+)?dark\s*(?:mode|theme|background|colors?)?\b|\blight\s+(?:mode|theme|background)\b/i;

  let explicitDarkMode = false;
  let themeDecided = false;
  for (const seg of [...segmentsNewestFirst, answersText, profileExtras].filter(Boolean)) {
    const cleanSeg = stripNegatedAndReplacedClauses(seg);
    if (darkRx.test(cleanSeg) && !lightRx.test(cleanSeg)) {
      explicitDarkMode = true;
      themeDecided = true;
      break;
    }
    if (lightRx.test(cleanSeg)) {
      explicitDarkMode = false;
      themeDecided = true;
      break;
    }
  }
  if (!themeDecided) {
    explicitDarkMode = Boolean(darkRx.test(combinedLower) && !lightRx.test(combinedLower));
  }

  let latestPaletteSource = '';
  for (const seg of [...segmentsNewestFirst, answersText, String(businessProfile?.colorPalette || '')].filter(Boolean)) {
    const cleanSeg = stripNegatedAndReplacedClauses(seg);
    const hasColorMatch =
      COLOR_FAMILY_SPECS.some((spec) => spec.regex.test(cleanSeg)) ||
      /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/.test(cleanSeg) ||
      /\b(?:white|bright|light\s+theme|light\s+mode|dark\s+theme|dark\s+mode|elevated\s+fresh\s+theme)\b/i.test(cleanSeg);
    if (hasColorMatch) {
      latestPaletteSource = /\belevated\s+fresh\s+theme\b/i.test(cleanSeg) && !COLOR_FAMILY_SPECS.some((s) => s.regex.test(cleanSeg))
        ? 'sage and clean white'
        : cleanSeg;
      break;
    }
  }
  const luxuryRx =
    /\b(luxur(?:y|ious)|high[-\s]?end|upscale|premium|boutique|bespoke|opulent|prestige|refined|editorial|signature\s+quality|very\s+good\s+(?:condition|quality)|quality\s+website)\b/i;
  const antiLuxuryRx = /\b(?:no\s+luxury|simple\s+basic|barebones|plain\s+text)\b/i;
  const luxuryMode = Boolean(
    [...segmentsNewestFirst, answersText, profileExtras].some((seg) => {
      const cleanSeg = stripNegatedAndReplacedClauses(seg);
      return luxuryRx.test(cleanSeg) && !antiLuxuryRx.test(cleanSeg);
    })
  );

  const palette = resolveWebsitePalette(latestPaletteSource || combined, explicitDarkMode, luxuryMode);

  // 2. Exact Location (street, city, country)
  const exactLoc = extractExactLocationParts(rawText, clarificationAnswers, businessProfile);
  const curr = resolveCurrencyForLocation(
    exactLoc.country,
    `${segmentsNewestFirst[0] || ''} ${exactLoc.country || ''} ${combined}`
  );

  // 3. Exact Contact & Links (only what user supplied — zero fabrication)
  const explicitPhoneMatch =
    (typeof businessProfile?.phone === 'string' && businessProfile.phone.trim()) ||
    (typeof businessProfile?.whatsapp === 'string' && businessProfile.whatsapp.trim()) ||
    combined.match(/(?:\+\d{1,3}[\s\-]?(?:\d[\s\-]?){7,13}\d|\b0\d{2}[\s\-]?\d{3}[\s\-]?\d{4}\b)/)?.[0]?.trim();
  const phone = explicitPhoneMatch ? explicitPhoneMatch.replace(/\s+/g, ' ').trim() : undefined;
  const rawDigits = phone ? phone.replace(/[^0-9]/g, '') : '';
  const normalizedWaDigits =
    rawDigits.length >= 8 && rawDigits.length <= 15
      ? rawDigits.startsWith('0') && rawDigits.length === 10 && exactLoc.country === 'Ghana'
        ? `233${rawDigits.slice(1)}`
        : rawDigits
      : undefined;
  const emailMatch =
    (typeof businessProfile?.email === 'string' && businessProfile.email.trim()) ||
    combined.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/)?.[0]?.trim();
  const email = emailMatch && !/\.example$/i.test(emailMatch) ? emailMatch : undefined;

  const links = Array.from(
    new Set(
      (combined.match(/https?:\/\/[^\s"'<>)\]]+/gi) || []).filter(
        (u) => !/(?:localhost|127\.0\.0\.1|unsplash\.com|pexels\.com|pixabay\.com|picsum\.photos)/i.test(u)
      )
    )
  ).slice(0, 5);

  // 4. Exact Pricing & Offerings (respect newest update slice first)
  const pricingSource =
    segmentsNewestFirst.length > 1
      ? rawText
      : [answersText, rawText].filter(Boolean).join('\n') || combined;
  const pricingRes = extractUserPricingOfferings(pricingSource, curr.currencyCode, curr.currencySymbol);

  // 5. Media & Image Overlay Preferences
  const latestMediaSlice = `${segmentsNewestFirst[0] || ''} ${combined}`.toLowerCase();
  const wantsRealPhotoSlots =
    /\b(real\s+(?:camera\s+)?photos?|camera\s+photos?|photo\s+slots?|upload\s+(?:my|our|own|real)\s+photos?|own\s+photos?|actual\s+photos?|no\s+ai[- ]generated\s+(?:images?|photos?|art(?:work)?)|do\s+not\s+(?:use|generate)\s+ai\s+(?:images?|photos?)|without\s+ai\s+(?:images?|photos?)|clean\s+photo\s+(?:frames?|slots?))\b/i.test(
      segmentsNewestFirst.length > 1 ? segmentsNewestFirst[0].toLowerCase() : latestMediaSlice
    );
  const noImageOverlays =
    wantsRealPhotoSlots ||
    /\b(no\s+(?:captions?|text|labels?|badges?|overlays?)\s+(?:on|over)\s+(?:images?|photos?)|no\s+image\s+overlays?|no\s+text\s+over\s+(?:images?|photos?))\b/i.test(
      combinedLower
    );

  return {
    explicitDarkMode,
    requestedColors: palette.requestedColorNames,
    palette,
    exactLocation: exactLoc.exactLocation,
    streetOrArea: exactLoc.streetOrArea,
    city: exactLoc.city,
    country: exactLoc.country,
    contactInfo: {
      phone,
      whatsappDigits: normalizedWaDigits,
      email,
      links,
      hasAnyContact: Boolean(phone || email || links.length > 0),
    },
    pricingOfferings: pricingRes.offerings,
    mentionsUnpricedItems: pricingRes.mentionsUnpricedItems,
    mediaPrefs: {
      wantsRealPhotoSlots,
      noImageOverlays,
    },
    luxuryMode,
  };
}

export function extractSuppliedRequirements(
  goal: string,
  clarificationAnswers?: Record<string, string>,
  businessProfile?: any
): ExtractedRequirements {
  const g = (goal || '').trim();
  const answersJoined = clarificationAnswers
    ? Object.entries(clarificationAnswers)
        .filter(([, v]) => v && v.trim().length > 0)
        .map(([q, v]) => `${q}: ${v.trim()}`)
        .join(' | ')
    : '';
  const profileParts = businessProfile
    ? [
        businessProfile.businessType,
        businessProfile.businessName,
        businessProfile.country,
        businessProfile.city,
        businessProfile.budget,
        businessProfile.targetCustomers,
        businessProfile.assetsAndSkills,
        businessProfile.timeline,
        ...(Array.isArray(businessProfile.specificQuestions)
          ? businessProfile.specificQuestions.map((q: any) => `${q.question}: ${q.answer}`)
          : []),
      ]
        .filter(Boolean)
        .join(' | ')
    : '';
  const combined = `${g} ${answersJoined} ${profileParts}`;
  const combinedLower = combined.toLowerCase();

  const suppliedInformation: string[] = [];
  const contradictionsDetected: string[] = [];
  const missingInformation: string[] = [];

  const isNorthernStyle = /northern\s+style/i.test(combined);
  const isWebsiteGoal =
    Boolean(businessProfile?.businessType) ||
    /\b(website|landing page|prototype|storefront|web app|catalogue|catalog|homepage)\b/i.test(
      combined
    );
  const hasProductCatalogue = /\b(catalogue|catalog|products?|pricing|tiers?|ice\s*cream|gelato|sorbet|restaurant|cafe|coffee|bakery|menu|clothing|fashion|apparel|boutique|smocks?|fugu|electronics?|smartphones?|phones?|laptops?|televisions?|store|shop)\b/i.test(
    combined
  );

  const localCtx = detectLocalContext(g, clarificationAnswers, businessProfile);

  const retainedBizTypeMatch = g.match(/-\s*Business Type:\s*([^\n]+)/i);
  const retainedBizNameMatch = g.match(/-\s*Business Name:\s*([^\n]+)/i);
  const retainedLocationMatch = g.match(/-\s*Target Location:\s*([^\n]+)/i);
  const retainedBudgetMatch = g.match(/-\s*Starting Budget:\s*([^\n]+)/i);
  const retainedAudienceMatch = g.match(/-\s*Target Customers:\s*([^\n]+)/i);
  const retainedPrefsMatch = g.match(/-\s*Preferences:\s*([^\n]+)/i);
  const retainedConstraintsMatch = g.match(/-\s*Constraints:\s*([^\n]+)/i);
  const retainedProofMatch = g.match(/-\s*Customer Proof Safeguard:\s*([^\n]+)/i);

  const hasNoCustomersYet =
    Boolean(retainedProofMatch) ||
    /\b(?:no\s+customers(?:\s+or\s+reviews)?\s+yet|don'?t\s+have\s+(?:any\s+)?customers|have\s+no\s+customers|haven'?t\s+had\s+(?:any\s+)?customers|zero\s+customers)\b/i.test(
      combinedLower
    );

  const preferences: string[] = [];
  if (retainedPrefsMatch?.[1]) {
    for (const part of retainedPrefsMatch[1].split(/[,;]/)) {
      const cleaned = part.trim();
      if (cleaned && !preferences.includes(cleaned)) preferences.push(cleaned);
    }
  }
  if (/\bbooking\s+(?:request\s+)?form|appointment\s+booking|request\s+a\s+booking\b/i.test(combinedLower)) {
    if (!preferences.some((p) => /booking/i.test(p))) preferences.push('booking request form');
  }
  if (/\bcontact\s+form|quote\s+form\b/i.test(combinedLower)) {
    if (!preferences.some((p) => /contact|quote/i.test(p))) preferences.push('contact / quote form');
  }

  const parsedIdentity = extractCleanBusinessIdentity(g);
  const updateOnlyIdentity = extractUpdateOnlyIdentity(g);
  const rawProfileType =
    typeof businessProfile?.businessType === 'string' && businessProfile.businessType.trim()
      ? cleanExtractedIndustryLabel(businessProfile.businessType.trim()) ||
        extractCleanBusinessIdentity(businessProfile.businessType).businessType ||
        businessProfile.businessType.trim()
      : undefined;
  const businessType: string | undefined =
    updateOnlyIdentity.businessType ||
    rawProfileType ||
    (retainedBizTypeMatch?.[1]?.trim() ? cleanExtractedIndustryLabel(retainedBizTypeMatch[1].trim()) || retainedBizTypeMatch[1].trim() : undefined) ||
    parsedIdentity.businessType;

  const rawProfileName =
    typeof businessProfile?.businessName === 'string' && businessProfile.businessName.trim()
      ? businessProfile.businessName.trim()
      : undefined;
  const industrySwitchedInGoal = Boolean(
    updateOnlyIdentity.businessType &&
      rawProfileType &&
      updateOnlyIdentity.businessType.toLowerCase() !== rawProfileType.toLowerCase()
  );
  const oldNameLooksIndustryTied = Boolean(
    rawProfileName &&
      /\b(taxi|cab|ride|shuttle|transfer|bakery|pastry|bakes|cake|ice\s*cream|gelato|scoop|salon|barber|motors|auto|construction|builders|hotel|resort|restaurant|grill|kitchen|store|shop|boutique)\b/i.test(
        rawProfileName
      )
  );
  const businessName: string | undefined =
    updateOnlyIdentity.businessName ||
    (industrySwitchedInGoal && oldNameLooksIndustryTied ? undefined : rawProfileName) ||
    (industrySwitchedInGoal ? undefined : retainedBizNameMatch?.[1]?.trim()) ||
    (isNorthernStyle ? 'Northern Style' : parsedIdentity.businessName);

  const budgetValue =
    businessProfile?.budget !== undefined && String(businessProfile.budget).trim().length > 0
      ? String(businessProfile.budget).trim()
      : retainedBudgetMatch?.[1]?.trim();

  const targetAudienceValue =
    (typeof businessProfile?.targetCustomers === 'string' && businessProfile.targetCustomers.trim()) ||
    retainedAudienceMatch?.[1]?.trim() ||
    undefined;

  const assumedFieldsSet = new Set<string>(
    Array.isArray(businessProfile?.assumedFields) ? businessProfile.assumedFields : []
  );
  const assumedTag = (...keys: string[]) =>
    keys.some((k) => assumedFieldsSet.has(k)) ? ' (Estimated projection — auto-filled starter default)' : '';

  if (businessType) {
    suppliedInformation.push(`Business Type: ${businessType}`);
  }
  if (businessName) {
    suppliedInformation.push(`Business Name: ${businessName}`);
  }

  const exactLoc = extractExactLocationParts(g, clarificationAnswers, businessProfile);
  if (exactLoc.exactLocation) {
    suppliedInformation.push(`Target Location: ${exactLoc.exactLocation}${assumedTag('country', 'city')}`);
  } else if (localCtx.country) {
    suppliedInformation.push(
      `Target Location: ${localCtx.city ? `${localCtx.city}, ` : ''}${localCtx.country}${assumedTag('country', 'city')}`
    );
  } else if (retainedLocationMatch?.[1]) {
    suppliedInformation.push(`Target Location: ${retainedLocationMatch[1].trim()}`);
  }

  if (budgetValue) {
    suppliedInformation.push(`Starting Budget (${localCtx.currencyCode}): ${budgetValue}${assumedTag('budget')}`);
  }
  if (targetAudienceValue) {
    suppliedInformation.push(`Target Customers: ${targetAudienceValue}${assumedTag('targetCustomers')}`);
  }
  if (businessProfile?.assetsAndSkills) {
    suppliedInformation.push(`Assets & Skills: ${String(businessProfile.assetsAndSkills).trim()}${assumedTag('assetsAndSkills')}`);
  }
  if (businessProfile?.timeline) {
    suppliedInformation.push(`Launch Timeline: ${String(businessProfile.timeline).trim()}${assumedTag('timeline')}`);
  }
  if (preferences.length > 0) {
    suppliedInformation.push(`Website & Feature Preferences: ${preferences.join(', ')}`);
  }
  if (retainedConstraintsMatch?.[1]) {
    suppliedInformation.push(`User Constraints: ${retainedConstraintsMatch[1].trim()}`);
  }
  if (hasNoCustomersYet) {
    suppliedInformation.push(
      'Customer Proof Safeguard: No customers or reviews yet (use sample work, demonstrations, founder intro, and launch offer only)'
    );
  }

  if (clarificationAnswers) {
    for (const [q, a] of Object.entries(clarificationAnswers)) {
      if (a && a.trim()) {
        suppliedInformation.push(`Operator Clarification (${q.slice(0, 48)}): ${a.trim()}`);
      }
    }
  }

  // Currency detection — uses user's local currency when known, otherwise USD ($)
  const currency: string = localCtx.currencyCode;
  suppliedInformation.push(`Pricing Currency: ${currency} (${localCtx.currencySymbol})`);

  // Website sections & functional scope detection
  const requestedSections: string[] = [];
  if (/\bhomepage|hero\b/i.test(combinedLower)) requestedSections.push('homepage');
  if (/\bcatalogue|catalog|menu\b/i.test(combinedLower)) requestedSections.push('product catalogue');
  if (/\bcategory filters?|filtering\b/i.test(combinedLower)) requestedSections.push('category filters');
  if (/\bpricing tiers?|pricing\b/i.test(combinedLower)) requestedSections.push('pricing tiers');
  if (/\babout\b/i.test(combinedLower)) requestedSections.push('about section');
  if (/\bcontact\b/i.test(combinedLower)) requestedSections.push('contact section');
  if (/\bbooking\s+(?:request\s+)?form|booking\b/i.test(combinedLower)) requestedSections.push('booking request form');
  if (/\bwhatsapp|wa\.me\b/i.test(combinedLower)) requestedSections.push('WhatsApp link workflow');
  if (/\binquiry|order form\b/i.test(combinedLower)) requestedSections.push('customer inquiry process');
  if (/\brecruitment\b/i.test(combinedLower)) requestedSections.push('recruitment business workflow');
  if (/\bwaitlist\b/i.test(combinedLower)) requestedSections.push('waitlist signup prototype');

  if (requestedSections.length > 0) {
    suppliedInformation.push(`Requested Features/Sections: ${requestedSections.join(', ')}`);
  }

  // Target audience detection
  if (!targetAudienceValue && /\btarget audience|for\s+(customers|shoppers|developers|agencies|founders|students|youth|women|men|businesses|companies|car\s+owners|passengers|commuters|travelers)\b/i.test(combined)) {
    const audMatch = combined.match(/\bfor\s+([A-Za-z0-9\s-]{3,35})(?:[.,;]|$)/i);
    if (audMatch && audMatch[1] && !/my business/i.test(audMatch[1])) {
      suppliedInformation.push(`Target Audience / Focus: ${audMatch[1].trim()}`);
    }
  }

  // Domain / Offerings
  const domainMatches = combined.match(/\b(taxi|cab|ride[-\s]?hailing|transport|fleet|chauffeur|airport\s+transfer|fashion|clothing|smocks|fugu|textiles|accessories|recruitment|developer tool|saas|tailoring|bakery|coffee|catering|restaurant|cafe|salon|barber|beauty|spa|cleaning|detailing|automotive|car\s*wash|landscaping|tutoring|agriculture|delivery|logistics|real\s+estate|fitness|gym)\b/gi);
  if (domainMatches && domainMatches.length > 0) {
    const uniqueDomains = Array.from(new Set(domainMatches.map((d) => d.toLowerCase())));
    suppliedInformation.push(`Domain / Offerings Mentioned: ${uniqueDomains.join(', ')}`);
  }

  // --- CONTRADICTION DETECTION ---
  const saysNoMoney = /\b(no money|zero budget|free only|\$0|0 budget|no upfront cost|budget:\s*0\b)\b/i.test(combinedLower);
  const saysHighSpend = /\b(spend\s+\$?\d{3,}|paid ads campaign|hire\s+(a\s+)?paid\s+team)\b/i.test(
    combinedLower
  );
  if (saysNoMoney && saysHighSpend) {
    contradictionsDetected.push(
      'Budget contradiction: Goal specifies zero/no budget while also requesting paid spend or paid advertising.'
    );
  }

  const saysNoExternalLinks = /\b(no external links|offline only|no third-party links)\b/i.test(combinedLower);
  const saysWhatsAppOrExternal = /\b(whatsapp|wa\.me|external payment|stripe checkout)\b/i.test(combinedLower);
  if (saysNoExternalLinks && saysWhatsAppOrExternal) {
    contradictionsDetected.push(
      'Connectivity contradiction: Goal forbids external links/services while also requesting external WhatsApp or third-party links.'
    );
  }

  const saysNoPlaceholders = /\b(no placeholders|must have exact real prices|no bracketed tokens)\b/i.test(combinedLower);
  const saysDontInvent = /\b(do not invent|never invent|don't invent)\b/i.test(combinedLower);
  const hasNumericPrice = /\b(USD|GHS|NGN|KES|ZAR|CAD|AUD|INR|\$|€|£|GH₵|₦)\s*\d+|\d+\s*(USD|GHS|dollars?|cedis?)\b/i.test(combined);
  if (saysNoPlaceholders && saysDontInvent && !hasNumericPrice && hasProductCatalogue) {
    contradictionsDetected.push(
      'Data contradiction: Goal forbids both placeholders and inventing prices, yet no actual numeric product prices were provided.'
    );
  }

  const saysPrototypeOnly = /\b(prototype only|local only|no backend)\b/i.test(combinedLower);
  const saysLiveDeployPersist = /\b(live production database|process real payments|deploy to custom domain immediately)\b/i.test(
    combinedLower
  );
  if (saysPrototypeOnly && saysLiveDeployPersist) {
    contradictionsDetected.push(
      'Scope contradiction: Goal specifies a local prototype with no backend while simultaneously requiring live database persistence or live domain deployment.'
    );
  }

  // --- GENUINE MISSING INFORMATION INVENTORY ---
  if (isWebsiteGoal) {
    if (!businessName) {
      missingInformation.push('Final registered business or brand name');
    }
    if (!hasNumericPrice && (hasProductCatalogue || isNorthernStyle)) {
      missingInformation.push(`Exact confirmed customer prices in ${currency} (${localCtx.currencySymbol})`);
    }
    if (isNorthernStyle || (hasProductCatalogue && !businessProfile)) {
      if (!/image|photo|jpg|png|webp/i.test(answersJoined)) {
        missingInformation.push('Real product photos / image URLs');
      }
      if (!/\b(S|M|L|XL|XXL|sizes?\s*[:=])\b/i.test(combined)) {
        missingInformation.push('Available product sizes');
      }
      if (!/\b(smocks?|fugu|woven textiles|product description)\b/i.test(answersJoined) && isNorthernStyle) {
        missingInformation.push('Final verified product names & descriptions');
      }
    }
    if (!localCtx.country && !retainedLocationMatch && !/\b(location|address|street|city)\b/i.test(combinedLower)) {
      missingInformation.push('Verified business location / showroom address');
    }
    if (!/@|[0-9]{7,}/.test(combined)) {
      missingInformation.push('Verified business contact email / phone');
    }
    if ((/\bwhatsapp\b/i.test(combinedLower) || isNorthernStyle) && !/[0-9]{8,}/.test(answersJoined || g)) {
      missingInformation.push('Active WhatsApp business number');
    }
    if ((/\bdelivery|return\b/i.test(combinedLower) || isNorthernStyle) && !/days|policy|refund/i.test(answersJoined)) {
      missingInformation.push('Delivery and return policy terms');
    }
  }

  return {
    suppliedInformation,
    missingInformation,
    contradictionsDetected,
    businessName,
    businessType,
    country: localCtx.country,
    currency,
    budget: budgetValue,
    targetAudience: targetAudienceValue,
    preferences,
    hasNoCustomersYet,
    hasProductCatalogue,
    isWebsiteGoal,
    isNorthernStyle,
  };
}

/**
 * Reconciles AI-generated understanding fields against deterministic extraction
 * so user-supplied details are never mistakenly listed as missing.
 */
export function reconcileUnderstandingWithGoal(
  understanding: any,
  extracted: ExtractedRequirements
) {
  const existingSupplied: string[] = Array.isArray(understanding?.suppliedInformation)
    ? understanding.suppliedInformation
    : [];
  const mergedSupplied = Array.from(new Set([...extracted.suppliedInformation, ...existingSupplied]));

  const suppliedLower = mergedSupplied.join(' ').toLowerCase();
  const rawMissing: string[] = Array.isArray(understanding?.missingInformation)
    ? understanding.missingInformation
    : [];

  // Strip out any false-positive "missing" entry whose core subject was actually supplied
  const filteredMissing = rawMissing.filter((item) => {
    const low = item.toLowerCase();
    if (extracted.businessName && /\b(business name|brand name)\b/.test(low)) return false;
    if (extracted.country && /\b(country|location)\b/.test(low) && !/street|showroom/.test(low)) return false;
    if (extracted.currency && /\bcurrency\b/.test(low) && !/price|amount|tier/.test(low)) return false;
    if (/website sections|catalogue layout/.test(low) && suppliedLower.includes('catalogue')) return false;
    return true;
  });

  const mergedMissing = Array.from(
    new Set([...filteredMissing, ...extracted.missingInformation])
  );

  const existingContradictions: string[] = Array.isArray(understanding?.contradictionsDetected)
    ? understanding.contradictionsDetected
    : [];
  const mergedContradictions = Array.from(
    new Set([...extracted.contradictionsDetected, ...existingContradictions])
  );

  const existingRisks: string[] = Array.isArray(understanding?.risks) ? understanding.risks : [];
  const mergedRisks = Array.from(new Set([...mergedContradictions, ...existingRisks]));

  return {
    ...understanding,
    suppliedInformation: mergedSupplied,
    missingInformation: mergedMissing,
    contradictionsDetected: mergedContradictions,
    risks: mergedRisks,
  };
}
