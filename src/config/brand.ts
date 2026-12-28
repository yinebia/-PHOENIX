import phoenixEmblemAsset from '../assets/images/phoenix_golden_emblem_1795220196461.jpg';
import { PhoenixStage } from '../types/agent';

/**
 * Central Brand Identity Configuration
 * Working title & descriptor are isolated here so branding can be updated cleanly
 * following final trademark and domain clearance.
 */
export const BRAND_CONFIG = {
  name: 'PHOENIX',
  descriptor: 'AUTONOMOUS INTELLIGENCE',
  tagline: 'The AI that turns intentions into reality.',
  emblemSrc: phoenixEmblemAsset,
  emblemAlt: 'PHOENIX Golden Emblem',
  copyrightNotice: 'Working brand identity · Configurable for trademark clearance',
} as const;

export const FRIENDLY_STAGE_LABELS: Record<PhoenixStage, string> = {
  UNDERSTAND: '1. Understanding your goal',
  STRATEGISE: '2. Planning the steps',
  EXECUTE: '3. Getting the work done',
  COORDINATE: '4. Putting it together',
  VERIFY_RECOVER: '5. Checking the results',
  DELIVER: '6. Ready for you',
};

export const TECHNICAL_STAGE_LABELS: Record<PhoenixStage, string> = {
  UNDERSTAND: '1. Understand',
  STRATEGISE: '2. Strategise',
  EXECUTE: '3. Execute',
  COORDINATE: '4. Coordinate',
  VERIFY_RECOVER: '5. Verify & Recover',
  DELIVER: '6. Deliver',
};

export interface FriendlySuggestion {
  id: string;
  title: string;
  subtitle: string;
  goal: string;
  persona: string;
  depth: string;
  promptsAttachment?: boolean;
}

export const FRIENDLY_SUGGESTIONS: FriendlySuggestion[] = [
  {
    id: 'launch-business',
    title: 'Start a small local business',
    subtitle: 'Plan your offer, pricing, and starter website step by step',
    goal: 'Help me plan and launch a small local business step by step, including sensible startup budget estimates and a clean starter website.',
    persona: 'Apex Growth',
    depth: 'Standard DAG',
  },
  {
    id: 'launch-online-offer',
    title: 'Launch an online store or service',
    subtitle: 'Get a 30-day launch plan, pricing tiers, and customer outreach',
    goal: 'Help me turn my idea for an online store or service into a practical 30-day launch plan with starter pricing and a simple landing page.',
    persona: 'Apex Growth',
    depth: 'Standard DAG',
  },
  {
    id: 'build-shop-website',
    title: 'Build a website for my idea',
    subtitle: 'Create a mobile-friendly starter website preview in minutes',
    goal: 'Build a clean, responsive starter website preview for my business idea with clear service sections, pricing, and an inquiry button.',
    persona: 'Vanguard Architect',
    depth: 'Standard DAG',
  },
  {
    id: 'understand-photo',
    title: 'Review a photo or document',
    subtitle: 'Attach an image, menu, or note for clear next steps',
    goal: 'Help me review this photo or document. Explain what is inside clearly and suggest practical next steps.',
    persona: 'Vanguard Architect',
    depth: 'Rapid Sprint',
    promptsAttachment: true,
  },
];

export { CELEBRATION_HEADLINES } from '../utils/celebration';
