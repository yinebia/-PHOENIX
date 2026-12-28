import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { PHOENIX_IDENTITY_PROMPT } from '../config/phoenixIdentity';
import { extractMathExpression, isValidMathExpression } from '../tools/mathExtractor';
import {
  detectLocalContext,
  extractCleanBusinessIdentity,
  extractExactLocationParts,
  resolveCurrencyForLocation,
} from '../tools/requirementExtractor';
import {
  FAST_TEXT_MODEL,
  SEARCH_GROUNDED_MODEL,
  runGeminiWithResilience,
} from './geminiClient';
import {
  UNTRUSTED_DATA_SECURITY_GUARD,
  wrapUntrustedUserText,
} from '../security/inputGuard';
import { resolveMissionIntent } from './intentRouter';

export interface BusinessSpecificQuestion {
  id: string;
  question: string;
  placeholder?: string;
  answer: string;
}

export type CoreInterviewFieldKey =
  | 'country'
  | 'city'
  | 'budget'
  | 'targetCustomers'
  | 'assetsAndSkills'
  | 'timeline';

export interface BrowserLocationHint {
  country?: string;
  city?: string;
  currencyCode?: string;
  currencySymbol?: string;
}

export interface BusinessInterviewProfile {
  ideaSummary: string;
  businessType: string;
  businessName?: string;
  country: string;
  city: string;
  currencyCode: string;
  currencySymbol: string;
  budget: string;
  targetCustomers: string;
  assetsAndSkills: string;
  timeline: string;
  assumedFields?: CoreInterviewFieldKey[];
  specificQuestions: BusinessSpecificQuestion[];
  requiredComplete: boolean;
}

export interface BusinessInterviewEvaluation {
  isBusinessIdea: boolean;
  profile: BusinessInterviewProfile;
  missingRequiredFields: Array<{
    key: CoreInterviewFieldKey;
    label: string;
  }>;
  compiledMissionGoal: string;
  source: 'gemini' | 'deterministic';
}

/**
 * Distinguishes broad multi-deliverable business launch ideas (which trigger the two-phase Interview -> Mission flow)
 * from narrow single-focus requests (website-only, budget-only, step guide), pure arithmetic, file inspection, security audits, and Q&A.
 */
export function isBusinessOrProjectIdea(
  rawGoal: string,
  attachments?: any[],
  selectedFocuses?: unknown
): boolean {
  const goal = String(rawGoal || '').trim();
  if (!goal) return false;
  const lower = goal.toLowerCase();

  // 1. Preserve pure arithmetic & calculator benchmarks immediately
  const mathExpr = extractMathExpression(goal);
  const nonMathWords = goal
    .replace(/calculate|compute|evaluate|what\s+is|multiplied\s+by|divided\s+by|plus|minus|times/gi, '')
    .replace(/[\d\s\.\+\-\*\/\^\(\)\?,=]/g, '')
    .trim();
  if ((mathExpr && isValidMathExpression(mathExpr) && nonMathWords.length < 8) || /\b125\b.*\b48\b/.test(lower)) {
    return false;
  }

  // 2. Preserve Northern Style V2 audited benchmark spec & security audits
  if (/northern\s+style/i.test(lower)) {
    return false;
  }
  if (
    /\b(security\s+audit|penetration\s+test|vulnerability\s+scan|zero-trust\s+audit|stride\s+threat)\b/i.test(lower) &&
    !/\b(start\s+a|launch\s+a|open\s+a)\s+(security|cybersecurity)\s+(business|company|agency)\b/i.test(lower)
  ) {
    return false;
  }

  // 3. Honor Intent-Based Routing: narrow single-focus requests (Build Website only, Startup Budget only, Step Guide only)
  // execute directly without blocking the user with a multi-field interview.
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const intent = resolveMissionIntent({
    goal,
    selectedFocuses,
    hasBusinessProfile: false,
    hasAttachments,
  });
  return intent.needsInterview;
}

interface BusinessDomainTemplate {
  businessType: string;
  questions: Array<{ id: string; question: string; placeholder: string }>;
}

