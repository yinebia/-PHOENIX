import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { PHOENIX_IDENTITY_PROMPT } from '../config/phoenixIdentity';
import {
  FAST_TEXT_MODEL,
  SEARCH_GROUNDED_MODEL,
  runGeminiWithResilience,
} from './geminiClient';
import {
  UNTRUSTED_DATA_SECURITY_GUARD,
  wrapUntrustedUserText,
} from '../security/inputGuard';

export interface GoogleBusinessIntakeInput {
  businessName: string;
  businessType: string;
  addressOrServiceArea: string;
  phone: string;
  websiteUrl?: string;
}

export interface GoogleBusinessProfilePack {
  businessName: string;
  businessType: string;
  addressOrServiceArea: string;
  formattedAddress: string;
  phone: string;
  websiteUrl?: string;
  primaryCategory: string;
  secondaryCategories: string[];
  description750: string;
  suggestedHours: string;
  duplicateCheckSummary: string;
  duplicateCheckSteps: string[];
  verificationChecklist: string[];
  mapsSearchUrl: string;
  createProfileUrl: string;
  source: 'gemini' | 'deterministic';
  offlineFallbackNote?: string;
  generatedAt: string;
}

export function sanitizeWebsiteUrlInput(raw?: string): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: undefined };
  }
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Website URL must use http:// or https://.' };
    }
    return { valid: true, normalized: parsed.toString() };
  } catch {
    return { valid: false, error: 'Please enter a valid Website URL (e.g., https://mybusiness.com) or leave it blank.' };
  }
}

function clampDescription750(raw: string): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= 750) return clean;
  const sliced = clean.slice(0, 747);
  const lastSpace = sliced.lastIndexOf(' ');
  const cutoff = lastSpace > 580 ? sliced.slice(0, lastSpace) : sliced;
  return `${cutoff.replace(/[,;:\s]+$/, '')}.`;
}

