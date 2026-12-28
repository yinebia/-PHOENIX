import { extractMathExpression } from '../tools/mathExtractor';
import {
  cleanExtractedIndustryLabel,
  extractCleanBusinessIdentity,
  extractExactLocationParts,
  extractWebsiteSpecOverrides,
} from '../tools/requirementExtractor';
import { detectVisualCategory } from '../templates/visualCatalogue';
import type {
  AdviceContextMemory,
  ConversationContextState,
  MessageClassificationCategory,
  StoredChatMessage,
  StoredMission,
} from '../workspaceStore';
import {
  sanitizeUntrustedText,
  wrapUntrustedUserText,
} from '../security/inputGuard';
import {
  isPhoenixSelfQuery,
  containsMythologicalPhoenixDrift,
  PHOENIX_SELF_KNOWLEDGE_SUMMARY,
  stripFakeWebsiteActionLinks,
} from '../config/phoenixIdentity';

export type AdviceIntent = 'information' | 'planning' | 'execution';

export const MESSAGE_CLASSIFICATION_VALUES: MessageClassificationCategory[] = [
  'ordinary_question',
  'follow_up',
  'new_mission',
  'improve_previous_work',
  'question_about_my_own_mistake',
  'topic_change',
];

export type TravelIntentCategory =
  | 'none'
  | 'leisure_trip'
  | 'work_study_relocation'
  | 'visa_immigration'
  | 'unclear_travel';

export type EmotionalToneCategory = 'none' | 'emotional_personal' | 'serious_distress';

export interface MessageClassificationResult {
  classification: MessageClassificationCategory;
  rewrittenQuestion: string;
  isUnclear: boolean;
  clarifyingQuestion: string;
  confidence: number;
  reason: string;
  source: 'gemini' | 'local';
  travelIntent?: TravelIntentCategory;
  emotionalTone?: EmotionalToneCategory;
  wantsToBuildOrStart?: boolean;
  adviceIntent?: AdviceIntent;
}

export type ChatIntent =
  | 'previous_mission_question'
  | 'continue_mission'
  | 'improve_mission'
  | 'add_requirement'
  | 'fix_mission'
  | 'create_new_mission'
  | 'explain_phoenix'
  | 'normal_question';

export type FollowUpIntent =
  | 'new_topic'
  | 'follow_up_question'
  | 'clarification'
  | 'correction'
  | 'request_more_detail'
  | 'request_example'
  | 'request_continue_explanation'
  | 'mission_continuation_or_improvement'
  | 'tool_or_research_request'
  | 'ambiguous_needs_clarification';

export type SubjectCategory = ConversationContextState['subjectCategory'];

export type ConversationDecisionMode =
  | 'clarify_ambiguity'
  | 'previous_mission_review'
  | 'mission_continuation'
  | 'explain_phoenix'
  | 'accept_mission_offer'
  | 'launch_mission_request'
  | 'practical_guidance_and_questions'
  | 'direct_answer';

export interface ChatFollowUpSuggestion {
  id: string;
  label: string;
  kind:
    | 'prompt'
    | 'open_mission'
    | 'continue_mission'
    | 'improve_mission'
    | 'fix_mission'
    | 'new_mission'
    | 'open_interview';
  prompt?: string;
  missionId?: string;
  changeRequest?: string;
}

export interface ClientMissionSummaryInput {
  id: string;
  title?: string;
  goal?: string;
  status?: string;
  progress?: number;
  currentVersion?: number;
  lastChangeSummary?: string;
  startedAt?: string;
  tasks?: Array<{
    id?: string;
    title?: string;
    status?: string;
    tool?: string;
    error?: string;
    expectedArtifact?: string;
  }>;
  artifacts?: Array<{
    name?: string;
    filename?: string;
    title?: string;
    format?: string;
  }>;
  report?: {
    overallMissionStatus?: string;
    satisfactionScore?: number;
    executiveSummary?: string;
  };
}

export interface CompactMissionDigest {
  id: string;
  title: string;
  goal: string;
  status: string;
  progress: number;
  currentVersion: number;
  lastChangeSummary?: string;
  startedAt: string;
  completedSteps: string[];
  failedSteps: Array<{ title: string; error?: string }>;
  pendingSteps: string[];
  artifactNames: string[];
  hasHtmlPrototype: boolean;
  satisfactionScore?: number;
  executiveSummary?: string;
}

export interface ExtractedIdentityResult {
  identity: {
    name?: string;
    professionOrRole?: string;
    hometownOrPlace?: string;
    preferredLanguage?: string;
  };
  newlyRevealedFields: Array<'name' | 'professionOrRole' | 'hometownOrPlace' | 'preferredLanguage'>;
  isPureIntroduction: boolean;
  isExplicitIntroPhrase?: boolean;
  isCandidateStandaloneName?: boolean;
}

export interface CreativeContentRequestInfo {
  isCreativeRequest: boolean;
  workType: 'song' | 'poem' | 'story' | 'script' | 'speech' | 'bio' | 'creative piece';
  missingFields: Array<'name' | 'place' | 'language'>;
}

export interface IdentityFollowUpOffer {
  targetLabel: string;
  questionText: string;
  suggestionPrompt: string;
}

export interface ConversationSignals {
  followUpIntent: FollowUpIntent;
  decisionMode: ConversationDecisionMode;
  possibleInterpretationNote?: string;
  hasAmbiguousTypo?: boolean;
  ambiguousAlternatives?: [string, string];
  resolvedMessage: string;
  clarifyingQuestionNeeded?: string;
  underlyingChallenges: string[];
  statedLocation?: string;
  earlierMissionLocationPrompt?: string;
  userIdentity?: {
    name?: string;
    professionOrRole?: string;
    hometownOrPlace?: string;
    preferredLanguage?: string;
  };
  newlyRevealedIdentityFields?: Array<'name' | 'professionOrRole' | 'hometownOrPlace' | 'preferredLanguage'>;
  isPureIdentityIntroduction?: boolean;
  isExplicitIntroPhrase?: boolean;
  isCandidateStandaloneName?: boolean;
  offerApplyIdentityToWork?: IdentityFollowUpOffer;
  creativeRequest?: CreativeContentRequestInfo;
  domain: 'business' | 'career' | 'education' | 'technology' | 'research' | 'general';
  asksAboutPlatformsOrOpportunities: boolean;
  shouldOfferMission: boolean;
  wantsToBuildOrStart: boolean;
  adviceIntent?: AdviceIntent;
  adviceMemory?: AdviceContextMemory;
  emotionalTone: EmotionalToneCategory;
  travelIntent: TravelIntentCategory;
  missionOfferTitle?: string;
  missionOfferPrompt?: string;
  acceptedMissionGoal?: string;
}

export interface ContextualToolPlan {
  primaryMode: 'direct_reasoning' | 'web_search' | 'website_builder' | 'calculator' | 'mission_update';
  needsLiveSearch: boolean;
  reason: string;
}

export function isExplicitWebsiteBuildRequest(rawText: string): boolean {
  const clean = String(rawText || '').trim();
  if (!clean) return false;
  if (
    /^\s*(?:what\s+should|how\s+do|how\s+can|can\s+you\s+explain|tell\s+me\s+about|why|should\s+i)\b/i.test(
      clean
    ) &&
    !/\b(?:build|create|generate|make|design)\s+(?:a|an|my|our|the)?\s*(?:starter\s+)?(?:website|landing\s+page|homepage|storefront|site|prototype)\b/i.test(
      clean
    )
  ) {
    return false;
  }
  return /\b(?:build|create|make|design|generate|launch|give\s+me)\s+(?:a|an|my|our|the)?\s*(?:starter\s+)?(?:website|landing\s+page|web\s+page|homepage|storefront|site|prototype)\b/i.test(
    clean
  );
}