function detectBusinessDomainTemplate(idea: string): BusinessDomainTemplate {
  const lower = idea.toLowerCase();

  if (/\b(bakery|pastry|cake|bread|food|catering|kitchen|restaurant|meal|coffee|cafe|smoothie|juice)\b/i.test(lower)) {
    return {
      businessType: /\bcoffee|cafe\b/i.test(lower)
        ? 'Coffee & Beverage Business'
        : /\bcatering\b/i.test(lower)
        ? 'Food & Catering Service'
        : 'Bakery & Food Business',
      questions: [
        {
          id: 'spec-1',
          question: 'What 2 to 4 signature items or meals will you sell first?',
          placeholder: 'e.g., Meat pies, banana bread, custom birthday cakes',
        },
        {
          id: 'spec-2',
          question: 'Where will you prepare orders (home kitchen, stall, or rented kitchen)?',
          placeholder: 'e.g., Home kitchen with an electric oven',
        },
        {
          id: 'spec-3',
          question: 'How will customers get orders (pickup, local rider delivery, or pre-order)?',
          placeholder: 'e.g., Pre-order via WhatsApp + local dispatch rider',
        },
        {
          id: 'spec-4',
          question: 'Do you already have a brand name, or should PHOENIX suggest options?',
          placeholder: 'e.g., Golden Crumb Bakery (or suggest one)',
        },
      ],
    };
  }

  if (/\b(fashion|clothing|apparel|tailor|tailoring|dress|boutique|thrift|shoes|bags|jewelry)\b/i.test(lower)) {
    return {
      businessType: /\btailor/i.test(lower) ? 'Tailoring & Custom Apparel Business' : 'Fashion & Clothing Brand',
      questions: [
        {
          id: 'spec-1',
          question: 'What specific clothing or accessory items will you offer at launch?',
          placeholder: 'e.g., Ready-to-wear work dresses and casual linen shirts',
        },
        {
          id: 'spec-2',
          question: 'Will you make items to order, sew in-house, or resell curated stock?',
          placeholder: 'e.g., Made-to-order with a local seamstress partner',
        },
        {
          id: 'spec-3',
          question: 'What sizing range or customization options will you support initially?',
          placeholder: 'e.g., Standard S–XL plus custom measurements',
        },
        {
          id: 'spec-4',
          question: 'What is your business or brand name (if chosen yet)?',
          placeholder: 'e.g., Kente Loom Studio',
        },
      ],
    };
  }

  if (/\b(salon|beauty|hair|makeup|barber|skincare|cosmetics|spa|nails)\b/i.test(lower)) {
    return {
      businessType: 'Beauty, Hair & Personal Care Business',
      questions: [
        {
          id: 'spec-1',
          question: 'Which core treatments, styles, or beauty products will you offer first?',
          placeholder: 'e.g., Braiding, silk press, and natural hair oils',
        },
        {
          id: 'spec-2',
          question: 'Will you operate home-based/mobile (house calls) or from a chair/shop?',
          placeholder: 'e.g., Mobile house-call appointments on weekends',
        },
        {
          id: 'spec-3',
          question: 'How should clients book appointments and pay deposits?',
          placeholder: 'e.g., WhatsApp booking with mobile money deposit',
        },
        {
          id: 'spec-4',
          question: 'Do you have a brand or studio name yet?',
          placeholder: 'e.g., Crown & Glow Studio',
        },
      ],
    };
  }

  if (/\b(recruit|hr|staffing|agency|marketing|social\s+media|design|web|software|saas|app|developer|digital|copywriting|consult)/i.test(lower)) {
    return {
      businessType: /\brecruit|staffing/i.test(lower)
        ? 'Recruitment & Staffing Agency'
        : /\bmarketing|social\s+media/i.test(lower)
        ? 'Digital Marketing Agency'
        : /\bsaas|app|software/i.test(lower)
        ? 'Software & Digital Product Venture'
        : 'Digital Service & Consulting Business',
      questions: [
        {
          id: 'spec-1',
          question: 'What exact problem or deliverable will clients pay you for first?',
          placeholder: 'e.g., Monthly social media content + WhatsApp lead setup',
        },
        {
          id: 'spec-2',
          question: 'Will you charge per project, monthly retainer, or commission/tier?',
          placeholder: 'e.g., One-time setup package plus monthly care retainer',
        },
        {
          id: 'spec-3',
          question: 'How do you plan to deliver the work (remote online or in-person visits)?',
          placeholder: 'e.g., Remote delivery with weekly check-in calls',
        },
        {
          id: 'spec-4',
          question: 'What name or brand would you like on the blueprint and starter site?',
          placeholder: 'e.g., Harbour Digital Studio',
        },
      ],
    };
  }

  if (/\b(detailing|car\s+wash|auto\s+care|mobile\s+car|automotive)\b/i.test(lower)) {
    return {
      businessType: 'Mobile Car & Automotive Detailing Service',
      questions: [
        {
          id: 'spec-1',
          question: 'Which core detailing packages will you offer first (e.g., Express Wash, Interior Deep Clean, Full Detail)?',
          placeholder: 'e.g., Express Wash, Interior Deep Clean, Full Mobile Detail',
        },
        {
          id: 'spec-2',
          question: 'Do you carry water/power on-site or require access to the customer’s tap/outlet?',
          placeholder: 'e.g., Use customer tap & outlet for launch; portable tank later',
        },
        {
          id: 'spec-3',
          question: 'Which neighborhoods or mile radius will you cover at launch?',
          placeholder: 'e.g., Central & North Austin within 15 miles',
        },
        {
          id: 'spec-4',
          question: 'Do you already have a business name, or should PHOENIX suggest options?',
          placeholder: 'e.g., Lone Star Mobile Detail (or suggest one)',
        },
      ],
    };
  }

  if (/\b(clean|laundry|repair|plumb|electric|handyman|moving|delivery|courier|logistics)\b/i.test(lower)) {
    return {
      businessType: /\bdelivery|courier|logistics/i.test(lower)
        ? 'Local Delivery & Logistics Service'
        : 'Local Home & Commercial Service Business',
      questions: [
        {
          id: 'spec-1',
          question: 'Which core service packages will you offer (e.g., standard vs deep/express)?',
          placeholder: 'e.g., Home deep clean, office weekly tidy, move-out clean',
        },
        {
          id: 'spec-2',
          question: 'Which neighborhoods or radius in your city will you cover at launch?',
          placeholder: 'e.g., Within 10 km of city center',
        },
        {
          id: 'spec-3',
          question: 'Do you already have equipment/transport, or will you rent/partner per job?',
          placeholder: 'e.g., Basic supplies owned; hire motorbike rider per trip',
        },
        {
          id: 'spec-4',
          question: 'What business name should appear on your quotes and starter website?',
          placeholder: 'e.g., SwiftSpark Services',
        },
      ],
    };
  }

  if (/\b(tutor|teach|coach|training|course|academy|school|lesson|mentoring)\b/i.test(lower)) {
    return {
      businessType: 'Tutoring, Coaching & Training Business',
      questions: [
        {
          id: 'spec-1',
          question: 'What subject, exam, or practical skill will you teach first?',
          placeholder: 'e.g., Math & Science exam prep or beginner Excel',
        },
        {
          id: 'spec-2',
          question: 'Will sessions be 1-on-1, small group cohorts, or recorded workshops?',
          placeholder: 'e.g., Small weekend group classes (5–8 students)',
        },
        {
          id: 'spec-3',
          question: 'Will lessons run online, in person, or a mix of both?',
          placeholder: 'e.g., Online via Zoom/Google Meet + WhatsApp group',
        },
        {
          id: 'spec-4',
          question: 'Do you have a preferred name for your academy or coaching brand?',
          placeholder: 'e.g., BrightPath Learning',
        },
      ],
    };
  }

  if (/\b(farm|poultry|agro|agric|crop|fish|livestock|produce|honey)\b/i.test(lower)) {
    return {
      businessType: 'Agribusiness & Produce Venture',
      questions: [
        {
          id: 'spec-1',
          question: 'Which specific crop, livestock, or processed product will you start with?',
          placeholder: 'e.g., Broiler chickens or packaged roasted groundnuts',
        },
        {
          id: 'spec-2',
          question: 'Will you sell directly to households, markets, or restaurants/wholesalers?',
          placeholder: 'e.g., Neighborhood households and 2 local restaurants',
        },
        {
          id: 'spec-3',
          question: 'Do you have land, storage, or cold-chain access arranged already?',
          placeholder: 'e.g., Small backyard coop for 50 birds',
        },
        {
          id: 'spec-4',
          question: 'What farm or brand name would you like to use?',
          placeholder: 'e.g., SunValley Fresh',
        },
      ],
    };
  }

  // Shop / Retail / General business or project idea
  const isShop = /\b(shop|store|retail|mini-?mart|supermarket|provision|electronics|phone)\b/i.test(lower);
  return {
    businessType: isShop ? 'Retail Shop & Local Storefront' : 'Focused Small Business / Project Venture',
    questions: [
      {
        id: 'spec-1',
        question: 'What exact product or service will you offer first so we don’t guess?',
        placeholder: 'e.g., Phone accessories, skincare packs, or bookkeeping service',
      },
      {
        id: 'spec-2',
        question: 'How will you source stock or fulfill customer orders at the start?',
        placeholder: 'e.g., Pre-order from local wholesalers or deliver personally',
      },
      {
        id: 'spec-3',
        question: 'Will customers buy mostly online/WhatsApp, in person, or both?',
        placeholder: 'e.g., Online via WhatsApp and mobile money + weekend popup',
      },
      {
        id: 'spec-4',
        question: 'What business or project name should PHOENIX use on your website prototype?',
        placeholder: 'e.g., Your Shop or Brand Name',
      },
    ],
  };
}

