import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Coins,
  ListChecks,
  MapPin,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { BusinessInterviewProfile, MissionAttachment } from '../types/agent';
import { apiFetch, parseApiJson } from '../services/workspaceService';
import { SourceLabel } from './SourceLabel';

interface BusinessInterviewPanelProps {
  initialProfile: BusinessInterviewProfile;
  initialGoal: string;
  attachments?: MissionAttachment[];
  idToken?: string | null;
  isLaunching?: boolean;
  onBackToIdea: () => void;
  onLaunchMission: (params: {
    compiledGoal: string;
    profile: BusinessInterviewProfile;
  }) => void;
}

type CoreFieldKey =
  | 'country'
  | 'city'
  | 'budget'
  | 'targetCustomers'
  | 'assetsAndSkills'
  | 'timeline';

interface BrowserLocationHint {
  country: string;
  city: string;
  code: string;
  symbol: string;
  sourceLabel: string;
}

const CLIENT_COUNTRY_CURRENCY: Array<{
  patterns: RegExp;
  country: string;
  code: string;
  symbol: string;
}> = [
  { patterns: /\b(ghana|accra|kumasi|tamale|takoradi|tema|bolgatanga|wa|sunyani|ho|koforidua|techiman|cape\s+coast|obuasi|tarkwa|bawku|navrongo)\b/i, country: 'Ghana', code: 'GHS', symbol: 'GH₵' },
  { patterns: /\b(nigeria|lagos|abuja|ibadan|kano|port\s+harcourt|enugu|benin\s+city)\b/i, country: 'Nigeria', code: 'NGN', symbol: '₦' },
  { patterns: /\b(kenya|nairobi|mombasa|kisumu|nakuru)\b/i, country: 'Kenya', code: 'KES', symbol: 'KSh' },
  { patterns: /\b(south\s+africa|johannesburg|cape\s+town|durban|pretoria)\b/i, country: 'South Africa', code: 'ZAR', symbol: 'R' },
  { patterns: /\b(uk|united\s+kingdom|england|britain|london|manchester|birmingham)\b/i, country: 'United Kingdom', code: 'GBP', symbol: '£' },
  { patterns: /\b(canada|toronto|vancouver|montreal|ottawa|calgary)\b/i, country: 'Canada', code: 'CAD', symbol: 'CA$' },
  { patterns: /\b(australia|sydney|melbourne|brisbane|perth)\b/i, country: 'Australia', code: 'AUD', symbol: 'A$' },
  { patterns: /\b(india|mumbai|delhi|bangalore|bengaluru|hyderabad|chennai)\b/i, country: 'India', code: 'INR', symbol: '₹' },
  { patterns: /\b(uganda|kampala)\b/i, country: 'Uganda', code: 'UGX', symbol: 'USh' },
  { patterns: /\b(tanzania|dar\s+es\s+salaam|arusha)\b/i, country: 'Tanzania', code: 'TZS', symbol: 'TSh' },
  { patterns: /\b(rwanda|kigali)\b/i, country: 'Rwanda', code: 'RWF', symbol: 'FRw' },
  { patterns: /\b(egypt|cairo|alexandria)\b/i, country: 'Egypt', code: 'EGP', symbol: 'E£' },
  { patterns: /\b(morocco|casablanca|rabat|marrakech)\b/i, country: 'Morocco', code: 'MAD', symbol: 'MAD ' },
  { patterns: /\b(ethiopia|addis\s+ababa)\b/i, country: 'Ethiopia', code: 'ETB', symbol: 'Br' },
  { patterns: /\b(uae|dubai|abu\s+dhabi)\b/i, country: 'United Arab Emirates', code: 'AED', symbol: 'AED ' },
  { patterns: /\b(singapore)\b/i, country: 'Singapore', code: 'SGD', symbol: 'S$' },
  { patterns: /\b(germany|berlin|munich|france|paris|spain|madrid|italy|rome|netherlands|amsterdam|ireland|dublin|portugal|lisbon|belgium|brussels)\b/i, country: 'Europe', code: 'EUR', symbol: '€' },
  { patterns: /\b(usa|united\s+states|new\s+york|los\s+angeles|chicago|austin|miami|seattle|atlanta)\b/i, country: 'United States', code: 'USD', symbol: '$' },
];