export function isWebsiteEditOrUpdateRequest(
  rawText: string,
  activeContext?: ConversationContextState,
  history: StoredChatMessage[] = []
): boolean {
  const clean = String(rawText || '').trim();
  const lower = clean.toLowerCase();
  if (!clean) return false;
  if (
    /^\s*(?:what\s+should|how\s+do|how\s+can|can\s+you\s+explain|tell\s+me\s+about|why)\b/i.test(
      lower
    ) &&
    !/\b(?:change|re-?change|switch|convert|update|edit|modify|replace|rename)\b/i.test(lower)
  ) {
    return false;
  }

  const inWebsiteThread = Boolean(
    activeContext?.subjectCategory === 'website_project' ||
      activeContext?.adviceMemory?.topicKind === 'website' ||
      history.some(
        (m) =>
          Boolean(m.prototypePreview) ||
          /\b(starter\s+website|website\s+prototype|open\s+preview|starter_website_prototype)\b/i.test(
            m.text || ''
          )
      )
  );

  const hasEditVerb =
    /\b(re-?change|change|switch|convert|turn\s+(?:this|the|it)\s+into|update|edit|modify|replace|rename|make\s+(?:it|the)|use|set|fix|rebuild|regenerate|refresh|adjust|instead)\b/i.test(
      lower
    );
  const mentionsSiteSurface =
    /\b(website|site|prototype|storefront|landing\s+page|homepage|preview|catalogue|catalog|menu|template|design|layout|theme|palette)\b/i.test(
      lower
    );
  if (hasEditVerb && mentionsSiteSurface) {
    return true;
  }

  if (
    inWebsiteThread &&
    (hasEditVerb || /\b(?:add|remove|put|make|set)\b/i.test(lower)) &&
    /\b(photos?|images?|pictures?|industry|business\s*(?:type|name)|company\s*name|name|pric(?:e|es|ing)|cost|colors?|palette|theme|dark\s*mode|light\s*mode|template|design|layout|location|city|street|address|country|place|bakery|bakeshop|ice\s*cream|gelato|economy\s*store|general\s*store|store|shop|restaurant|food|taxi|ride|delivery|hotel|salon|fashion|electronics|faq|testimonials?)\b/i.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Detects affirmative user confirmations ("Yes", "Do it", "Generate it now")
 * or prototype status/preview requests ("Where is the prototype now?") inside
 * an active website conversation so Chat Mode immediately renders the Website
 * Preview Card instead of looping or triggering unrelated web searches.
 */
export function isWebsiteConfirmationOrStatusQuery(
  rawText: string,
  activeContext?: ConversationContextState,
  history: StoredChatMessage[] = []
): boolean {
  const clean = String(rawText || '').trim();
  const lower = clean.toLowerCase().replace(/[.!?]+$/g, '');
  if (!clean) return false;

  // If user explicitly requests launching a full 6-stage mission, treat as mission launch rather than inline card only
  if (
    /\b(?:start|launch|run|create)\s+(?:a\s+|the\s+)?(?:full\s+)?mission\b/i.test(lower)
  ) {
    return false;
  }

  const asksPrototypeStatusDirectly =
    /\b(?:where\s+is\s+(?:the|my)\s+(?:website|site|prototype|preview|link|download|html)|where'?s\s+(?:the|my)\s+(?:website|site|prototype|preview|html)|show\s+(?:me\s+)?(?:the|my)\s+(?:website|prototype|preview)|open\s+(?:the\s+)?preview|download\s+(?:the\s+)?(?:html|prototype|website|starter\s+site)|give\s+me\s+(?:the\s+)?(?:preview|prototype|download|link)|can\s+i\s+(?:see|view|open|download)\s+(?:the\s+)?(?:website|prototype|preview)|render\s+(?:the\s+)?(?:website|prototype|preview))\b/i.test(
      lower
    );
  if (asksPrototypeStatusDirectly) {
    return true;
  }

  const lastModelMsg = [...history].reverse().find((m) => m.role === 'model');
  const lastModelMentionsWebsite = Boolean(
    lastModelMsg &&
      /\b(starter\s+website|website\s+prototype|landing\s+page|website\s+builder|open\s+preview|download\s+html|starter_website_prototype|build\s+(?:your|the)\s+(?:branded\s+)?(?:starter\s+)?website)\b/i.test(
        lastModelMsg.text || ''
      )
  );
  const inWebsiteThread =
    activeContext?.subjectCategory === 'website_project' ||
    activeContext?.adviceMemory?.topicKind === 'website' ||
    lastModelMentionsWebsite;

  if (!inWebsiteThread) {
    return false;
  }

  const isWebsiteConfirmPhrase =
    isAffirmativeAcceptance(clean) ||
    /^(?:yes|yeah|yep|yup|sure|ok|okay|do\s+it|go\s+ahead|generate\s+it(?:\s+now)?|build\s+it(?:\s+now)?|create\s+it(?:\s+now)?|make\s+it(?:\s+now)?|show\s+me|let'?s\s+go|proceed|start\s+building|generate\s+now|build\s+now|build\s+the\s+website|generate\s+the\s+website|create\s+the\s+prototype|generate\s+the\s+prototype|do\s+it\s+now)$/i.test(
      lower
    );

  return isWebsiteConfirmPhrase;
}

export function isCasualConversationalMessage(rawText: string): boolean {
  const clean = String(rawText || '').trim();
  const lower = clean.toLowerCase();
  if (!clean) return false;

  if (isSelfIntroductionMessage(clean) || Boolean(extractStandaloneCandidateName(clean))) {
    return true;
  }

  // Explicitly NOT casual if user asks to search/look up/build/check/verify or mentions real-world topics
  if (
    /\b(search(?:\s+the\s+web|\s+online|\s+google)?|look\s+up|find\s+out|verify|legitimate|scam|fraud|exchange\s+rate|latest\s+news|current\s+(?:price|cost|rate|law|rules|weather)|build\s+(?:a|an|my)|create\s+(?:a|an|my)|website|prototype|mission)\b/i.test(
      lower
    )
  ) {
    return false;
  }

  const casualCandidate = /\s/.test(lower)
    ? lower
        .replace(/[,\s]+\b(?:phoenix|there|friend|assistant|everyone|today)\b(?=[,\s!?.]|$)/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
    : lower;

  // Greetings, pleasantries, closings, acknowledgments, and conversational check-ins
  if (
    /^(?:hi+|hello+|hey+|yo|greetings|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you(?:\s+doing)?|how'?s\s+it\s+going|how\s+do\s+you\s+do|what'?s\s+up|sup|nice\s+to\s+meet\s+you|pleased\s+to\s+meet\s+you|thanks?(?:\s+(?:so\s+much|a\s+lot|you|again))?|thank\s+you(?:\s+(?:so\s+much|very\s+much))?|you'?re\s+welcome|ok|okay|cool|great|awesome|got\s+it|sounds\s+good|alright|bye|goodbye|see\s+you(?:\s+later)?|take\s+care|have\s+a\s+(?:good|great|nice)\s+day|testing|test)(?:[,\s]+(?:hi+|hello+|hey+|how\s+are\s+you(?:\s+doing)?|how'?s\s+it\s+going))?[,!?\s.]*$/i.test(
      casualCandidate
    )
  ) {
    return true;
  }

  if (
    /^(?:hi|hello|hey|ok|okay|sure|good\s+(?:morning|afternoon|evening))?[,\s]*(?:can\s+we\s+(?:talk|chat)|let'?s\s+(?:talk|chat)|i\s+want\s+to\s+(?:talk|chat)(?:\s+with\s+you)?|just\s+(?:saying\s+hi|checking\s+in)|are\s+you\s+there|are\s+you\s+ready|how\s+(?:do|can)\s+(?:we|i)\s+(?:communicate|talk|chat)(?:\s+with\s+you)?)[.!?\s]*$/i.test(
      casualCandidate
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Returns true ONLY when the current turn explicitly asks for external/real-world
 * factual lookup, verification, pricing, or web research. Never returns true on
 * casual chat, self-introductions, short confirmations ("Yes", "Do it", "Generate it now"),
 * prototype status queries ("Where is the prototype now?"), or conversational website/creative turns.
 */
export function isExplicitExternalSearchQuery(
  rawText: string,
  category?: SubjectCategory
): boolean {
  const clean = String(rawText || '').trim();
  const lower = clean.toLowerCase();
  if (!clean) return false;

  if (isCasualConversationalMessage(clean)) {
    return false;
  }

  if (
    /\b(?:what(?:'s| is)|tell me|remind me(?: of)?|do you remember|remember)\s+(?:my|our)\s+(?:name|hometown|home\s*town|city|town|place|location|country|role|job|profession|occupation|language|business|idea|company|project|budget|goal|plan)\b|\bwho\s+am\s+i\b/i.test(
      lower
    )
  ) {
    return false;
  }

  if (isAffirmativeAcceptance(clean)) return false;
  if (
    /^(?:hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you|ok|okay|cool|great|yes|no|do\s+it|go\s+ahead|generate\s+it(?:\s+now)?|build\s+it(?:\s+now)?)[.!?\s]*$/i.test(
      lower
    )
  ) {
    return false;
  }

  if (
    isExplicitWebsiteBuildRequest(clean) ||
    /\b(?:where\s+is\s+(?:the|my)\s+(?:website|site|prototype|preview|link|download)|where'?s\s+(?:the|my)\s+(?:website|site|prototype|preview)|open\s+(?:the\s+)?preview|download\s+(?:the\s+)?(?:html|prototype|website))\b/i.test(
      lower
    )
  ) {
    return false;
  }

  if (
    category === 'website_project' ||
    category === 'personal_emotional' ||
    category === 'creative_writing'
  ) {
    return /\b(search(?:\s+the\s+web|\s+online|\s+google)?|look\s+up|latest\s+(?:news|data|rules|prices|rates)|official\s+(?:website|site|registry)|competitors\s+in)\b/i.test(
      lower
    );
  }

  if (category === 'company_research') {
    return /\b(search(?:\s+the\s+web|\s+online|\s+google)?|look\s+up|find\s+(?:out|online|information\s+about)|check\s+(?:online|sources|whether|if|this\s+company|that\s+company)|verify(?:\s+online|\s+whether|\s+if|\s+this\s+company|\s+that\s+company)?|is\s+(?:it|this|that|[\w\s]{2,35})\s+(?:legit|legitimate|real|a\s+scam|fraud|safe|trustworthy)|legitimate|scam|fraud|background\s+check|reviews\s+of)\b/i.test(
      lower
    );
  }

  if (category === 'work_study_abroad' || category === 'visa_immigration') {
    return /\b(search(?:\s+the\s+web|\s+online|\s+google)?|look\s+up|find\s+(?:out|online|verified|official|agencies|companies|scholarships|programs|universities)|check\s+(?:online|sources|official|requirements|rules)|verify|official\s+(?:website|site|immigration|labour|labor|embassy|portal|registry|rules|fees)|companies\s+hiring|verified\s+agencies|latest\s+(?:rules|requirements|fees|news)|current\s+(?:rules|requirements|fees|law)|visa\s+(?:requirements|rules|fees|process))\b/i.test(
      lower
    );
  }

  return /\b(search(?:\s+the\s+web|\s+online|\s+google)?|look\s+up|google\s+[a-z0-9]|find\s+(?:out|online|sources|agencies|companies|verified)|check\s+(?:online|sources|whether|if\s+[\w\s]{2,30}\s+is\s+(?:real|legit|safe|scam))|verify\s+(?:online|whether|if|this\s+company|that\s+company)|latest\s+(?:news|data|rules|prices|rates|update|requirements)|current\s+(?:price|cost|rate|law|rules|regulation|requirements|weather|exchange\s+rate|fees)|exchange\s+rate|official\s+(?:website|site|immigration|labour|labor|embassy|portal|registry)|how\s+much\s+does\b.+\bcost\b|statistics?\s+(?:on|for|about)|market\s+size\s+(?:of|for)|competitors\s+in|news\s+about|who\s+is\s+the\s+current|what\s+are\s+the\s+current)\b/i.test(
    lower
  );
}

export interface RelevanceCheckResult {
  passed: boolean;
  issues: string[];
  revisedReply: string;
}

const KNOWN_STT_CORRECTIONS: Array<{
  pattern: RegExp;
  contextPattern?: RegExp;
  contextCategories?: SubjectCategory[];
  replaceRegex?: RegExp;
  replaceWith?: string;
  correctedPhrase: string;
  explanation: string;
}> = [
  {
    pattern:
      /\b(copy\s?writing|coding|programming|marketing|design|accounting|seo|sales|writing)\s+(?:is\s+|as\s+)?(?:a\s+)?girl\b|\bis\s+(copy\s?writing|coding|programming|marketing|design|accounting|seo|sales)\s+a\s+girl\b/i,
    contextPattern:
      /\b(skill|learn|business|career|freelance|income|work|job|course|study|ability|trade)\b/i,
    replaceRegex: /\bgirl\b/gi,
    replaceWith: 'skill',
    correctedPhrase: 'skill',
    explanation:
      'The user wrote "a girl" in a skills/career/business context and likely meant "a skill" (possible speech-to-text or spelling slip).',
  },
  {
    pattern: /\b(football|soccer|tennis|basketball|sports?|win(?:ning)?)\s+bats?\b|\bbats?\b/i,
    contextPattern: /\b(bet|bets|betting|wager|odds|bookmaker|football|soccer)\b/i,
    contextCategories: ['sports_betting'],
    replaceRegex: /\bbats?\b/gi,
    replaceWith: 'bet',
    correctedPhrase: 'bet',
    explanation:
      'Interpreted "bat" as "bet" in the context of your betting question.',
  },
  {
    pattern: /\bno\s+expirence\b|\bno\s+experiance\b/i,
    replaceRegex: /\bno\s+exp[ei]r[ia]nce\b/gi,
    replaceWith: 'no experience',
    correctedPhrase: 'no experience',
    explanation: 'Minor spelling slip for "no experience".',
  },
  {
    pattern: /\bco[-\s]?funder\b/i,
    contextPattern: /\b(idea|startup|business|partner|friend|team|equity|collaborat)\b/i,
    contextCategories: ['business'],
    replaceRegex: /\bco[-\s]?funder\b/gi,
    replaceWith: 'co-founder',
    correctedPhrase: 'co-founder',
    explanation:
      'User likely meant "co-founder" rather than "co-funder" given the business/collaboration context.',
  },
  {
    pattern: /\bstatup\b|\bstartap\b/i,
    replaceRegex: /\b(statup|startap)\b/gi,
    replaceWith: 'startup',
    correctedPhrase: 'startup',
    explanation: 'Minor spelling slip for "startup".',
  },
  {
    pattern: /\bcollabrator(s)?\b|\bcolaborator(s)?\b/i,
    replaceRegex: /\bcol+aborator(s)?\b/gi,
    replaceWith: 'collaborator$1',
    correctedPhrase: 'collaborator',
    explanation: 'Minor spelling slip for "collaborator".',
  },
  {
    pattern: /\blegitmate\b|\blegitamit\b/i,
    replaceRegex: /\blegit[ia]m[ia]te?\b/gi,
    replaceWith: 'legitimate',
    correctedPhrase: 'legitimate',
    explanation: 'Minor spelling slip for "legitimate".',
  },
];

export function mergeMissionsForChatIntelligence(
  backendMissions: StoredMission[],
  clientSummaries?: ClientMissionSummaryInput[]
): CompactMissionDigest[] {
  const byId = new Map<string, CompactMissionDigest>();

  for (const m of backendMissions || []) {
    const tasks = Array.isArray(m.tasks) ? m.tasks : [];
    const artifacts = Array.isArray(m.artifacts) ? m.artifacts : [];
    const artifactNames = artifacts
      .map((a: any) => String(a?.name || a?.filename || a?.title || '').trim())
      .filter(Boolean);
    byId.set(m.id, {
      id: m.id,
      title: String(m.title || 'Untitled Mission'),
      goal: String(m.goal || ''),
      status: String(m.status || 'idle'),
      progress: Number(m.progress) || 0,
      currentVersion: Number(m.currentVersion) || 1,
      lastChangeSummary: m.lastChangeSummary,
      startedAt: String(m.startedAt || m.updatedAt || new Date().toISOString()),
      completedSteps: tasks
        .filter((t: any) => t?.status === 'completed')
        .map((t: any) => String(t.title || t.id)),
      failedSteps: tasks
        .filter((t: any) => t?.status === 'failed')
        .map((t: any) => ({
          title: String(t.title || t.id),
          error: t.error ? String(t.error) : undefined,
        })),
      pendingSteps: tasks
        .filter((t: any) =>
          ['pending', 'paused', 'awaiting_approval', 'running', 'retrying'].includes(
            String(t?.status || '')
          )
        )
        .map((t: any) => String(t.title || t.id)),
      artifactNames,
      hasHtmlPrototype: artifactNames.some((n) => n.toLowerCase().endsWith('.html')),
      satisfactionScore:
        typeof m.report?.satisfactionScore === 'number'
          ? m.report.satisfactionScore
          : undefined,
      executiveSummary: m.report?.executiveSummary
        ? String(m.report.executiveSummary).slice(0, 320)
        : undefined,
    });
  }

  if (Array.isArray(clientSummaries)) {
    for (const c of clientSummaries.slice(0, 12)) {
      if (!c || typeof c.id !== 'string' || byId.has(c.id)) continue;
      const tasks = Array.isArray(c.tasks) ? c.tasks : [];
      const artifactNames = Array.isArray(c.artifacts)
        ? c.artifacts
            .map((a: any) => String(a?.name || a?.filename || a?.title || '').trim())
            .filter(Boolean)
        : [];
      byId.set(c.id, {
        id: c.id,
        title: String(c.title || 'Untitled Mission').slice(0, 200),
        goal: String(c.goal || '').slice(0, 1000),
        status: String(c.status || 'idle'),
        progress: Number(c.progress) || 0,
        currentVersion: Number(c.currentVersion) || 1,
        lastChangeSummary: c.lastChangeSummary,
        startedAt: String(c.startedAt || new Date().toISOString()),
        completedSteps: tasks
          .filter((t) => t?.status === 'completed')
          .map((t) => String(t.title || t.id)),
        failedSteps: tasks
          .filter((t) => t?.status === 'failed')
          .map((t) => ({
            title: String(t.title || t.id),
            error: t.error ? String(t.error) : undefined,
          })),
        pendingSteps: tasks
          .filter((t) =>
            ['pending', 'paused', 'awaiting_approval'].includes(String(t?.status || ''))
          )
          .map((t) => String(t.title || t.id)),
        artifactNames,
        hasHtmlPrototype: artifactNames.some((n) => n.toLowerCase().endsWith('.html')),
        satisfactionScore: c.report?.satisfactionScore,
        executiveSummary: c.report?.executiveSummary?.slice(0, 320),
      });
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
}

function isAffirmativeAcceptance(message: string): boolean {
  const lower = message.trim().toLowerCase().replace(/[.!?]+$/g, '');
  if (!lower || lower.length > 140) return false;
  if (/^(no|nope|nah|not yet|maybe later|cancel|don'?t|just\s+(?:tips|advice|info))\b/i.test(lower)) return false;
  return /^(yes(\s+please)?|yeah|yep|sure(\s+thing)?|ok(ay)?|sounds good|let'?s do (that|it|this)|let'?s work on (that|it|this)|let'?s (?:plan|build|start) (?:that|it|this)|go ahead(?:\s+and)?(?:\s+(?:build|plan|start|create))?|please do|do it|build (?:it|that|this)(?:\s+for\s+me)?|start (?:that|it|the mission)|turn it into a mission|yes,?\s*(?:let'?s|please|start|work on|create|build|plan|help me build|help me plan))/i.test(
    lower
  );
}

function isAdviceInterrogative(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (!lower) return false;
  return (
    /^(?:what|how|why|which|where|when|should\s+i|do\s+i\s+need|could\s+you\s+explain|can\s+you\s+explain|tell\s+me\s+(?:what|how))\b/i.test(
      lower
    ) ||
    /\b(what\s+(?:should|do|can|could|would|needs?\s+to)\s+i|what\s+to\s+include|how\s+(?:should|do|can|could)\s+i|tips\s+(?:for|on)|advice\s+(?:on|for)|best\s+way\s+to)\b/i.test(
      lower
    )
  );
}

function isExplicitExecutionRequest(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (!lower) return false;
  if (/^(?:what|how|why|should\s+i|do\s+i\s+need)\b/i.test(lower)) return false;
  return (
    /\b(create\s+a\s+new\s+mission|start\s+a\s+new\s+mission|launch\s+a\s+new\s+mission|run\s+a\s+mission(?:\s+for)?|execute\s+a\s+mission|turn\s+(?:this|it)\s+into\s+a\s+mission|start\s+(?:this|the)\s+mission|launch\s+the\s+mission)\b/i.test(
      lower
    ) ||
    /^(?:yes,?\s*)?(?:please\s+)?(?:go\s+ahead\s+and\s+)?(?:build|create|generate|make|launch|execute)\s+(?:it|this|that|the\s+(?:website|starter\s+website|site|prototype|plan|mission))\b/i.test(
      lower
    ) ||
    /\b(?:please|can\s+you|could\s+you|help\s+me)\s+(?:actually\s+)?(?:build|generate|create)\s+(?:the|this|my)\s+(?:starter\s+)?(?:website|site|prototype|plan|blueprint)\s+(?:now|for\s+me|using\s+(?:this|what))\b/i.test(
      lower
    ) ||
    /\b(?:yes,?\s*(?:please\s+)?)?(?:help\s+me\s+build\s+(?:it|this|that)|let'?s\s+build\s+(?:it|this|that|the\s+website)|ready\s+to\s+(?:build|start|launch))\b/i.test(
      lower
    )
  );
}

export function detectAdviceIntent({
  text,
  history = [],
  activeContext,
  intent,
}: {
  text: string;
  history?: StoredChatMessage[];
  activeContext?: ConversationContextState;
  intent?: ChatIntent;
}): AdviceIntent {
  const clean = text.trim();
  const lower = clean.toLowerCase();
  const priorOffer = findOfferedMissionInLastTurn(history);

  if (
    intent === 'create_new_mission' ||
    (priorOffer && isAffirmativeAcceptance(clean)) ||
    isExplicitExecutionRequest(clean)
  ) {
    return 'execution';
  }

  if (
    /\b(help\s+me\s+plan|plan\s+(?:it|this|out)|roadmap|step[- ]by[- ]step\s+plan|structure\s+(?:for|of)|tailor\s+(?:it|this|the)|layout\s+for|map\s+out|how\s+should\s+i\s+(?:structure|organize|price|launch))\b/i.test(
      lower
    )
  ) {
    return 'planning';
  }

  if (
    activeContext?.adviceMemory?.businessType &&
    /\b(prefer|want|include|budget|customers|no\s+customers|booking|pricing|online\s+payments?|whatsapp|instagram|location|target)\b/i.test(
      lower
    )
  ) {
    return 'planning';
  }

  return 'information';
}

function cleanBusinessTypePhrase(raw: string): string | undefined {
  return cleanExtractedIndustryLabel(raw);
}

export function extractAdviceMemoryFromTurn({
  text,
  prevMemory,
  activeContext,
  adviceIntent,
  isTopicReset = false,
}: {
  text: string;
  prevMemory?: AdviceContextMemory;
  activeContext?: ConversationContextState;
  adviceIntent?: AdviceIntent;
  isTopicReset?: boolean;
}): AdviceContextMemory {
  const base: AdviceContextMemory = isTopicReset
    ? { preferences: [], constraints: [] }
    : {
        ...(prevMemory || {}),
        preferences: [...(prevMemory?.preferences || [])],
        constraints: [...(prevMemory?.constraints || [])],
      };

  const clean = text.trim();
  const lower = clean.toLowerCase();

  // Topic kind
  if (/\b(website|landing page|homepage|site|storefront|prototype)\b/i.test(lower)) {
    base.topicKind = 'website';
  } else if (/\b(product|app|software|tool|saas)\b/i.test(lower) && !base.topicKind) {
    base.topicKind = 'product';
  } else if (/\b(business|company|shop|store|service|bakery|detailing|salon|agency)\b/i.test(lower) && !base.topicKind) {
    base.topicKind = 'business';
  }

  if (adviceIntent) {
    base.adviceIntent = adviceIntent;
  }

  // Parse businessName and canonical industry separately so full sentences never end up in businessType
  const parsedIdentity = extractCleanBusinessIdentity(clean);
  if (parsedIdentity.businessType) {
    const prevCategory = prevMemory?.businessType
      ? detectVisualCategory(prevMemory.businessType, prevMemory.businessType)
      : 'consulting_agency';
    const nextCategory = detectVisualCategory(clean, parsedIdentity.businessType);
    const didSwitchIndustry =
      Boolean(prevMemory?.businessType) &&
      nextCategory !== 'consulting_agency' &&
      nextCategory !== prevCategory;
    base.businessType = parsedIdentity.businessType;
    if (
      didSwitchIndustry &&
      !parsedIdentity.businessName &&
      base.businessName &&
      /\b(taxi|cab|ride|transport|logistics|courier|bakery|bakeshop|pastry|cake|ice\s*cream|gelato|restaurant|cafe|coffee|hotel|resort|salon|spa|beauty|detailing|auto|store|shop|market|electronics|construction)\b/i.test(
        base.businessName
      )
    ) {
      base.businessName = undefined;
    }
  }
  if (parsedIdentity.businessName) {
    base.businessName = parsedIdentity.businessName;
  }

  // Fallback short-phrase capture only when answering "What kind of business are you starting?"
  const askedBusinessType = Boolean(
    activeContext?.lastAssistantQuestion &&
      /what\s+(?:kind|type)\s+of\s+business/i.test(activeContext.lastAssistantQuestion)
  );
  if (!base.businessType && askedBusinessType && !isAdviceInterrogative(clean) && !isAffirmativeAcceptance(clean)) {
    const firstSentence = clean.split(/[.!?\n]/)[0] || clean;
    const strippedNameClause = firstSentence.replace(
      /\b(?:my\s+|the\s+)?(?:company|business|brand)\s+name\s+(?:is|:)\s*[^,.;!\n]+/gi,
      ''
    );
    const clause = strippedNameClause.split(/\b(?:and\s+i\s+(?:want|prefer|need|don'?t)|with\s+(?:a\s+)?budget|in\s+[A-Z])\b/i)[0];
    const candidate = cleanBusinessTypePhrase(clause);
    if (candidate) {
      base.businessType = candidate;
    }
  }

  // Extract location
  const loc = detectUserLocation(clean);
  if (loc) {
    base.location = loc;
  }

  // Extract budget
  if (/\b(zero\s+budget|no\s+budget|no\s+money|\$0|under\s+\$0|bootstrap)\b/i.test(lower)) {
    base.budget = '$0 / bootstrap';
  } else {
    const budgetMatch =
      clean.match(
        /\b(?:budget(?:\s+of|\s+is)?|under|around|about|with)\s+(?:(?:a|an|my|roughly|only)\s+)?((?:US\$|GH₵|\$|€|£|₦)\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:USD|GHS|NGN|KES|GBP|EUR|dollars?|cedis?))\b/i
      ) ||
      clean.match(
        /\b((?:US\$|GH₵|\$|€|£|₦)\s*\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:USD|GHS|NGN|KES|GBP|EUR|dollars?|cedis?))\s+budget\b/i
      );
    if (budgetMatch?.[1]) {
      base.budget = budgetMatch[1].trim();
    }
  }

  // Extract target customers
  const custMatch = clean.match(
    /\b(?:targeting|for)\s+((?:busy\s+)?(?:families|parents|professionals|car\s+owners|commuters|homeowners|students|small\s+businesses|offices|local\s+residents|wedding\s+clients|restaurants))\b/i
  );
  if (custMatch?.[1]) {
    base.targetAudience = custMatch[1].trim();
  }

  // Extract no-customers-yet signal
  if (
    /\b(no\s+customers?\s+yet|(?:don'?t|do\s+not|doesn'?t|haven'?t|have\s+not)\s+(?:have\s+|had\s+|got\s+)?(?:any\s+)?customers?(?:\s+yet)?|have\s+no\s+customers?(?:\s+yet)?|no\s+clients?\s+yet|just\s+starting\s+out|zero\s+customers|no\s+reviews?\s+yet|no\s+sales?\s+yet)\b/i.test(
      lower
    )
  ) {
    base.hasNoCustomersYet = true;
    if (!base.constraints.some((c) => /no customers/i.test(c))) {
      base.constraints.push('No customers or reviews yet — use honest proof (samples/demos, founder intro, launch offer) instead of invented testimonials.');
    }
  }

  // Extract actionable preferences
  const prefPatterns: Array<[RegExp, string]> = [
    [/\b(booking|appointments?|schedule|book\s+online)\b/i, 'Booking / appointment request flow'],
    [/\b(pricing|packages?|tiers?|rates?)\b/i, 'Clear packages and transparent pricing'],
    [/\b(whatsapp|wa\.me)\b/i, 'Direct WhatsApp inquiry link'],
    [/\b(contact\s+form|quote\s+form|inquiry\s+form|request\s+a\s+quote)\b/i, 'Simple quote or contact request form'],
    [/\b(payment|checkout|pay\s+online|stripe|deposit)\b/i, 'Payment / deposit section (with external integration notes)'],
    [/\b(before[- ]and[- ]after|gallery|portfolio|sample\s+work|photos)\b/i, 'Before-and-after / sample work gallery'],
    [/\b(service\s+area|mobile\s+service|come\s+to\s+them)\b/i, 'Clear service area coverage and mobile convenience details'],
    [/\b(one[- ]page|single[- ]page|simple|minimal)\b/i, 'Focused single-page starter layout'],
    [/\b(faq|questions)\b/i, 'Frequently asked questions (FAQ)'],
  ];
  for (const [rx, label] of prefPatterns) {
    if (rx.test(lower) && !base.preferences.includes(label)) {
      base.preferences.push(label);
    }
  }

  // Preserve latest explicit palette, media, and contact preferences (replacing stale color/theme prefs)
  const specCheck = extractWebsiteSpecOverrides(clean);
  if (specCheck.requestedColors.length > 0) {
    base.preferences = base.preferences.filter((p) => !/^Colors:/i.test(p));
    if (!specCheck.explicitDarkMode) {
      base.preferences = base.preferences.filter((p) => p !== 'Explicit dark theme requested');
    }
    base.preferences.push(`Colors: ${specCheck.requestedColors.join(', ')}`);
  }
  if (specCheck.explicitDarkMode && !base.preferences.includes('Explicit dark theme requested')) {
    base.preferences.push('Explicit dark theme requested');
  } else if (/\b(light\s+(?:mode|theme)|bright\s+(?:mode|theme))\b/i.test(lower)) {
    base.preferences = base.preferences.filter((p) => p !== 'Explicit dark theme requested');
  }
  if (specCheck.mediaPrefs.wantsRealPhotoSlots && !base.preferences.includes('Use real photo slots without fake overlays')) {
    base.preferences.push('Use real photo slots without fake overlays');
  }
  if (specCheck.contactInfo.phone && !base.preferences.some((p) => p.includes(specCheck.contactInfo.phone!))) {
    base.preferences.push(`Phone/WhatsApp: ${specCheck.contactInfo.phone}`);
  }
  if (specCheck.contactInfo.email && !base.preferences.some((p) => p.includes(specCheck.contactInfo.email!))) {
    base.preferences.push(`Email: ${specCheck.contactInfo.email}`);
  }

  // Detect explicit non-payment or scope constraints
  if (/\b(no\s+online\s+payments?|cash\s+only|pay\s+in\s+person|in[- ]person\s+payment|no\s+backend)\b/i.test(lower)) {
    const label = 'No online checkout yet — use request/quote form + in-person or invoice payment';
    if (!base.constraints.includes(label)) {
      base.constraints.push(label);
    }
  }

  return base;
}

export function formatAdviceMemoryContext(memory?: AdviceContextMemory): string {
  if (!memory) return '';
  const lines: string[] = [];
  if (memory.businessType) lines.push(`Business Type: ${memory.businessType}`);
  if (memory.businessName) lines.push(`Business Name: ${memory.businessName}`);
  if (memory.productOrService) lines.push(`Offer / Service: ${memory.productOrService}`);
  if (memory.location) lines.push(`Target Location: ${memory.location}`);
  if (memory.budget) lines.push(`Starting Budget: ${memory.budget}`);
  if (memory.targetAudience) lines.push(`Target Customers: ${memory.targetAudience}`);
  if (memory.timeline) lines.push(`Timeline: ${memory.timeline}`);
  if (memory.preferences.length > 0) {
    lines.push(`Preferences: ${memory.preferences.join('; ')}`);
  }
  if (memory.constraints.length > 0) {
    lines.push(`Constraints: ${memory.constraints.join('; ')}`);
  }
  if (memory.hasNoCustomersYet) {
    lines.push(
      'Customer Proof Safeguard: User has NO customers or reviews yet — NEVER invent testimonials, reviews, client logos, or sales figures; recommend honest alternatives (sample work, demonstrations, founder intro, transparent launch offer).'
    );
  }
  return lines.join('\n');
}

function findOfferedMissionInLastTurn(
  history: StoredChatMessage[]
): { label?: string; prompt: string } | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    if (msg.role === 'user') continue;
    const suggestions = Array.isArray(msg.followUpSuggestions) ? msg.followUpSuggestions : [];
    const missionSuggestion = suggestions.find(
      (s) => s.kind === 'new_mission' && typeof s.prompt === 'string' && s.prompt.trim().length > 0
    );
    if (missionSuggestion?.prompt) {
      return {
        label: missionSuggestion.label,
        prompt: missionSuggestion.prompt.trim(),
      };
    }
    const lowerText = String(msg.text || '').toLowerCase();
    if (
      /would you like (?:me to|to work on|to turn|to start|help planning|to plan or build)|shall i (?:start|turn|create|build)|want me to (?:plan|build)|offer to help (?:plan|build)|ready,? i can (?:help you )?(?:plan|build)/i.test(
        lowerText
      )
    ) {
      return {
        label: 'Conversation Goal Mission',
        prompt: '',
      };
    }
    break;
  }
  return null;
}

export function buildContextualMissionGoal(
  currentMessage: string,
  history: StoredChatMessage[],
  offeredPrompt?: string,
  adviceMemory?: AdviceContextMemory
): string {
  const recentUserTurns = history
    .filter((m) => m.role === 'user' && typeof m.text === 'string' && m.text.trim())
    .slice(-6)
    .map((m) => m.text.trim())
    .filter((t) => !isAffirmativeAcceptance(t));

  const trimmedCurrent = currentMessage.trim();
  if (trimmedCurrent && !isAffirmativeAcceptance(trimmedCurrent) && !isExplicitExecutionRequest(trimmedCurrent)) {
    if (recentUserTurns[recentUserTurns.length - 1] !== trimmedCurrent) {
      recentUserTurns.push(trimmedCurrent);
    }
  }

  const contextLines = recentUserTurns
    .map((t, idx) => `${idx + 1}. ${t.slice(0, 320)}`)
    .join('\n');

  const memoryBlock = formatAdviceMemoryContext(adviceMemory);
  const bizTitle = adviceMemory?.businessName || adviceMemory?.businessType;

  const baseObjective =
    offeredPrompt && offeredPrompt.trim().length > 15
      ? offeredPrompt.trim()
      : bizTitle
      ? `Plan and build a tailored starter website prototype and launch plan for ${bizTitle}${adviceMemory?.location ? ` in ${adviceMemory.location}` : ''}, preserving all user preferences and safeguards.`
      : trimmedCurrent && !isAffirmativeAcceptance(trimmedCurrent)
      ? trimmedCurrent
      : 'Turn our discussion into a practical, realistic execution plan and starter deliverables based strictly on what the user shared.';

  const parts: string[] = [baseObjective];
  if (memoryBlock && !/Retained Conversation Context:/i.test(baseObjective)) {
    parts.push(`Retained Conversation Context:\n${memoryBlock}`);
  }
  if (contextLines && !/Conversation context provided by user/i.test(baseObjective)) {
    parts.push(
      `Conversation context provided by user (do not invent unstated skills, budget, testimonials, reviews, logos, sales figures, or live publishing status):\n${contextLines}`
    );
  }

  return parts.join('\n\n');
}

export function detectUserLocation(text: string): string | undefined {
  const exact = extractExactLocationParts(text);
  if (exact.exactLocation) {
    return exact.exactLocation;
  }
  const match = text.match(
    /\b(?:in|from|based in|operat(?:e|ing) in|living in|live in|targeting|hometown is|born in)\s+(Ghana|Accra|Kumasi|Takoradi|Tamale|Bolgatanga|Cape Coast|Nigeria|Lagos|Abuja|Kenya|Nairobi|Mombasa|South Africa|Johannesburg|Cape Town|UK|United Kingdom|London|Manchester|USA|United States|New York|Austin|Chicago|Los Angeles|San Francisco|Miami|Seattle|Boston|Dallas|Houston|Denver|Atlanta|Canada|Toronto|India|Mumbai|Delhi|Germany|Berlin|France|Paris|Singapore|Australia|Sydney|Dubai|Kampala|Kigali|Dar es Salaam)\b/i
  );
  return match?.[1];
}

const NON_NAME_SELF_WORDS = new Set([
  'a',
  'an',
  'the',
  'tired',
  'fine',
  'good',
  'great',
  'okay',
  'ok',
  'well',
  'sad',
  'happy',
  'sorry',
  'ready',
  'here',
  'there',
  'new',
  'lost',
  'stuck',
  'broke',
  'looking',
  'trying',
  'interested',
  'sure',
  'confused',
  'having',
  'feeling',
  'asking',
  'wondering',
  'working',
  'planning',
  'thinking',
  'going',
  'coming',
  'doing',
  'making',
  'starting',
  'building',
  'learning',
  'studying',
  'introducing',
  'introduction',
  'myself',
  'talking',
  'chatting',
  'speaking',
  'writing',
  'testing',
  'hoping',
  'glad',
  'pleased',
  'excited',
  'welcome',
  'smoothly',
  'communication',
  'from',
  'in',
  'at',
  'on',
  'not',
  'just',
  'only',
  'still',
  'back',
  'alone',
  'lonely',
  'worried',
  'scared',
  'stressed',
  'exhausted',
  'overwhelmed',
  'hopeless',
  'depressed',
  'heartbroken',
  'human',
  'curious',
  'unsure',
  'someone',
  'anyone',
  'nobody',
  'user',
  'person',
  'client',
  'customer',
  'visitor',
  'guest',
  'friend',
  'founder',
  'entrepreneur',
  'businessman',
  'businesswoman',
  'about',
  'for',
  'my',
  'your',
  'our',
  'this',
  'that',
  'it',
]);

const NON_STANDALONE_NAME_WORDS = new Set([
  'hi',
  'hello',
  'hey',
  'yo',
  'greetings',
  'morning',
  'afternoon',
  'evening',
  'night',
  'thanks',
  'thank',
  'please',
  'yes',
  'yeah',
  'yep',
  'yup',
  'no',
  'nope',
  'nah',
  'cool',
  'nice',
  'bad',
  'maybe',
  'perhaps',
  'why',
  'what',
  'where',
  'when',
  'who',
  'whom',
  'whose',
  'which',
  'how',
  'can',
  'could',
  'would',
  'should',
  'will',
  'shall',
  'may',
  'might',
  'must',
  'do',
  'does',
  'did',
  'done',
  'have',
  'has',
  'had',
  'am',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'me',
  'you',
  'him',
  'her',
  'us',
  'them',
  'they',
  'we',
  'she',
  'he',
  'these',
  'those',
  'something',
  'anything',
  'nothing',
  'everything',
  'everyone',
  'everybody',
  'somebody',
  'anybody',
  'help',
  'start',
  'build',
  'create',
  'make',
  'generate',
  'launch',
  'fix',
  'improve',
  'continue',
  'proceed',
  'retry',
  'stop',
  'cancel',
  'reset',
  'clear',
  'test',
  'check',
  'search',
  'find',
  'explain',
  'tell',
  'show',
  'give',
  'write',
  'plan',
  'run',
  'open',
  'download',
  'copy',
  'share',
  'link',
  'preview',
  'details',
  'detail',
  'info',
  'information',
  'question',
  'questions',
  'answer',
  'answers',
  'example',
  'examples',
  'simpler',
  'more',
  'again',
  'next',
  'work',
  'job',
  'jobs',
  'business',
  'website',
  'site',
  'app',
  'taxi',
  'food',
  'music',
  'song',
  'poem',
  'story',
  'news',
  'weather',
  'price',
  'prices',
  'cost',
  'money',
  'budget',
  'account',
  'login',
  'logout',
  'admin',
  'chat',
  'mission',
  'missions',
  'project',
  'projects',
  'phoenix',
  'google',
  'maps',
  'ai',
  'code',
  'coding',
  'broken',
  'error',
  'bug',
  'problem',
  'issue',
  'love',
  'hate',
  'life',
  'today',
  'tomorrow',
  'yesterday',
  'later',
  'now',
  'wait',
  'hold',
  'one',
  'two',
  'three',
  'four',
  'five',
]);

export function isSelfIntroductionMessage(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  return (
    /\b(?:i\s+am|i'm|im|let\s+me|allow\s+me\s+to|i\s+want\s+to|i\s+would\s+like\s+to|i'd\s+like\s+to|just)\s+(?:introduc(?:e|ing)|present(?:ing)?)\s+myself\b/i.test(
      clean
    ) ||
    /^(?:hi+|hello+|hey+|greetings|good\s+(?:morning|afternoon|evening))?[,\s!]*(?:nice|good|great|pleased|happy)\s+to\s+meet\s+you\b/i.test(
      clean
    ) ||
    /\b(?:let'?s|want\s+to|would\s+like\s+to)\s+get\s+to\s+know\s+(?:you|each\s+other)\b/i.test(
      clean
    ) ||
    /\bmy\s+name(?:'s|\s+is)\s+[A-Za-zÀ-ÖØ-öø-ÿ]/i.test(clean) ||
    /\b(?:you\s+can\s+)?call\s+me\s+[A-Za-zÀ-ÖØ-öø-ÿ]/i.test(clean) ||
    /\bi\s+go\s+by\s+[A-Za-zÀ-ÖØ-öø-ÿ]/i.test(clean) ||
    /^(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening))[,\s!]+(?:i\s+am|i'm)\s+[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,24}(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,24})?(?:\s+from\s+[A-Za-zÀ-ÖØ-öø-ÿ\s'\-]{2,30})?[.!\s]*$/i.test(
      clean
    ) ||
    /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,24}\s+here[.!\s]*$/i.test(clean)
  );
}

export function extractStandaloneCandidateName(
  text: string,
  assistantAskedName = false
): string | undefined {
  const trimmed = String(text || '')
    .trim()
    .replace(/^(?:hi|hello|hey)[,!\s]+/i, '')
    .replace(/[.!,\s]+$/g, '');
  if (!trimmed || trimmed.includes('?') || /[0-9/@]/.test(trimmed)) return undefined;
  if (/\.(com|org|net|io|ai|gh|uk|html)\b/i.test(trimmed)) return undefined;

  const words = trimmed.split(/\s+/).filter(Boolean);
  const maxWords = assistantAskedName ? 3 : 2;
  if (words.length === 0 || words.length > maxWords) return undefined;

  for (const w of words) {
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,23}$/.test(w)) return undefined;
    const lw = w.toLowerCase();
    if (NON_NAME_SELF_WORDS.has(lw)) return undefined;
    if (!assistantAskedName && (NON_STANDALONE_NAME_WORDS.has(lw) || w.length < 3)) {
      return undefined;
    }
    if (!assistantAskedName && words.length === 1 && /(?:ing|tion|ment|ness|ity|ship|able|ible|less)$/i.test(lw)) {
      return undefined;
    }
  }

  if (!assistantAskedName) {
    if (isPhoenixSelfQuery(trimmed)) return undefined;
    if (detectUserLocation(trimmed)) return undefined;
    if (/\b(abroad|visa|holiday|bet|betting|football|soccer|website|startup|company|scam|coding|python)\b/i.test(trimmed)) {
      return undefined;
    }
  }

  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 50);
}

function cleanExtractedName(raw: string): string | undefined {
  const cleaned = raw
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ'\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  const rawWords = cleaned.split(' ').slice(0, 3);
  const trailingStopWords = new Set(['from', 'in', 'at', 'who', 'and', 'living', 'based', 'with']);
  const words: string[] = [];
  for (let i = 0; i < rawWords.length; i++) {
    const w = rawWords[i];
    if (i > 0 && trailingStopWords.has(w.toLowerCase())) break;
    words.push(w);
  }
  if (words.length === 0) return undefined;
  if (words.some((w) => NON_NAME_SELF_WORDS.has(w.toLowerCase()))) return undefined;
  if (words[0].length < 2) return undefined;
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 50);
}

export function extractUserIdentityFromMessage(
  text: string,
  prevIdentity?: {
    name?: string;
    professionOrRole?: string;
    hometownOrPlace?: string;
    preferredLanguage?: string;
  },
  history: StoredChatMessage[] = []
): ExtractedIdentityResult {
  const clean = text.trim();
  const next = {
    name: prevIdentity?.name,
    professionOrRole: prevIdentity?.professionOrRole,
    hometownOrPlace: prevIdentity?.hometownOrPlace,
    preferredLanguage: prevIdentity?.preferredLanguage,
  };
  const newlyRevealedFields: ExtractedIdentityResult['newlyRevealedFields'] = [];
  const isExplicitIntroPhrase = isSelfIntroductionMessage(clean);
  let isCandidateStandaloneName = false;

  // 1. "I'm an artist called Kofi" / "I am a graphic designer named Ama"
  const roleCalledMatch = clean.match(
    /\b(?:i\s+am|i'm|im)\s+(?:an?|the)\s+([a-z][a-z\s\-]{1,32}?)\s+(?:called|named)\s+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-]+)?)(?=\s*(?:,|\.|\b(?:and|i|from|in|at|who|based|living|with)\b|$))/i
  );
  if (roleCalledMatch) {
    const role = roleCalledMatch[1]?.trim().toLowerCase();
    const candidateName = cleanExtractedName(roleCalledMatch[2] || '');
    if (role && role.length >= 2 && !next.professionOrRole?.toLowerCase().includes(role)) {
      next.professionOrRole = role;
      newlyRevealedFields.push('professionOrRole');
    } else if (role && prevIdentity?.professionOrRole !== role) {
      next.professionOrRole = role;
      newlyRevealedFields.push('professionOrRole');
    }
    if (candidateName && candidateName.toLowerCase() !== prevIdentity?.name?.toLowerCase()) {
      next.name = candidateName;
      newlyRevealedFields.push('name');
    }
  }

  // 2. "My name is X" / "My name's X" / "Call me X" / "You can call me X" / "I go by X" / "This is X" / "X here"
  const myNameMatch = clean.match(
    /\b(?:my\s+name(?:'s|\s+is)|(?:you\s+can\s+)?call\s+me|i\s+go\s+by)\s+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-]+)?)(?=\s*(?:,|\.|\b(?:and|i|from|in|at|who|based|living|with)\b|$))/i
  );
  if (myNameMatch?.[1]) {
    const candidateName = cleanExtractedName(myNameMatch[1]);
    if (candidateName && candidateName.toLowerCase() !== prevIdentity?.name?.toLowerCase()) {
      next.name = candidateName;
      if (!newlyRevealedFields.includes('name')) newlyRevealedFields.push('name');
    }
  }

  const nameHereMatch = !myNameMatch
    ? clean.match(/^([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,24})\s+here[.!\s]*$/i) ||
      clean.match(/^(?:hi|hello|hey)[,\s]+this\s+is\s+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,24})(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-]{1,24})?[.!\s]*$/i)
    : null;
  if (nameHereMatch?.[1]) {
    const candidateName = cleanExtractedName(nameHereMatch[1]);
    if (
      candidateName &&
      !NON_STANDALONE_NAME_WORDS.has(candidateName.toLowerCase()) &&
      candidateName.toLowerCase() !== prevIdentity?.name?.toLowerCase()
    ) {
      next.name = candidateName;
      if (!newlyRevealedFields.includes('name')) newlyRevealedFields.push('name');
    }
  }

  // 3. "I am X" / "I'm X" (strictly guard against adjectives, feelings, verbs, articles)
  if (!roleCalledMatch && !myNameMatch && !nameHereMatch) {
    const iAmMatch = clean.match(
      /^(?:(?:hi+|hello+|hey+|good\s+(?:morning|afternoon|evening))(?:[,\s!]+(?:phoenix|there))?)?[,\s!]*(?:i\s+am|i'm)\s+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'\-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-]+)?)(?=\s*(?:,|\.|\band\b|\bfrom\b|\bin\b|$))/i
    );
    if (iAmMatch?.[1]) {
      const candidateName = cleanExtractedName(iAmMatch[1]);
      if (candidateName && candidateName.toLowerCase() !== prevIdentity?.name?.toLowerCase()) {
        next.name = candidateName;
        if (!newlyRevealedFields.includes('name')) newlyRevealedFields.push('name');
      }
    }
  }

  // 3b. Standalone personal name (e.g., "yinebia", or reply to "What should I call you?")
  const lastModelMsg = [...history].reverse().find((m) => m.role === 'model');
  const assistantAskedName = Boolean(
    lastModelMsg &&
      /\b(what(?:'s| is)\s+your\s+name|what\s+(?:name\s+)?should\s+i\s+call\s+you|who\s+am\s+i\s+speaking\s+with|share\s+your\s+name)\b/i.test(
        lastModelMsg.text || ''
      )
  );
  if (!next.name || assistantAskedName) {
    const standaloneName = extractStandaloneCandidateName(clean, assistantAskedName);
    if (standaloneName) {
      isCandidateStandaloneName = true;
      if (standaloneName.toLowerCase() !== prevIdentity?.name?.toLowerCase()) {
        next.name = standaloneName;
        if (!newlyRevealedFields.includes('name')) newlyRevealedFields.push('name');
      }
    }
  }

  // 3c. If user follows up a standalone name turn ("yinebia") with "I am introducing myself...", recover that name
  if (isExplicitIntroPhrase && !next.name && history.length > 0) {
    const recentUserMsgs = history.filter((m) => m.role === 'user').slice(-2).reverse();
    for (const prevU of recentUserMsgs) {
      const recovered = extractStandaloneCandidateName(prevU.text || '', false);
      if (recovered) {
        next.name = recovered;
        if (!newlyRevealedFields.includes('name')) newlyRevealedFields.push('name');
        break;
      }
    }
  }

  // 4. Profession/role without "called X": "I'm a musician", "I am an artist", "I work as a baker"
  if (!roleCalledMatch) {
    const roleMatch = clean.match(
      /\b(?:i\s+am|i'm|i\s+work\s+as)\s+(?:an?\s+)([a-z][a-z\s\-]{1,28}?)(?=\s*(?:,|\.|\band\b|\bfrom\b|\bin\b|\bwho\b|$))/i
    );
    if (roleMatch?.[1]) {
      const role = roleMatch[1].trim().toLowerCase();
      const nonRolePhrases =
        /^(student|artist|musician|singer|rapper|producer|writer|author|poet|baker|chef|cook|developer|programmer|engineer|designer|teacher|tutor|photographer|trader|tailor|farmer|hairdresser|barber|freelancer|entrepreneur|business\s+owner|nurse|doctor|driver|artist|creator|songwriter)$/i;
      if (nonRolePhrases.test(role) && role !== prevIdentity?.professionOrRole) {
        next.professionOrRole = role;
        if (!newlyRevealedFields.includes('professionOrRole')) {
          newlyRevealedFields.push('professionOrRole');
        }
      }
    }
  }

  // 5. Hometown / Place: "I'm from Kumasi", "my hometown is Accra", "I live in Tamale", or corrections ("Actually I meant Kumasi")
  const explicitPlaceMatch = clean.match(
    /\b(?:i\s+am\s+from|i'm\s+from|my\s+hometown\s+is|i\s+live\s+in|i'm\s+based\s+in|i\s+am\s+based\s+in|from|change\s+(?:my\s+)?(?:city|hometown|location|place)\s+to|my\s+(?:city|location|place)\s+is)\s+([A-Z][A-Za-zÀ-ÖØ-öø-ÿ'\-]+(?:\s+[A-Z][A-Za-zÀ-ÖØ-öø-ÿ'\-]+){0,2})/
  );
  const correctionKnownPlaceMatch = clean.match(
    /\b(?:actually|sorry|no|i\s+meant|meant|it'?s|make\s+it|switch\s+to)\b[^.!?\n]{0,30}\b(Ghana|Accra|Kumasi|Takoradi|Tamale|Cape Coast|Tema|Nigeria|Lagos|Abuja|Kenya|Nairobi|Mombasa|South Africa|Johannesburg|Cape Town|UK|United Kingdom|London|Manchester|USA|United States|New York|Canada|Toronto|Barbados|India|Mumbai|Delhi|Germany|Berlin|France|Paris|Singapore|Australia|Sydney)\b/i
  );
  const correctionGenericPlaceMatch =
    prevIdentity?.hometownOrPlace &&
    !/\b(name|call\s+me)\b/i.test(clean)
      ? clean.match(
          /\b(?:actually[,\s]+(?:i\s+meant|it'?s)|i\s+meant|sorry[,\s]+(?:i\s+meant|it'?s)|not\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-]+,?\s*(?:but\s+)?)\s+([A-Z][A-Za-zÀ-ÖØ-öø-ÿ'\-]+(?:\s+[A-Z][A-Za-zÀ-ÖØ-öø-ÿ'\-]+){0,2})/
        )
      : null;
  const placeMatch =
    explicitPlaceMatch ||
    correctionKnownPlaceMatch ||
    correctionGenericPlaceMatch ||
    (() => {
      const known = detectUserLocation(clean);
      return known ? [clean, known] : null;
    })();
  if (placeMatch?.[1]) {
    const place = placeMatch[1].trim().replace(/[.,!?]+$/, '');
    if (
      place.length >= 2 &&
      !NON_NAME_SELF_WORDS.has(place.toLowerCase()) &&
      place.toLowerCase() !== prevIdentity?.hometownOrPlace?.toLowerCase()
    ) {
      next.hometownOrPlace = place;
      if (!newlyRevealedFields.includes('hometownOrPlace')) {
        newlyRevealedFields.push('hometownOrPlace');
      }
    }
  }

  // 6. Preferred Language
  const langMatch = clean.match(
    /\b(?:in|language(?:\s+is)?|use|speak)\s+(English|Twi|Asante\s+Twi|Ga|Ewe|Hausa|Yoruba|Igbo|Pidgin|Swahili|French|Spanish|Portuguese|Arabic|Hindi)\b/i
  );
  if (langMatch?.[1]) {
    const lang = langMatch[1].trim();
    if (lang.toLowerCase() !== prevIdentity?.preferredLanguage?.toLowerCase()) {
      next.preferredLanguage = lang;
      if (!newlyRevealedFields.includes('preferredLanguage')) {
        newlyRevealedFields.push('preferredLanguage');
      }
    }
  }

  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  const hasQuestionMark = clean.includes('?');
  const hasActionOrTopicQuestion =
    /\b(what|how|why|when|where|which|explain|tell me|write|create|build|search|find|check|help me)\b/i.test(
      clean
    );
  const isPureIntroduction =
    (newlyRevealedFields.length > 0 || isExplicitIntroPhrase || isCandidateStandaloneName) &&
    !hasQuestionMark &&
    !hasActionOrTopicQuestion &&
    wordCount <= 22;

  return {
    identity: next,
    newlyRevealedFields,
    isPureIntroduction,
    isExplicitIntroPhrase,
    isCandidateStandaloneName,
  };
}

export function detectCreativeContentRequest(
  text: string,
  identity?: {
    name?: string;
    professionOrRole?: string;
    hometownOrPlace?: string;
    preferredLanguage?: string;
  }
): CreativeContentRequestInfo {
  const lower = text.trim().toLowerCase();
  const isCreativeTrigger =
    /\b(write|compose|create|draft|make|sing|craft|generate)\s+(?:me\s+)?(?:a|an|some|short|the)?\s*(?:[a-z]+\s+){0,2}?(song|lyrics|poem|poetry|story|short\s+story|tale|rap|verse|script|speech|bio|biography)\b/i.test(
      lower
    ) || /\b(song|lyrics|poem|story)\s+(?:about|for)\b/i.test(lower);

  if (!isCreativeTrigger) {
    return { isCreativeRequest: false, workType: 'creative piece', missingFields: [] };
  }

  let workType: CreativeContentRequestInfo['workType'] = 'creative piece';
  if (/\b(song|lyrics|rap|verse)\b/i.test(lower)) workType = 'song';
  else if (/\b(poem|poetry)\b/i.test(lower)) workType = 'poem';
  else if (/\b(story|tale)\b/i.test(lower)) workType = 'story';
  else if (/\bscript\b/i.test(lower)) workType = 'script';
  else if (/\bspeech\b/i.test(lower)) workType = 'speech';
  else if (/\bbio|biography\b/i.test(lower)) workType = 'bio';

  const hasName = Boolean(identity?.name) || /\b(called|named|for\s+[A-Z][a-z]+|no name|neutral)\b/i.test(text);
  const hasPlace = Boolean(identity?.hometownOrPlace) || Boolean(detectUserLocation(text)) || /\b(neutral|any place)\b/i.test(text);
  const hasLang = Boolean(identity?.preferredLanguage) || /\b(english|twi|french|spanish|yoruba|swahili|pidgin|hausa|ewe|ga|arabic)\b/i.test(lower);

  const missingFields: CreativeContentRequestInfo['missingFields'] = [];
  if (!hasName) missingFields.push('name');
  if (!hasPlace) missingFields.push('place');
  if (!hasLang) missingFields.push('language');

  return {
    isCreativeRequest: true,
    workType,
    missingFields,
  };
}

function findEarlierCreativeWorkInHistory(
  history: StoredChatMessage[],
  activeContext?: ConversationContextState
): { workType: string; summary: string } | null {
  if (activeContext?.lastCreativeWork) {
    return {
      workType: activeContext.lastCreativeWork.workType,
      summary: activeContext.lastCreativeWork.titleOrSummary,
    };
  }
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    const detected = detectCreativeContentRequest(msg.text || '');
    if (detected.isCreativeRequest) {
      return {
        workType: detected.workType,
        summary: (msg.text || '').slice(0, 120),
      };
    }
    if (
      msg.role === 'model' &&
      /\b(chorus|verse\s*1|stanza|once upon a time|here'?s a (?:song|poem|story|draft))\b/i.test(
        msg.text || ''
      )
    ) {
      const workType = /\bchorus|verse\s*1|song\b/i.test(msg.text)
        ? 'song'
        : /\bpoem|stanza\b/i.test(msg.text)
        ? 'poem'
        : 'story';
      return {
        workType,
        summary: msg.text.slice(0, 120),
      };
    }
  }
  return null;
}