function inferDeterministicCategories(businessType: string): {
  primaryCategory: string;
  secondaryCategories: string[];
  suggestedHours: string;
  isServiceArea: boolean;
} {
  const lower = businessType.toLowerCase();

  if (/\b(bakery|cake|pastry|bread)\b/.test(lower)) {
    return {
      primaryCategory: 'Bakery',
      secondaryCategories: ['Cake shop', 'Pastry shop', 'Caterer'],
      suggestedHours: 'Mon–Sat: 7:00 AM – 6:30 PM · Sun: Closed (Pre-orders only)',
      isServiceArea: false,
    };
  }
  if (/\b(coffee|cafe|espresso)\b/.test(lower)) {
    return {
      primaryCategory: 'Coffee shop',
      secondaryCategories: ['Cafe', 'Bakery', 'Takeout restaurant'],
      suggestedHours: 'Mon–Fri: 6:30 AM – 6:00 PM · Sat–Sun: 7:30 AM – 5:00 PM',
      isServiceArea: false,
    };
  }
  if (/\b(car\s*wash|detailing|auto\s*detail)\b/.test(lower)) {
    return {
      primaryCategory: 'Car detailing service',
      secondaryCategories: ['Car wash', 'Auto restoration service', 'Auto interior cleaning service'],
      suggestedHours: 'Mon–Sat: 8:00 AM – 6:00 PM · Sun: By appointment',
      isServiceArea: true,
    };
  }
  if (/\b(salon|hair|braid|barber|beauty|spa|skincare|nails)\b/.test(lower)) {
    return {
      primaryCategory: /\bbarber\b/.test(lower) ? 'Barber shop' : 'Hair salon',
      secondaryCategories: ['Beauty salon', 'Make-up artist', 'Beauty product supplier'],
      suggestedHours: 'Tue–Sat: 9:00 AM – 7:00 PM · Sun: 12:00 PM – 5:00 PM · Mon: Closed',
      isServiceArea: /\bmobile\b/.test(lower),
    };
  }
  if (/\b(clean|maid|janitor|laundry)\b/.test(lower)) {
    return {
      primaryCategory: /\blaundry\b/.test(lower) ? 'Laundry service' : 'House cleaning service',
      secondaryCategories: ['Commercial cleaning service', 'Carpet cleaning service', 'Window cleaning service'],
      suggestedHours: 'Mon–Sat: 8:00 AM – 6:00 PM · Sun: Closed',
      isServiceArea: true,
    };
  }
  if (/\b(restaurant|catering|food|kitchen|meal|grill)\b/.test(lower)) {
    return {
      primaryCategory: /\bcater\b/.test(lower) ? 'Caterer' : 'Restaurant',
      secondaryCategories: ['Takeout restaurant', 'Meal delivery', 'Event caterer'],
      suggestedHours: 'Mon–Sun: 10:00 AM – 9:00 PM',
      isServiceArea: /\bcater|delivery\b/.test(lower),
    };
  }
  if (/\b(agency|marketing|design|web|software|consult|recruit|hr|accounting|bookkeep)\b/.test(lower)) {
    return {
      primaryCategory: /\bmarketing|social\b/.test(lower)
        ? 'Marketing agency'
        : /\bweb|software\b/.test(lower)
        ? 'Website designer'
        : /\brecruit|hr\b/.test(lower)
        ? 'Recruiter'
        : 'Business management consultant',
      secondaryCategories: ['Advertising agency', 'Internet marketing service', 'Business development service'],
      suggestedHours: 'Mon–Fri: 9:00 AM – 5:30 PM · Sat–Sun: Closed',
      isServiceArea: true,
    };
  }
  if (/\b(shop|store|boutique|retail|fashion|clothing|tailor)\b/.test(lower)) {
    return {
      primaryCategory: /\btailor\b/.test(lower)
        ? 'Tailor'
        : /\bclothing|fashion|boutique\b/.test(lower)
        ? 'Clothing store'
        : 'Retail store',
      secondaryCategories: ['Boutique', 'Fashion accessories store', 'Gift shop'],
      suggestedHours: 'Mon–Sat: 9:00 AM – 7:00 PM · Sun: Closed',
      isServiceArea: false,
    };
  }
  return {
    primaryCategory: businessType.trim().slice(0, 60) || 'Local business',
    secondaryCategories: ['Local service', 'Business center', 'Small business consultant'],
    suggestedHours: 'Mon–Fri: 8:30 AM – 5:30 PM · Sat: 9:00 AM – 2:00 PM · Sun: Closed',
    isServiceArea: /\bmobile|service\s+area|delivery|remote\b/i.test(lower),
  };
}