const TIMEZONE_LOCATION_MAP: Array<{
  pattern: RegExp;
  country: string;
  city: string;
  code: string;
  symbol: string;
}> = [
  { pattern: /^Africa\/Accra$/i, country: 'Ghana', city: 'Accra', code: 'GHS', symbol: 'GH₵' },
  { pattern: /^Africa\/Lagos$/i, country: 'Nigeria', city: 'Lagos', code: 'NGN', symbol: '₦' },
  { pattern: /^Africa\/Nairobi$/i, country: 'Kenya', city: 'Nairobi', code: 'KES', symbol: 'KSh' },
  { pattern: /^Africa\/Johannesburg$/i, country: 'South Africa', city: 'Johannesburg', code: 'ZAR', symbol: 'R' },
  { pattern: /^Africa\/Kampala$/i, country: 'Uganda', city: 'Kampala', code: 'UGX', symbol: 'USh' },
  { pattern: /^Africa\/Dar_es_Salaam$/i, country: 'Tanzania', city: 'Dar es Salaam', code: 'TZS', symbol: 'TSh' },
  { pattern: /^Africa\/Kigali$/i, country: 'Rwanda', city: 'Kigali', code: 'RWF', symbol: 'FRw' },
  { pattern: /^Africa\/Cairo$/i, country: 'Egypt', city: 'Cairo', code: 'EGP', symbol: 'E£' },
  { pattern: /^Europe\/London$/i, country: 'United Kingdom', city: 'London', code: 'GBP', symbol: '£' },
  { pattern: /^Europe\/Paris$/i, country: 'France', city: 'Paris', code: 'EUR', symbol: '€' },
  { pattern: /^Europe\/Berlin$/i, country: 'Germany', city: 'Berlin', code: 'EUR', symbol: '€' },
  { pattern: /^Europe\/Madrid$/i, country: 'Spain', city: 'Madrid', code: 'EUR', symbol: '€' },
  { pattern: /^Europe\/Rome$/i, country: 'Italy', city: 'Rome', code: 'EUR', symbol: '€' },
  { pattern: /^Europe\/Amsterdam$/i, country: 'Netherlands', city: 'Amsterdam', code: 'EUR', symbol: '€' },
  { pattern: /^Europe\/Dublin$/i, country: 'Ireland', city: 'Dublin', code: 'EUR', symbol: '€' },
  { pattern: /^America\/Toronto$/i, country: 'Canada', city: 'Toronto', code: 'CAD', symbol: 'CA$' },
  { pattern: /^America\/Vancouver$/i, country: 'Canada', city: 'Vancouver', code: 'CAD', symbol: 'CA$' },
  { pattern: /^America\/New_York$/i, country: 'United States', city: 'New York', code: 'USD', symbol: '$' },
  { pattern: /^America\/Chicago$/i, country: 'United States', city: 'Chicago', code: 'USD', symbol: '$' },
  { pattern: /^America\/Los_Angeles$/i, country: 'United States', city: 'Los Angeles', code: 'USD', symbol: '$' },
  { pattern: /^America\/Denver$/i, country: 'United States', city: 'Denver', code: 'USD', symbol: '$' },
  { pattern: /^Asia\/Kolkata$/i, country: 'India', city: 'Mumbai', code: 'INR', symbol: '₹' },
  { pattern: /^Asia\/Dubai$/i, country: 'United Arab Emirates', city: 'Dubai', code: 'AED', symbol: 'AED ' },
  { pattern: /^Asia\/Singapore$/i, country: 'Singapore', city: 'Singapore', code: 'SGD', symbol: 'S$' },
  { pattern: /^Australia\/Sydney$/i, country: 'Australia', city: 'Sydney', code: 'AUD', symbol: 'A$' },
  { pattern: /^Australia\/Melbourne$/i, country: 'Australia', city: 'Melbourne', code: 'AUD', symbol: 'A$' },
];

export function detectBrowserLocationHint(): BrowserLocationHint {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    for (const item of TIMEZONE_LOCATION_MAP) {
      if (item.pattern.test(tz)) {
        return {
          country: item.country,
          city: item.city,
          code: item.code,
          symbol: item.symbol,
          sourceLabel: `Browser timezone (${tz})`,
        };
      }
    }
    const lang = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    const region = lang.split('-')[1]?.toUpperCase();
    const byRegion: Record<string, { country: string; city: string; code: string; symbol: string }> = {
      GH: { country: 'Ghana', city: 'Accra', code: 'GHS', symbol: 'GH₵' },
      NG: { country: 'Nigeria', city: 'Lagos', code: 'NGN', symbol: '₦' },
      KE: { country: 'Kenya', city: 'Nairobi', code: 'KES', symbol: 'KSh' },
      ZA: { country: 'South Africa', city: 'Johannesburg', code: 'ZAR', symbol: 'R' },
      GB: { country: 'United Kingdom', city: 'London', code: 'GBP', symbol: '£' },
      CA: { country: 'Canada', city: 'Toronto', code: 'CAD', symbol: 'CA$' },
      AU: { country: 'Australia', city: 'Sydney', code: 'AUD', symbol: 'A$' },
      IN: { country: 'India', city: 'Mumbai', code: 'INR', symbol: '₹' },
      US: { country: 'United States', city: 'Austin', code: 'USD', symbol: '$' },
    };
    if (region && byRegion[region]) {
      const r = byRegion[region];
      return { ...r, sourceLabel: `Browser locale (${lang})` };
    }
  } catch {
    // Safe fallback below
  }
  return {
    country: 'United States',
    city: 'Local Metro',
    code: 'USD',
    symbol: '$',
    sourceLabel: 'Starter region default',
  };
}