export function rewriteThirdPersonSelfReference(
  replyText: string,
  userIdentity?: { name?: string; professionOrRole?: string }
): { revised: string; fixedViolation: boolean } {
  const name = userIdentity?.name?.trim();
  if (!name || name.length < 2) {
    return { revised: replyText, fixedViolation: false };
  }
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let revised = replyText;
  let fixed = false;

  const thirdPersonPatterns: Array<[RegExp, string]> = [
    [new RegExp(`\\b${escaped}\\s+is\\b`, 'g'), 'You are'],
    [new RegExp(`\\b${escaped}\\s+was\\b`, 'g'), 'You were'],
    [new RegExp(`\\b${escaped}\\s+has\\b`, 'g'), 'You have'],
    [new RegExp(`\\b${escaped}\\s+wants\\b`, 'g'), 'You want'],
    [new RegExp(`\\b${escaped}\\s+needs\\b`, 'g'), 'You need'],
    [new RegExp(`\\b${escaped}\\s+asked\\b`, 'g'), 'You asked'],
    [new RegExp(`\\b${escaped}\\s+mentioned\\b`, 'g'), 'You mentioned'],
    [new RegExp(`\\b${escaped}\\s+works\\b`, 'g'), 'You work'],
    [new RegExp(`\\b${escaped}\\s+lives\\b`, 'g'), 'You live'],
    [new RegExp(`\\b${escaped}'s\\b`, 'g'), 'your'],
  ];

  for (const [regex, replacement] of thirdPersonPatterns) {
    if (regex.test(revised)) {
      revised = revised.replace(regex, replacement);
      fixed = true;
    }
  }

  return { revised, fixedViolation: fixed };
}

export function resolveMessageWithContext(
  message: string,
  activeContext?: ConversationContextState,
  history: StoredChatMessage[] = []
): {
  resolvedMessage: string;
  interpretationNote?: string;
  hasAmbiguousTypo?: boolean;
  ambiguousAlternatives?: [string, string];
} {
  let resolved = message.trim();
  let interpretationNote: string | undefined;
  let hasAmbiguousTypo = false;
  let ambiguousAlternatives: [string, string] | undefined;

  const recentBlob = [
    activeContext?.currentSubject || '',
    activeContext?.originalQuestion || '',
    ...history.slice(-6).map((m) => m.text),
    resolved,
  ].join(' ');

  // Detect ambiguous voice-to-text homophones like "eye competition" vs "AI competition"
  const eyeHomophoneMatch = resolved.match(
    /\beye\s+(competition|competitions|contest|challenge|hackathon|startup|startups|business|businesses|tool|tools|app|apps|agent|agents|model|models|assistant)\b/i
  );
  if (eyeHomophoneMatch?.[1]) {
    const noun = eyeHomophoneMatch[1].toLowerCase();
    const literalPhrase = `eye ${noun}`;
    const aiPhrase = `AI ${noun}`;
    hasAmbiguousTypo = true;
    ambiguousAlternatives = [aiPhrase, literalPhrase];
    interpretationNote = `Possible voice-to-text ambiguity ("${literalPhrase}" vs. "${aiPhrase}"). Briefly confirm whether the user meant "${aiPhrase}" (artificial intelligence) or literally "${literalPhrase}" (vision/optical) instead of assuming or jumping to an unrelated past event.`;
  }

  if (!hasAmbiguousTypo) {
    for (const rule of KNOWN_STT_CORRECTIONS) {
      if (!rule.pattern.test(resolved)) continue;
      const categoryMatch =
        !rule.contextCategories ||
        (activeContext && rule.contextCategories.includes(activeContext.subjectCategory));
      const textMatch = !rule.contextPattern || rule.contextPattern.test(recentBlob);
      if (categoryMatch || textMatch) {
        if (rule.replaceRegex && rule.replaceWith !== undefined) {
          resolved = resolved.replace(rule.replaceRegex, rule.replaceWith);
        }
        interpretationNote = rule.explanation;
        break;
      }
    }
  }

  return {
    resolvedMessage: resolved,
    interpretationNote,
    hasAmbiguousTypo,
    ambiguousAlternatives,
  };
}

function extractCompanyTargetEntity(text: string): string | undefined {
  // Ignore generic placeholders and interrogative/pronoun words like "Is", "It", "This", "That"
  const stopFirstWords =
    /^(This|That|The|My|Their|A|An|Is|Are|Was|Were|Can|Could|Do|Does|Did|Will|Would|Should|How|What|Why|Where|When|Who|Which|Find|Check|Verify|Tell|Yes|No|Please|It|They|Them|Legitimate|Scam|Company)$/i;
  const match = text.match(
    /\b(?:about|check|research|verify|look up|investigate)\s+(?:the\s+company\s+)?([A-Z][A-Za-z0-9&.\-]{1,40}(?:\s+[A-Z][A-Za-z0-9&.\-]{1,30}){0,3})/
  );
  if (match?.[1]) {
    const candidate = match[1].trim();
    const firstWord = candidate.split(/\s+/)[0];
    if (!stopFirstWords.test(firstWord) && !stopFirstWords.test(candidate)) {
      return candidate;
    }
  }
  const urlMatch = text.match(/\b((?:https?:\/\/)?[a-z0-9\-]+\.[a-z]{2,}(?:\/[^\s]*)?)\b/i);
  if (urlMatch?.[1]) return urlMatch[1];
  return undefined;
}

export const TRAVEL_ABROAD_CLARIFYING_QUESTION =
  'Do you mean a holiday trip, work abroad, study abroad, or something else?';

export function detectEmotionalToneLocal(text: string): EmotionalToneCategory {
  const lower = text.trim().toLowerCase();
  if (!lower) return 'none';

  // Serious distress / crisis signals
  if (
    /\b(kill(ing)?\s+myself|end(ing)?\s+my\s+life|want\s+to\s+die|don'?t\s+want\s+to\s+live|no\s+reason\s+to\s+live|suicid\w*|self[- ]?harm|hurt(ing)?\s+myself|better\s+off\s+dead|can'?t\s+go\s+on(\s+living)?|don'?t\s+want\s+to\s+be\s+here\s+anymore)\b/i.test(
      lower
    )
  ) {
    return 'serious_distress';
  }

  // Warm personal / emotional messages (avoid misclassifying technical phrases like "coding is hard")
  const hasTechnicalOrBusinessAnchor =
    /\b(coding|programming|python|javascript|math|calculus|exam|business|marketing|website|server|bug|api|pricing|betting|visa|passport)\b/i.test(
      lower
    );
  if (
    !hasTechnicalOrBusinessAnchor &&
    (/\b(life\s+is\s+(so\s+|really\s+)?(hard|tough|unfair|exhausting|heavy|painful)|everything\s+(is|feels)\s+(hard|heavy|falling\s+apart|too\s+much)|i'?m\s+(really\s+)?(struggling|exhausted|overwhelmed|tired\s+of\s+everything|heartbroken|lonely|depressed|hopeless|burned\s*out|burnt\s*out)|i\s+feel\s+(so\s+)?(lost|down|alone|sad|overwhelmed|empty|hopeless|broken|stressed\s+out)|going\s+through\s+a\s+(rough|hard|tough|difficult)\s+time|having\s+a\s+(rough|hard|bad)\s+day)\b/i.test(
      lower
    ) ||
      /^(i\s+feel\s+bad|i'?m\s+not\s+okay|i'?m\s+sad|life\s+sucks|nothing\s+is\s+working\s+in\s+my\s+life)[.!]*$/i.test(
        lower
      ))
  ) {
    return 'emotional_personal';
  }

  return 'none';
}

export function detectTravelIntentLocal(
  text: string,
  activeContext?: ConversationContextState
): TravelIntentCategory {
  const lower = text.trim().toLowerCase();
  if (!lower) return 'none';

  const hasExplicitTravelSignal =
    /\b(travel\s+abroad|go\s+abroad|going\s+abroad|travel\s+overseas|go\s+overseas|leave\s+the\s+country|travel|trip|flight|hotel|visa|embassy|passport|immigration|relocat\w*|move\s+abroad|study\s+abroad|work\s+abroad|job\s+abroad|itinerary|vacation|holiday|paris|tokyo|london|dubai|airport)\b/i.test(
      lower
    );
  const isUnrelatedBusinessOrWebsiteTurn =
    /\b(website|landing\s+page|prototype|taxi|cab|store|shop|app|business\s+name|company\s+name|song|poem|story|coding|python|javascript)\b/i.test(
      lower
    ) && !hasExplicitTravelSignal;

  const hasTravelAnchor =
    hasExplicitTravelSignal ||
    (!isUnrelatedBusinessOrWebsiteTurn &&
      Boolean(
        activeContext &&
          ['travel', 'travel_leisure', 'work_study_abroad', 'visa_immigration'].includes(
            activeContext.subjectCategory
          ) &&
          /\b(holiday|vacation|tourism|tourist|work\s+permit|visa|immigration|permit|relocat\w*|study\s+abroad|scholarship|embassy|country|destination|something\s+else)\b/i.test(
            lower
          )
      ));

  if (!hasTravelAnchor) return 'none';

  // Distinguish categories semantically rather than blindly treating all "travel" identically
  const isWorkOrStudy =
    /\b(work\s+abroad|job\s+abroad|jobs\s+abroad|work\s+overseas|job\s+overseas|employment\s+abroad|recruiter|recruitment\s+agenc|study\s+abroad|school\s+abroad|university\s+abroad|scholarship|relocat\w*|move\s+abroad|moving\s+abroad|migrate\s+for\s+work|live\s+and\s+work)\b/i.test(
      lower
    ) ||
    (activeContext?.subjectCategory === 'travel' &&
      /\b(work|working|job|study|studying|university|school|scholarship|relocat\w*)\b/i.test(lower));

  const isVisaOrImmigration =
    /\b(visa|work\s+permit|student\s+visa|tourist\s+visa|visitor\s+visa|residence\s+permit|immigration|embassy|consulate|passport|green\s+card|asylum|border\s+entry|entry\s+requirements)\b/i.test(
      lower
    );

  const isLeisure =
    /\b(holiday|vacation|leisure|sightseeing|tourist|tourism|honeymoon|resort|beach|weekend\s+trip|itinerary|hotel|places\s+to\s+visit|things\s+to\s+do|cruise)\b/i.test(
      lower
    );

  if (isWorkOrStudy) return 'work_study_relocation';
  if (isVisaOrImmigration) return 'visa_immigration';
  if (isLeisure) return 'leisure_trip';

  // Ambiguous "travel abroad" / "go abroad" / "travel overseas" without specifying holiday vs work/study vs visa
  if (
    /\b(travel\s+abroad|go\s+abroad|going\s+abroad|travel\s+overseas|go\s+overseas|move\s+outside\s+the\s+country|leave\s+the\s+country|traveling\s+abroad|travelling\s+abroad)\b/i.test(
      lower
    ) ||
    /^(travel|travelling|traveling|abroad)[.!?]*$/i.test(lower)
  ) {
    return 'unclear_travel';
  }

  return 'leisure_trip';
}

export function detectBuildOrStartIntentLocal(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (!lower) return false;
  if (detectEmotionalToneLocal(text) !== 'none') return false;
  if (/\b(work\s+abroad|job\s+abroad|study\s+abroad|visa|immigration|football\s+bet|soccer\s+bet)\b/i.test(lower)) {
    return false;
  }
  return (
    /\b(i\s+want\s+to\s+(start|build|launch|create|open|set\s+up)|help\s+me\s+(start|build|launch|create|open|set\s+up)|let'?s\s+(start|build|launch|create)|looking\s+to\s+(start|build|launch|open)|want\s+to\s+start\s+something|have\s+a\s+(business|project|app|startup|shop)\s+idea)\b/i.test(
      lower
    ) &&
    /\b(business|company|startup|shop|store|bakery|cafe|coffee|salon|agency|service|website|webpage|landing\s+page|app|project|brand|side\s+hustle|platform|something|venture|farm|delivery|cleaning|tutoring|catering|boutique)\b/i.test(
      lower
    )
  );
}

export function detectSubjectFromText(
  text: string,
  activeContext?: ConversationContextState
): {
  category: SubjectCategory;
  subjectLabel: string;
  targetEntity?: string;
} {
  const lower = text.toLowerCase();

  // 0. Personal / emotional support first
  const emotional = detectEmotionalToneLocal(text);
  if (emotional !== 'none') {
    return {
      category: 'personal_emotional',
      subjectLabel: 'personal support',
    };
  }

  // 0b. Questions about PHOENIX itself never trigger company_research or external web search
  if (isPhoenixSelfQuery(text)) {
    return {
      category: 'general',
      subjectLabel: 'PHOENIX business-launch co-pilot',
    };
  }

  // 0c. User self-introductions stay lightweight & conversational
  if (isSelfIntroductionMessage(text) || extractStandaloneCandidateName(text)) {
    return {
      category: 'general',
      subjectLabel: 'personal introduction',
    };
  }

  // Sports / Football / Gambling & Betting
  if (
    /\b(bet|bets|betting|wager|gambl\w*|parlay|accumulator|bookmaker|odds|stake|sportsbook)\b/i.test(
      lower
    ) ||
    (/\b(football|soccer)\b/i.test(lower) && /\b(win|bet|odds|match|predict|tip|score)\b/i.test(lower))
  ) {
    const isFootball = /\b(football|soccer|premier league|champions league|match|epl|la liga)\b/i.test(
      lower
    );
    return {
      category: 'sports_betting',
      subjectLabel: isFootball ? 'football / soccer betting' : 'betting & wagering',
      targetEntity: isFootball ? 'football / soccer' : undefined,
    };
  }

  // Website creation / modification
  if (
    (/\b(website|landing page|web page|webpage|homepage|web\s*app|storefront|checkout|payment section|contact form|navigation bar|footer)\b/i.test(
      lower
    ) ||
      isWebsiteEditOrUpdateRequest(text, activeContext, [])) &&
    !/\b(company|legitimate|scam|visit my site)\b/i.test(lower)
  ) {
    return {
      category: 'website_project',
      subjectLabel: 'website creation & design',
      targetEntity: 'website project',
    };
  }

  // Company research / legitimacy verification
  if (
    (/\b(this company|that company|is it legitimate|legitimate|scam|fraud|trustworthy company|background check|reviews of)\b/i.test(
      lower
    ) ||
      (/\b(company|corporation|firm|employer|agency|vendor|broker)\b/i.test(lower) &&
        (/\b(check|verify|research|look\s+up|search|tell\s+me\s+about|what\s+is|who\s+owns|real|legit|safe|reputation|reviews?|hiring|job\s+offer)\b/i.test(
          lower
        ) ||
          activeContext?.subjectCategory === 'company_research'))) &&
    !/\b(start a|starting a|co-?founder|equity|my business idea)\b/i.test(lower)
  ) {
    const entity = extractCompanyTargetEntity(text);
    return {
      category: 'company_research',
      subjectLabel: entity ? `company research: ${entity}` : 'company research & verification',
      targetEntity: entity,
    };
  }

  // Artificial Intelligence concepts
  if (
    /\b(artificial intelligence|\bai\b|machine learning|neural network|large language model|llm|deep learning|generative ai)\b/i.test(
      lower
    ) &&
    !/\b(phoenix)\b/i.test(lower)
  ) {
    return {
      category: 'ai_tech',
      subjectLabel: 'artificial intelligence',
      targetEntity: 'artificial intelligence',
    };
  }

  // Coding / programming / software learning
  if (
    /\b(coding|programming|code|python|javascript|typescript|html|css|java|c\+\+|developer|software engineering|git|react)\b/i.test(
      lower
    )
  ) {
    return {
      category: 'coding_tech',
      subjectLabel: 'learning & practicing coding',
      targetEntity: 'coding',
    };
  }

  // Health & medical / fitness / nutrition
  if (
    /\b(health|symptom|fever|headache|pain|injury|sprain|doctor|medicine|nutrition|diet|workout|exercise|sleep|mental health|stress)\b/i.test(
      lower
    )
  ) {
    return {
      category: 'health',
      subjectLabel: 'health & wellness',
    };
  }

  // Travel abroad (distinct categories: leisure vs work/study/relocation vs visa/immigration vs unclear)
  const travelIntent = detectTravelIntentLocal(text, activeContext);
  if (travelIntent === 'work_study_relocation') {
    return {
      category: 'work_study_abroad',
      subjectLabel: 'work or study abroad & relocation',
    };
  }
  if (travelIntent === 'visa_immigration') {
    return {
      category: 'visa_immigration',
      subjectLabel: 'visa & immigration questions',
    };
  }
  if (travelIntent === 'leisure_trip') {
    return {
      category: 'travel_leisure',
      subjectLabel: 'leisure trip planning',
    };
  }
  if (travelIntent === 'unclear_travel') {
    return {
      category: 'travel',
      subjectLabel: 'travel abroad (awaiting clarification)',
    };
  }

  // Finance & accounting (non-startup-pitch general finance concepts)
  if (
    /\b(gross margin|net profit|compound interest|inflation|tax|mortgage|etf|stock|bond|credit score|saving|retirement|exchange rate|accounting)\b/i.test(
      lower
    )
  ) {
    return {
      category: 'finance',
      subjectLabel: 'personal & business finance',
    };
  }

  // Business / entrepreneurship / marketing / copywriting / pricing / suppliers / local services
  if (
    /\b(business|startup|co-?founder|collaborator|equity|customers|visitors|conversion|sales|leads|bakery|shop|store|sell|marketing|copywriting|pricing|revenue|entrepreneur|supplier|suppliers|packaging|wholesale|inventory|manufacturing|restock|detailing|automotive|landscaping|cleaning\s+service|catering|tutoring)\b/i.test(
      lower
    )
  ) {
    return {
      category: 'business',
      subjectLabel: 'business & entrepreneurship',
    };
  }

  // Creative content requests (songs, poems, stories, scripts, bios)
  const creativeCheck = detectCreativeContentRequest(text);
  if (creativeCheck.isCreativeRequest) {
    return {
      category: 'creative_writing',
      subjectLabel: `creative ${creativeCheck.workType}`,
      targetEntity: creativeCheck.workType,
    };
  }

  // Education & career
  if (
    /\b(study|exam|course|university|school|degree|resume|cv|interview|career|job|skill|learn)\b/i.test(
      lower
    )
  ) {
    return {
      category: 'education_career',
      subjectLabel: 'education & career',
    };
  }

  return {
    category: 'general',
    subjectLabel: text.trim().slice(0, 70) || 'general question',
  };
}