function buildDeterministicPack(
  clean: GoogleBusinessIntakeInput,
  mapsSearchUrl: string,
  offlineFallbackNote?: string
): GoogleBusinessProfilePack {
  const inferred = inferDeterministicCategories(`${clean.businessType} ${clean.addressOrServiceArea}`);
  const isServiceArea =
    inferred.isServiceArea ||
    /\b(mobile|service\s*area|radius|citywide|across|neighborhoods|online|virtual)\b/i.test(
      clean.addressOrServiceArea
    );

  const formattedAddress = isServiceArea
    ? `Service Area: ${clean.addressOrServiceArea} (Hide residential/home address; list covered neighborhoods & city)`
    : `${clean.addressOrServiceArea} (Confirm exact suite/unit number matches signage and utility mail)`;

  const rawDescription =
    `${clean.businessName} is a trusted ${clean.businessType.toLowerCase()} serving customers in ${clean.addressOrServiceArea}. ` +
    `We focus on dependable quality, transparent pricing, fast communication, and friendly local service tailored to everyday clients and businesses. ` +
    `Reach out directly by phone to request a quick quote, ask about availability, or book your next order with our team.`;

  return {
    businessName: clean.businessName,
    businessType: clean.businessType,
    addressOrServiceArea: clean.addressOrServiceArea,
    formattedAddress,
    phone: clean.phone,
    websiteUrl: clean.websiteUrl,
    primaryCategory: inferred.primaryCategory,
    secondaryCategories: inferred.secondaryCategories.slice(0, 3),
    description750: clampDescription750(rawDescription),
    suggestedHours: inferred.suggestedHours,
    duplicateCheckSummary: `Search Google Maps for "${clean.businessName}" near "${clean.addressOrServiceArea}" before clicking Create so you claim any older listing instead of creating a duplicate (which triggers re-verification holds).`,
    duplicateCheckSteps: [
      `Open Google Maps and search "${clean.businessName}" + "${clean.addressOrServiceArea}".`,
      'Also search your business phone number on Google to confirm no old or auto-generated pin already claims it.',
      'If an existing pin appears, click "Own this business?" to claim it rather than creating a second profile.',
      'Use your exact legal or storefront name with zero keyword stuffing (never add city or phone tags to the name field).',
    ],
    verificationChecklist: [
      isServiceArea
        ? 'Prepare a short continuous 60–90s owner verification video showing branded tools/equipment, vehicle or workspace, and street/neighborhood signage (if service-area, select "Service-area business" and hide home street address).'
        : 'Prepare a short continuous 60–90s owner verification video showing permanent exterior signage, unlocking the door or entering the workspace, and business equipment/POS.',
      'Have official proof matching your exact Business Name & address ready (business registration certificate, utility bill, or lease) in case Google requests document review.',
      'Make sure your Website or social profile (if listed) matches the exact Business Name and phone number.',
      'Only submit once your phone is active so you can answer a verification call or SMS code if offered.',
    ],
    mapsSearchUrl,
    createProfileUrl: 'https://business.google.com/create',
    source: 'deterministic',
    offlineFallbackNote,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateGoogleBusinessPack(
  input: GoogleBusinessIntakeInput,
  ai: GoogleGenAI | null,
  options?: { aiOffline?: boolean }
): Promise<GoogleBusinessProfilePack> {
  const cleanName = String(input.businessName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  const cleanType = String(input.businessType || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  const cleanLocation = String(input.addressOrServiceArea || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 180);
  const cleanPhone = String(input.phone || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 48);
  const cleanWebsite = input.websiteUrl ? input.websiteUrl.trim().slice(0, 260) : undefined;

  const cleanInput: GoogleBusinessIntakeInput = {
    businessName: cleanName,
    businessType: cleanType,
    addressOrServiceArea: cleanLocation,
    phone: cleanPhone,
    websiteUrl: cleanWebsite,
  };

  const mapsSearchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${cleanName} ${cleanLocation}`
  )}`;

  if (options?.aiOffline || !ai) {
    return buildDeterministicPack(
      cleanInput,
      mapsSearchUrl,
      options?.aiOffline
        ? 'AI offline mode is active — prepared using structured local SEO templates without calling Gemini.'
        : undefined
    );
  }

  try {
    // Strictly pass ONLY redacted/non-PII business category & city/service area to Gemini (never personal phone or email)
    const guardedDetails = wrapUntrustedUserText(
      `Business Name: ${cleanName}\nBusiness Type / Category: ${cleanType}\nCity / Street Address or Service Area: ${cleanLocation}`,
      'gbp_business_details'
    );

    const gbpSchema = {
      type: Type.OBJECT,
      properties: {
        primaryCategory: { type: Type.STRING },
        secondaryCategories: { type: Type.ARRAY, items: { type: Type.STRING } },
        description750: { type: Type.STRING },
        formattedAddress: { type: Type.STRING },
        suggestedHours: { type: Type.STRING },
        duplicateCheckSummary: { type: Type.STRING },
        duplicateCheckSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
        verificationChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'primaryCategory',
        'secondaryCategories',
        'description750',
        'formattedAddress',
        'suggestedHours',
        'duplicateCheckSummary',
        'duplicateCheckSteps',
        'verificationChecklist',
      ],
    };

    const prompt = `Prepare an official-style, policy-compliant Google Business Profile starter pack for this local business:
${guardedDetails}

Requirements:
1. "primaryCategory": Official Google Business Profile category name matching this business type (e.g., "Bakery", "Car detailing service", "Hair salon", "Marketing agency").
2. "secondaryCategories": 2 to 4 relevant secondary Google categories.
3. "description750": Natural, high-trust local SEO business description strictly UNDER 750 characters (target 420–680 chars). Include city/area keywords naturally, highlight services, and NEVER include URLs, ALL CAPS hype, phone numbers, emails, or promotional discount spam (Google Business Policy prohibits URLs and phone numbers inside description).
4. "formattedAddress": Clean Google-compliant address formatting or explicit Service-Area instruction if the business travels to clients or omitted a street number.
5. "suggestedHours": Clear practical weekly operating hours string.
6. "duplicateCheckSummary": 1–2 concise sentences explaining how to avoid duplicate listing suspension before creating the profile.
7. "duplicateCheckSteps": 3–4 short actionable steps for duplicate check before submitting.
8. "verificationChecklist": 4 practical verification steps explaining what signage, tools/workspace, business document, and contact proof to show during Google's owner verification.`;

    const aiRes = await runGeminiWithResilience({
      ai,
      operation: '/api/google-business/prepare',
      primaryModel: FAST_TEXT_MODEL,
      fallbackModel: SEARCH_GROUNDED_MODEL,
      timeoutMs: 12000,
      fallbackTimeoutMs: 12000,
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
            responseSchema: gbpSchema,
          },
        });
        const text = (resp.text || '').trim();
        if (!text) throw new Error('Empty Gemini response for Google Business Profile.');
        return JSON.parse(text);
      },
    });

    const parsed = aiRes.result || {};
    const fallback = buildDeterministicPack(cleanInput, mapsSearchUrl);

    const primaryCategory = String(parsed.primaryCategory || '').trim() || fallback.primaryCategory;
    const secondaryCategories =
      Array.isArray(parsed.secondaryCategories) && parsed.secondaryCategories.length > 0
        ? parsed.secondaryCategories.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 4)
        : fallback.secondaryCategories;
    const description750 =
      String(parsed.description750 || '').trim().length >= 80
        ? clampDescription750(String(parsed.description750))
        : fallback.description750;
    const formattedAddress =
      String(parsed.formattedAddress || '').trim() || fallback.formattedAddress;
    const suggestedHours =
      String(parsed.suggestedHours || '').trim() || fallback.suggestedHours;
    const duplicateCheckSummary =
      String(parsed.duplicateCheckSummary || '').trim() || fallback.duplicateCheckSummary;
    const duplicateCheckSteps =
      Array.isArray(parsed.duplicateCheckSteps) && parsed.duplicateCheckSteps.length >= 2
        ? parsed.duplicateCheckSteps.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 5)
        : fallback.duplicateCheckSteps;
    const verificationChecklist =
      Array.isArray(parsed.verificationChecklist) && parsed.verificationChecklist.length >= 2
        ? parsed.verificationChecklist.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 6)
        : fallback.verificationChecklist;

    return {
      businessName: cleanName,
      businessType: cleanType,
      addressOrServiceArea: cleanLocation,
      formattedAddress,
      phone: cleanPhone,
      websiteUrl: cleanWebsite,
      primaryCategory,
      secondaryCategories,
      description750,
      suggestedHours,
      duplicateCheckSummary,
      duplicateCheckSteps,
      verificationChecklist,
      mapsSearchUrl,
      createProfileUrl: 'https://business.google.com/create',
      source: 'gemini',
      generatedAt: new Date().toISOString(),
    };
  } catch {
    return buildDeterministicPack(cleanInput, mapsSearchUrl);
  }
}