function inferClientCurrency(country: string, city: string, budget: string): { code: string; symbol: string } {
  const combined = `${country} ${city} ${budget}`.trim();
  for (const entry of CLIENT_COUNTRY_CURRENCY) {
    if (entry.patterns.test(combined)) {
      return { code: entry.code, symbol: entry.symbol };
    }
  }
  if (/\b(ghs|cedi|cedis|gh₵)\b/i.test(budget)) return { code: 'GHS', symbol: 'GH₵' };
  if (/\b(ngn|naira|₦)\b/i.test(budget)) return { code: 'NGN', symbol: '₦' };
  if (/\b(kes|shilling)\b/i.test(budget)) return { code: 'KES', symbol: 'KSh' };
  if (/\b(zar|rand)\b/i.test(budget)) return { code: 'ZAR', symbol: 'R' };
  if (/\b(gbp|pound|£)\b/i.test(budget)) return { code: 'GBP', symbol: '£' };
  if (/\b(eur|euro|€)\b/i.test(budget)) return { code: 'EUR', symbol: '€' };
  if (/\b(cad)\b/i.test(budget)) return { code: 'CAD', symbol: 'CA$' };
  if (/\b(inr|rupee|₹)\b/i.test(budget)) return { code: 'INR', symbol: '₹' };
  return { code: 'USD', symbol: '$' };
}

function computeClientSmartDefaults(
  profile: BusinessInterviewProfile,
  browserHint: BrowserLocationHint
): BusinessInterviewProfile {
  const assumed = new Set<CoreFieldKey>(
    Array.isArray(profile.assumedFields) ? (profile.assumedFields as CoreFieldKey[]) : []
  );
  const lower = `${profile.ideaSummary || ''} ${profile.businessType || ''}`.toLowerCase();

  let country = profile.country.trim();
  const hadExplicitCountry = Boolean(country);
  if (!country) {
    country = browserHint.country || 'Local Market';
    assumed.add('country');
  }

  let city = profile.city.trim();
  if (!city) {
    // Never insert an unrequested city (such as Accra) if the user already specified a country without naming a city
    city = (!hadExplicitCountry && country === browserHint.country ? browserHint.city : '') || 'Local Service Area';
    assumed.add('city');
  }

  const curr = inferClientCurrency(country, city, profile.budget);

  let budget = String(profile.budget ?? '').trim();
  if (!budget) {
    budget = /\b(zero|no\s+money|no\s+budget|bootstrap)\b/i.test(lower) ? '0' : `100 ${curr.code}`;
    assumed.add('budget');
  }

  let targetCustomers = profile.targetCustomers.trim();
  if (!targetCustomers) {
    if (/\b(detailing|car\s+wash|auto)\b/i.test(lower)) {
      targetCustomers = 'Local car owners and busy commuters';
    } else if (/\b(bakery|cake|food|coffee|cafe|catering|restaurant)\b/i.test(lower)) {
      targetCustomers = 'Neighborhood residents, office teams, and event buyers';
    } else if (/\b(recruit|agency|marketing|design|web|consult|saas)\b/i.test(lower)) {
      targetCustomers = 'Local small businesses and early-stage founders';
    } else if (/\b(salon|beauty|hair|barber)\b/i.test(lower)) {
      targetCustomers = 'Busy local professionals and weekend clients';
    } else {
      targetCustomers = 'Local customers ready for a focused starter offer';
    }
    assumed.add('targetCustomers');
  }

  let assetsAndSkills = profile.assetsAndSkills.trim();
  if (!assetsAndSkills) {
    assetsAndSkills = 'Founder time, smartphone, and lean starter tools';
    assumed.add('assetsAndSkills');
  }

  let timeline = profile.timeline.trim();
  if (!timeline) {
    timeline = 'Within 30 days';
    assumed.add('timeline');
  }

  return {
    ...profile,
    country,
    city,
    currencyCode: curr.code,
    currencySymbol: curr.symbol,
    budget,
    targetCustomers,
    assetsAndSkills,
    timeline,
    assumedFields: Array.from(assumed),
    requiredComplete: true,
  };
}