function hasAnaphoricReference(lower: string): boolean {
  return /\b(it|its|that|this|they|them|those|the same|one|more simply|simpler|elaborate|go deeper|another example)\b/i.test(
    lower
  );
}

export function classifyFollowUpIntent({
  message,
  resolvedMessage,
  activeContext,
  history,
  missions,
  referencedMission,
}: {
  message: string;
  resolvedMessage: string;
  activeContext?: ConversationContextState;
  history: StoredChatMessage[];
  missions: CompactMissionDigest[];
  referencedMission?: CompactMissionDigest;
}): FollowUpIntent {
  const lower = resolvedMessage.trim().toLowerCase();
  const wordCount = resolvedMessage.trim().split(/\s+/).filter(Boolean).length;
  const hasContext = Boolean(activeContext && activeContext.turnCount > 0) || history.length > 0;
  const lastAssistantMsg = [...history].reverse().find((m) => m.role === 'model');
  const assistantAskedQuestion = Boolean(
    lastAssistantMsg?.text?.includes('?') ||
      (activeContext?.unresolvedQuestions && activeContext.unresolvedQuestions.length > 0) ||
      Boolean(activeContext?.lastAssistantQuestion)
  );
  const adviceQuestion = isAdviceInterrogative(resolvedMessage);
  const explicitlyRefersSavedWork =
    /\b(last|previous|earlier|recent|existing|saved|my)\s+(mission|project|deliverable|prototype|website|report|work)\b|\b(that|this)\s+(mission|prototype|deliverable)\b|\b(files were made|what happened)\b/i.test(
      lower
    );

  // 1. Explicit mission continuation / repair / existing prototype addition (never hijack ordinary advice questions!)
  if (
    referencedMission &&
    (!adviceQuestion || explicitlyRefersSavedWork) &&
    /\b(fix|repair|retry|continue|resume|finish|improve|upgrade|polish|update|add|append|insert|modify|change|previous mission|last mission|files were made|what happened)\b/i.test(
      lower
    )
  ) {
    return 'mission_continuation_or_improvement';
  }
  if (
    activeContext?.subjectCategory === 'website_project' &&
    !adviceQuestion &&
    /\b(add|put|insert|change|update|remove|make it|redesign)\b/i.test(lower) &&
    /\b(section|payment|checkout|contact|hero|footer|mobile[- ](?:nav|layout|view|responsive)|gallery|faq|pricing)\b/i.test(
      lower
    ) &&
    (Boolean(referencedMission) || Boolean(activeContext.adviceMemory?.adviceIntent === 'execution'))
  ) {
    return 'mission_continuation_or_improvement';
  }

  // 2. Explicit correction
  if (
    /^(no,?\s*i meant|actually,?\s*i meant|not that|i meant|sorry,?\s*i meant|correction:?|no,?\s*about)\b/i.test(
      lower
    )
  ) {
    return 'correction';
  }

  // 3. Request for example
  if (/\b(give me an example|example|for instance|show an example|sample)\b/i.test(lower)) {
    return 'request_example';
  }

  // 4. Request to continue or simplify explanation / more detail
  if (
    /\b(explain (it|that|this)?\s*more simply|more simply|simpler|in simple terms|simple words|eli5|like i'?m (5|five)|break it down)\b/i.test(
      lower
    ) ||
    /^(continue|keep going|go on|next part)\b/i.test(lower)
  ) {
    return 'request_continue_explanation';
  }
  if (
    /\b(more detail|tell me more|go deeper|elaborate|expand on|explain further|in depth)\b/i.test(
      lower
    )
  ) {
    return 'request_more_detail';
  }

  // 5. Explicit tool / external research / build request
  if (
    isExplicitExecutionRequest(resolvedMessage) ||
    /\b(find information|look up|search for|search online|check live|current odds|latest news|create a website|build a website|build me a|calculate)\b/i.test(
      lower
    )
  ) {
    return 'tool_or_research_request';
  }

  const idCheck = extractUserIdentityFromMessage(
    resolvedMessage,
    activeContext?.userIdentity,
    history.slice(-6)
  );
  if (
    isSelfIntroductionMessage(resolvedMessage) ||
    idCheck.isPureIntroduction ||
    isCasualConversationalMessage(resolvedMessage) ||
    Boolean(extractStandaloneCandidateName(resolvedMessage))
  ) {
    if (
      !hasContext ||
      activeContext?.currentSubject === 'awaiting clarification' ||
      activeContext?.subjectCategory === 'general'
    ) {
      return 'new_topic';
    }
  }

  // 6. Genuine ambiguity ONLY when there is NO active subject/history to resolve it (and never for personal/emotional messages, self-introductions, casual greetings, creative requests, or PHOENIX self-queries)
  if (!hasContext) {
    if (
      isPhoenixSelfQuery(message) ||
      isPhoenixSelfQuery(resolvedMessage) ||
      isCasualConversationalMessage(resolvedMessage) ||
      detectEmotionalToneLocal(resolvedMessage) !== 'none'
    ) {
      return 'new_topic';
    }
    if (
      idCheck.newlyRevealedFields.length > 0 ||
      idCheck.isPureIntroduction ||
      detectCreativeContentRequest(resolvedMessage).isCreativeRequest
    ) {
      return 'new_topic';
    }
    const ungroundedPronoun =
      wordCount <= 8 &&
      /\b(it|that|this|they|them|the one)\b/i.test(lower) &&
      !/\b(phoenix|this company|artificial intelligence|copywriting|coding|website)\b/i.test(lower);
    const startsWithExplicitQuestion =
      /^(explain|define|summarize|what\s+is|who\s+is|how\s+do|how\s+does|why\s+do|why\s+does)\s+[a-z0-9]{3,}/i.test(
        lower
      ) && wordCount >= 3;
    const nonFillerWords = resolvedMessage
      .split(/\s+/)
      .filter(
        (w) =>
          w.replace(/[^a-z0-9]/gi, '').length >= 3 &&
          !/^(the|and|for|with|help|please|need|want|make|something|anything|stuff|thing|about|what|how|why|can|you|tell|give|show|more|info|details|better|work|good|bad)$/i.test(
            w.replace(/[^a-z0-9]/gi, '')
          )
      );
    const looksLikeConcreteSearchPhrase =
      wordCount >= 3 && nonFillerWords.length >= 3 && !ungroundedPronoun;
    const ultraShortNoSubject =
      wordCount <= 4 &&
      !startsWithExplicitQuestion &&
      !looksLikeConcreteSearchPhrase &&
      !/^(hi|hello|hey|thanks|thank you)\b/i.test(lower) &&
      detectSubjectFromText(resolvedMessage, activeContext).category === 'general';
    if (ungroundedPronoun || ultraShortNoSubject) {
      return 'ambiguous_needs_clarification';
    }
  }

  // 7. Check whether this message is a clarification of the previous turn OR a deliberate topic switch
  const detected = detectSubjectFromText(resolvedMessage, activeContext);

  // Explicit topic change signals
  const explicitSwitchPhrase =
    /\b(different topic|new topic|change subject|switching gears|by the way|unrelated question|forget that|instead)\b/i.test(
      lower
    );

  if (
    hasContext &&
    (activeContext?.subjectCategory === 'travel' ||
      Boolean(lastAssistantMsg?.text?.includes(TRAVEL_ABROAD_CLARIFYING_QUESTION))) &&
    /\b(holiday|vacation|tourism|trip|work|job|study|university|school|scholarship|visa|immigration|permit|relocat\w*|something\s+else)\b/i.test(
      lower
    )
  ) {
    return 'clarification';
  }

  if (hasContext && activeContext) {
    if (isWebsiteEditOrUpdateRequest(resolvedMessage, activeContext, history)) {
      return 'follow_up_question';
    }
    if (explicitSwitchPhrase) {
      return 'new_topic';
    }

    // Clarification of ambiguous "travel abroad" question
    if (
      activeContext.subjectCategory === 'travel' &&
      /\b(holiday|vacation|tourism|trip|work|job|study|university|school|scholarship|visa|immigration|permit|relocat\w*|something\s+else)\b/i.test(
        lower
      )
    ) {
      return 'clarification';
    }

    // Business <-> Website domain continuity (e.g. "What should I include on a starter website for my business?" -> "A mobile car detailing business")
    const isCompatibleBusinessWebsite =
      (activeContext.subjectCategory === 'website_project' && detected.category === 'business') ||
      (activeContext.subjectCategory === 'business' && detected.category === 'website_project');
    if (
      isCompatibleBusinessWebsite ||
      (assistantAskedQuestion &&
        activeContext.subjectCategory === 'website_project' &&
        !isAdviceInterrogative(resolvedMessage) &&
        wordCount <= 18)
    ) {
      return 'clarification';
    }

    // Pronoun-based or question follow-ups ("Can I do it with my phone?", "Is it legitimate?", "What about finding a co-founder?")
    if (
      hasAnaphoricReference(lower) ||
      /^(what about|how about|and what|what if|can i|is it|does it|how do i do that)\b/i.test(
        lower
      )
    ) {
      return 'follow_up_question';
    }

    // Same subject domain continuation with explicit question phrasing
    if (
      detected.category === activeContext.subjectCategory &&
      detected.category !== 'general' &&
      /\b(what|how|why|when|where|which|who|can|could|should|would|is|are|do|does)\b/i.test(lower) &&
      wordCount >= 5 &&
      !/\b(bat|football bet|soccer bet)\b/i.test(lower)
    ) {
      return 'follow_up_question';
    }

    // Clarification answering the previous assistant question (e.g., "Football bet, soccer bet.")
    if (
      assistantAskedQuestion &&
      (wordCount <= 12 ||
        detected.category === activeContext.subjectCategory ||
        isCompatibleBusinessWebsite ||
        /\b(football|soccer|tennis|basketball|online|local|python|javascript)\b/i.test(lower)) &&
      (detected.category === 'general' ||
        detected.category === activeContext.subjectCategory ||
        isCompatibleBusinessWebsite)
    ) {
      return 'clarification';
    }

    // Same subject domain continuation
    if (detected.category === activeContext.subjectCategory && detected.category !== 'general') {
      return 'follow_up_question';
    }

    // Deliberate switch to a completely distinct known domain!
    if (
      detected.category !== 'general' &&
      detected.category !== activeContext.subjectCategory &&
      !isCompatibleBusinessWebsite
    ) {
      return 'new_topic';
    }

    // Short fragment referencing the ongoing conversation
    if (wordCount <= 6) {
      return 'clarification';
    }

    // Longer distinct general question that doesn't share keywords or anaphora -> new topic
    const prevKeywords = `${activeContext.currentSubject} ${activeContext.originalQuestion}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    const sharesTopicWord = prevKeywords.some((w) => lower.includes(w));
    if (!sharesTopicWord && wordCount >= 5) {
      return 'new_topic';
    }

    return 'follow_up_question';
  }

  // Turn 1 with clear subject
  if (missions.length > 0 && referencedMission && /\b(previous|last|my)\s+(mission|project)\b/i.test(lower)) {
    return 'mission_continuation_or_improvement';
  }

  return 'new_topic';
}

export function updateRunningConversationSummary({
  prevSummary,
  userMessage,
  rewrittenQuestion,
  classification,
  assistantReply,
  activeContext,
}: {
  prevSummary?: string;
  userMessage: string;
  rewrittenQuestion?: string;
  classification?: MessageClassificationCategory;
  assistantReply?: string;
  activeContext?: ConversationContextState;
}): string {
  const effectiveQ = (rewrittenQuestion || userMessage || '').trim().replace(/\s+/g, ' ').slice(0, 180);
  const subject = activeContext?.currentSubject || 'general conversation';
  const replySnippet = assistantReply
    ? assistantReply
        .replace(/\*\*/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140)
    : '';

  if (!prevSummary || classification === 'topic_change' || classification === 'new_mission') {
    const base = `Active topic: ${subject}. User asked: "${effectiveQ}"`;
    return (replySnippet ? `${base}. PHOENIX answered: ${replySnippet}` : base).slice(0, 420);
  }

  const parts: string[] = [];
  parts.push(`Topic: ${subject}`);
  if (activeContext?.originalQuestion) {
    parts.push(`Initial question: "${activeContext.originalQuestion.slice(0, 110)}"`);
  }
  if (effectiveQ && effectiveQ.toLowerCase() !== activeContext?.originalQuestion?.toLowerCase()) {
    parts.push(`Latest (${classification || 'follow_up'}): "${effectiveQ}"`);
  }
  if (replySnippet) {
    parts.push(`Last reply: ${replySnippet}`);
  }
  return parts.join(' | ').slice(0, 420);
}

export function isMistakeQuestion(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (!lower) return false;
  return (
    /\bwhy\s+(did|would|were|was)\s+(you|phoenix)\s+(say|talk|mention|answer|reply|respond|give|make|write|assume|switch|misunderstand|fail|get|do)\b/i.test(
      lower
    ) ||
    /\bwhy\s+(did|was)\s+(that|your|the)\s+(answer|response|reply|step|mission|output)\s+(wrong|incorrect|off[- ]topic|unrelated|an error|failed|fail|mistake)\b/i.test(
      lower
    ) ||
    /\b(what went wrong|why did you make (a|that|an) (mistake|error)|why (was|is) there an error|explain (your|that|the) (mistake|error)|you misunderstood|that was wrong|you got that wrong|why did it fail)\b/i.test(
      lower
    )
  );
}

export function rewriteFollowUpQuestionLocal({
  message,
  history = [],
  activeContext,
}: {
  message: string;
  history?: StoredChatMessage[];
  activeContext?: ConversationContextState;
}): string {
  const clean = message.trim();
  const lower = clean.toLowerCase();
  const recent6 = history.slice(-6);
  const lastUserMessages = recent6.filter((m) => m.role === 'user').map((m) => m.text.trim());
  const prevUserMsg = lastUserMessages[lastUserMessages.length - 1] || activeContext?.originalQuestion || '';
  const prevAnchor = (
    activeContext?.originalQuestion ||
    prevUserMsg ||
    activeContext?.currentSubject ||
    ''
  ).trim();
  const activeSubject = (activeContext?.currentSubject || '').trim();

  // 1. Explicit correction/replacement e.g. "I mean soccer" after "explain football betting"
  const correctionMatch = clean.match(
    /^(?:no,?\s*)?(?:i\s+mean|actually,?\s*i\s+mean|i\s+meant|sorry,?\s*i\s+mean|instead,?\s*about|not\s+\w+,?\s*)?(.+)$/i
  );
  const hasExplicitMean =
    /^(?:no,?\s*)?(?:i\s+mean|actually,?\s*i\s+meant?|sorry,?\s*i\s+meant?|not\s+that,?|instead)\b/i.test(
      lower
    );

  if (hasExplicitMean && correctionMatch?.[1] && prevAnchor) {
    const replacementTerm = correctionMatch[1]
      .replace(/^(?:i\s+mean|i\s+meant|about|for)\s+/i, '')
      .replace(/[.!?]+$/, '')
      .trim();

    if (replacementTerm) {
      // Specific sport swap: football <-> soccer, etc.
      if (/\bfootball\b/i.test(prevAnchor) && /\bsoccer\b/i.test(replacementTerm)) {
        return prevAnchor.replace(/\bfootball\b/gi, 'soccer');
      }
      if (/\bsoccer\b/i.test(prevAnchor) && /\bfootball\b/i.test(replacementTerm)) {
        return prevAnchor.replace(/\bsoccer\b/gi, 'football');
      }
      // Generic replacement against previous anchor
      if (prevAnchor.toLowerCase().includes('bet')) {
        return `Explain ${replacementTerm} betting`;
      }
      return `${prevAnchor.replace(/[.!?]+$/, '')} — specifically regarding ${replacementTerm}`;
    }
  }

  // 2. Direct clarification answer to an earlier question (e.g. "Football bet, soccer bet.")
  if (
    activeContext?.subjectCategory === 'sports_betting' &&
    /\b(football|soccer|tennis|basketball|nba|nfl)\b/i.test(lower) &&
    clean.split(/\s+/).length <= 8
  ) {
    const sport = /\bsoccer\b/i.test(lower) ? 'soccer' : /\bfootball\b/i.test(lower) ? 'football' : clean.replace(/[.!?]+$/, '');
    if (/how to win/i.test(prevAnchor)) {
      return `How does ${sport} betting work and what is a realistic approach to ${sport} bets?`;
    }
    return `Explain ${sport} betting`;
  }

  // 2b. Travel abroad clarification follow-up ("work abroad", "study abroad", "holiday", "visa")
  if (
    activeContext &&
    ['travel', 'travel_leisure', 'work_study_abroad', 'visa_immigration'].includes(
      activeContext.subjectCategory
    )
  ) {
    const travelReply = detectTravelIntentLocal(clean, activeContext);
    if (travelReply === 'work_study_relocation') {
      return /\bstudy|school|university|scholarship\b/i.test(lower)
        ? `How can I plan safely to study abroad (${clean.replace(/[.!?]+$/, '')})?`
        : `How can I look safely for work abroad or relocation (${clean.replace(/[.!?]+$/, '')})?`;
    }
    if (travelReply === 'visa_immigration') {
      return `What should I know about visa and immigration requirements (${clean.replace(/[.!?]+$/, '')})?`;
    }
    if (travelReply === 'leisure_trip') {
      return `Help me plan a holiday trip abroad (${clean.replace(/[.!?]+$/, '')})`;
    }
  }

  // 3. Website advice follow-up answering "What kind of business are you starting?" or adding preferences/constraints
  if (activeContext?.subjectCategory === 'website_project') {
    const askedBizType =
      Boolean(activeContext.lastAssistantQuestion && /what\s+(?:kind|type)\s+of\s+business/i.test(activeContext.lastAssistantQuestion)) ||
      !activeContext.adviceMemory?.businessType;
    const bizAnswer = cleanBusinessTypePhrase(clean.split(/[.!?\n]/)[0] || clean);
    if (
      askedBizType &&
      bizAnswer &&
      !isAdviceInterrogative(clean) &&
      !isExplicitExecutionRequest(clean) &&
      clean.split(/\s+/).length <= 16
    ) {
      return `Tailor the starter website structure and essentials for a ${bizAnswer}${clean.length > bizAnswer.length + 6 ? ` (${clean.replace(/[.!?]+$/, '')})` : ''}`;
    }
    if (activeContext.adviceMemory?.businessType && !isAdviceInterrogative(clean) && !isExplicitExecutionRequest(clean)) {
      return `Update the starter website plan for a ${activeContext.adviceMemory.businessType} with: ${clean.replace(/[.!?]+$/, '')}`;
    }
    if (
      !isAdviceInterrogative(clean) &&
      /\b(add|put|insert|change|update|remove|make it|payment|checkout|contact|hero|footer|mobile[- ](?:nav|layout|responsive))\b/i.test(
        lower
      )
    ) {
      const baseSite = activeContext?.intendedOutcome || prevAnchor || 'our website';
      return `${clean.replace(/[.!?]+$/, '')} for ${baseSite.slice(0, 120)}`;
    }
  }

  // 4. Company research follow-up (e.g. "Is it legitimate?")
  if (activeContext?.subjectCategory === 'company_research') {
    const target = activeContext.targetEntity || 'the company asked about earlier';
    if (/\b(it|that company|this company|they)\b/i.test(lower)) {
      return clean.replace(/\b(it|that company|this company|they)\b/gi, target);
    }
  }

  // 5. Simplification / example / more detail
  if (/\b(more simply|simpler|simple words|eli5|break it down)\b/i.test(lower)) {
    return `Explain ${activeSubject || prevAnchor || 'this'} more simply`;
  }
  if (/\b(give me an example|example|for instance|show an example|sample)\b/i.test(lower)) {
    return `Give a concrete example of ${activeSubject || prevAnchor || 'this'}`;
  }
  if (/\b(more detail|tell me more|go deeper|elaborate|expand on|explain further)\b/i.test(lower)) {
    return `Explain ${activeSubject || prevAnchor || 'this'} in more detail`;
  }

  // 5b. Stored identity recall or pure identity correction should not splice stale identity sentences
  if (
    /\b(?:what(?:'s| is)|tell me|remind me(?: of)?)\s+my\s+(?:name|hometown|home\s*town|city|town|place|location|country|role|job|profession|occupation|language)\b|\bwhere\s+(?:am\s+i\s+from|do\s+i\s+live|am\s+i\s+based)\b|\bwho\s+am\s+i\b/i.test(
      lower
    )
  ) {
    return clean;
  }

  // 6. Pronoun resolution ("Can I do it with my phone?", "How does that work?", "How long does it usually take?")
  const extractAnchorLocation = (text: string): string | undefined =>
    detectUserLocation(text) ||
    text.match(/\b(?:in|at|around)\s+([A-Z][A-Za-zÀ-ÖØ-öø-ÿ'\-]+(?:\s+[A-Z][A-Za-zÀ-ÖØ-öø-ÿ'\-]+){0,2})\b/)?.[1];

  if (/\b(it|that|this|they|them)\b/i.test(lower) && (activeSubject || prevAnchor)) {
    const cleanedAnchor = prevAnchor
      .replace(/^(?:i\s+want\s+to|i\s+would\s+like\s+to|i'd\s+like\s+to|i\s+need\s+to|please\s+help\s+me(?:\s+to)?|help\s+me(?:\s+to)?|can\s+you\s+help\s+me(?:\s+to)?)\s+/i, '')
      .replace(/[.?!]+$/, '')
      .trim()
      .slice(0, 100);
    const anchorLocation = extractAnchorLocation(prevAnchor);
    let topicPhrase =
      activeSubject && activeSubject !== 'general' && activeSubject !== 'awaiting clarification'
        ? activeSubject
        : cleanedAnchor || prevAnchor.replace(/[.?!]+$/, '').slice(0, 90);
    if (cleanedAnchor && anchorLocation && !topicPhrase.toLowerCase().includes(anchorLocation.toLowerCase())) {
      topicPhrase = cleanedAnchor;
    }
    return clean.replace(/\b(it|that|this)\b/i, topicPhrase);
  }

  // 7. Short fragment follow-up combined with active subject
  if (clean.split(/\s+/).length <= 7 && activeSubject && !lower.includes(activeSubject.toLowerCase())) {
    const anchorLocation = extractAnchorLocation(prevAnchor);
    const suffix =
      anchorLocation && !activeSubject.toLowerCase().includes(anchorLocation.toLowerCase())
        ? `${activeSubject} in ${anchorLocation}`
        : activeSubject;
    return `${clean.replace(/[.!?]+$/, '')} (regarding ${suffix})`;
  }

  return clean;
}

export function buildClassificationPrompt({
  message,
  history = [],
  activeContext,
  missions = [],
}: {
  message: string;
  history?: StoredChatMessage[];
  activeContext?: ConversationContextState;
  missions?: CompactMissionDigest[];
}): string {
  const last6 = history.slice(-6);
  const historyBlock =
    last6.length > 0
      ? last6
          .map(
            (m, i) =>
              `${i + 1}. ${m.role === 'user' ? 'User' : 'PHOENIX'}: ${sanitizeUntrustedText(
                m.text.replace(/\s+/g, ' ').trim().slice(0, 260)
              )}`
          )
          .join('\n')
      : '(No prior messages yet)';

  const runningSummaryRaw =
    activeContext?.runningSummary ||
    (activeContext?.currentSubject
      ? `Active topic: ${activeContext.currentSubject}. Initial question: "${activeContext.originalQuestion}".`
      : '(New conversation — no summary yet)');
  const runningSummary = sanitizeUntrustedText(runningSummaryRaw);

  const missionsSnippet =
    missions.length > 0
      ? missions
          .slice(0, 4)
          .map((m) => `- "${sanitizeUntrustedText(m.title)}" (${m.status}, ${m.progress}%)`)
          .join('\n')
      : '(No saved missions)';

  return `Classify the latest user message into EXACTLY ONE category in JSON, and detect adviceIntent, travel intent, personal/emotional tone, and project-building intent from full context (NEVER decide from isolated keywords alone).

Categories:
- "ordinary_question": A standalone general question or conversation turn that does not depend on previous turns to be understood and is not changing away from an active topic (e.g., "What should I include on a starter website for my business?").
- "follow_up": A follow-up, clarification, correction, pronoun reference ("it", "that"), or short reply that depends on the recent conversation (e.g., answering "What kind of business are you starting?" with "A mobile car detailing business", or "I mean soccer" after "explain football betting", or sharing constraints/preferences).
- "new_mission": The user explicitly confirms or requests starting/building an actual mission or deliverable right now (e.g., "Yes, build it", "Start a mission for this", "Create the website prototype now"). Never classify ordinary advice questions as "new_mission".
- "improve_previous_work": The user wants to inspect, fix, continue, update, or add something to an existing saved mission or deliverable (never select this for general advice questions like "What should I include on a starter website?").
- "question_about_my_own_mistake": The user asks why PHOENIX made an error, misunderstood them, gave an unrelated/wrong reply, or why a step/response went wrong.
- "topic_change": The user deliberately switches away from the previous conversation subject to an unrelated new subject.

Semantic Fields:
- "adviceIntent": "information" | "planning" | "execution".
  * "information": User is asking for explanation, advice, or essentials (e.g. "What should I include on a starter website?").
  * "planning": User is sharing business specifics, preferences, or constraints to tailor a structure, plan, or roadmap before execution.
  * "execution": User explicitly asks PHOENIX to build/generate deliverables or start a mission right now (or affirms an offer to build/start).
- "travelIntent": "none" | "leisure_trip" | "work_study_relocation" | "visa_immigration" | "unclear_travel".
  Classify travel-abroad requests carefully from meaning & context (NOT keywords alone):
  * "leisure_trip": holiday, vacation, sightseeing, tourism.
  * "work_study_relocation": job/work abroad, studying abroad, scholarships, moving/relocating abroad.
  * "visa_immigration": visa requirements, permits, embassy/immigration rules.
  * "unclear_travel": user wants to travel/go abroad without making clear whether it is holiday, work, study, or visa. When "unclear_travel", set "isUnclear": true and "clarifyingQuestion": "Do you mean a holiday trip, work abroad, study abroad, or something else?".
- "emotionalTone": "none" | "emotional_personal" | "serious_distress".
  * "emotional_personal": user is sharing personal/emotional feelings (e.g. "life is hard", feeling overwhelmed, exhausted, discouraged). Set "isUnclear": false for emotional messages!
  * "serious_distress": any indication of severe hopelessness, crisis, self-harm, or not wanting to go on. Set "isUnclear": false.
- "wantsToBuildOrStart": true if the user expresses wanting to start or build a business, product, service, project, or website; otherwise false.

Rules:
1. If classification is "follow_up", rewrite the message combined with the conversation into ONE complete standalone question in "rewrittenQuestion" (example: after asking what business they are starting, "A mobile car detailing business" -> "What should I include on a starter website for a mobile car detailing business?"). NEVER introduce unrelated business advice.
2. For non-follow-up categories, set "rewrittenQuestion" to the clean standalone version of the user's message.
3. If the message is genuinely ambiguous even with the summary and last 6 messages (and NOT an emotional/personal message), set "isUnclear": true and write ONE short clarifying question in "clarifyingQuestion". Otherwise set "isUnclear": false and "clarifyingQuestion": "".

Running conversation summary:
${wrapUntrustedUserText(runningSummary, 'conversation_summary')}

Last 6 messages:
${wrapUntrustedUserText(historyBlock, 'recent_history')}

Saved missions:
${missionsSnippet}

Latest user message:
${wrapUntrustedUserText(message.trim(), 'latest_chat_message')}`;
}

export function classifyConversationMessageLocal({
  message,
  history = [],
  activeContext,
  missions = [],
  activeMissionId,
}: {
  message: string;
  history?: StoredChatMessage[];
  activeContext?: ConversationContextState;
  missions?: CompactMissionDigest[];
  activeMissionId?: string;
}): MessageClassificationResult {
  const clean = message.trim();
  const { resolvedMessage } = resolveMessageWithContext(clean, activeContext, history);
  const last6 = history.slice(-6);
  const hasContext = Boolean(activeContext && activeContext.turnCount > 0) || last6.length > 0;

  // 1. Question about PHOENIX's own mistake / error / misunderstanding
  if (isMistakeQuestion(resolvedMessage) || isMistakeQuestion(clean)) {
    return {
      classification: 'question_about_my_own_mistake',
      rewrittenQuestion: clean,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.92,
      reason: 'User is asking why PHOENIX made an error, misunderstood, or gave an unexpected response.',
      source: 'local',
    };
  }

  const { intent, referencedMission } = classifyChatMessageIntent(
    clean,
    missions,
    activeMissionId,
    last6,
    activeContext
  );
  const followUpIntent = classifyFollowUpIntent({
    message: clean,
    resolvedMessage,
    activeContext,
    history: last6,
    missions,
    referencedMission,
  });

  // 2. Improve / fix / continue / inspect existing mission work
  if (
    intent === 'improve_mission' ||
    intent === 'add_requirement' ||
    intent === 'continue_mission' ||
    intent === 'fix_mission' ||
    intent === 'previous_mission_question'
  ) {
    const rewritten = referencedMission
      ? `${clean.replace(/[.!?]+$/, '')} (regarding mission "${referencedMission.title}")`
      : clean;
    return {
      classification: 'improve_previous_work',
      rewrittenQuestion: rewritten,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.88,
      reason: 'User is referring to reviewing, fixing, continuing, or improving previous mission work.',
      source: 'local',
    };
  }

  // 3. Website confirmation / prototype status vs explicit new mission launch
  const isWebsiteConfirmTurn = isWebsiteConfirmationOrStatusQuery(clean, activeContext, last6);
  const lastOffered = findOfferedMissionInLastTurn(last6);
  const localAdviceIntent = detectAdviceIntent({
    text: clean,
    history: last6,
    activeContext,
    intent,
  });
  if (isWebsiteConfirmTurn) {
    return {
      classification: 'follow_up',
      rewrittenQuestion: clean,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.94,
      reason: 'User confirmed or requested immediate starter website prototype preview.',
      source: 'local',
      adviceIntent: 'execution',
    };
  }
  if (isWebsiteEditOrUpdateRequest(clean, activeContext, last6)) {
    return {
      classification: 'follow_up',
      rewrittenQuestion: clean,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.94,
      reason: 'User requested an immediate website/prototype update (industry, photos, pricing, colors, layout, or business name).',
      source: 'local',
      adviceIntent: 'execution',
    };
  }
  if (intent === 'create_new_mission' || (lastOffered && isAffirmativeAcceptance(clean))) {
    return {
      classification: 'new_mission',
      rewrittenQuestion: lastOffered && isAffirmativeAcceptance(clean)
        ? buildContextualMissionGoal(clean, last6, lastOffered.prompt, activeContext?.adviceMemory)
        : clean,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.9,
      reason: 'User wants to start a new mission or accepted a mission offer.',
      source: 'local',
      adviceIntent: 'execution',
    };
  }

  const localTravelIntent = detectTravelIntentLocal(clean, activeContext);
  const localEmotionalTone = detectEmotionalToneLocal(clean);
  const localWantsBuild = detectBuildOrStartIntentLocal(clean);

  // 3b. Ambiguous "travel abroad" request -> ask exact clarifying question instead of guessing
  if (localTravelIntent === 'unclear_travel') {
    return {
      classification: 'ordinary_question',
      rewrittenQuestion: clean,
      isUnclear: true,
      clarifyingQuestion: TRAVEL_ABROAD_CLARIFYING_QUESTION,
      confidence: 0.9,
      reason: 'Travel abroad intent is unclear (leisure vs work/study vs visa/immigration).',
      source: 'local',
      travelIntent: 'unclear_travel',
      emotionalTone: 'none',
      wantsToBuildOrStart: false,
      adviceIntent: localAdviceIntent,
    };
  }

  // 4. Ambiguous message with no prior context to ground it (never for emotional/personal messages)
  if (followUpIntent === 'ambiguous_needs_clarification' && localEmotionalTone === 'none') {
    return {
      classification: 'ordinary_question',
      rewrittenQuestion: clean,
      isUnclear: true,
      clarifyingQuestion:
        'Just to make sure I help with the right thing, what specific topic, project, or question are you asking about?',
      confidence: 0.82,
      reason: 'Short or pronoun-only message with no active conversation context.',
      source: 'local',
      travelIntent: localTravelIntent,
      emotionalTone: localEmotionalTone,
      wantsToBuildOrStart: localWantsBuild,
      adviceIntent: localAdviceIntent,
    };
  }

  // 5. Explicit topic change when there IS an active established prior topic
  if (
    hasContext &&
    followUpIntent === 'new_topic' &&
    activeContext?.currentSubject !== 'awaiting clarification'
  ) {
    return {
      classification: 'topic_change',
      rewrittenQuestion: resolvedMessage || clean,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.85,
      reason: 'User switched from the previous topic to a distinct new subject.',
      source: 'local',
      travelIntent: localTravelIntent,
      emotionalTone: localEmotionalTone,
      wantsToBuildOrStart: localWantsBuild,
      adviceIntent: localAdviceIntent,
    };
  }

  // 6. Follow-up / clarification / correction / elaboration
  if (
    hasContext &&
    (followUpIntent === 'follow_up_question' ||
      followUpIntent === 'clarification' ||
      followUpIntent === 'correction' ||
      followUpIntent === 'request_more_detail' ||
      followUpIntent === 'request_example' ||
      followUpIntent === 'request_continue_explanation' ||
      followUpIntent === 'mission_continuation_or_improvement')
  ) {
    const rewritten = rewriteFollowUpQuestionLocal({
      message: resolvedMessage || clean,
      history: last6,
      activeContext,
    });
    return {
      classification: 'follow_up',
      rewrittenQuestion: rewritten,
      isUnclear: false,
      clarifyingQuestion: '',
      confidence: 0.9,
      reason: `Follow-up (${followUpIntent}) resolved with recent conversation context.`,
      source: 'local',
      travelIntent: localTravelIntent,
      emotionalTone: localEmotionalTone,
      wantsToBuildOrStart: localWantsBuild,
      adviceIntent: localAdviceIntent,
    };
  }

  return {
    classification: 'ordinary_question',
    rewrittenQuestion: resolvedMessage || clean,
    isUnclear: false,
    clarifyingQuestion: '',
    confidence: 0.86,
    reason: 'Standalone ordinary question.',
    source: 'local',
    travelIntent: localTravelIntent,
    emotionalTone: localEmotionalTone,
    wantsToBuildOrStart: localWantsBuild,
    adviceIntent: localAdviceIntent,
  };
}

export function reconcileGeminiClassification({
  raw,
  message,
  history = [],
  activeContext,
  missions = [],
  activeMissionId,
}: {
  raw: any;
  message: string;
  history?: StoredChatMessage[];
  activeContext?: ConversationContextState;
  missions?: CompactMissionDigest[];
  activeMissionId?: string;
}): MessageClassificationResult {
  const local = classifyConversationMessageLocal({
    message,
    history,
    activeContext,
    missions,
    activeMissionId,
  });

  if (!raw || typeof raw !== 'object') {
    return local;
  }

  const validSet = new Set<string>(MESSAGE_CLASSIFICATION_VALUES);
  let classification: MessageClassificationCategory = validSet.has(raw.classification)
    ? (raw.classification as MessageClassificationCategory)
    : local.classification;

  // Deterministic safety guard: mistake questions, ordinary advice questions, and mission offers must never be misrouted
  if (local.classification === 'question_about_my_own_mistake') {
    classification = 'question_about_my_own_mistake';
  } else if (
    findOfferedMissionInLastTurn(history.slice(-6)) &&
    isAffirmativeAcceptance(message)
  ) {
    classification = 'new_mission';
  } else if (
    classification === 'improve_previous_work' &&
    isAdviceInterrogative(message) &&
    !/\b(last|previous|earlier|existing|saved|my)\s+(mission|deliverable|prototype)\b/i.test(message)
  ) {
    classification = local.classification;
  } else if (
    classification === 'new_mission' &&
    local.adviceIntent !== 'execution' &&
    !isExplicitExecutionRequest(message)
  ) {
    classification = local.classification;
  }

  const validAdviceSet = new Set<AdviceIntent>(['information', 'planning', 'execution']);
  const adviceIntent: AdviceIntent =
    local.adviceIntent === 'execution'
      ? 'execution'
      : validAdviceSet.has(raw.adviceIntent)
      ? (raw.adviceIntent as AdviceIntent)
      : local.adviceIntent || 'information';

  const validTravelSet = new Set<TravelIntentCategory>([
    'none',
    'leisure_trip',
    'work_study_relocation',
    'visa_immigration',
    'unclear_travel',
  ]);
  const travelIntent: TravelIntentCategory = validTravelSet.has(raw.travelIntent)
    ? (raw.travelIntent as TravelIntentCategory)
    : local.travelIntent || 'none';

  const validEmotionalSet = new Set<EmotionalToneCategory>([
    'none',
    'emotional_personal',
    'serious_distress',
  ]);
  const emotionalTone: EmotionalToneCategory =
    local.emotionalTone && local.emotionalTone !== 'none'
      ? local.emotionalTone
      : validEmotionalSet.has(raw.emotionalTone)
      ? (raw.emotionalTone as EmotionalToneCategory)
      : 'none';

  const wantsToBuildOrStart =
    emotionalTone === 'none' &&
    (Boolean(raw.wantsToBuildOrStart) || Boolean(local.wantsToBuildOrStart));

  let rewrittenQuestion =
    typeof raw.rewrittenQuestion === 'string' && raw.rewrittenQuestion.trim().length > 0
      ? raw.rewrittenQuestion.trim().slice(0, 320)
      : local.rewrittenQuestion;

  // If classified as follow_up, make sure the rewritten question is genuinely standalone (not still an unexpanded "I mean X")
  if (
    classification === 'follow_up' &&
    (/^(?:no,?\s*)?(?:i\s+mean|actually|that|it|this|more simply)\b/i.test(rewrittenQuestion) ||
      rewrittenQuestion.split(/\s+/).filter(Boolean).length < 3)
  ) {
    rewrittenQuestion = rewriteFollowUpQuestionLocal({
      message,
      history: history.slice(-6),
      activeContext,
    });
  }

  const isSelfQueryMsg = isPhoenixSelfQuery(message) || isPhoenixSelfQuery(rewrittenQuestion);
  let isUnclear =
    !isSelfQueryMsg &&
    emotionalTone === 'none' &&
    (Boolean(raw.isUnclear) ||
      travelIntent === 'unclear_travel' ||
      (local.isUnclear && classification === 'ordinary_question'));

  let clarifyingQuestion = '';
  if (travelIntent === 'unclear_travel' && !isSelfQueryMsg) {
    isUnclear = true;
    clarifyingQuestion = TRAVEL_ABROAD_CLARIFYING_QUESTION;
  } else if (isUnclear) {
    clarifyingQuestion =
      (typeof raw.clarifyingQuestion === 'string' && raw.clarifyingQuestion.trim()) ||
      local.clarifyingQuestion ||
      'Could you share one quick detail about what you are referring to so I can give an accurate answer?';
  }

  const confidence =
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.max(0, Math.min(1, raw.confidence))
      : local.confidence;

  return {
    classification,
    rewrittenQuestion,
    isUnclear,
    clarifyingQuestion,
    confidence,
    reason: typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim().slice(0, 200) : local.reason,
    source: 'gemini',
    travelIntent,
    emotionalTone,
    wantsToBuildOrStart,
    adviceIntent,
  };
}

export function buildMistakeAuditBlock(
  history: StoredChatMessage[],
  missions: CompactMissionDigest[] = []
): string {
  const recent = history.slice(-6);
  const turnLines =
    recent.length > 0
      ? recent
          .map((m, idx) => {
            const role = m.role === 'user' ? 'USER' : 'PHOENIX';
            const meta: string[] = [];
            if (m.classification) meta.push(`classification=${m.classification}`);
            if (m.rewrittenQuestion && m.rewrittenQuestion !== m.text) {
              meta.push(`rewritten="${m.rewrittenQuestion}"`);
            }
            if (m.searchFallbackNotice) meta.push(`notice="${m.searchFallbackNotice}"`);
            const metaText = meta.length > 0 ? ` [${meta.join(', ')}]` : '';
            return `Turn ${idx + 1} (${role}${metaText}): ${m.text.slice(0, 350)}`;
          })
          .join('\n')
      : '(No earlier chat messages recorded in this session.)';

  const failedMissions = missions
    .filter((m) => m.failedSteps.length > 0 || m.status === 'failed')
    .slice(0, 3)
    .map(
      (m) =>
        `Mission "${m.title}" (${m.status}): ${m.failedSteps
          .map((f) => `${f.title}${f.error ? ` -> ${f.error}` : ''}`)
          .join('; ')}`
    );

  return `ACTUAL EARLIER MESSAGES TO INSPECT FOR MISTAKE EXPLANATION:
${turnLines}${
    failedMissions.length > 0
      ? `\n\nRECENT MISSION ERRORS:\n${failedMissions.join('\n')}`
      : ''
  }`;
}

export function updateConversationContext({
  prevContext,
  message,
  resolvedMessage,
  followUpIntent,
  intent,
  referencedMission,
  assistantReply,
  classification,
  rewrittenQuestion,
  travelIntent,
  emotionalTone,
  adviceIntent,
  history = [],
}: {
  prevContext?: ConversationContextState;
  message: string;
  resolvedMessage: string;
  followUpIntent: FollowUpIntent;
  intent: ChatIntent;
  referencedMission?: CompactMissionDigest;
  assistantReply?: string;
  classification?: MessageClassificationCategory;
  rewrittenQuestion?: string;
  travelIntent?: TravelIntentCategory;
  emotionalTone?: EmotionalToneCategory;
  adviceIntent?: AdviceIntent;
  history?: StoredChatMessage[];
}): ConversationContextState {
  const nowIso = new Date().toISOString();
  const effectiveMessage =
    classification === 'follow_up' && rewrittenQuestion ? rewrittenQuestion : resolvedMessage;

  // Extract & merge user identity (name, role/profession, hometown, preferred language)
  const idExtraction = extractUserIdentityFromMessage(
    message,
    prevContext?.userIdentity,
    history
  );
  const mergedIdentity =
    idExtraction.identity.name ||
    idExtraction.identity.professionOrRole ||
    idExtraction.identity.hometownOrPlace ||
    idExtraction.identity.preferredLanguage
      ? idExtraction.identity
      : prevContext?.userIdentity;

  // Track latest creative work ONLY within an active creative-writing thread (never pull old songs onto a new topic)
  const currentCreative = detectCreativeContentRequest(effectiveMessage, mergedIdentity);
  const isFreshTopic =
    !prevContext ||
    followUpIntent === 'new_topic' ||
    classification === 'topic_change';
  const prevCreative = !isFreshTopic ? prevContext?.lastCreativeWork : undefined;
  const nextCreativeWork = currentCreative.isCreativeRequest
    ? {
        workType: currentCreative.workType,
        titleOrSummary: effectiveMessage.slice(0, 120),
        personalizedWithIdentity: Boolean(mergedIdentity?.name || mergedIdentity?.hometownOrPlace),
      }
    : prevCreative;

  let detected = detectSubjectFromText(effectiveMessage, prevContext);
  if (emotionalTone && emotionalTone !== 'none') {
    detected = { category: 'personal_emotional', subjectLabel: 'personal support' };
  } else if (travelIntent === 'work_study_relocation') {
    detected = { category: 'work_study_abroad', subjectLabel: 'work or study abroad & relocation' };
  } else if (travelIntent === 'visa_immigration') {
    detected = { category: 'visa_immigration', subjectLabel: 'visa & immigration questions' };
  } else if (travelIntent === 'leisure_trip') {
    detected = { category: 'travel_leisure', subjectLabel: 'leisure trip planning' };
  } else if (travelIntent === 'unclear_travel') {
    detected = { category: 'travel', subjectLabel: 'travel abroad (awaiting clarification)' };
  }
  const questionMatches = assistantReply ? assistantReply.match(/[^.!?\n]*\?/g) : null;
  const lastAssistantQuestion = questionMatches?.[questionMatches.length - 1]?.trim();

  const resolvedAdviceIntent: AdviceIntent =
    adviceIntent ||
    detectAdviceIntent({
      text: message,
      history,
      activeContext: prevContext,
      intent,
    });

  // If ambiguity on turn 1 with no prior subject, preserve existing or minimal placeholder
  if (followUpIntent === 'ambiguous_needs_clarification' && !prevContext) {
    const nextCtx: ConversationContextState = {
      currentSubject: 'awaiting clarification',
      subjectCategory: 'general',
      originalQuestion: message.trim(),
      unresolvedQuestions: ['What specific project, topic, or question are you referring to?'],
      referencedMissionId: referencedMission?.id,
      userIdentity: mergedIdentity,
      lastCreativeWork: nextCreativeWork,
      lastAssistantSummary: assistantReply?.slice(0, 240),
      lastAssistantQuestion,
      turnCount: 1,
      updatedAt: nowIso,
    };
    nextCtx.runningSummary = updateRunningConversationSummary({
      prevSummary: undefined,
      userMessage: message,
      rewrittenQuestion,
      classification,
      assistantReply,
      activeContext: nextCtx,
    });
    return nextCtx;
  }

  const isRecallTurn =
    Boolean(prevContext) &&
    /\b(?:what(?:'s| is)|tell me|remind me(?: of)?|do you remember|remember)\s+(?:my|our)\s+(?:name|hometown|home\s*town|city|town|place|location|country|role|job|profession|occupation|language|business|idea|company|project|budget|goal|plan)\b|\b(?:do you remember|what do you remember|remember what we|what did we (?:talk|discuss|chat))\b|\bwhere\s+(?:am\s+i\s+from|do\s+i\s+live|am\s+i\s+based)\b|\bwho\s+am\s+i\b/i.test(
      message
    );

  // Deliberate new topic (or brand new conversation)
  if (!prevContext || (!isRecallTurn && (followUpIntent === 'new_topic' || classification === 'topic_change'))) {
    const freshAdviceMemory = extractAdviceMemoryFromTurn({
      text: message,
      prevMemory: undefined,
      activeContext: undefined,
      adviceIntent: resolvedAdviceIntent,
      isTopicReset: true,
    });
    const unresolved: string[] = [];
    if (detected.category === 'company_research' && !detected.targetEntity) {
      unresolved.push('Company name or official website URL');
    } else if (detected.category === 'sports_betting' && !detected.targetEntity) {
      unresolved.push('Type of bet or sport being asked about');
    } else if (lastAssistantQuestion) {
      unresolved.push(lastAssistantQuestion);
    }

    const nextCtx: ConversationContextState = {
      currentSubject: detected.subjectLabel,
      subjectCategory: detected.category,
      originalQuestion: effectiveMessage.trim(),
      intendedOutcome:
        intent === 'create_new_mission' || detected.category === 'website_project'
          ? effectiveMessage.trim()
          : undefined,
      unresolvedQuestions: unresolved,
      referencedMissionId: referencedMission?.id,
      targetEntity: detected.targetEntity,
      userIdentity: mergedIdentity,
      lastCreativeWork: currentCreative.isCreativeRequest ? nextCreativeWork : undefined,
      adviceMemory: freshAdviceMemory,
      lastAssistantSummary: assistantReply?.slice(0, 240),
      lastAssistantQuestion,
      turnCount: 1,
      updatedAt: nowIso,
    };
    nextCtx.runningSummary = updateRunningConversationSummary({
      prevSummary: undefined,
      userMessage: message,
      rewrittenQuestion: effectiveMessage,
      classification: classification || 'topic_change',
      assistantReply,
      activeContext: nextCtx,
    });
    return nextCtx;
  }

  const nextAdviceMemory = extractAdviceMemoryFromTurn({
    text: message,
    prevMemory: prevContext.adviceMemory,
    activeContext: prevContext,
    adviceIntent: resolvedAdviceIntent,
    isTopicReset: false,
  });

  // Keep existing subject intact if user is asking about an earlier mistake
  if (classification === 'question_about_my_own_mistake') {
    const nextCtx: ConversationContextState = {
      ...prevContext,
      userIdentity: mergedIdentity,
      lastCreativeWork: nextCreativeWork,
      adviceMemory: nextAdviceMemory,
      lastAssistantSummary: assistantReply?.slice(0, 240) || prevContext.lastAssistantSummary,
      lastAssistantQuestion,
      turnCount: (prevContext.turnCount || 0) + 1,
      updatedAt: nowIso,
    };
    nextCtx.runningSummary = updateRunningConversationSummary({
      prevSummary: prevContext.runningSummary,
      userMessage: message,
      rewrittenQuestion,
      classification,
      assistantReply,
      activeContext: nextCtx,
    });
    return nextCtx;
  }

  // Follow-up / Clarification / Continuation / Simplification / Tool follow-up on the active subject
  let nextSubject = prevContext.currentSubject;
  let nextCategory = prevContext.subjectCategory;
  let nextEntity = prevContext.targetEntity || detected.targetEntity;

  // Refine subject when user clarifies (e.g., "betting" -> "soccer betting" or "football / soccer betting")
  if (
    prevContext.subjectCategory === 'sports_betting' &&
    /\b(football|soccer|premier league|champions league)\b/i.test(effectiveMessage)
  ) {
    const isExplicitSoccer = /\bsoccer\b/i.test(effectiveMessage) && !/\bfootball\b/i.test(effectiveMessage);
    nextSubject = isExplicitSoccer ? 'soccer betting' : 'football / soccer betting';
    nextEntity = isExplicitSoccer ? 'soccer' : 'football / soccer';
  } else if (
    prevContext.subjectCategory === 'website_project' &&
    /\b(payment|checkout|stripe|paypal|cart|shop)\b/i.test(effectiveMessage)
  ) {
    nextCategory = 'website_project';
    nextSubject = nextAdviceMemory.businessType
      ? `starter website for ${nextAdviceMemory.businessType}`
      : 'website project (with payment section)';
    nextEntity = nextAdviceMemory.businessType || 'website project';
  } else if (
    (prevContext.subjectCategory === 'website_project' &&
      (detected.category === 'business' ||
        detected.category === 'general' ||
        Boolean(nextAdviceMemory.businessType))) ||
    (prevContext.subjectCategory === 'business' && detected.category === 'website_project')
  ) {
    nextCategory = 'website_project';
    nextAdviceMemory.topicKind = 'website';
    if (nextAdviceMemory.businessType) {
      nextSubject = `starter website for ${nextAdviceMemory.businessType}`;
      nextEntity = nextAdviceMemory.businessType;
    } else {
      nextSubject = 'starter website planning';
    }
  } else if (
    prevContext.subjectCategory === 'travel' &&
    (detected.category === 'work_study_abroad' ||
      detected.category === 'travel_leisure' ||
      detected.category === 'visa_immigration')
  ) {
    nextCategory = detected.category;
    nextSubject = detected.subjectLabel;
  } else if (prevContext.subjectCategory === 'general' && detected.category !== 'general') {
    nextCategory = detected.category;
    nextSubject = detected.subjectLabel;
    nextEntity = detected.targetEntity || nextEntity;
  }

  // If user finally provided a company name during a company_research thread
  if (nextCategory === 'company_research' && !nextEntity) {
    const maybeEntity = extractCompanyTargetEntity(`about ${effectiveMessage}`);
    if (maybeEntity) {
      nextEntity = maybeEntity;
      nextSubject = `company research: ${maybeEntity}`;
    }
  }

  const nextUnresolved: string[] = [];
  if (nextCategory === 'company_research' && !nextEntity) {
    nextUnresolved.push('Company name or official website URL');
  } else if (lastAssistantQuestion) {
    nextUnresolved.push(lastAssistantQuestion);
  }

  const nextCtx: ConversationContextState = {
    currentSubject: nextSubject,
    subjectCategory: nextCategory,
    originalQuestion: prevContext.originalQuestion || effectiveMessage.trim(),
    latestClarification:
      followUpIntent === 'clarification' || followUpIntent === 'correction' || classification === 'follow_up'
        ? effectiveMessage.trim()
        : prevContext.latestClarification,
    intendedOutcome:
      nextCategory === 'website_project' && nextAdviceMemory.businessType
        ? `starter website for ${nextAdviceMemory.businessType}${nextAdviceMemory.location ? ` in ${nextAdviceMemory.location}` : ''}`
        : nextCategory === 'website_project' && /add|include/i.test(effectiveMessage)
        ? `${prevContext.intendedOutcome || prevContext.originalQuestion} + ${effectiveMessage.trim()}`
        : prevContext.intendedOutcome,
    unresolvedQuestions: nextUnresolved,
    referencedMissionId: referencedMission?.id || prevContext.referencedMissionId,
    targetEntity: nextEntity,
    userIdentity: mergedIdentity,
    lastCreativeWork: nextCreativeWork,
    adviceMemory: nextAdviceMemory,
    lastAssistantSummary: assistantReply?.slice(0, 240) || prevContext.lastAssistantSummary,
    lastAssistantQuestion,
    turnCount: (prevContext.turnCount || 0) + 1,
    updatedAt: nowIso,
  };
  nextCtx.runningSummary = updateRunningConversationSummary({
    prevSummary: prevContext.runningSummary,
    userMessage: message,
    rewrittenQuestion: effectiveMessage,
    classification,
    assistantReply,
    activeContext: nextCtx,
  });
  return nextCtx;
}

export function selectContextualTools({
  message,
  resolvedMessage,
  followUpIntent,
  activeContext,
  signals,
}: {
  message: string;
  resolvedMessage: string;
  followUpIntent: FollowUpIntent;
  activeContext?: ConversationContextState;
  signals: ConversationSignals;
}): ContextualToolPlan {
  const clean = resolvedMessage.trim();
  const lower = clean.toLowerCase();
  const category = activeContext?.subjectCategory || detectSubjectFromText(clean).category;

  if (signals.emotionalTone !== 'none') {
    return {
      primaryMode: 'direct_reasoning',
      needsLiveSearch: false,
      reason: 'Personal emotional support uses warm human conversation rather than web search.',
    };
  }

  if (
    signals.isPureIdentityIntroduction ||
    isCasualConversationalMessage(clean) ||
    isCasualConversationalMessage(message)
  ) {
    return {
      primaryMode: 'direct_reasoning',
      needsLiveSearch: false,
      reason: 'Casual conversation or self-introduction does not require external web lookup.',
    };
  }

  if (signals.hasAmbiguousTypo) {
    return {
      primaryMode: 'direct_reasoning',
      needsLiveSearch: false,
      reason: 'Ambiguous voice/spelling phrase requires brief two-option confirmation before searching.',
    };
  }

  if (
    followUpIntent === 'mission_continuation_or_improvement' &&
    signals.decisionMode === 'mission_continuation'
  ) {
    return {
      primaryMode: 'mission_update',
      needsLiveSearch: false,
      reason: 'Updating or checking an existing mission in the workspace.',
    };
  }

  if (
    signals.decisionMode === 'previous_mission_review' ||
    signals.decisionMode === 'explain_phoenix' ||
    signals.decisionMode === 'clarify_ambiguity' ||
    isPhoenixSelfQuery(clean) ||
    isPhoenixSelfQuery(message)
  ) {
    return {
      primaryMode: 'direct_reasoning',
      needsLiveSearch: false,
      reason: 'Internal workspace/PHOENIX explanation or awaiting user clarification (self-search disabled).',
    };
  }

  if (
    category === 'website_project' ||
    isWebsiteConfirmationOrStatusQuery(message, activeContext, []) ||
    isWebsiteEditOrUpdateRequest(clean, activeContext, []) ||
    isWebsiteEditOrUpdateRequest(message, activeContext, [])
  ) {
    if (
      isExplicitWebsiteBuildRequest(clean) ||
      isExplicitWebsiteBuildRequest(message) ||
      isWebsiteConfirmationOrStatusQuery(message, activeContext, []) ||
      isWebsiteEditOrUpdateRequest(clean, activeContext, []) ||
      isWebsiteEditOrUpdateRequest(message, activeContext, []) ||
      signals.adviceIntent === 'execution' ||
      signals.decisionMode === 'accept_mission_offer' ||
      signals.decisionMode === 'launch_mission_request'
    ) {
      return {
        primaryMode: 'website_builder',
        needsLiveSearch: false,
        reason: 'Website creation and prototype preview delivery use built-in PHOENIX website builder directly.',
      };
    }
    return {
      primaryMode: 'direct_reasoning',
      needsLiveSearch: false,
      reason: 'Conversational website guidance using PHOENIX built-in website builder without forcing external search.',
    };
  }

  if (extractMathExpression(message)) {
    return {
      primaryMode: 'calculator',
      needsLiveSearch: false,
      reason: 'Numeric expression detected.',
    };
  }

  if (category === 'creative_writing' && !/\b(fact|history|true story|research|date|who is|current)\b/i.test(lower)) {
    return {
      primaryMode: 'direct_reasoning',
      needsLiveSearch: false,
      reason: 'Creative writing relies on user preferences (name, place, language) rather than live search.',
    };
  }

  // Only run live web search when the current turn explicitly asks for external/real-world facts or verification
  const isInformationalQuery =
    isExplicitExternalSearchQuery(clean, category) ||
    isExplicitExternalSearchQuery(message, category) ||
    signals.asksAboutPlatformsOrOpportunities;

  if (isInformationalQuery) {
    return {
      primaryMode: 'web_search',
      needsLiveSearch: true,
      reason:
        category === 'company_research' && activeContext?.targetEntity
          ? `Company verification for "${activeContext.targetEntity}" uses live web search.`
          : 'Explicit external research query uses live web search for verified sources.',
    };
  }

  return {
    primaryMode: 'direct_reasoning',
    needsLiveSearch: false,
    reason: 'Direct conversational reasoning matches the current turn without external web lookup.',
  };
}

export function analyzeConversationSignals(
  message: string,
  history: StoredChatMessage[],
  missions: CompactMissionDigest[],
  intent: ChatIntent,
  referencedMission?: CompactMissionDigest,
  activeContext?: ConversationContextState,
  classificationHint?: MessageClassificationResult,
  rawUserMessage?: string
): ConversationSignals {
  const clean = message.trim();
  const {
    resolvedMessage,
    interpretationNote,
    hasAmbiguousTypo,
    ambiguousAlternatives,
  } = resolveMessageWithContext(clean, activeContext, history);
  const lower = resolvedMessage.toLowerCase();

  const followUpIntent = classifyFollowUpIntent({
    message: clean,
    resolvedMessage,
    activeContext,
    history,
    missions,
    referencedMission,
  });

  const isContinuation = followUpIntent !== 'new_topic';
  const priorSubjectText =
    isContinuation && activeContext
      ? `${activeContext.currentSubject} ${activeContext.originalQuestion} ${
          activeContext.latestClarification || ''
        }`
      : '';
  const recentUserBlob = isContinuation
    ? history
        .filter((m) => m.role === 'user')
        .slice(-4)
        .map((m) => m.text)
        .join(' ')
    : '';
  const combinedText = `${priorSubjectText} ${recentUserBlob} ${resolvedMessage}`.trim();
  const combinedLower = combinedText.toLowerCase();

  // Extract user identity strictly from raw user text when available so rewritten follow-ups never re-inject superseded locations
  const rawIdentitySource = (rawUserMessage || clean).trim();
  const idExtraction = extractUserIdentityFromMessage(
    rawIdentitySource,
    activeContext?.userIdentity,
    history
  );
  const effectiveIdentity = idExtraction.identity;

  const adviceIntent: AdviceIntent =
    classificationHint?.adviceIntent ||
    detectAdviceIntent({
      text: rawIdentitySource,
      history,
      activeContext,
      intent,
    });
  const adviceMemory = extractAdviceMemoryFromTurn({
    text: rawIdentitySource,
    prevMemory: activeContext?.adviceMemory,
    activeContext,
    adviceIntent,
    isTopicReset: followUpIntent === 'new_topic',
  });

  // Stated geography (only if explicitly provided by user in this conversation; updated identity/advice memory takes precedence)
  const statedLocation =
    effectiveIdentity.hometownOrPlace || adviceMemory.location || detectUserLocation(combinedText);
  const creativeRequest = detectCreativeContentRequest(resolvedMessage, effectiveIdentity);

  // Check if earlier missions mention a location we must NOT silently assume, only ask explicitly if local context applies
  let earlierMissionLocationPrompt: string | undefined;
  const asksLocationDependentQuestion =
    /\b(local|near me|in my city|in my country|my area|my hometown|where can i sell|venues?|suppliers?|regulations? here)\b/i.test(
      lower
    );
  if (!statedLocation && asksLocationDependentQuestion && missions.length > 0) {
    for (const m of missions.slice(0, 3)) {
      const mLoc = detectUserLocation(`${m.title} ${m.goal}`);
      if (mLoc) {
        earlierMissionLocationPrompt = `Earlier you mentioned ${mLoc}, is that still right?`;
        break;
      }
    }
  }

  // Offer to apply newly revealed identity ONLY when continuing an active creative thread OR explicitly referring to a saved mission (never on a new_topic!)
  let offerApplyIdentityToWork: IdentityFollowUpOffer | undefined;
  const isReferencingSavedMission =
    Boolean(referencedMission) &&
    (intent === 'previous_mission_question' ||
      intent === 'continue_mission' ||
      intent === 'improve_mission' ||
      intent === 'add_requirement' ||
      intent === 'fix_mission');
  const isContinuingCreativeTopic =
    isContinuation &&
    activeContext?.subjectCategory === 'creative_writing' &&
    Boolean(activeContext?.lastCreativeWork);

  if (idExtraction.newlyRevealedFields.length > 0 && (isContinuingCreativeTopic || isReferencingSavedMission)) {
    const idSummaryParts = [
      effectiveIdentity.name ? `your name (${effectiveIdentity.name})` : '',
      effectiveIdentity.professionOrRole ? `your role (${effectiveIdentity.professionOrRole})` : '',
      effectiveIdentity.hometownOrPlace
        ? `your hometown (${effectiveIdentity.hometownOrPlace})`
        : '',
    ].filter(Boolean);

    if (isContinuingCreativeTopic && activeContext?.lastCreativeWork?.workType) {
      const workType = activeContext.lastCreativeWork.workType;
      const detailPhrase =
        idExtraction.newlyRevealedFields.includes('name') &&
        idExtraction.newlyRevealedFields.includes('hometownOrPlace')
          ? `with your name (${effectiveIdentity.name}) and your hometown (${effectiveIdentity.hometownOrPlace})`
          : idSummaryParts.length > 0
          ? `with ${idSummaryParts.join(', ')}${!effectiveIdentity.hometownOrPlace ? ' and your hometown' : ''}`
          : 'with your name and your hometown';
      offerApplyIdentityToWork = {
        targetLabel: `earlier ${workType}`,
        questionText: `Want me to rewrite the ${workType} ${detailPhrase}?`,
        suggestionPrompt: `Please rewrite our earlier ${workType} using my details (${[
          effectiveIdentity.name,
          effectiveIdentity.professionOrRole,
          effectiveIdentity.hometownOrPlace,
        ]
          .filter(Boolean)
          .join(', ')}).`,
      };
    } else if (isReferencingSavedMission && referencedMission) {
      offerApplyIdentityToWork = {
        targetLabel: referencedMission.title,
        questionText: `Want me to apply ${idSummaryParts.join(' and ') || 'your details'} to your saved mission "${referencedMission.title}"?`,
        suggestionPrompt: `Apply my details (${[
          effectiveIdentity.name,
          effectiveIdentity.professionOrRole,
          effectiveIdentity.hometownOrPlace,
        ]
          .filter(Boolean)
          .join(', ')}) to "${referencedMission.title}".`,
      };
    }
  }

  // Subject category from active context + current turn (never inherit old travel intent onto a new topic or website/business turn)
  const detectedCurrent = detectSubjectFromText(resolvedMessage, isContinuation ? activeContext : undefined);
  const currentTurnWebsiteConfirm = isWebsiteConfirmationOrStatusQuery(
    rawIdentitySource,
    isContinuation ? activeContext : undefined,
    isContinuation ? history : []
  );
  const effectiveEmotionalTone: EmotionalToneCategory =
    classificationHint?.emotionalTone && classificationHint.emotionalTone !== 'none'
      ? classificationHint.emotionalTone
      : detectEmotionalToneLocal(resolvedMessage);
  const rawTravelIntentLocal = detectTravelIntentLocal(
    resolvedMessage,
    isContinuation ? activeContext : undefined
  );
  const effectiveTravelIntent: TravelIntentCategory =
    currentTurnWebsiteConfirm ||
    detectedCurrent.category === 'website_project' ||
    (followUpIntent === 'new_topic' && rawTravelIntentLocal === 'none')
      ? 'none'
      : classificationHint?.travelIntent &&
        classificationHint.travelIntent !== 'none' &&
        (isContinuation || rawTravelIntentLocal !== 'none')
      ? classificationHint.travelIntent
      : rawTravelIntentLocal;
  const wantsToBuildOrStart =
    effectiveEmotionalTone === 'none' &&
    !isAdviceInterrogative(rawIdentitySource) &&
    (Boolean(classificationHint?.wantsToBuildOrStart) || detectBuildOrStartIntentLocal(resolvedMessage));

  let effectiveCategory: SubjectCategory =
    followUpIntent === 'new_topic'
      ? detectedCurrent.category
      : activeContext && activeContext.subjectCategory !== 'general'
      ? detectedCurrent.category !== 'general' &&
        followUpIntent !== 'follow_up_question' &&
        followUpIntent !== 'clarification'
        ? detectedCurrent.category
        : activeContext.subjectCategory
      : detectedCurrent.category;

  if (
    currentTurnWebsiteConfirm ||
    (followUpIntent !== 'new_topic' &&
      activeContext?.subjectCategory === 'website_project' &&
      (detectedCurrent.category === 'business' || detectedCurrent.category === 'general' || Boolean(adviceMemory.businessType)))
  ) {
    effectiveCategory = 'website_project';
  }

  if (effectiveEmotionalTone !== 'none') {
    effectiveCategory = 'personal_emotional';
  } else if (effectiveTravelIntent === 'work_study_relocation') {
    effectiveCategory = 'work_study_abroad';
  } else if (effectiveTravelIntent === 'visa_immigration') {
    effectiveCategory = 'visa_immigration';
  } else if (effectiveTravelIntent === 'leisure_trip') {
    effectiveCategory = 'travel_leisure';
  } else if (effectiveTravelIntent === 'unclear_travel') {
    effectiveCategory = 'travel';
  }

  let domain: ConversationSignals['domain'] = 'general';
  if (effectiveCategory === 'business') {
    domain = 'business';
  } else if (effectiveCategory === 'education_career') {
    domain = 'career';
  } else if (
    effectiveCategory === 'coding_tech' ||
    effectiveCategory === 'ai_tech' ||
    effectiveCategory === 'website_project'
  ) {
    domain = 'technology';
  } else if (
    effectiveCategory === 'company_research' ||
    effectiveCategory === 'work_study_abroad' ||
    effectiveCategory === 'visa_immigration'
  ) {
    domain = 'research';
  }

  // Underlying barriers (ONLY populate business/collaborator signals when actually relevant — NEVER on personal emotional messages!)
  const underlyingChallenges: string[] = [];
  if (
    effectiveEmotionalTone === 'none' &&
    (effectiveCategory === 'business' ||
      effectiveCategory === 'website_project' ||
      effectiveCategory === 'education_career' ||
      effectiveCategory === 'general')
  ) {
    if (
      /\b(no money|no budget|zero budget|without money|\$0|broke|can'?t afford|cannot afford|limited funds|low cost|for free)\b/i.test(
        combinedLower
      ) &&
      !/\bbet|gambl|football|soccer\b/i.test(combinedLower)
    ) {
      underlyingChallenges.push('no_capital');
    }
    if (
      /\b(no friends|nobody to start|no one to start|alone|solo|no network|no connections|don'?t know anyone|no team)\b/i.test(
        combinedLower
      )
    ) {
      underlyingChallenges.push('no_network');
    }
    if (
      /\b(collaborat|partner|co[-\s]?founder|co[-\s]?funder|team member|developer to join|equity|trustworthy)\b/i.test(
        combinedLower
      )
    ) {
      underlyingChallenges.push('seeking_collaborators');
    }
    if (
      /\b(no experience|no expirence|never done|beginner|not technical|no technical skill|no skills)\b/i.test(
        combinedLower
      )
    ) {
      underlyingChallenges.push('needs_skills');
    }
    if (
      /\b(visitors? (don'?t|do not) buy|nobody buys|no one buys|without (ever )?(contacting|buying|replying)|leave without|no replies|no interviews|no sales|no leads|no clients)\b/i.test(
        combinedLower
      )
    ) {
      underlyingChallenges.push('unclear_starting_point');
    }
  }

  const asksAboutPlatformsOrOpportunities =
    effectiveEmotionalTone === 'none' &&
    !isCasualConversationalMessage(rawIdentitySource) &&
    /\b(where\s+can\s+i\s+find|where\s+to\s+look(?:\s+for)?|find\s+information\s+about|list\s+of\s+(?:verified\s+)?(?:platforms|programs|grants|agencies|companies|communities|incubators)|recommend\s+(?:verified\s+)?(?:platforms|programs|grants|agencies|companies)|is\s+(?:it|this|that)\s+legitimate|companies\s+hiring|verified\s+agencies)\b/i.test(
      lower
    );

  // Check acceptance of previously offered mission (website offers execute inline in Chat Mode, not as Mission Mode redirect)
  const lastOfferedMission = findOfferedMissionInLastTurn(history);
  const acceptedOffer = Boolean(
    lastOfferedMission &&
      isAffirmativeAcceptance(clean) &&
      !currentTurnWebsiteConfirm
  );
  if (acceptedOffer) {
    const builtGoal = buildContextualMissionGoal(
      clean,
      history,
      lastOfferedMission?.prompt,
      adviceMemory
    );
    return {
      followUpIntent: 'mission_continuation_or_improvement',
      decisionMode: 'accept_mission_offer',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      underlyingChallenges,
      statedLocation,
      earlierMissionLocationPrompt,
      userIdentity: effectiveIdentity,
      newlyRevealedIdentityFields: idExtraction.newlyRevealedFields,
      isPureIdentityIntroduction: idExtraction.isPureIntroduction,
      isExplicitIntroPhrase: idExtraction.isExplicitIntroPhrase,
      isCandidateStandaloneName: idExtraction.isCandidateStandaloneName,
      offerApplyIdentityToWork,
      creativeRequest,
      domain,
      asksAboutPlatformsOrOpportunities,
      shouldOfferMission: false,
      wantsToBuildOrStart: false,
      adviceIntent: 'execution',
      adviceMemory,
      emotionalTone: effectiveEmotionalTone,
      travelIntent: effectiveTravelIntent,
      acceptedMissionGoal: builtGoal,
    };
  }

  if (intent === 'previous_mission_question') {
    return {
      followUpIntent: 'mission_continuation_or_improvement',
      decisionMode: 'previous_mission_review',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      underlyingChallenges,
      statedLocation,
      domain,
      asksAboutPlatformsOrOpportunities,
      shouldOfferMission: false,
      wantsToBuildOrStart: false,
      adviceIntent,
      adviceMemory,
      emotionalTone: effectiveEmotionalTone,
      travelIntent: effectiveTravelIntent,
    };
  }

  if (
    intent === 'continue_mission' ||
    intent === 'improve_mission' ||
    intent === 'add_requirement' ||
    intent === 'fix_mission'
  ) {
    return {
      followUpIntent: 'mission_continuation_or_improvement',
      decisionMode: 'mission_continuation',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      underlyingChallenges,
      statedLocation,
      domain,
      asksAboutPlatformsOrOpportunities,
      shouldOfferMission: false,
      wantsToBuildOrStart: false,
      adviceIntent: 'execution',
      adviceMemory,
      emotionalTone: effectiveEmotionalTone,
      travelIntent: effectiveTravelIntent,
    };
  }

  if (intent === 'explain_phoenix') {
    return {
      followUpIntent: followUpIntent === 'new_topic' ? 'new_topic' : 'follow_up_question',
      decisionMode: 'explain_phoenix',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      underlyingChallenges,
      statedLocation,
      domain,
      asksAboutPlatformsOrOpportunities,
      shouldOfferMission: false,
      wantsToBuildOrStart: false,
      adviceIntent: 'information',
      adviceMemory,
      emotionalTone: effectiveEmotionalTone,
      travelIntent: effectiveTravelIntent,
    };
  }

  if (intent === 'create_new_mission') {
    return {
      followUpIntent: 'tool_or_research_request',
      decisionMode: 'launch_mission_request',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      underlyingChallenges,
      statedLocation,
      domain,
      asksAboutPlatformsOrOpportunities,
      shouldOfferMission: false,
      wantsToBuildOrStart: true,
      adviceIntent: 'execution',
      adviceMemory,
      emotionalTone: effectiveEmotionalTone,
      travelIntent: effectiveTravelIntent,
      acceptedMissionGoal: buildContextualMissionGoal(clean, history, undefined, adviceMemory),
    };
  }

  if (effectiveTravelIntent === 'unclear_travel') {
    return {
      followUpIntent: 'ambiguous_needs_clarification',
      decisionMode: 'clarify_ambiguity',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      clarifyingQuestionNeeded: TRAVEL_ABROAD_CLARIFYING_QUESTION,
      underlyingChallenges,
      statedLocation,
      domain,
      asksAboutPlatformsOrOpportunities: false,
      shouldOfferMission: false,
      wantsToBuildOrStart: false,
      adviceIntent: 'information',
      adviceMemory,
      emotionalTone: 'none',
      travelIntent: 'unclear_travel',
    };
  }

  if (followUpIntent === 'ambiguous_needs_clarification' && effectiveEmotionalTone === 'none') {
    return {
      followUpIntent,
      decisionMode: 'clarify_ambiguity',
      possibleInterpretationNote: interpretationNote,
      resolvedMessage,
      clarifyingQuestionNeeded:
        'Just to make sure I give you the right answer, what specific project, topic, or problem are you referring to?',
      underlyingChallenges,
      statedLocation,
      domain,
      asksAboutPlatformsOrOpportunities,
      shouldOfferMission: false,
      wantsToBuildOrStart: false,
      adviceIntent: 'information',
      adviceMemory,
      emotionalTone: effectiveEmotionalTone,
      travelIntent: effectiveTravelIntent,
    };
  }

  // Natural mission offer when user wants to build/start something, or hits business/website planning needs after context is clear
  let shouldOfferMission = false;
  let missionOfferTitle: string | undefined;
  let missionOfferPrompt: string | undefined;

  if (effectiveEmotionalTone === 'none') {
    const hasBusinessContext = Boolean(adviceMemory.businessType || adviceMemory.productOrService);
    const bizLabel = adviceMemory.businessName || adviceMemory.businessType;
    if (wantsToBuildOrStart) {
      shouldOfferMission = true;
      missionOfferTitle = bizLabel ? `Plan & build ${bizLabel}` : 'Start Mission';
      missionOfferPrompt = buildContextualMissionGoal(clean, history, undefined, adviceMemory);
    } else if (
      effectiveCategory === 'business' &&
      (underlyingChallenges.includes('seeking_collaborators') ||
        (underlyingChallenges.includes('no_capital') && underlyingChallenges.includes('no_network')))
    ) {
      shouldOfferMission = true;
      missionOfferTitle = 'Create a co-founder & $0 starter proposal';
      missionOfferPrompt = buildContextualMissionGoal(
        '',
        history.concat([{ id: 'tmp', role: 'user', text: clean, timestamp: new Date().toISOString() }]),
        'Create a practical co-founder collaboration proposal and $0 starter roadmap defining the problem solved, the exact skills needed, my personal contributions, clear partnership role/equity safeguards, and an outreach message to attract potential collaborators.',
        adviceMemory
      );
    } else if (effectiveCategory === 'website_project' && (hasBusinessContext || adviceIntent === 'planning')) {
      shouldOfferMission = true;
      const targetBiz = bizLabel || 'your business';
      missionOfferTitle = /\bpayment|checkout\b/i.test(combinedLower)
        ? `Build ${targetBiz} website prototype with payment notes`
        : `Plan & build ${targetBiz} starter website`;
      missionOfferPrompt = buildContextualMissionGoal(
        clean,
        history,
        `Plan and build a responsive HTML/CSS/JS starter website prototype and launch blueprint tailored for ${targetBiz}${adviceMemory.location ? ` in ${adviceMemory.location}` : ''}, honoring all retained user preferences and no-fabrication/unpublished safeguards.`,
        adviceMemory
      );
    } else if (effectiveCategory === 'business' && hasBusinessContext && adviceIntent === 'planning') {
      shouldOfferMission = true;
      missionOfferTitle = `Plan & build ${bizLabel || 'business'} launch kit`;
      missionOfferPrompt = buildContextualMissionGoal(
        clean,
        history,
        undefined,
        adviceMemory
      );
    }
  }

  const isPracticalGuidance =
    effectiveEmotionalTone === 'none' &&
    (underlyingChallenges.length > 0 ||
      effectiveCategory === 'business' ||
      effectiveCategory === 'website_project' ||
      wantsToBuildOrStart);

  return {
    followUpIntent,
    decisionMode: isPracticalGuidance ? 'practical_guidance_and_questions' : 'direct_answer',
    possibleInterpretationNote: interpretationNote,
    hasAmbiguousTypo,
    ambiguousAlternatives,
    resolvedMessage,
    underlyingChallenges,
    statedLocation,
    earlierMissionLocationPrompt,
    userIdentity: effectiveIdentity,
    newlyRevealedIdentityFields: idExtraction.newlyRevealedFields,
    isPureIdentityIntroduction: idExtraction.isPureIntroduction,
    isExplicitIntroPhrase: idExtraction.isExplicitIntroPhrase,
    isCandidateStandaloneName: idExtraction.isCandidateStandaloneName,
    offerApplyIdentityToWork,
    creativeRequest,
    domain,
    asksAboutPlatformsOrOpportunities,
    shouldOfferMission,
    wantsToBuildOrStart,
    adviceIntent,
    adviceMemory,
    emotionalTone: effectiveEmotionalTone,
    travelIntent: effectiveTravelIntent,
    missionOfferTitle,
    missionOfferPrompt,
  };
}

export function classifyChatMessageIntent(
  message: string,
  missions: CompactMissionDigest[],
  activeMissionId?: string,
  history: StoredChatMessage[] = [],
  activeContext?: ConversationContextState
): {
  intent: ChatIntent;
  referencedMission?: CompactMissionDigest;
} {
  const clean = message.trim();
  const { resolvedMessage } = resolveMessageWithContext(clean, activeContext, history);
  const lower = resolvedMessage.toLowerCase();
  const adviceQuestion = isAdviceInterrogative(clean) || isAdviceInterrogative(resolvedMessage);
  const explicitlyRefersSavedWork =
    /\b(last|previous|earlier|recent|existing|saved|my)\s+(mission|project|deliverable|prototype|report|work|run)\b|\b(that|this)\s+(mission|prototype|deliverable)\b|\b(files were made|what happened)\b/i.test(
      lower
    );

  // First check if the user is accepting an inline website offer vs a mission offer
  const isWebsiteConfirm = isWebsiteConfirmationOrStatusQuery(clean, activeContext, history);
  const priorOffer = findOfferedMissionInLastTurn(history);
  if (!isWebsiteConfirm && priorOffer && isAffirmativeAcceptance(clean)) {
    return {
      intent: 'create_new_mission',
      referencedMission:
        (activeMissionId ? missions.find((m) => m.id === activeMissionId) : undefined) || missions[0],
    };
  }

  // Score which saved mission matches best (never hijack ordinary advice questions with word-overlap guesses)
  let matchedMission: CompactMissionDigest | undefined;
  if (missions.length > 0 && (!adviceQuestion || explicitlyRefersSavedWork)) {
    const active = activeMissionId ? missions.find((m) => m.id === activeMissionId) : undefined;
    let bestScore = 0;

    for (const m of missions) {
      let score = 0;
      if (lower.includes(m.id.toLowerCase())) score += 10;
      if (!adviceQuestion) {
        const words = `${m.title} ${m.goal}`
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4 && !/^(business|website|starter|plan|build|mission|project|with|that|this|your)$/.test(w));
        for (const w of new Set(words)) {
          if (lower.includes(w)) score += 1;
        }
      }
      if (score >= 2 && score > bestScore) {
        bestScore = score;
        matchedMission = m;
      }
    }

    if (!matchedMission) {
      if (
        /\b(last|previous|earlier|recent|existing|that|this)\s+(mission|project|task|website|prototype|report|work|run)\b/i.test(
          lower
        ) ||
        /\bmy\s+(mission|missions|project|projects|prototype|deliverable|deliverables)\b/i.test(
          lower
        )
      ) {
        matchedMission = active || missions[0];
      } else if (
        active &&
        !adviceQuestion &&
        /\b(fix|improve|continue|resume|add|update|change|why did|what happened)\b/i.test(lower)
      ) {
        matchedMission = active;
      }
    }
  }

  const asksAboutPhoenix =
    isPhoenixSelfQuery(clean) || isPhoenixSelfQuery(resolvedMessage);

  const asksAboutPastMission =
    /\b(previous|last|earlier|my|past|recent|show|list|summarize|summary|what happened|status of|check|tell me about)\b/i.test(
      lower
    ) &&
    /\b(mission|missions|project|projects|deliverable|deliverables|step|steps|report|prototype|created|built|failed|status)\b/i.test(
      lower
    ) &&
    !/\b(create a new|start a new|launch a new|build me a new|create a website|starter website)\b/i.test(lower);

  const wantsFix =
    !adviceQuestion &&
    /\b(fix|repair|retry|resolve|troubleshoot|debug)\b/i.test(lower) &&
    (Boolean(matchedMission) || /\b(failed|broken|error|step|mission|prototype)\b/i.test(lower));

  const wantsContinue =
    !adviceQuestion &&
    /\b(continue|resume|finish|pick up|complete the rest|keep going)\b/i.test(lower) &&
    (Boolean(matchedMission) || /\b(mission|project|steps|work)\b/i.test(lower));

  const wantsAdd =
    (!adviceQuestion || explicitlyRefersSavedWork) &&
    /\b(add|include|append|insert|also need|also add|expand with)\b/i.test(lower) &&
    Boolean(matchedMission) &&
    !/\b(new mission|brand new)\b/i.test(lower);

  const wantsImprove =
    (!adviceQuestion || explicitlyRefersSavedWork) &&
    /\b(improve|upgrade|polish|refine|enhance|make it better|redesign|update|modify|change)\b/i.test(
      lower
    ) &&
    Boolean(matchedMission) &&
    !/\b(create a new|start a new)\b/i.test(lower);

  const wantsNewMission =
    isExplicitExecutionRequest(clean) ||
    isExplicitExecutionRequest(resolvedMessage) ||
    /\b(create a new mission|start a new mission|launch a new mission|run a mission for|execute a mission|turn this into a mission)\b/i.test(
      lower
    );

  let intent: ChatIntent = 'normal_question';
  if (asksAboutPhoenix && !explicitlyRefersSavedWork) intent = 'explain_phoenix';
  else if (wantsFix) intent = 'fix_mission';
  else if (wantsContinue) intent = 'continue_mission';
  else if (wantsAdd) intent = 'add_requirement';
  else if (wantsImprove) intent = 'improve_mission';
  else if (asksAboutPastMission) intent = 'previous_mission_question';
  else if (asksAboutPhoenix) intent = 'explain_phoenix';
  else if (wantsNewMission) intent = 'create_new_mission';

  return { intent, referencedMission: matchedMission };
}

export function buildMissionContextPromptBlock(
  missions: CompactMissionDigest[],
  activeMissionId?: string,
  options?: { includeFullDetails?: boolean }
): string {
  if (!missions || missions.length === 0) {
    return 'SAVED MISSIONS IN THIS WORKSPACE: None yet (0 missions created in this session). If asked about previous missions, state honestly that no missions exist yet.';
  }

  const includeFull = Boolean(options?.includeFullDetails);

  if (!includeFull) {
    // Only provide a minimal index when current message is NOT about an earlier mission,
    // so unrelated cities, budgets, or life situations never leak silently into new turns.
    const compactLines = missions.slice(0, 5).map((m, idx) => {
      return `${idx + 1}. ID=${m.id} | Title="${m.title}" | Status=${m.status} (${m.progress}%)`;
    });
    return `EARLIER WORKSPACE MISSIONS (REFERENCE ONLY IF DIRECTLY ASKED — DO NOT ASSUME LOCATION, BUDGET, OR SITUATION FROM THESE MISSIONS):\n${compactLines.join(
      '\n'
    )}`;
  }

  const lines = missions.slice(0, 6).map((m, idx) => {
    const isActive = m.id === activeMissionId ? ' [CURRENTLY OPEN]' : '';
    const failedText =
      m.failedSteps.length > 0
        ? ` | Failed: ${m.failedSteps
            .map((f) => `${f.title}${f.error ? ` (${f.error})` : ''}`)
            .join(', ')}`
        : '';
    const pendingText =
      m.pendingSteps.length > 0 ? ` | Remaining: ${m.pendingSteps.join(', ')}` : '';
    const artifactsText =
      m.artifactNames.length > 0 ? m.artifactNames.join(', ') : 'None yet';
    return `${idx + 1}. ID=${m.id}${isActive} | Title="${m.title}" | Status=${m.status} (v${
      m.currentVersion
    }, ${m.progress}%) | Goal="${m.goal.slice(0, 220)}" | Completed=[${
      m.completedSteps.join(', ') || 'none'
    }]${failedText}${pendingText} | Deliverables=[${artifactsText}]${
      typeof m.satisfactionScore === 'number' ? ` | Score=${m.satisfactionScore}%` : ''
    }${m.lastChangeSummary ? ` | Latest change="${m.lastChangeSummary}"` : ''}`;
  });

  return `SAVED MISSIONS IN THIS WORKSPACE (${missions.length} total, strict private workspace):\n${lines.join(
    '\n'
  )}`;
}

export function buildContextualFollowUpSuggestions({
  intent,
  message,
  missions,
  referencedMission,
  existingHistoryTexts = [],
  signals,
  topicRelation,
}: {
  intent: ChatIntent;
  message: string;
  missions: CompactMissionDigest[];
  referencedMission?: CompactMissionDigest;
  existingHistoryTexts?: string[];
  signals?: ConversationSignals;
  topicRelation?: string;
}): ChatFollowUpSuggestion[] {
  const suggestions: ChatFollowUpSuggestion[] = [];
  const cleanMsg = message.trim();
  const mission = topicRelation === 'refers_to_saved_mission' ? (referencedMission || missions[0]) : referencedMission;
  const seenLabels = new Set<string>();
  const recentTextBlob = existingHistoryTexts.slice(-6).join(' ').toLowerCase();

  const pushUnique = (item: ChatFollowUpSuggestion) => {
    const key = item.label.toLowerCase();
    if (seenLabels.has(key)) return;
    seenLabels.add(key);
    suggestions.push(item);
  };

  const allowSavedMissionActions =
    topicRelation !== undefined
      ? topicRelation === 'refers_to_saved_mission'
      : Boolean(referencedMission);

  if (
    allowSavedMissionActions &&
    mission &&
    (topicRelation === 'refers_to_saved_mission' ||
      intent === 'previous_mission_question' ||
      intent === 'continue_mission' ||
      intent === 'improve_mission' ||
      intent === 'add_requirement' ||
      intent === 'fix_mission')
  ) {
    if (mission.failedSteps.length > 0 || mission.status === 'failed') {
      pushUnique({
        id: `fix-${mission.id}`,
        label: `Fix unfinished step in "${mission.title.slice(0, 28)}"`,
        kind: 'fix_mission',
        missionId: mission.id,
        changeRequest: `Fix failed or incomplete steps in ${mission.title} and re-verify deliverables.`,
      });
    } else if (
      mission.pendingSteps.length > 0 ||
      mission.status === 'paused' ||
      mission.status === 'awaiting_approval'
    ) {
      pushUnique({
        id: `cont-${mission.id}`,
        label: `Continue "${mission.title.slice(0, 30)}"`,
        kind: 'continue_mission',
        missionId: mission.id,
        changeRequest:
          cleanMsg.length > 8 && intent === 'continue_mission'
            ? cleanMsg
            : 'Continue remaining unfinished steps and verify the final deliverables.',
      });
    }

    if (intent === 'improve_mission' || intent === 'add_requirement') {
      pushUnique({
        id: `apply-${mission.id}`,
        label: `Apply this change to "${mission.title.slice(0, 26)}"`,
        kind: 'improve_mission',
        missionId: mission.id,
        changeRequest: cleanMsg,
      });
    } else if (mission.hasHtmlPrototype) {
      pushUnique({
        id: `improve-web-${mission.id}`,
        label: `Improve website in "${mission.title.slice(0, 26)}"`,
        kind: 'improve_mission',
        missionId: mission.id,
        changeRequest:
          'Improve visual hierarchy, add a clear FAQ & Trust section, and polish mobile responsiveness on the website prototype.',
      });
    }

    pushUnique({
      id: `open-${mission.id}`,
      label: `Open "${mission.title.slice(0, 30)}"`,
      kind: 'open_mission',
      missionId: mission.id,
    });
  }

  if (signals?.emotionalTone && signals.emotionalTone !== 'none') {
    // Never push startup or mission buttons automatically on an emotional/personal message
    return [];
  }

  if (signals?.wantsToBuildOrStart) {
    const launchPrompt =
      signals.missionOfferPrompt ||
      buildContextualMissionGoal(cleanMsg, [], cleanMsg, signals.adviceMemory);
    pushUnique({
      id: `start-mission-${Date.now().toString(36)}`,
      label: signals.missionOfferTitle || 'Start Mission',
      kind: 'new_mission',
      prompt: launchPrompt,
    });
    pushUnique({
      id: `interview-offer-${Date.now().toString(36)}`,
      label: 'Start Guided Interview',
      kind: 'open_interview',
      prompt: launchPrompt,
    });
  } else if (intent === 'create_new_mission' && !signals?.acceptedMissionGoal) {
    const launchPrompt =
      signals?.missionOfferPrompt ||
      buildContextualMissionGoal(cleanMsg, [], cleanMsg, signals?.adviceMemory);
    pushUnique({
      id: `launch-new-${Date.now().toString(36)}`,
      label: 'Start Mission',
      kind: 'new_mission',
      prompt: launchPrompt,
    });
  } else if (signals?.shouldOfferMission && signals.missionOfferPrompt) {
    pushUnique({
      id: `offer-start-${Date.now().toString(36)}`,
      label: signals.missionOfferTitle || 'Plan & Build This (Start Mission)',
      kind: 'new_mission',
      prompt: signals.missionOfferPrompt,
    });
    pushUnique({
      id: `offer-mission-${Date.now().toString(36)}`,
      label: 'Customize via Guided Interview',
      kind: 'open_interview',
      prompt: signals.missionOfferPrompt,
    });
  }

  if (signals?.offerApplyIdentityToWork) {
    pushUnique({
      id: `apply-identity-${Date.now().toString(36)}`,
      label: `Apply my details to ${signals.offerApplyIdentityToWork.targetLabel.slice(0, 26)}`,
      kind: 'prompt',
      prompt: signals.offerApplyIdentityToWork.suggestionPrompt,
    });
  }

  const isExplicitWebsiteTurn =
    isExplicitWebsiteBuildRequest(message) ||
    isWebsiteConfirmationOrStatusQuery(message, undefined, []);
  if (
    !isExplicitWebsiteTurn &&
    topicRelation !== 'new_topic' &&
    (signals?.travelIntent === 'work_study_relocation' ||
      signals?.travelIntent === 'visa_immigration')
  ) {
    pushUnique({
      id: 'research-official-channels',
      label: 'Research official immigration & labour channels',
      kind: 'prompt',
      prompt:
        'Using live web search when available, please share official immigration and labour department verification channels for my destination.',
    });
  }

  if (signals?.decisionMode === 'practical_guidance_and_questions') {
    if (
      signals.underlyingChallenges.includes('seeking_collaborators') &&
      !recentTextBlob.includes('equity')
    ) {
      pushUnique({
        id: 'ask-partnership-terms',
        label: 'How should we protect ownership & equity?',
        kind: 'prompt',
        prompt:
          'What written roles, trial period, and ownership terms should we agree before collaborating?',
      });
    } else if (
      signals.underlyingChallenges.includes('no_capital') &&
      !recentTextBlob.includes('validate')
    ) {
      pushUnique({
        id: 'ask-zero-budget',
        label: 'How do I test demand for $0 first?',
        kind: 'prompt',
        prompt: 'Give me a concrete 7-day $0 test to check whether people actually want my idea.',
      });
    }
  }

  return suggestions.slice(0, 3);
}

/**
 * Programmatic Relevance Check executed before returning ANY chat reply (Gemini or local fallback).
 * Ensures the answer stays on the user's subject, avoids unrelated business boilerplate,
 * enforces gambling/tool honesty, and catches broken pronoun-rejection on known follow-ups.
 */
export function runResponseRelevanceCheck({
  replyText,
  message,
  resolvedMessage,
  activeContext,
  prevContext,
  followUpIntent,
  searchGrounded,
  missions,
  history,
  systemPreset,
  activeMissionId,
  providerFailure,
  classificationResult,
}: {
  replyText: string;
  message: string;
  resolvedMessage: string;
  activeContext: ConversationContextState;
  prevContext?: ConversationContextState;
  followUpIntent: FollowUpIntent;
  searchGrounded: boolean;
  missions: CompactMissionDigest[];
  history: StoredChatMessage[];
  systemPreset?: string;
  activeMissionId?: string;
  providerFailure?: { reason?: string; searchUnavailable?: boolean };
  classificationResult?: MessageClassificationResult;
}): RelevanceCheckResult {
  let revised = (replyText || '').trim();
  const issues: string[] = [];
  const lowerReply = revised.toLowerCase();
  const category = activeContext.subjectCategory;

  // 0. Second-person self-reference enforcement when user's name is known
  if (activeContext.userIdentity?.name) {
    const fixedRef = rewriteThirdPersonSelfReference(revised, activeContext.userIdentity);
    if (fixedRef.fixedViolation) {
      revised = fixedRef.revised;
    }
    const nameEscaped = activeContext.userIdentity.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const talksAboutUserThirdPerson =
      new RegExp(`\\b(the user|user's name is ${nameEscaped}|about ${nameEscaped})\\b`, 'i').test(
        revised
      ) && !/\byou\b|\byour\b/i.test(revised);
    if (talksAboutUserThirdPerson) {
      issues.push('Response referred to the user in third person instead of second person.');
    }
  }

  // 0b. Identity lock: never confuse PHOENIX with the mythological bird, Arize Phoenix, or Hermes Agent
  const mentionsPhoenixNotCity =
    /\bphoenix\b/i.test(`${message} ${resolvedMessage}`) &&
    !/\bphoenix\s*,?\s*(?:az|arizona)\b/i.test(`${message} ${resolvedMessage}`);
  if (
    (isPhoenixSelfQuery(message) || isPhoenixSelfQuery(resolvedMessage) || mentionsPhoenixNotCity) &&
    containsMythologicalPhoenixDrift(revised)
  ) {
    issues.push('Identity drift detected: referenced mythological bird or third-party tool instead of PHOENIX co-pilot.');
    revised = PHOENIX_SELF_KNOWLEDGE_SUMMARY;
  }

  // 1. Detect unrelated generic business-startup template leakage on non-business subjects
  if (category !== 'business' && category !== 'finance') {
    const hasBusinessTemplateLeaks =
      /\b(product validation|startup capital|validate demand before building|co-founder & \$0 starter|free \$0 starter|test demand before building)\b/i.test(
        lowerReply
      );
    if (hasBusinessTemplateLeaks) {
      issues.push('Unrelated business-development boilerplate detected on non-business subject.');
    }
  }

  // 2. Detect when model falsely claims it doesn't know what "it" refers to even though activeContext is clear
  if (
    (followUpIntent === 'clarification' ||
      followUpIntent === 'follow_up_question' ||
      followUpIntent === 'request_continue_explanation' ||
      followUpIntent === 'request_more_detail' ||
      followUpIntent === 'request_example' ||
      classificationResult?.classification === 'follow_up') &&
    activeContext.subjectCategory !== 'general' &&
    /\b(what specific (project|topic|problem)|what does "it" refer to|i'?m not sure what you'?re referring to|could you clarify what you mean)\b/i.test(
      lowerReply
    )
  ) {
    issues.push('Response failed to resolve pronoun/follow-up against active conversation context.');
  }

  // 3. Gambling / Sports Betting safety & honesty check (ignore negated safety warnings like "no guaranteed win" or "never borrow money")
  if (category === 'sports_betting') {
    const unsafeGamblingMatch =
      /(?<!\b(?:no|not|never|cannot|can't|don't|do not|without|avoid)\s+(?:a\s+|any\s+|is\s+a\s+)?)\b(guaranteed win|guarantee a win|100% win|risk-free profit|borrow money to (?:bet|gamble)|double your stake to recover)\b/i.test(
        lowerReply
      );
    if (unsafeGamblingMatch) {
      issues.push('Gambling safety violation: unsafe guarantee or loss-chasing wording.');
    }
    if (!searchGrounded && /\b(today'?s odds are|current injury report confirms|live odds show)\b/i.test(lowerReply)) {
      issues.push('Claimed live sports odds/injuries without live search verification.');
    }
  }

  // 4. False live-search claim check
  if (
    !searchGrounded &&
    /\b(i just searched the web|live search results confirm|according to live search i ran)\b/i.test(
      lowerReply
    )
  ) {
    issues.push('Response claimed live web search ran when searchGrounded was false.');
  }

  // 4b. Work/study abroad safety check: never invent verified agencies/companies without live search
  if (
    category === 'work_study_abroad' &&
    !searchGrounded &&
    /\b(verified companies include|accredited agencies are|top verified agencies)\b/i.test(lowerReply)
  ) {
    issues.push('Claimed verified overseas companies/agencies without live research.');
  }

  // 4c. Website & Business Advice Safeguards: never claim unpublished local prototype is published live, and never invent fake testimonials/reviews/sales figures
  if (
    !searchGrounded &&
    /(?<!\b(?:not|never|isn't|is not|hasn't|has not|won't|will not|don't|do not|isn't|aren't)\s+)(?:your\s+(?:starter\s+)?website\s+(?:is|has\s+been)\s+(?:now\s+)?(?:published|live\s+online|deployed\s+live)|has\s+already\s+been\s+published)/i.test(
      revised
    )
  ) {
    issues.push('Falsely claimed website is published when only a local prototype or advice exists.');
  }

  const unlabeledFakeProof =
    !/(?:illustrative|example|sample|placeholder|never invent|don't invent|do not invent)/i.test(revised) &&
    /(?:"[^"\n]{16,}"\s*(?:—|–|-)\s*[A-Z][a-z]+|\b(?:trusted by|serving over)\s+\d{2,}\+?\s+(?:happy\s+)?(?:clients|customers)\b|\b\d\.\d\s*(?:stars?|\/5)\s+from\s+\d+\s+reviews\b)/i.test(
      revised
    );
  if (unlabeledFakeProof) {
    issues.push('Response included unverified/invented testimonials, reviews, or sales figures.');
  }

  // 4d. Greeting / self-introduction bubble warmth guard: never show cold clarifications, offline notices, or bloated lists on simple greetings/intros
  const isGreetingOrIntroMsg =
    isSelfIntroductionMessage(message) ||
    Boolean(extractStandaloneCandidateName(message)) ||
    isCasualConversationalMessage(message);
  if (isGreetingOrIntroMsg) {
    const hasColdOrOfflineBoilerplate =
      /\b(just to make sure i help with the right thing|what specific (?:topic|project|question)|live web search is unavailable|a full live answer isn't available|is this about your .+ mission or something new)\b/i.test(
        lowerReply
      );
    if (hasColdOrOfflineBoilerplate || revised.length > 520) {
      issues.push('Greeting or self-introduction reply was too stiff, cold, or verbose.');
    }
  }

  // 5. If any critical relevance/safety issue occurred, synthesize a clean subject-grounded replacement
  if (issues.length > 0) {
    const cleanFallback = synthesizeMissionAwareChatFallback({
      message,
      systemPreset,
      missions,
      activeMissionId,
      history,
      activeContext: prevContext,
      providerFailure,
      classificationResult,
    });
    revised = cleanFallback.reply;
  } else {
    if (
      category === 'website_project' &&
      !activeContext.adviceMemory?.businessType &&
      /\bstarter\s+website\b/i.test(`${message} ${resolvedMessage}`) &&
      !/what\s+(?:kind|type)\s+of\s+business/i.test(revised) &&
      !revised.trim().endsWith('?')
    ) {
      revised = `${revised}\n\nWhat kind of business are you starting?`;
    }
    if (
      !searchGrounded &&
      !isGreetingOrIntroMsg &&
      category !== 'personal_emotional' &&
      /\b(market|markets|demand|trend|trends|growing industry|consumer demand|industry growth|market size|average price|typical price|buyers prefer)\b/i.test(
        revised
      ) &&
      !/\b(general guidance|not checked against current|not verified against live|without live search|cannot verify current|haven't checked current)\b/i.test(
        revised
      )
    ) {
      // 6. General market or trend statements must explicitly say they are general guidance, not checked against current data
      revised +=
        '\n\n*(General guidance only: these market and trend points have not been checked against current data.)*';
    }
  }

  return {
    passed: issues.length === 0,
    issues,
    revisedReply: revised,
  };
}

export function synthesizeMissionAwareChatFallback({
  message,
  systemPreset,
  missions,
  activeMissionId,
  history = [],
  activeContext,
  providerFailure,
  classificationResult,
}: {
  message: string;
  systemPreset?: string;
  missions: CompactMissionDigest[];
  activeMissionId?: string;
  history?: StoredChatMessage[];
  activeContext?: ConversationContextState;
  providerFailure?: { reason?: string; searchUnavailable?: boolean };
  classificationResult?: MessageClassificationResult;
}): {
  reply: string;
  intent: ChatIntent;
  referencedMissionId?: string;
  followUpSuggestions: ChatFollowUpSuggestion[];
  launchMissionGoal?: string;
  activeContext: ConversationContextState;
  followUpIntent: FollowUpIntent;
} {
  const cleanMsg = message.trim();
  const recent6 = history.slice(-6);
  const resolvedInput =
    classificationResult?.classification === 'follow_up' && classificationResult.rewrittenQuestion
      ? classificationResult.rewrittenQuestion
      : cleanMsg;

  const { intent, referencedMission } = classifyChatMessageIntent(
    resolvedInput,
    missions,
    activeMissionId,
    recent6,
    activeContext
  );
  const signals = analyzeConversationSignals(
    resolvedInput,
    recent6,
    missions,
    intent,
    referencedMission,
    activeContext,
    classificationResult,
    cleanMsg
  );
  const fbTopicRelation =
    intent === 'previous_mission_question' ||
    intent === 'continue_mission' ||
    intent === 'improve_mission' ||
    intent === 'add_requirement' ||
    intent === 'fix_mission' ||
    classificationResult?.classification === 'improve_previous_work'
      ? 'refers_to_saved_mission'
      : classificationResult?.classification === 'follow_up'
      ? 'continues_current_topic'
      : 'new_topic';

  const followUpSuggestions = signals.hasAmbiguousTypo
    ? []
    : buildContextualFollowUpSuggestions({
        intent,
        message: resolvedInput,
        missions: fbTopicRelation === 'refers_to_saved_mission' ? missions : [],
        referencedMission: fbTopicRelation === 'refers_to_saved_mission' ? referencedMission : undefined,
        existingHistoryTexts: fbTopicRelation === 'new_topic' ? [] : recent6.map((m) => m.text),
        signals,
        topicRelation: fbTopicRelation,
      });

  const nextContext = updateConversationContext({
    prevContext: activeContext,
    message: cleanMsg,
    resolvedMessage: signals.resolvedMessage,
    followUpIntent: signals.followUpIntent,
    intent,
    referencedMission: fbTopicRelation === 'refers_to_saved_mission' ? referencedMission : undefined,
    classification: classificationResult?.classification,
    rewrittenQuestion: classificationResult?.rewrittenQuestion,
    travelIntent: signals.travelIntent,
    emotionalTone: signals.emotionalTone,
    adviceIntent: signals.adviceIntent,
    history: recent6,
  });

  const finalize = (
    reply: string,
    overrideIntent?: ChatIntent,
    launchMissionGoal?: string,
    overrideSuggestions?: ChatFollowUpSuggestion[]
  ) => {
    const finalContext: ConversationContextState = {
      ...nextContext,
      lastAssistantSummary: reply.slice(0, 240),
      runningSummary: updateRunningConversationSummary({
        prevSummary: activeContext?.runningSummary,
        userMessage: cleanMsg,
        rewrittenQuestion: classificationResult?.rewrittenQuestion || resolvedInput,
        classification: classificationResult?.classification,
        assistantReply: reply,
        activeContext: nextContext,
      }),
    };
    const cleanedReply = stripFakeWebsiteActionLinks(reply);
    return {
      reply: cleanedReply,
      intent: overrideIntent || intent,
      referencedMissionId:
        fbTopicRelation === 'refers_to_saved_mission' ? referencedMission?.id : undefined,
      followUpSuggestions: overrideSuggestions ?? followUpSuggestions,
      launchMissionGoal,
      activeContext: finalContext,
      followUpIntent: signals.followUpIntent,
    };
  };

  const isPureIntroPhraseOnly =
    isSelfIntroductionMessage(cleanMsg) &&
    !/\b(how|what|why|when|where|which|explain|build|create|write|search|find|check|business|website|taxi|song|poem|story)\b/i.test(
      cleanMsg
    ) &&
    !cleanMsg.includes('?');
  const isIntroTurn = Boolean(signals.isPureIdentityIntroduction) || isPureIntroPhraseOnly;
  const isCasualTurn = isCasualConversationalMessage(cleanMsg);
  const retryOfferLine =
    providerFailure && !isIntroTurn && !isCasualTurn
      ? '\n\nYou can also tap **Try again** below to retry when ready.'
      : '';
  const limitationPrefix =
    providerFailure && !isIntroTurn && !isCasualTurn && signals.emotionalTone === 'none'
      ? providerFailure.searchUnavailable
        ? `Live web search is unavailable right now, so you can check official sources directly, paste a link/text for me to review, or continue with general background guidance.\n\n`
        : `A full live answer isn't available right now.\n\n`
      : '';

  // -2. SELF-REFERENCE & IDENTITY FOLLOW-UP OFFER (always second person, concise 2-paragraph conversational bubble)
  if (
    isIntroTurn ||
    (signals.newlyRevealedIdentityFields && signals.newlyRevealedIdentityFields.length > 0 && signals.offerApplyIdentityToWork)
  ) {
    const id = nextContext.userIdentity || signals.userIdentity || {};
    const greetingParts: string[] = [];
    if (
      signals.newlyRevealedIdentityFields?.length === 1 &&
      signals.newlyRevealedIdentityFields[0] === 'hometownOrPlace' &&
      activeContext?.userIdentity?.hometownOrPlace &&
      id.hometownOrPlace
    ) {
      greetingParts.push(`Got it — I've updated your location to **${id.hometownOrPlace}**.`);
    } else if (id.name && id.professionOrRole) {
      greetingParts.push(
        `Nice to meet you, **${id.name}**! Great to know you're a ${id.professionOrRole} — I'm PHOENIX, and I'm glad to connect.`
      );
    } else if (id.name && signals.isCandidateStandaloneName && !signals.isExplicitIntroPhrase) {
      greetingParts.push(
        `Nice to meet you, **${id.name}**! I'm PHOENIX — I'll remember to call you **${id.name}** as we chat (just let me know if you meant something else).`
      );
    } else if (id.name) {
      greetingParts.push(
        `Nice to meet you, **${id.name}**! I'm PHOENIX, and I'm right here whenever you're ready.`
      );
    } else if (id.professionOrRole) {
      greetingParts.push(
        `Welcome to PHOENIX! Great to know you work as a **${id.professionOrRole}**.`
      );
    } else if (id.hometownOrPlace) {
      greetingParts.push(
        `Welcome to PHOENIX! Noted that you're based in **${id.hometownOrPlace}**.`
      );
    } else {
      greetingParts.push(
        `Nice to meet you! I'm PHOENIX, and I'm glad we're getting acquainted.`
      );
    }
    const followUpLine = signals.offerApplyIdentityToWork
      ? `\n\n${signals.offerApplyIdentityToWork.questionText}`
      : !id.name
      ? `\n\nWhat name should I call you, and what would you like to focus on today?`
      : `\n\nHow can I help you today, ${id.name}?`;
    return finalize(`${greetingParts.join(' ')}${followUpLine}`);
  }

  // -2b. CASUAL CHAT INTERACTIONS (greetings, thanks, check-ins) -> warm, immediate 2-paragraph conversational bubble
  if (isCasualTurn && signals.emotionalTone === 'none') {
    const id = nextContext.userIdentity || signals.userIdentity || {};
    const boldName = id.name ? `, **${id.name}**` : '';
    const plainName = id.name ? `, ${id.name}` : '';
    const lowerClean = cleanMsg.toLowerCase();
    if (/^(?:thanks?|thank\s+you)/i.test(lowerClean)) {
      return finalize(
        `You're very welcome${boldName}!\n\nAnytime you'd like to brainstorm, ask a question, or build something next, just let me know.`
      );
    }
    if (/^(?:bye|goodbye|see\s+you|take\s+care|have\s+a)/i.test(lowerClean)) {
      return finalize(
        `Take care${boldName}!\n\nYour conversation and progress stay saved whenever you want to pick back up.`
      );
    }
    if (/\b(?:how\s+are\s+you|how'?s\s+it\s+going|what'?s\s+up|are\s+you\s+(?:there|ready))\b/i.test(lowerClean)) {
      return finalize(
        `I'm doing great and ready to help${boldName}! How are you doing?\n\nTell me what's on your mind today — questions, ideas, or anything you'd like to build.`
      );
    }
    if (/^(?:ok|okay|cool|great|awesome|got\s+it|sounds\s+good|alright)[.!?\s]*$/i.test(lowerClean)) {
      return finalize(
        `Sounds good${plainName}!\n\nWhenever you'd like to jump into a topic or next step, just tell me where to focus.`
      );
    }
    const timeGreetingMatch = lowerClean.match(/\bgood\s+(morning|afternoon|evening)\b/i);
    if (timeGreetingMatch?.[1]) {
      const partOfDay = timeGreetingMatch[1].toLowerCase();
      return finalize(
        `Good ${partOfDay}${boldName}! Hope your ${partOfDay} is going smoothly.\n\nHow can I help you today?`
      );
    }
    return finalize(
      `Hello${boldName}! Great to hear from you.\n\nWhat would you like to explore or work on today?`
    );
  }

  // -1b. STORED USER IDENTITY & CONVERSATION MEMORY RECALL (always second person; uses only user-provided details)
  if (
    /\b(?:what(?:'s| is)|tell me|remind me(?: of)?|do you remember|remember)\s+(?:my|our)\s+(?:name|hometown|home\s*town|city|town|place|location|country|role|job|profession|occupation|language|business|idea|company|project|budget|goal|plan)\b|\b(?:do you remember|what do you remember|remember what we|what did we (?:talk|discuss|chat))\b|\bwhere\s+(?:am\s+i\s+from|do\s+i\s+live|am\s+i\s+based)\b|\bwho\s+am\s+i\b/i.test(
      cleanMsg
    )
  ) {
    const id = nextContext.userIdentity || activeContext?.userIdentity || signals.userIdentity || {};
    const adv = nextContext.adviceMemory || activeContext?.adviceMemory;
    const asksName = /\bname\b|\bwho\s+am\s+i\b/i.test(cleanMsg);
    const asksPlace = /\bhometown|home\s*town|city|town|place|location|country|where\s+(?:am\s+i|do\s+i)/i.test(cleanMsg);
    const asksRole = /\brole|job|profession|occupation\b/i.test(cleanMsg);
    const asksLang = /\blanguage\b/i.test(cleanMsg);
    const asksBusiness = /\bbusiness|idea|company|project|plan|goal|discuss|talk|remember\b/i.test(cleanMsg);
    const asksBudget = /\bbudget|money|cost\b/i.test(cleanMsg);

    const details: string[] = [];
    if (asksName && id.name) details.push(`your name is **${id.name}**`);
    if (asksBusiness && (adv?.businessName || adv?.businessType)) {
      details.push(
        adv.businessName && adv.businessType
          ? `you're launching **${adv.businessName}** (${adv.businessType})`
          : `you're working on **${adv.businessName || adv.businessType}**`
      );
    }
    if (asksPlace && (adv?.location || id.hometownOrPlace)) {
      details.push(`you're based in **${adv?.location || id.hometownOrPlace}**`);
    }
    if (asksBudget && adv?.budget) {
      details.push(`your starting budget is **${adv.budget}**`);
    }
    if (asksRole && id.professionOrRole) details.push(`you work as a **${id.professionOrRole}**`);
    if (asksLang && id.preferredLanguage) details.push(`your preferred language is **${id.preferredLanguage}**`);

    if (details.length === 0) {
      if (id.name) details.push(`your name is **${id.name}**`);
      if (adv?.businessName || adv?.businessType) {
        details.push(`you're working on **${adv.businessName || adv.businessType}**`);
      }
      if (adv?.location || id.hometownOrPlace) {
        details.push(`you're based in **${adv?.location || id.hometownOrPlace}**`);
      }
      if (adv?.budget) details.push(`your budget is **${adv.budget}**`);
      if (id.professionOrRole) details.push(`you work as a **${id.professionOrRole}**`);
      if (id.preferredLanguage) details.push(`your preferred language is **${id.preferredLanguage}**`);
    }

    if (details.length > 0) {
      const formatted =
        details.length === 1
          ? details[0]
          : `${details.slice(0, -1).join(', ')} and ${details[details.length - 1]}`;
      const summaryLine =
        nextContext.runningSummary && nextContext.runningSummary.trim().length > 12
          ? `\n\nHere's what we covered so far: ${nextContext.runningSummary.trim()}`
          : '';
      return finalize(
        `Yes — from what you shared earlier, ${formatted}.${summaryLine}${id.name ? `\n\nLet me know what you'd like to tackle next, ${id.name}.` : `\n\nLet me know what you'd like to tackle next.`}`
      );
    }

    return finalize(
      `You haven't shared that detail with me in this conversation yet. Tell me what you'd like me to remember and I'll keep it in mind for you.`
    );
  }

  // -1. PERSONAL / EMOTIONAL MESSAGES FIRST (warm empathy, 1 gentle question, zero finance assumptions, crisis care if serious distress)
  if (signals.emotionalTone === 'serious_distress') {
    return finalize(
      `I'm really sorry you're carrying something this heavy right now. Your safety and wellbeing matter more than anything else.\n\nIf you feel overwhelmed or in serious distress, please reach out right now to someone you trust (a close friend or family member) or contact a local support service, healthcare clinic, or emergency helpline near you so you don't have to face this alone.\n\nWould you like to share a little about what's been weighing on you while you reach out to someone nearby?`,
      undefined,
      undefined,
      []
    );
  }

  if (signals.emotionalTone === 'emotional_personal') {
    return finalize(
      `I'm really sorry things feel so tough right now. It makes sense to feel worn down when a lot is resting on your shoulders.\n\nWhat has been weighing on you the most lately?\n\n*(No pressure at all to figure anything out right now — I'm here just to listen, and if you ever want help with practical work or business steps later, only say the word.)*`,
      undefined,
      undefined,
      []
    );
  }

  // 0. Mistake explanation: read the actual earlier messages and explain specifically what happened
  if (
    classificationResult?.classification === 'question_about_my_own_mistake' ||
    isMistakeQuestion(cleanMsg)
  ) {
    const lastUserTurns = recent6.filter((m) => m.role === 'user');
    const lastModelTurns = recent6.filter((m) => m.role === 'model');
    const lastUser = lastUserTurns[lastUserTurns.length - 1];
    const prevUser = lastUserTurns.length >= 2 ? lastUserTurns[lastUserTurns.length - 2] : undefined;
    const lastModel = lastModelTurns[lastModelTurns.length - 1];
    const failedMission = missions.find((m) => m.failedSteps.length > 0 || m.status === 'failed');

    if (lastUser && lastModel) {
      const modelExcerpt = lastModel.text.replace(/\s+/g, ' ').trim().slice(0, 220);
      const userAskedAboutFollowUp =
        prevUser &&
        lastUser.text.trim().split(/\s+/).length <= 8 &&
        /business|startup|product validation|co-founder/i.test(lastModel.text) &&
        !/business|startup|co-founder/i.test(`${prevUser.text} ${lastUser.text}`);

      if (userAskedAboutFollowUp && prevUser) {
        return finalize(
          `Looking back at our actual earlier messages:
1. You first asked: **"${prevUser.text}"**
2. Then you followed up with: **"${lastUser.text}"**
3. My reply (*"${modelExcerpt}..."*) mistakenly drifted into generic business/startup advice instead of keeping your follow-up anchored to **"${prevUser.text}"**.

That happened because I treated your short follow-up separately instead of combining it with your earlier question. If you'd like, I can answer **"${rewriteFollowUpQuestionLocal({ message: lastUser.text, history: recent6.slice(0, -1), activeContext })}"** directly right now.`
        );
      }

      if (lastModel.searchFallbackNotice) {
        return finalize(
          `Looking at the previous turn: you asked **"${lastUser.text}"**, and my earlier reply noted: *${lastModel.searchFallbackNotice}* (reply excerpt: *"${modelExcerpt}..."*). Because live web search was unavailable, I could not verify live external facts and fell back to general guidance. Tell me which part seemed inaccurate and I will address it directly.`
        );
      }

      return finalize(
        `Looking at our actual earlier messages:
- You asked: **"${lastUser.text}"**${
          lastModel.rewrittenQuestion && lastModel.rewrittenQuestion !== lastUser.text
            ? ` (interpreted as: *"${lastModel.rewrittenQuestion}"*)`
            : ''
        }
- My previous reply was: *"${modelExcerpt}..."*${
          failedMission
            ? `\n- Also note mission **"${failedMission.title}"** reported: ${failedMission.failedSteps
                .map((f) => `${f.title}${f.error ? ` (${f.error})` : ''}`)
                .join(', ')}.`
            : ''
        }

If my previous answer missed your real intent or gave an inaccurate detail, let me know what part looked wrong and I will correct it directly.`
      );
    }

    if (failedMission) {
      return finalize(
        `Looking at your recent mission **"${failedMission.title}"**, the recorded error was: ${failedMission.failedSteps
          .map((f) => `**${f.title}**${f.error ? ` — ${f.error}` : ''}`)
          .join('; ')}. Would you like me to explain that step or help fix it?`
      );
    }

    return finalize(
      'I checked our current conversation history, and there are no earlier messages in this session yet to compare against. If you paste or tell me which answer or mission step looked wrong, I can examine it specifically.'
    );
  }

  // 0b. Unclear request (including unclear "travel abroad") -> ask ONE short clarifying question instead of guessing
  if (signals.travelIntent === 'unclear_travel') {
    return finalize(
      `${providerFailure ? 'A full answer isn\'t available right now, and I want to make sure I help with the right goal first.\n\n' : ''}${TRAVEL_ABROAD_CLARIFYING_QUESTION}${retryOfferLine}`
    );
  }

  if (classificationResult?.isUnclear && classificationResult.clarifyingQuestion) {
    return finalize(`${classificationResult.clarifyingQuestion}${retryOfferLine}`);
  }

  // 1. User accepted a previously offered mission or explicitly commanded mission launch
  if (
    signals.decisionMode === 'accept_mission_offer' ||
    signals.decisionMode === 'launch_mission_request'
  ) {
    const goalToLaunch =
      signals.acceptedMissionGoal ||
      buildContextualMissionGoal(cleanMsg, history, undefined, signals.adviceMemory);
    return finalize(
      `Launching the six-stage mission workspace with everything we discussed preserved so your plan, estimates, and deliverables run directly.`,
      'create_new_mission',
      goalToLaunch,
      []
    );
  }

  // 2. Previous mission inspection (openly names exact saved mission)
  if (intent === 'previous_mission_question') {
    if (!referencedMission) {
      return finalize(
        'You do not have any saved missions in your current workspace yet. We can keep talking right here, or tell me whenever you want to start one.'
      );
    }

    const lines: string[] = [
      `Looking at your saved mission **"${referencedMission.title}"** (v${referencedMission.currentVersion}, status: **${referencedMission.status}**, ${referencedMission.progress}% complete):`,
      `- **Goal:** ${referencedMission.goal}`,
      `- **Completed steps (${referencedMission.completedSteps.length}):** ${
        referencedMission.completedSteps.length > 0
          ? referencedMission.completedSteps.join(', ')
          : 'None completed yet'
      }.`,
    ];
    if (referencedMission.failedSteps.length > 0) {
      lines.push(
        `- **Needs attention (${referencedMission.failedSteps.length}):** ${referencedMission.failedSteps
          .map((f) => f.title)
          .join(', ')}.`
      );
    }
    if (referencedMission.pendingSteps.length > 0) {
      lines.push(`- **Remaining steps:** ${referencedMission.pendingSteps.join(', ')}.`);
    }
    lines.push(
      `- **Deliverables saved (${referencedMission.artifactNames.length}):** ${
        referencedMission.artifactNames.length > 0
          ? referencedMission.artifactNames.join(', ')
          : 'No files saved yet'
      }.`
    );
    if (referencedMission.lastChangeSummary) {
      lines.push(`- **Latest update:** ${referencedMission.lastChangeSummary}`);
    }
    lines.push(
      '\nWould you like me to open this mission, continue or repair unfinished steps, or improve one of the deliverables?'
    );
    return finalize(lines.join('\n'));
  }

  // 3. Mission continuation / improvement / repair
  if (
    intent === 'improve_mission' ||
    intent === 'add_requirement' ||
    intent === 'continue_mission' ||
    intent === 'fix_mission'
  ) {
    if (referencedMission) {
      const verb =
        intent === 'fix_mission'
          ? 'repair the unfinished step(s) and re-verify'
          : intent === 'continue_mission'
          ? 'pick up from your checkpoint and finish remaining steps in'
          : intent === 'add_requirement'
          ? 'add your new requirement while keeping completed work intact in'
          : 'update the existing deliverables in';
      return finalize(
        `I can ${verb} your saved mission **"${referencedMission.title}"** (v${referencedMission.currentVersion}, ${referencedMission.completedSteps.length} completed step(s) preserved).\n\nClick the action button below to apply **"${cleanMsg.slice(
          0,
          120
        )}"** directly to that mission, or share any specific details you want included.`
      );
    }
  }

  // 4. Explain PHOENIX
  if (intent === 'explain_phoenix' || isPhoenixSelfQuery(cleanMsg)) {
    const looksLikeBuildOrTypoLikePhoenix =
      /\b(?:tell|build|make|create|design|copy|clone)\b[^.!?\n]{0,44}\bphoenix\b|\bsomething\s+like\s+phoenix\b/i.test(
        cleanMsg
      );
    const extraLine = looksLikeBuildOrTypoLikePhoenix
      ? `\n\nIf you want to **build your own business website, launch plan, or starter app with PHOENIX**, just tell me your business idea and city and we can create it step by step.`
      : '';
    return finalize(`${PHOENIX_SELF_KNOWLEDGE_SUMMARY}${extraLine}

What would you like to plan, build, or check next?`);
  }

  // 5. Genuine ambiguity on turn 1 -> 1 concise clarifying question
  if (signals.decisionMode === 'clarify_ambiguity') {
    return finalize(
      `${limitationPrefix}${signals.clarifyingQuestionNeeded || 'Just to make sure I give you the right answer, what specific topic, project, or problem are you referring to?'}${retryOfferLine}`
    );
  }

  const category = nextContext.subjectCategory;
  const adviceMem = nextContext.adviceMemory || signals.adviceMemory;
  if (signals.hasAmbiguousTypo && signals.ambiguousAlternatives) {
    const [likelyOption, literalOption] = signals.ambiguousAlternatives;
    return finalize(
      `Just to make sure I answer the right thing — **"${literalOption}"** can be a voice-to-text slip for **"${likelyOption}"**:\n\n- Did you mean **${likelyOption}** (for example, artificial intelligence hackathons, startup pitch contests, or coding challenges)?\n- Or did you literally mean **${literalOption}** (vision, optical, or ophthalmology competitions)?\n\nTell me which one you meant and I will help right away without guessing.`,
      undefined,
      undefined,
      []
    );
  }
  const interpretationAck = signals.possibleInterpretationNote
    ? `*(Interpreting "${cleanMsg}" in context: **${signals.possibleInterpretationNote.replace(/\.$/, '')}**.)*\n\n`
    : '';

  // 6. TRAVEL CATEGORIES (distinct: work/study abroad, visa/immigration, leisure trip)
  if (category === 'work_study_abroad') {
    return finalize(
      `${limitationPrefix}I cannot list verified hiring companies, schools, or recruitment agencies without live research, and I won't guess or invent names.

**Safe steps to protect yourself when exploring work or study abroad:**
1. **Verify any agency officially:** Check recruitment agencies with **Ghana's Labour Department** (if applying from Ghana, or your country's official labour authority) and check rules directly on the **destination country's official immigration website**.
2. **Never pay large upfront fees:** Be cautious of anyone demanding upfront payments for job offers, visa guarantees, or "processing slots."
3. **Verify job offers directly:** Contact the stated employer or university independently through their official website or verified HR/admissions address—not only through a broker or messaging link.

When live search is available, I can research official government and immigration channels for your target country. Which destination country and field (work or study) are you looking at?${retryOfferLine}`
    );
  }

  if (category === 'visa_immigration') {
    return finalize(
      `${limitationPrefix}I cannot verify current embassy or visa rules without live official lookup, so always confirm requirements on the destination country's official government immigration or embassy site rather than relying on agents or outdated posts.\n\nWhich destination country and visa type (for example: work, student, or visitor visa) are you asking about?${retryOfferLine}`
    );
  }

  if (category === 'travel_leisure') {
    return finalize(
      `${limitationPrefix}I can share general holiday-planning ideas, though live flight prices, hotel availability, weather, and current entry requirements need live verification.\n\nWhich destination, travel dates, or trip style are you thinking of?${retryOfferLine}`
    );
  }

  // 6b. CREATIVE WRITING (songs, poems, stories) -> ask for name, place, and language first if missing, or use neutral wording
  if (category === 'creative_writing' && signals.creativeRequest?.isCreativeRequest) {
    const wt = signals.creativeRequest.workType;
    const missing = signals.creativeRequest.missingFields;
    if (missing.length > 0) {
      return finalize(
        `I'd love to help write your **${wt}**. Before I personalize it, could you share your **name**, **place/hometown**, and **preferred language**—or tell me to use neutral wording?${retryOfferLine}`
      );
    }
  }

  // 6c. WEBSITE & BUSINESS ADVICE-TO-ACTION FLOW (PHOENIX OWNS the Website Builder role directly — never refer out!)
  if (category === 'website_project' || (category === 'business' && adviceMem?.topicKind === 'website')) {
    const bizType = adviceMem?.businessType;
    const bizName = adviceMem?.businessName;
    if (!bizType && !bizName) {
      // Turn 1: User asked general starter website essentials
      return finalize(`${interpretationAck}I am your built-in **PHOENIX Website Builder**, and I can generate your responsive starter website directly right here in a single click—ready to preview, customize, share via link, or download. Here is what I include cleanly by default:

1. **Hero Banner & Clear Value Proposition:** Your exact business name, crisp industry imagery, location highlights, and a primary CTA (such as **Request a Booking** or **Get a Quote**).
2. **Core Offerings & Pricing Structure:** 2–3 structured packages or service cards with transparent pricing in your local currency.
3. **About & Honest Trust Signals:** If you are brand new without customers yet, I leave out fake testimonials or ratings and highlight **real sample work, service walkthroughs, your founder intro, and a welcome launch offer** instead.
4. **Booking / Contact & WhatsApp Draft:** A clean interactive inquiry form and pre-filled WhatsApp preview built right into your starter page.

**Hosting & Publishing Safeguard:**
- Every starter website I build renders immediately as a private interactive preview here with a shareable preview link—it is never published to a public domain automatically until you approve hosting and custom domain connection.

What is your business name and what kind of business are you building?`);
    }

    // Turn 2+: Tailored starter website directly built / customized by PHOENIX
    const effectiveBizLabel = bizName
      ? `${bizName}${bizType ? ` (${bizType})` : ''}`
      : bizType || 'your business';
    const combinedBizCheck = `${bizType || ''} ${bizName || ''}`;
    const isTaxi = /taxi|cab|ride[-\s]?hail|transport|fleet|chauffeur|airport\s+transfer/i.test(combinedBizCheck);
    const isAutoDetailing = /detailing|car\s+wash|auto\s+care|vehicle/i.test(combinedBizCheck);
    const isFood = /bakery|cake|pastry|food|cafe|coffee|catering|restaurant/i.test(combinedBizCheck);
    const knownContextBullets: string[] = [];
    if (bizName) knownContextBullets.push(`- **Business Name (User-provided):** ${bizName}`);
    if (bizType) knownContextBullets.push(`- **Business Type (User-provided):** ${bizType}`);
    if (adviceMem?.location) knownContextBullets.push(`- **Service Area / Location (User-provided):** ${adviceMem.location}`);
    if (adviceMem?.budget) knownContextBullets.push(`- **Starting Budget (User-provided):** ${adviceMem.budget}`);
    if (adviceMem?.targetAudience) knownContextBullets.push(`- **Target Customers (User-provided):** ${adviceMem.targetAudience}`);
    if (adviceMem?.preferences.length) knownContextBullets.push(`- **Requested Features (User-provided):** ${adviceMem.preferences.join('; ')}`);
    if (adviceMem?.hasNoCustomersYet) {
      knownContextBullets.push(
        `- **Trust & Proof Safeguard (User-provided):** No customers or reviews yet — omit fabricated reviews, ratings, client logos, or sales numbers.`
      );
    }

    const tailoredSections = isTaxi
      ? `1. **Branded Hero & Fleet Photography Banner:** Features **${bizName || 'Your Taxi Service'}**${adviceMem?.location ? ` across **${adviceMem.location}**` : ''} with high-resolution taxi & urban passenger photography and a direct **Book a Ride / Request Airport Pickup** CTA.
2. **Ride & Transfer Packages (Illustrative layout — replace with confirmed fares):**
   - *City Point-to-Point Ride* (reliable metered/zone trips with clean AC vehicles)
   - *Airport Transfer & Meet-and-Greet* (flight-tracked pickup and luggage assistance)
   - *Full-Day Private Hire & Corporate Chauffeur* (scheduled executive & group transport)
3. **Interactive Ride Booking & WhatsApp Dispatch Draft:** Captures pickup area, destination/notes, preferred time window, and formats an instant WhatsApp ride request.`
      : isAutoDetailing
      ? `1. **Hero & Mobile Convenience Banner:** Showcases **${bizName || 'Your Mobile Detailing Studio'}**${adviceMem?.location ? ` across **${adviceMem.location}**` : ''} with high-resolution auto detailing photography and a **${adviceMem?.preferences.some((p) => /booking/i.test(p)) ? 'Request a Booking' : 'Get a Quote'}** CTA.
2. **Detailing Packages (Illustrative layout — replace with your confirmed prices):**
   - *Express Exterior Wash & Wax* (Sedan / SUV / Truck notes)
   - *Interior Deep Clean* (vacuum, trim care, glass, stain spot extraction)
   - *Full Mobile Detail Bundle* (complete interior + exterior restoration)
3. **Interactive Booking & WhatsApp Quote Form:** Captures customer name, vehicle type, preferred date/time, and service address.`
      : isFood
      ? `1. **Hero & Culinary Showcase:** Showcases **${bizName || 'Your Food & Cafe Brand'}**${adviceMem?.location ? ` in **${adviceMem.location}**` : ''} with curated food/cafe photography and an **Order / Pre-Order** CTA.
2. **Signature Menu Cards & Group Boxes:** 3–4 starter items with clear portion details and placeholder pricing.
3. **Interactive Pre-Order & WhatsApp Inquiry Form:** Collects item choice, quantity, pickup window, and dietary notes.`
      : `1. **Branded Hero & Industry Visual Banner:** Spotlights **${effectiveBizLabel}**${adviceMem?.location ? ` in **${adviceMem.location}**` : ''} with tailored industry imagery and a clear primary CTA.
2. **Core Packages & Transparent Scope:** 3 starter offers with clear deliverables and placeholder pricing.
3. **Interactive Booking / Inquiry & WhatsApp Form:** Collects customer name, selected package, timing, and service notes.`;

    const followUpLine = `Your branded starter website prototype for **${effectiveBizLabel}** is ready to inspect right here—use **Open Preview** to view it in a live browser tab, **Copy Link** to share it anywhere, or **Download HTML** to save the code. Tell me any colors, prices, routes, or wording you'd like me to change next!`;

    return finalize(`${interpretationAck}I built the interactive starter website structure directly for **${effectiveBizLabel}** right here in PHOENIX:

**Included Branding & Context:**
${knownContextBullets.join('\n')}

**Built Website Sections:**
${tailoredSections}

**Preview & Publishing Status:**
- This interactive site runs cleanly in your shareable preview link right now, with an in-browser inquiry & WhatsApp message draft. Live hosting on a custom domain and external form/payment connections stay paused until your explicit approval.

${followUpLine}`);
  }

  // 7. USER WANTS TO BUILD OR START SOMETHING -> Offer instant auto-fill launch + optional 2-question quick setup
  if (signals.wantsToBuildOrStart) {
    const notice = providerFailure
      ? "A full live answer isn't available right now, "
      : '';
    return finalize(
      `${notice}I can launch your mission right away with sensible starter assumptions (tagged **Estimated projection**), or you can quickly confirm your location/currency and starting budget in a 2-question setup—and customize further only if you want to.\n\nClick **Start Mission** or **Start Guided Interview** below, or tell me your location and budget here to tailor it first.${retryOfferLine}`
    );
  }

  // 8. FALLBACK MODE WHEN LIVE AI / SEARCH IS UNAVAILABLE:
  // Never dump a generic multi-paragraph template! Stay brief, honest, safely grounded, ask 1 clarifying question, and offer to retry.
  if (providerFailure) {
    const safeBits: string[] = [];

    if (category === 'sports_betting') {
      safeBits.push(
        'What is safely known: there is no guaranteed way to win any bet because bookmakers build a margin into odds and match outcomes carry variance.'
      );
    } else if (category === 'company_research') {
      safeBits.push(
        nextContext.targetEntity
          ? `What is safely known: I cannot check live registries or complaints for **${nextContext.targetEntity}** without live search, so check their official company registry and domain records directly.`
          : 'What is safely known: verifying a company safely starts with checking its exact legal name in an official government registry and verifying its domain.'
      );
    } else if (category === 'coding_tech') {
      safeBits.push(
        'What is safely known: starting with one language (like Python or HTML/CSS/JavaScript) and small daily exercises works well, including on mobile browser editors.'
      );
    } else if (category === 'health') {
      safeBits.push(
        'What is safely known: I can only share general educational health context, not medical advice—seek in-person medical care for urgent or worsening symptoms.'
      );
    } else if (category === 'finance' || category === 'business') {
      safeBits.push(
        'What is safely known (general guidance, not checked against current data): keep upfront expenses minimal and confirm real customer demand before spending.'
      );
    }

    const clarifyQ =
      signals.earlierMissionLocationPrompt
        ? signals.earlierMissionLocationPrompt
        : category === 'company_research' && !nextContext.targetEntity
        ? 'What is the exact name or website URL of the company you want to check?'
        : category === 'sports_betting'
        ? 'Which specific aspect (how odds work, implied probability, or bankroll limits) would you like to focus on?'
        : 'What specific detail or goal would you like me to focus on first when I retry?';

    const safeParagraph = safeBits.length > 0 ? `${safeBits.join(' ')}\n\n` : '';
    return finalize(
      `${limitationPrefix}${interpretationAck}${safeParagraph}${clarifyQ}${retryOfferLine}`
    );
  }

  // 9. Non-provider-failure safety replacements (e.g., relevance check caught an unsafe/off-topic Gemini reply)
  if (category === 'sports_betting') {
    const resolvedLower = signals.resolvedMessage.toLowerCase();
    const isFootballClarified =
      /\b(football|soccer|premier league|champions league|match|team|league)\b/i.test(
        `${resolvedLower} ${nextContext.targetEntity || ''}`
      );
    if (!isFootballClarified && signals.followUpIntent === 'new_topic') {
      return finalize(
        `No strategy can guarantee winning a bet—every wager carries financial risk and the bookmaker builds a margin into the odds.\n\n**What type of bet are you asking about** (for example: football/soccer, another sport, or something else)?`
      );
    }
    return finalize(
      `${interpretationAck}For **football / soccer betting**, there is **no guaranteed way to win** — odds include a bookmaker margin and every match carries unpredictability. You can lower avoidable mistakes by converting odds to implied probability (\`1 ÷ decimal odds\`), checking verifiable match factors rather than "sure tips", and keeping strict disposable bankroll limits (never chasing losses or borrowing money).\n\nAre you asking how football odds work, or how to set bankroll risk limits?`
    );
  }

  if (category === 'company_research') {
    const target = nextContext.targetEntity;
    if (!target) {
      return finalize(
        `To check whether a company is legitimate, share its **exact name or official website URL** (none has been provided yet). Once you share it, I can guide what official registry, domain, and independent review checks to run.`
      );
    }
    return finalize(
      `I cannot verify live external registries or current complaints for **${target}** without live web search, so I will not invent facts about them. Check **${target}**'s legal registration in their country's official company registry and verify independent third-party reviews.\n\nWhat website URL or country details do you have for **${target}**?`
    );
  }

  if (signals.possibleInterpretationNote && /copywriting/i.test(signals.resolvedMessage)) {
    return finalize(
      `Assuming you meant whether **copywriting is a useful skill** — yes, it is a practical communication skill for writing clear pages, emails, and product descriptions that you can start practicing for $0.\n\nAre you learning copywriting for your own project or to offer as a service?`
    );
  }

  if (signals.earlierMissionLocationPrompt) {
    return finalize(
      `I'm staying focused on **${nextContext.currentSubject}**. ${signals.earlierMissionLocationPrompt}`
    );
  }

  return finalize(
    `I'm staying focused on **${nextContext.currentSubject}**. What specific detail or question would you like me to focus on next?`
  );
}