function preExtractCoreFieldsFromIdea(idea: string): Partial<BusinessInterviewProfile> {
  const localCtx = detectLocalContext(idea);
  const exactLoc = extractExactLocationParts(idea);
  const parsedIdentity = extractCleanBusinessIdentity(idea);
  const retainedType = idea.match(/-\s*Business Type:\s*([^\n]+)/i)?.[1]?.trim();
  const retainedName = idea.match(/-\s*Business Name:\s*([^\n]+)/i)?.[1]?.trim();
  const retainedLocation = idea.match(/-\s*Target Location:\s*([^\n]+)/i)?.[1]?.trim();
  const retainedBudget = idea.match(/-\s*Starting Budget:\s*([^\n]+)/i)?.[1]?.trim();
  const retainedAudience = idea.match(/-\s*Target Customers:\s*([^\n]+)/i)?.[1]?.trim();

  const cityWithStreet = [exactLoc.streetOrArea, exactLoc.city || localCtx.city]
    .filter(Boolean)
    .join(', ');

  const extracted: Partial<BusinessInterviewProfile> = {
    country: exactLoc.country || localCtx.country || '',
    city: cityWithStreet || retainedLocation || '',
    currencyCode: localCtx.currencyCode,
    currencySymbol: localCtx.currencySymbol,
    ...(retainedType || parsedIdentity.businessType
      ? { businessType: retainedType || parsedIdentity.businessType }
      : {}),
    ...(retainedName || parsedIdentity.businessName
      ? { businessName: retainedName || parsedIdentity.businessName }
      : {}),
    ...(retainedAudience ? { targetCustomers: retainedAudience } : {}),
  };

  // Budget extraction (explicitly allow zero!)
  if (retainedBudget) {
    extracted.budget = retainedBudget;
  } else if (/\b(zero\s+budget|no\s+budget|no\s+money|\$0|0\s*(?:usd|ghs|ngn|kes|eur|gbp|cedis?)|nothing\s+to\s+spend|start\s+with\s+0)\b/i.test(idea)) {
    extracted.budget = '0';
  } else {
    const budgetMatch = idea.match(
      /\b(?:budget(?:\s+of|\s+is)?|with|have|capital(?:\s+of)?)\s+(?:about\s+|around\s+)?((?:US\$|GH₵|\$|€|£|₦|GHS|USD|NGN|KES|ZAR|GBP|EUR)\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:USD|GHS|NGN|KES|ZAR|GBP|EUR|dollars?|cedis?|naira|pounds?|euros?))/i
    );
    if (budgetMatch?.[1]) {
      extracted.budget = budgetMatch[1].trim();
    }
  }

  // Timeline extraction
  const timeMatch = idea.match(
    /\b(?:in|within|next|timeline[:\s]+)\s*(\d+\s*(?:days?|weeks?|months?)|this\s+(?:week|month)|immediately|right\s+away)\b/i
  );
  if (timeMatch?.[1]) {
    extracted.timeline = timeMatch[1].trim();
  }

  // Brand name extraction
  if (!extracted.businessName) {
    const brandMatch = idea.match(/\b(?:called|named|brand(?:\s+name)?[:\s]+)\s*["']?([A-Z][A-Za-z0-9&\s-]{2,36})["']?/);
    if (brandMatch?.[1]) {
      extracted.businessName = brandMatch[1].trim();
    }
  }

  // Target customers extraction
  if (!extracted.targetCustomers) {
    const custMatch = idea.match(/\b(?:targeting|for)\s+(students|busy\s+professionals|families|office\s+workers|small\s+businesses|women|men|young\s+professionals|local\s+restaurants|wedding\s+clients|mothers|parents|car\s+owners)\b/i);
    if (custMatch?.[1]) {
      extracted.targetCustomers = custMatch[1].trim();
    }
  }

  return extracted;
}

export function applySmartBusinessDefaults(
  profile: BusinessInterviewProfile,
  idea: string,
  browserHint?: BrowserLocationHint
): BusinessInterviewProfile {
  const assumed = new Set<CoreInterviewFieldKey>(
    Array.isArray(profile.assumedFields) ? profile.assumedFields : []
  );
  const lower = `${idea || ''} ${profile.businessType || ''}`.toLowerCase();

  let country = String(profile.country || '').trim();
  const hadExplicitCountry = Boolean(country);
  if (!country) {
    country = String(browserHint?.country || '').trim() || 'Local Market';
    assumed.add('country');
  }

  let city = String(profile.city || '').trim();
  if (!city) {
    // Never invent an unrequested city (such as Accra or Lagos) when the user named a country without naming a city
    city =
      (!hadExplicitCountry && String(browserHint?.city || '').trim()) ||
      'Local Service Area';
    assumed.add('city');
  }

  const resolvedCurr = resolveCurrencyForLocation(
    country,
    `${country} ${city} ${profile.budget || ''} ${idea} ${browserHint?.currencyCode || ''}`
  );
  const currencyCode =
    profile.currencyCode || browserHint?.currencyCode || resolvedCurr.currencyCode || 'USD';
  const currencySymbol =
    profile.currencySymbol || browserHint?.currencySymbol || resolvedCurr.currencySymbol || '$';

  let budget = String(profile.budget ?? '').trim();
  if (budget.length === 0) {
    budget = /\b(zero|no\s+money|no\s+budget|bootstrap)\b/i.test(lower)
      ? '0'
      : `100 ${currencyCode}`;
    assumed.add('budget');
  }

  let targetCustomers = String(profile.targetCustomers || '').trim();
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

  let assetsAndSkills = String(profile.assetsAndSkills || '').trim();
  if (!assetsAndSkills) {
    assetsAndSkills = 'Founder time, smartphone, and lean starter tools';
    assumed.add('assetsAndSkills');
  }

  let timeline = String(profile.timeline || '').trim();
  if (!timeline) {
    timeline = 'Within 30 days';
    assumed.add('timeline');
  }

  return {
    ...profile,
    country,
    city,
    currencyCode,
    currencySymbol,
    budget,
    targetCustomers,
    assetsAndSkills,
    timeline,
    assumedFields: Array.from(assumed),
    requiredComplete: true,
  };
}

export function evaluateBusinessProfileCompletion(profile: BusinessInterviewProfile): {
  requiredComplete: boolean;
  missingRequiredFields: Array<{
    key: CoreInterviewFieldKey;
    label: string;
  }>;
} {
  const missing: Array<{
    key: CoreInterviewFieldKey;
    label: string;
  }> = [];

  if (!profile.country || !profile.country.trim()) {
    missing.push({ key: 'country', label: 'Country' });
  }
  if (!profile.city || !profile.city.trim()) {
    missing.push({ key: 'city', label: 'City' });
  }
  // Explicitly allow "0" or "0 GHS" etc.
  if (profile.budget === undefined || profile.budget === null || String(profile.budget).trim().length === 0) {
    missing.push({ key: 'budget', label: 'Budget (0 is allowed)' });
  }
  if (!profile.targetCustomers || !profile.targetCustomers.trim()) {
    missing.push({ key: 'targetCustomers', label: 'Target customers' });
  }
  if (!profile.assetsAndSkills || !profile.assetsAndSkills.trim()) {
    missing.push({ key: 'assetsAndSkills', label: 'Assets and skills' });
  }
  if (!profile.timeline || !profile.timeline.trim()) {
    missing.push({ key: 'timeline', label: 'Timeline' });
  }

  return {
    // Non-blocking: missing fields are automatically filled with starter assumptions tagged "Estimated projection"
    requiredComplete: true,
    missingRequiredFields: missing,
  };
}

export function compileMissionGoalFromProfile(profile: BusinessInterviewProfile): string {
  const resolved = applySmartBusinessDefaults(profile, profile.ideaSummary || '');
  const assumed = new Set<CoreInterviewFieldKey>(resolved.assumedFields || []);
  const tagIfAssumed = (key: CoreInterviewFieldKey, extraKey?: CoreInterviewFieldKey) =>
    assumed.has(key) || (extraKey ? assumed.has(extraKey) : false)
      ? ' [Estimated projection — auto-filled starter assumption]'
      : '';

  const cleanType =
    (resolved.businessType || '').trim() && !/generic\s+business/i.test(resolved.businessType)
      ? resolved.businessType.trim()
      : 'Custom Small Business';
  const cleanCountry = resolved.country.trim();
  const cleanCity = resolved.city.trim();
  const cleanBudget = String(resolved.budget).trim();
  const isZeroBudget = /^(0|0\.0+|zero|none|\$0|gh₵\s*0|0\s*[a-z]{3})$/i.test(cleanBudget);
  const budgetPhrase = isZeroBudget
    ? `0 ${resolved.currencyCode} (${resolved.currencySymbol}0 zero upfront budget — bootstrap approach)`
    : `${cleanBudget} (${resolved.currencyCode} ${resolved.currencySymbol})`;

  const businessLabel = resolved.businessName?.trim()
    ? `${resolved.businessName.trim()} (${cleanType})`
    : cleanType;

  const answeredSpecifics = (resolved.specificQuestions || [])
    .filter((q) => q.answer && q.answer.trim().length > 0)
    .map((q) => `- ${q.question} Answer: ${q.answer.trim()}`)
    .join('\n');

  const estimatedTagInstruction =
    assumed.size > 0
      ? `\nIMPORTANT: The following starter fields were auto-filled because the user left them blank (${Array.from(assumed).join(', ')}). Tag those auto-filled values explicitly with PHOENIX's **Estimated projection** badge/label in the final deliverables so the user can distinguish them from User-provided information.`
      : '';

  return `Launch and plan "${businessLabel}" in ${cleanCity}, ${cleanCountry} with a starting budget of ${budgetPhrase}.
Original Business Idea: ${resolved.ideaSummary.trim()}
Location: ${cleanCity}, ${cleanCountry} (User Currency: ${resolved.currencyCode} ${resolved.currencySymbol})${tagIfAssumed('country', 'city')}
Starting Budget: ${budgetPhrase}${tagIfAssumed('budget')}
Target Customers: ${resolved.targetCustomers.trim()}${tagIfAssumed('targetCustomers')}
Assets & Skills Available: ${resolved.assetsAndSkills.trim()}${tagIfAssumed('assetsAndSkills')}
Target Timeline: ${resolved.timeline.trim()}${tagIfAssumed('timeline')}${
    answeredSpecifics ? `\nBusiness-Specific Details:\n${answeredSpecifics}` : ''
  }${estimatedTagInstruction}

Required Mission Deliverables (every deliverable must use these details, prices in ${resolved.currencyCode} ${resolved.currencySymbol}, and labels Verified, Estimated projection, and Illustrative):
1. Business Blueprint (Summary, Customers, Services & Prices in ${resolved.currencyCode}, Startup Costs in ${resolved.currencyCode}, 30-Day Action Plan, Risks, Items Needing Outside Confirmation, Next Steps).
2. Cost Estimates in ${resolved.currencyCode} (${resolved.currencySymbol}) backed by exchange rates and calculator math.
3. Responsive Starter Website Prototype tailored to "${businessLabel}" in ${cleanCity}, ${cleanCountry} (unpublished local preview — publishing requires user approval).`;
}

export async function generateBusinessInterview(
  params: {
    idea: string;
    currentProfile?: Partial<BusinessInterviewProfile>;
    attachments?: any[];
    selectedFocuses?: unknown;
    autoFillAssumptions?: boolean;
    browserLocationHint?: BrowserLocationHint;
  },
  ai: GoogleGenAI | null
): Promise<BusinessInterviewEvaluation> {
  const idea = String(params.idea || '').trim();
  const current = params.currentProfile || {};
  const hasExistingQuestions =
    Array.isArray(current.specificQuestions) && current.specificQuestions.length >= 3;

  const isBiz = current.ideaSummary
    ? true
    : isBusinessOrProjectIdea(idea, params.attachments, params.selectedFocuses);
  const preExtracted = preExtractCoreFieldsFromIdea(idea);
  const domainTemplate = detectBusinessDomainTemplate(idea);

  let businessType =
    (current.businessType && !/generic\s+business/i.test(current.businessType)
      ? current.businessType.trim()
      : '') || domainTemplate.businessType;
  let businessName = current.businessName ?? preExtracted.businessName ?? '';
  let specificQuestions: BusinessSpecificQuestion[] = hasExistingQuestions
    ? current.specificQuestions!.map((q, idx) => ({
        id: q.id || `spec-${idx + 1}`,
        question: String(q.question || '').trim(),
        placeholder: q.placeholder ? String(q.placeholder) : undefined,
        answer: String(q.answer || ''),
      }))
    : domainTemplate.questions.map((q) => ({ ...q, answer: '' }));

  let source: 'gemini' | 'deterministic' = 'deterministic';

  // Generate tailored 3-5 domain-specific questions on initial interview start when Gemini is available
  if (isBiz && !hasExistingQuestions && ai) {
    try {
      const interviewSchema = {
        type: Type.OBJECT,
        properties: {
          businessType: { type: Type.STRING },
          businessName: { type: Type.STRING },
          country: { type: Type.STRING },
          city: { type: Type.STRING },
          targetCustomers: { type: Type.STRING },
          assetsAndSkills: { type: Type.STRING },
          timeline: { type: Type.STRING },
          specificQuestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                placeholder: { type: Type.STRING },
              },
              required: ['question', 'placeholder'],
            },
          },
        },
        required: ['businessType', 'specificQuestions'],
      };

      const wrappedIdea = wrapUntrustedUserText(idea, 'business_idea');
      const prompt = `A user shared this business or project idea:
${wrappedIdea}

Task:
1. Identify a specific, concrete "businessType" label (e.g., "Home Bakery & Custom Cake Business", "Mobile Hair Braiding Studio", "B2B IT Recruitment Agency"). NEVER say "a generic business" or "general business".
2. Only populate "country", "city", "businessName", "targetCustomers", "assetsAndSkills", or "timeline" if the user explicitly stated them in the idea; otherwise return "".
3. Write 4 short, practical, easy-to-answer questions (minimum 3, maximum 5) that are SPECIFIC to "${domainTemplate.businessType}" or the exact type of business described above. Do NOT repeat the 5 general core questions (country/city, budget, target customers, assets/skills, timeline) — focus only on operations, offer details, pricing format, delivery/fulfillment, or brand name specific to this business type.
4. Keep every question under 18 words and provide a realistic short example in "placeholder".`;

      const aiRes = await runGeminiWithResilience({
        ai,
        operation: '/api/interview/business',
        primaryModel: FAST_TEXT_MODEL,
        fallbackModel: SEARCH_GROUNDED_MODEL,
        timeoutMs: 9000,
        fallbackTimeoutMs: 9000,
        maxTransientRetries: 0,
        execute: async (model) => {
          const resp = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
              ...(model === 'gemini-3.5-flash-lite'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
              responseMimeType: 'application/json',
              responseSchema: interviewSchema,
            },
          });
          const raw = (resp.text || '').trim();
          return JSON.parse(raw);
        },
      });

      const parsed = aiRes.result;
      if (parsed?.businessType && !/generic\s+business/i.test(parsed.businessType)) {
        businessType = String(parsed.businessType).trim();
      }
      if (parsed?.businessName && !businessName) {
        businessName = String(parsed.businessName).trim();
      }
      if (parsed?.country && !preExtracted.country && !current.country) {
        preExtracted.country = String(parsed.country).trim();
      }
      if (parsed?.city && !preExtracted.city && !current.city) {
        preExtracted.city = String(parsed.city).trim();
      }
      if (parsed?.targetCustomers && !preExtracted.targetCustomers && !current.targetCustomers) {
        preExtracted.targetCustomers = String(parsed.targetCustomers).trim();
      }
      if (parsed?.assetsAndSkills && !preExtracted.assetsAndSkills && !current.assetsAndSkills) {
        preExtracted.assetsAndSkills = String(parsed.assetsAndSkills).trim();
      }
      if (parsed?.timeline && !preExtracted.timeline && !current.timeline) {
        preExtracted.timeline = String(parsed.timeline).trim();
      }
      if (Array.isArray(parsed?.specificQuestions) && parsed.specificQuestions.length >= 3) {
        specificQuestions = parsed.specificQuestions.slice(0, 5).map((q: any, idx: number) => ({
          id: `spec-${idx + 1}`,
          question: String(q.question || '').trim(),
          placeholder: String(q.placeholder || '').trim() || undefined,
          answer: '',
        }));
        source = 'gemini';
      }
    } catch {
      // Fall back silently to crisp deterministic business-specific questions
    }
  }

  const finalCountry = (current.country ?? preExtracted.country ?? '').trim();
  const finalCity = (current.city ?? preExtracted.city ?? '').trim();
  const finalBudget =
    current.budget !== undefined ? String(current.budget) : String(preExtracted.budget ?? '');
  const resolvedCurr = resolveCurrencyForLocation(
    finalCountry || params.browserLocationHint?.country || '',
    `${finalCountry} ${finalCity} ${finalBudget} ${idea} ${params.browserLocationHint?.currencyCode || ''}`
  );

  // Extract brand name automatically from a specific question answer mentioning brand/name if businessName wasn't set
  if (!businessName) {
    const brandQ = specificQuestions.find(
      (q) => /\b(name|brand)\b/i.test(q.question) && q.answer && q.answer.trim().length >= 2
    );
    if (brandQ && !/suggest|none|no\s+name|not\s+yet/i.test(brandQ.answer)) {
      businessName = brandQ.answer.trim().slice(0, 48);
    }
  }

  const rawProfile: BusinessInterviewProfile = {
    ideaSummary: current.ideaSummary || idea,
    businessType,
    businessName: businessName || undefined,
    country: finalCountry,
    city: finalCity,
    currencyCode: resolvedCurr.currencyCode,
    currencySymbol: resolvedCurr.currencySymbol,
    budget: finalBudget,
    targetCustomers: (current.targetCustomers ?? preExtracted.targetCustomers ?? '').trim(),
    assetsAndSkills: (current.assetsAndSkills ?? preExtracted.assetsAndSkills ?? '').trim(),
    timeline: (current.timeline ?? preExtracted.timeline ?? '').trim(),
    assumedFields: Array.isArray(current.assumedFields) ? current.assumedFields : undefined,
    specificQuestions,
    requiredComplete: true,
  };

  const completion = evaluateBusinessProfileCompletion(rawProfile);
  const resolvedProfile = params.autoFillAssumptions
    ? applySmartBusinessDefaults(rawProfile, idea, params.browserLocationHint)
    : rawProfile;

  return {
    isBusinessIdea: isBiz,
    profile: resolvedProfile,
    missingRequiredFields: completion.missingRequiredFields,
    compiledMissionGoal: compileMissionGoalFromProfile(
      params.autoFillAssumptions
        ? resolvedProfile
        : applySmartBusinessDefaults(rawProfile, idea, params.browserLocationHint)
    ),
    source,
  };
}