function buildClientCompiledGoal(profile: BusinessInterviewProfile): string {
  const assumed = new Set<CoreFieldKey>(
    Array.isArray(profile.assumedFields) ? (profile.assumedFields as CoreFieldKey[]) : []
  );
  const tagIfAssumed = (key: CoreFieldKey, extraKey?: CoreFieldKey) =>
    assumed.has(key) || (extraKey ? assumed.has(extraKey) : false)
      ? ' [Estimated projection — auto-filled starter assumption]'
      : '';

  const cleanType =
    (profile.businessType || '').trim() && !/generic\s+business/i.test(profile.businessType)
      ? profile.businessType.trim()
      : 'Custom Small Business';
  const cleanCountry = profile.country.trim();
  const cleanCity = profile.city.trim();
  const cleanBudget = String(profile.budget).trim();
  const isZeroBudget = /^(0|0\.0+|zero|none|\$0|gh₵\s*0|0\s*[a-z]{3})$/i.test(cleanBudget);
  const budgetPhrase = isZeroBudget
    ? `0 ${profile.currencyCode} (${profile.currencySymbol}0 zero upfront budget — bootstrap approach)`
    : `${cleanBudget} (${profile.currencyCode} ${profile.currencySymbol})`;

  const businessLabel = profile.businessName?.trim()
    ? `${profile.businessName.trim()} (${cleanType})`
    : cleanType;

  const answeredSpecifics = (profile.specificQuestions || [])
    .filter((q) => q.answer && q.answer.trim().length > 0)
    .map((q) => `- ${q.question} Answer: ${q.answer.trim()}`)
    .join('\n');

  const estimatedNote =
    assumed.size > 0
      ? `\nIMPORTANT: Tag auto-filled starter defaults (${Array.from(assumed).join(', ')}) explicitly with PHOENIX's **Estimated projection** badge in final outputs.`
      : '';

  return `Launch and plan "${businessLabel}" in ${cleanCity}, ${cleanCountry} with a starting budget of ${budgetPhrase}.
Original Business Idea: ${profile.ideaSummary.trim()}
Location: ${cleanCity}, ${cleanCountry} (User Currency: ${profile.currencyCode} ${profile.currencySymbol})${tagIfAssumed('country', 'city')}
Starting Budget: ${budgetPhrase}${tagIfAssumed('budget')}
Target Customers: ${profile.targetCustomers.trim()}${tagIfAssumed('targetCustomers')}
Assets & Skills Available: ${profile.assetsAndSkills.trim()}${tagIfAssumed('assetsAndSkills')}
Target Timeline: ${profile.timeline.trim()}${tagIfAssumed('timeline')}${
    answeredSpecifics ? `\nBusiness-Specific Details:\n${answeredSpecifics}` : ''
  }${estimatedNote}

Required Mission Deliverables (every deliverable must use these exact details, prices in ${profile.currencyCode} ${profile.currencySymbol}, and labels Verified, Estimated projection, and Illustrative):
1. Business Blueprint (Summary, Customers, Services & Prices in ${profile.currencyCode}, Startup Costs in ${profile.currencyCode}, 30-Day Action Plan, Risks, Items Needing Outside Confirmation, Next Steps).
2. Cost Estimates in ${profile.currencyCode} (${profile.currencySymbol}) backed by exchange rates and calculator math.
3. Responsive Starter Website Prototype tailored to "${businessLabel}" in ${cleanCity}, ${cleanCountry} (unpublished local preview — publishing requires user approval).`;
}

export const BusinessInterviewPanel: React.FC<BusinessInterviewPanelProps> = ({
  initialProfile,
  initialGoal,
  attachments,
  idToken,
  isLaunching = false,
  onBackToIdea,
  onLaunchMission,
}) => {
  const browserHint = useMemo(() => detectBrowserLocationHint(), []);

  const [profile, setProfile] = useState<BusinessInterviewProfile>(() => ({
    ...initialProfile,
    ideaSummary: initialProfile.ideaSummary || initialGoal,
    requiredComplete: true,
  }));
  const [locationConfirmed, setLocationConfirmed] = useState<boolean>(() =>
    Boolean(initialProfile.country?.trim() && initialProfile.city?.trim())
  );
  const [showCustomizeFurther, setShowCustomizeFurther] = useState(false);
  const [isCompilingGoal, setIsCompilingGoal] = useState(false);

  const countryInputRef = useRef<HTMLInputElement | null>(null);
  const budgetInputRef = useRef<HTMLInputElement | null>(null);
  const customersInputRef = useRef<HTMLTextAreaElement | null>(null);
  const assetsInputRef = useRef<HTMLTextAreaElement | null>(null);
  const timelineInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setProfile({
      ...initialProfile,
      ideaSummary: initialProfile.ideaSummary || initialGoal,
      requiredComplete: true,
    });
    setLocationConfirmed(Boolean(initialProfile.country?.trim() && initialProfile.city?.trim()));
  }, [initialProfile, initialGoal]);

  // Preview of smart defaults for any fields currently left blank
  const previewWithDefaults = useMemo(
    () => computeClientSmartDefaults(profile, browserHint),
    [profile, browserHint]
  );

  // Live currency inference whenever location or budget changes
  const liveCurrency = useMemo(
    () =>
      inferClientCurrency(
        profile.country || previewWithDefaults.country,
        profile.city || previewWithDefaults.city,
        profile.budget
      ),
    [profile.country, profile.city, profile.budget, previewWithDefaults.country, previewWithDefaults.city]
  );

  const suggestedConfirmLocation = useMemo(() => {
    const c = profile.country.trim() || browserHint.country;
    const city = profile.city.trim() || (profile.country.trim() ? previewWithDefaults.city : browserHint.city);
    const curr = inferClientCurrency(c, city, profile.budget);
    return {
      country: c,
      city,
      code: curr.code,
      symbol: curr.symbol,
      sourceLabel: profile.country.trim() ? 'Detected from your idea' : browserHint.sourceLabel,
    };
  }, [profile.country, profile.city, profile.budget, browserHint, previewWithDefaults.city]);

  const updateField = <K extends keyof BusinessInterviewProfile>(
    field: K,
    value: BusinessInterviewProfile[K]
  ) => {
    setProfile((prev) => {
      const next: BusinessInterviewProfile = {
        ...prev,
        [field]: value,
        assumedFields: Array.isArray(prev.assumedFields)
          ? prev.assumedFields.filter((f) => f !== (field as CoreFieldKey))
          : undefined,
      };
      const curr = inferClientCurrency(
        next.country || browserHint.country,
        next.city || browserHint.city,
        next.budget
      );
      next.currencyCode = curr.code;
      next.currencySymbol = curr.symbol;
      return next;
    });
    if (field === 'country' || field === 'city') {
      setLocationConfirmed(false);
    }
  };

  const handleConfirmDetectedLocation = () => {
    setProfile((prev) => {
      const next: BusinessInterviewProfile = {
        ...prev,
        country: suggestedConfirmLocation.country,
        city: suggestedConfirmLocation.city,
        currencyCode: suggestedConfirmLocation.code,
        currencySymbol: suggestedConfirmLocation.symbol,
        assumedFields: Array.isArray(prev.assumedFields)
          ? prev.assumedFields.filter((f) => f !== 'country' && f !== 'city')
          : undefined,
      };
      return next;
    });
    setLocationConfirmed(true);
  };

  const updateSpecificAnswer = (idx: number, answer: string) => {
    setProfile((prev) => {
      const updatedQuestions = prev.specificQuestions.map((q, i) =>
        i === idx ? { ...q, answer } : q
      );
      let nextBrand = prev.businessName;
      const targetQ = updatedQuestions[idx];
      if (
        targetQ &&
        /\b(name|brand)\b/i.test(targetQ.question) &&
        answer.trim().length >= 2 &&
        !/suggest|none|no\s+name|not\s+yet/i.test(answer)
      ) {
        nextBrand = answer.trim().slice(0, 48);
      }
      return {
        ...prev,
        businessName: nextBrand,
        specificQuestions: updatedQuestions,
      };
    });
  };

  const handleLaunch = async (forceAutoFillAll = false) => {
    if (isCompilingGoal || isLaunching) return;

    // Smart defaults automatically fill any blank fields and record them in `assumedFields`
    const sourceProfile = forceAutoFillAll
      ? computeClientSmartDefaults(profile, browserHint)
      : computeClientSmartDefaults(
          {
            ...profile,
            assumedFields: [
              ...(!profile.country.trim() ? (['country'] as CoreFieldKey[]) : []),
              ...(!profile.city.trim() ? (['city'] as CoreFieldKey[]) : []),
              ...(String(profile.budget ?? '').trim().length === 0 ? (['budget'] as CoreFieldKey[]) : []),
              ...(!profile.targetCustomers.trim() ? (['targetCustomers'] as CoreFieldKey[]) : []),
              ...(!profile.assetsAndSkills.trim() ? (['assetsAndSkills'] as CoreFieldKey[]) : []),
              ...(!profile.timeline.trim() ? (['timeline'] as CoreFieldKey[]) : []),
            ],
          },
          browserHint
        );

    setIsCompilingGoal(true);
    try {
      const res = await apiFetch(
        '/api/interview/business',
        {
          method: 'POST',
          body: JSON.stringify({
            idea: sourceProfile.ideaSummary,
            currentProfile: sourceProfile,
            attachments,
            autoFillAssumptions: true,
            browserLocationHint: {
              country: browserHint.country,
              city: browserHint.city,
              currencyCode: browserHint.code,
              currencySymbol: browserHint.symbol,
            },
          }),
        },
        idToken
      );
      const data = await parseApiJson(res);
      if (res.ok && data?.profile && data?.compiledMissionGoal) {
        onLaunchMission({
          compiledGoal: data.compiledMissionGoal,
          profile: data.profile,
        });
        return;
      }
    } catch {
      // Offline / network resilience fallback below
    } finally {
      setIsCompilingGoal(false);
    }

    onLaunchMission({
      compiledGoal: buildClientCompiledGoal(sourceProfile),
      profile: sourceProfile,
    });
  };

  const focusField = (key: CoreFieldKey | 'location') => {
    if (key === 'location' || key === 'country' || key === 'city') {
      setTimeout(() => countryInputRef.current?.focus(), 30);
      return;
    }
    if (key === 'budget') {
      setTimeout(() => budgetInputRef.current?.focus(), 30);
      return;
    }
    setShowCustomizeFurther(true);
    setTimeout(() => {
      if (key === 'targetCustomers') customersInputRef.current?.focus();
      if (key === 'assetsAndSkills') assetsInputRef.current?.focus();
      if (key === 'timeline') timelineInputRef.current?.focus();
    }, 60);
  };

  const isBusy = isCompilingGoal || isLaunching;

  const userProvidedCount = [
    Boolean(profile.country.trim() && profile.city.trim()),
    String(profile.budget ?? '').trim().length > 0,
    Boolean(profile.targetCustomers.trim()),
    Boolean(profile.assetsAndSkills.trim()),
    Boolean(profile.timeline.trim()),
  ].filter(Boolean).length;

  const optionalAnsweredCount =
    (profile.targetCustomers.trim() ? 1 : 0) +
    (profile.assetsAndSkills.trim() ? 1 : 0) +
    (profile.timeline.trim() ? 1 : 0) +
    (profile.specificQuestions || []).filter((q) => q.answer && q.answer.trim()).length;

  const summaryRows: Array<{
    key: CoreFieldKey | 'location';
    label: string;
    isUserProvided: boolean;
    value: string;
  }> = [
    {
      key: 'location',
      label: 'Location & Currency',
      isUserProvided: Boolean(profile.country.trim() && profile.city.trim()),
      value: `${previewWithDefaults.city}, ${previewWithDefaults.country} (${liveCurrency.code} ${liveCurrency.symbol})`,
    },
    {
      key: 'budget',
      label: 'Starting Budget',
      isUserProvided: String(profile.budget ?? '').trim().length > 0,
      value:
        previewWithDefaults.budget.trim() === '0'
          ? `0 ${liveCurrency.code} (Zero-budget bootstrap)`
          : `${previewWithDefaults.budget} (${liveCurrency.code})`,
    },
    {
      key: 'targetCustomers',
      label: 'Target Customers',
      isUserProvided: Boolean(profile.targetCustomers.trim()),
      value: previewWithDefaults.targetCustomers,
    },
    {
      key: 'assetsAndSkills',
      label: 'Assets & Skills',
      isUserProvided: Boolean(profile.assetsAndSkills.trim()),
      value: previewWithDefaults.assetsAndSkills,
    },
    {
      key: 'timeline',
      label: 'Launch Timeline',
      isUserProvided: Boolean(profile.timeline.trim()),
      value: previewWithDefaults.timeline,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto py-4 sm:py-6 px-1 sm:px-2 space-y-5">
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
        {/* Top Header + Instant 1-Click Launch Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#8B6608] font-semibold">
              <ClipboardList className="w-4 h-4 text-[#B48418]" />
              <span>Quick Business Setup (Optional)</span>
            </div>
            <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-neutral-950 truncate">
              {profile.businessType}
            </h2>
            <p className="text-xs text-neutral-600 line-clamp-2">
              Your idea: &ldquo;{profile.ideaSummary}&rdquo;
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToIdea}
            disabled={isBusy}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 self-start sm:self-center shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Edit idea</span>
          </button>
        </div>

        {/* 1. INSTANT LAUNCH BANNER AT TOP OF SETUP */}
        <div className="rounded-xl border border-[#C89B2B]/55 bg-gradient-to-r from-amber-50/90 via-white to-amber-50/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-950">
              <Zap className="w-4 h-4 text-[#B48418] shrink-0" />
              <span>Want to skip setup and start right away?</span>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Launch in 1 click. Any blank details automatically use starter defaults tagged{' '}
              <SourceLabel kind="Estimated projection" surface="light" compact />.
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleLaunch(true)}
            className="min-h-[44px] px-5 py-2.5 rounded-xl font-semibold text-xs sm:text-sm text-neutral-950 bg-gradient-to-b from-[#DFBE4C] to-[#C08F1C] hover:from-[#E5C965] hover:to-[#C89B2B] border border-[#B48418]/50 shadow-sm active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {isBusy ? (
              <>
                <div className="w-4 h-4 border-2 border-neutral-900/25 border-t-neutral-950 rounded-full animate-spin" />
                <span>Starting Mission...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Start Mission Immediately (Auto-Fill Assumptions)</span>
              </>
            )}
          </button>
        </div>

        {/* Main 2-Column Workspace: Left 2-Question Quick Setup / Right Live Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Streamlined 2-Question Quick Setup + Collapsible Optional Customization */}
          <div className="lg:col-span-7 space-y-4">
            {/* QUESTION 1: Location & Currency (Browser Auto-Detected + One-Click Confirm) */}
            <div className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B6608] font-semibold">
                    Quick Question 1 of 2 · Location &amp; Currency
                  </div>
                  <h3 className="text-base font-semibold text-neutral-950 mt-0.5">
                    Where will this business operate?
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-100 border border-neutral-200 text-xs font-mono text-neutral-800 tabular-nums">
                  <Coins className="w-3.5 h-3.5 text-[#B48418]" />
                  {liveCurrency.code} ({liveCurrency.symbol})
                </span>
              </div>

              {/* One-click browser auto-detected confirmation */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs text-neutral-700 min-w-0">
                  <MapPin className="w-4 h-4 text-[#B48418] shrink-0" />
                  <span className="truncate">
                    Detected:{' '}
                    <strong className="text-neutral-950">
                      {suggestedConfirmLocation.city}, {suggestedConfirmLocation.country}
                    </strong>{' '}
                    · {suggestedConfirmLocation.code} ({suggestedConfirmLocation.symbol})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmDetectedLocation}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
                    locationConfirmed
                      ? 'bg-emerald-600 text-white border border-emerald-600'
                      : 'bg-[#0A0A0A] hover:bg-neutral-800 text-white'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{locationConfirmed ? 'Confirmed' : 'Confirm with 1 click'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="interview-country" className="text-xs font-medium text-neutral-700 block">
                    Country <span className="text-neutral-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="interview-country"
                    ref={countryInputRef}
                    type="text"
                    value={profile.country}
                    onChange={(e) => updateField('country', e.target.value)}
                    placeholder={`Auto-default: ${previewWithDefaults.country}`}
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="interview-city" className="text-xs font-medium text-neutral-700 block">
                    City <span className="text-neutral-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="interview-city"
                    type="text"
                    value={profile.city}
                    onChange={(e) => updateField('city', e.target.value)}
                    placeholder={`Auto-default: ${previewWithDefaults.city}`}
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                  />
                </div>
              </div>
            </div>

            {/* QUESTION 2: Starting Budget with Quick-Select Buttons */}
            <div className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 space-y-3.5">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B6608] font-semibold">
                  Quick Question 2 of 2 · Starting Budget
                </div>
                <h3 className="text-base font-semibold text-neutral-950 mt-0.5">
                  What budget do you want to plan around?
                </h3>
                <p className="text-xs text-neutral-600 mt-0.5">
                  Pick a quick preset or leave blank to plan around a lean starter estimate.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => updateField('budget', '0')}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    profile.budget.trim() === '0'
                      ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                      : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-800 border-neutral-300'
                  }`}
                >
                  Zero budget ({liveCurrency.symbol}0)
                </button>
                {['100', '250', '1000', '5000'].map((amt) => {
                  const formatted = `${amt} ${liveCurrency.code}`;
                  const isActive =
                    profile.budget.trim().toLowerCase() === formatted.toLowerCase() ||
                    profile.budget.trim() === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => updateField('budget', formatted)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                        isActive
                          ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                          : 'bg-white hover:bg-neutral-50 text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {liveCurrency.symbol}
                      {amt} {liveCurrency.code}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <label htmlFor="interview-budget" className="text-xs font-medium text-neutral-700 block">
                  Or type a custom budget ({liveCurrency.code}){' '}
                  <span className="text-neutral-400 font-normal">(optional)</span>
                </label>
                <input
                  id="interview-budget"
                  ref={budgetInputRef}
                  type="text"
                  value={profile.budget}
                  onChange={(e) => updateField('budget', e.target.value)}
                  placeholder={`Auto-default: ${previewWithDefaults.budget}`}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15 tabular-nums"
                />
              </div>
            </div>

            {/* COLLAPSIBLE TOGGLE: Customize Further (Optional) */}
            <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowCustomizeFurther((prev) => !prev)}
                aria-expanded={showCustomizeFurther}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-neutral-100/70 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <SlidersHorizontal className="w-4 h-4 text-[#B48418] shrink-0" />
                  <span className="text-xs sm:text-sm font-semibold text-neutral-900">
                    Customize Further (Optional)
                  </span>
                  {optionalAnsweredCount > 0 && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      {optionalAnsweredCount} customized
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-neutral-500 shrink-0">
                  <span>{showCustomizeFurther ? 'Hide' : 'Customers, skills, timeline & tailored Qs'}</span>
                  {showCustomizeFurther ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </div>
              </button>

              {showCustomizeFurther && (
                <div className="p-4 pt-2 border-t border-neutral-200 bg-white space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="interview-customers" className="text-xs font-medium text-neutral-700 block">
                      Target Customers <span className="text-neutral-400 font-normal">(auto-fills if blank)</span>
                    </label>
                    <textarea
                      id="interview-customers"
                      ref={customersInputRef}
                      rows={2}
                      value={profile.targetCustomers}
                      onChange={(e) => updateField('targetCustomers', e.target.value)}
                      placeholder={`Auto-default: ${previewWithDefaults.targetCustomers}`}
                      className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] resize-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="interview-assets" className="text-xs font-medium text-neutral-700 block">
                      Assets &amp; Skills Available <span className="text-neutral-400 font-normal">(auto-fills if blank)</span>
                    </label>
                    <textarea
                      id="interview-assets"
                      ref={assetsInputRef}
                      rows={2}
                      value={profile.assetsAndSkills}
                      onChange={(e) => updateField('assetsAndSkills', e.target.value)}
                      placeholder={`Auto-default: ${previewWithDefaults.assetsAndSkills}`}
                      className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] resize-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="interview-timeline" className="text-xs font-medium text-neutral-700 block">
                      Target Launch Timeline <span className="text-neutral-400 font-normal">(auto-fills if blank)</span>
                    </label>
                    <input
                      id="interview-timeline"
                      ref={timelineInputRef}
                      type="text"
                      value={profile.timeline}
                      onChange={(e) => updateField('timeline', e.target.value)}
                      placeholder={`Auto-default: ${previewWithDefaults.timeline}`}
                      className="w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {['7 days', '14 days', '30 days', '60 days'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateField('timeline', preset)}
                          className={`px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer ${
                            profile.timeline.trim().toLowerCase() === preset
                              ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
                              : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border-neutral-200'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {profile.specificQuestions.length > 0 && (
                    <div className="pt-2 border-t border-neutral-100 space-y-3">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B6608] font-semibold">
                        Tailored {profile.businessType} Questions (Optional)
                      </div>
                      {profile.specificQuestions.map((q, idx) => (
                        <div key={q.id || idx} className="space-y-1">
                          <label
                            htmlFor={`interview-spec-${idx}`}
                            className="text-xs font-medium text-neutral-800 block"
                          >
                            {idx + 1}. {q.question}
                          </label>
                          <input
                            id={`interview-spec-${idx}`}
                            type="text"
                            value={q.answer}
                            onChange={(e) => updateSpecificAnswer(idx, e.target.value)}
                            placeholder={q.placeholder || 'Optional answer...'}
                            className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Setup & Smart Assumptions Summary */}
          <div className="lg:col-span-5 rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-200">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-950">
                <ListChecks className="w-4 h-4 text-[#B48418]" />
                <span>Setup &amp; Starter Assumptions</span>
              </div>
              <span className="text-[11px] font-mono text-neutral-600 tabular-nums">
                {userProvidedCount}/5 custom · Ready
              </span>
            </div>

            <div className="space-y-2">
              {summaryRows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => focusField(row.key)}
                  className="w-full text-left p-2.5 rounded-xl border border-neutral-200 bg-white hover:border-[#C89B2B]/70 transition-colors cursor-pointer flex items-start gap-2.5"
                >
                  {row.isUserProvided ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-[#B48418] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-neutral-900">{row.label}</span>
                      {row.isUserProvided ? (
                        <SourceLabel kind="User-provided information" surface="light" compact />
                      ) : (
                        <SourceLabel kind="Estimated projection" surface="light" compact />
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-700 line-clamp-2">{row.value}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Always-Enabled Launch Footer */}
        <div className="pt-4 border-t border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-neutral-700 space-y-0.5">
            <div className="font-semibold text-neutral-950">
              Ready to build: Business Blueprint, {liveCurrency.code} Cost Estimates &amp; Starter Website Prototype
            </div>
            <div className="text-neutral-500">
              Blank fields use starter estimates you can update anytime. Your site stays a private preview until you approve it.
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleLaunch(false)}
            className="min-h-[44px] px-6 py-2.5 rounded-xl font-semibold text-sm text-neutral-950 bg-gradient-to-b from-[#DFBE4C] to-[#C08F1C] hover:from-[#E5C965] hover:to-[#C89B2B] border border-[#B48418]/40 shadow-sm active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {isBusy ? (
              <>
                <div className="w-4 h-4 border-2 border-neutral-900/25 border-t-neutral-950 rounded-full animate-spin" />
                <span>Starting Mission...</span>
              </>
            ) : (
              <>
                <span>Start Mission</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
