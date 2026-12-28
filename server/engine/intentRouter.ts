import type { BusinessInterviewProfile } from './businessInterview';
import { detectLocalContext, extractSuppliedRequirements } from '../tools/requirementExtractor';
import { isPhoenixSelfQuery } from '../config/phoenixIdentity';

export type MissionFocusKey =
  | 'business_idea'
  | 'launch_plan'
  | 'startup_budget'
  | 'build_website'
  | 'step_guide';

export type MissionIntentMode =
  | 'website_only'
  | 'focused_single'
  | 'multi_module'
  | 'full_venture'
  | 'general';

export interface MissionIntentResolution {
  focuses: MissionFocusKey[];
  explicitFocusesUsed: boolean;
  mode: MissionIntentMode;
  needsInterview: boolean;
  includeWebsite: boolean;
  includeBudget: boolean;
  includeBlueprint: boolean;
  includeBusinessIdea: boolean;
  includeLaunchPlan: boolean;
  includeStepGuide: boolean;
  promptDirective: string;
}

const VALID_FOCUS_KEYS = new Set<MissionFocusKey>([
  'business_idea',
  'launch_plan',
  'startup_budget',
  'build_website',
  'step_guide',
]);

export function sanitizeFocusKeys(raw?: unknown): MissionFocusKey[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<MissionFocusKey>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_FOCUS_KEYS.has(item as MissionFocusKey)) {
      seen.add(item as MissionFocusKey);
    }
  }
  return Array.from(seen);
}

export function resolveMissionIntent(params: {
  goal: string;
  selectedFocuses?: unknown;
  hasBusinessProfile?: boolean;
  hasAttachments?: boolean;
}): MissionIntentResolution {
  const goal = String(params.goal || '').trim();
  const lower = goal.toLowerCase();
  const explicitFocuses = sanitizeFocusKeys(params.selectedFocuses);
  const hasProfile = Boolean(params.hasBusinessProfile);

  // Exclude pure math, security audits, or northern-style from focus rewrites
  const isPureMath =
    /^\s*calculate\b/i.test(lower) &&
    !/[a-z]{4,}/i.test(lower.replace(/calculate|multiplied|divided|plus|minus/gi, ''));
  const isSecurityOnly =
    /\b(security\s+audit|penetration\s+test|vulnerability\s+scan|zero-trust\s+audit|stride\s+threat)\b/i.test(lower) &&
    explicitFocuses.length === 0 &&
    !/\b(start\s+a|launch\s+a|open\s+a|build\s+a\s+website)\b/i.test(lower);

  if (explicitFocuses.length > 0) {
    const includeWebsite = explicitFocuses.includes('build_website');
    const includeBudget = explicitFocuses.includes('startup_budget');
    const includeBusinessIdea = explicitFocuses.includes('business_idea');
    const includeLaunchPlan = explicitFocuses.includes('launch_plan');
    const includeStepGuide = explicitFocuses.includes('step_guide');
    const includeBlueprint = includeBusinessIdea || includeLaunchPlan || includeStepGuide;

    const mode: MissionIntentMode =
      explicitFocuses.length === 1 && includeWebsite
        ? 'website_only'
        : explicitFocuses.length === 1
        ? 'focused_single'
        : explicitFocuses.length >= 4 || (includeWebsite && includeBudget && includeBlueprint)
        ? 'full_venture'
        : 'multi_module';

    const needsInterview =
      !hasProfile &&
      (mode === 'full_venture' || (includeBusinessIdea && explicitFocuses.length >= 2));

    return {
      focuses: explicitFocuses,
      explicitFocusesUsed: true,
      mode,
      needsInterview,
      includeWebsite,
      includeBudget,
      includeBlueprint,
      includeBusinessIdea,
      includeLaunchPlan,
      includeStepGuide,
      promptDirective: buildPromptDirective({
        focuses: explicitFocuses,
        mode,
        includeWebsite,
        includeBudget,
        includeBusinessIdea,
        includeLaunchPlan,
        includeStepGuide,
      }),
    };
  }

  if (isPureMath || isSecurityOnly || (explicitFocuses.length === 0 && isPhoenixSelfQuery(goal))) {
    return {
      focuses: [],
      explicitFocusesUsed: false,
      mode: 'general',
      needsInterview: false,
      includeWebsite: false,
      includeBudget: false,
      includeBlueprint: false,
      includeBusinessIdea: false,
      includeLaunchPlan: false,
      includeStepGuide: false,
      promptDirective: isPhoenixSelfQuery(goal)
        ? '\nSELF-QUERY RULE (CRITICAL): The user is asking about PHOENIX itself (e.g., "tell me about phoenix" or "build a phoenix"). Answer directly from PHOENIX identity & capabilities without scheduling web_search or explaining mythology, firebirds, or non-business third-party entities.'
        : '',
    };
  }

  // Analyze natural-language intent cleanly
  const asksWebsite =
    /\b(website|landing\s*page|web\s*page|starter\s*site|portfolio\s*site|html\s*site|prototype|online\s*menu|booking\s*page|web\s*presence)\b/i.test(
      lower
    );
  const asksBudget =
    /\b(startup\s*budget|budget|startup\s*costs?|cost\s*estimates?|pricing\s*tiers?|break-?even|financial\s*model|capital\s*needed|unit\s*economics|how\s*much\s*(?:money|to\s*start))\b/i.test(
      lower
    );
  const asksBusinessIdea =
    /\b(business\s*ideas?|suggest\s+(?:a|some)\s+business|what\s+business\s+can\s+i|brainstorm\s+ideas?|niche\s+ideas?|offer\s+ideas?)\b/i.test(
      lower
    );
  const asksLaunchPlan =
    /\b(launch\s*plan|where\s*to\s*focus|focus\s*first|roadmap|30-day\s*plan|business\s*(?:plan|blueprint)|go-to-market|marketing\s*plan)\b/i.test(
      lower
    );
  const asksStepGuide =
    /\b(step-by-step|step\s*by\s*step|coach\s*me|walk\s*me\s*through|action\s*checklist|how\s*(?:do|can)\s*i\s*start|beginner\s*guide)\b/i.test(
      lower
    );
  const asksFullLaunch =
    /\b(plan\s+and\s+launch|full\s+business|complete\s+startup|everything\s+i\s+need|start\s+a\s+[a-z]+\s+business|launch\s+a\s+[a-z]+\s+business|open\s+a\s+[a-z]+)\b/i.test(
      lower
    ) && !/^\s*(?:i\s+(?:just\s+)?(?:need|want)|build|create|make|design)\s+(?:me\s+)?(?:a|an)?\s*(?:simple|responsive|clean|modern|starter)?\s*(?:website|landing\s*page|site)\b/i.test(lower);

  // Pure photo/file review without business launch intent
  if (
    params.hasAttachments &&
    !asksWebsite &&
    !asksBudget &&
    !asksFullLaunch &&
    !asksLaunchPlan
  ) {
    return {
      focuses: [],
      explicitFocusesUsed: false,
      mode: 'general',
      needsInterview: false,
      includeWebsite: false,
      includeBudget: false,
      includeBlueprint: false,
      includeBusinessIdea: false,
      includeLaunchPlan: false,
      includeStepGuide: false,
      promptDirective: '',
    };
  }

  // Case 1: User asked specifically for a website (e.g. "I need a website for my business") without asking for budget/plan/full launch
  if (
    asksWebsite &&
    !asksBudget &&
    !asksBusinessIdea &&
    !asksLaunchPlan &&
    !asksStepGuide &&
    !asksFullLaunch &&
    !hasProfile
  ) {
    const focuses: MissionFocusKey[] = ['build_website'];
    return {
      focuses,
      explicitFocusesUsed: false,
      mode: 'website_only',
      needsInterview: false,
      includeWebsite: true,
      includeBudget: false,
      includeBlueprint: false,
      includeBusinessIdea: false,
      includeLaunchPlan: false,
      includeStepGuide: false,
      promptDirective: buildPromptDirective({
        focuses,
        mode: 'website_only',
        includeWebsite: true,
        includeBudget: false,
        includeBusinessIdea: false,
        includeLaunchPlan: false,
        includeStepGuide: false,
      }),
    };
  }

  // Case 2: Narrow single-focus natural prompts
  const detectedNarrow: MissionFocusKey[] = [];
  if (asksBusinessIdea) detectedNarrow.push('business_idea');
  if (asksLaunchPlan) detectedNarrow.push('launch_plan');
  if (asksBudget) detectedNarrow.push('startup_budget');
  if (asksWebsite) detectedNarrow.push('build_website');
  if (asksStepGuide) detectedNarrow.push('step_guide');

  if (detectedNarrow.length === 1 && !asksFullLaunch && !hasProfile) {
    const only = detectedNarrow[0];
    return {
      focuses: detectedNarrow,
      explicitFocusesUsed: false,
      mode: 'focused_single',
      needsInterview: false,
      includeWebsite: only === 'build_website',
      includeBudget: only === 'startup_budget',
      includeBlueprint: only === 'business_idea' || only === 'launch_plan' || only === 'step_guide',
      includeBusinessIdea: only === 'business_idea',
      includeLaunchPlan: only === 'launch_plan',
      includeStepGuide: only === 'step_guide',
      promptDirective: buildPromptDirective({
        focuses: detectedNarrow,
        mode: 'focused_single',
        includeWebsite: only === 'build_website',
        includeBudget: only === 'startup_budget',
        includeBusinessIdea: only === 'business_idea',
        includeLaunchPlan: only === 'launch_plan',
        includeStepGuide: only === 'step_guide',
      }),
    };
  }

  // Case 3: Multi-module prompt (2-3 explicit focuses requested naturally without full launch)
  if (detectedNarrow.length >= 2 && detectedNarrow.length <= 3 && !asksFullLaunch && !hasProfile) {
    const includeWebsite = detectedNarrow.includes('build_website');
    const includeBudget = detectedNarrow.includes('startup_budget');
    const includeBusinessIdea = detectedNarrow.includes('business_idea');
    const includeLaunchPlan = detectedNarrow.includes('launch_plan');
    const includeStepGuide = detectedNarrow.includes('step_guide');
    return {
      focuses: detectedNarrow,
      explicitFocusesUsed: false,
      mode: 'multi_module',
      needsInterview: false,
      includeWebsite,
      includeBudget,
      includeBlueprint: includeBusinessIdea || includeLaunchPlan || includeStepGuide,
      includeBusinessIdea,
      includeLaunchPlan,
      includeStepGuide,
      promptDirective: buildPromptDirective({
        focuses: detectedNarrow,
        mode: 'multi_module',
        includeWebsite,
        includeBudget,
        includeBusinessIdea,
        includeLaunchPlan,
        includeStepGuide,
      }),
    };
  }

  // Case 4: Full business/venture launch intent (or Phase 2 from BusinessInterviewPanel)
  const isBroadVenture =
    hasProfile ||
    asksFullLaunch ||
    /\b(business|startup|company|enterprise|venture|shop|store|boutique|salon|barber|bakery|pastry|cafe|coffee|restaurant|catering|agency|consultancy|consulting|brand|ecommerce|saas|side\s+hustle|detailing|car\s+wash)\b/i.test(
      lower
    );

  if (isBroadVenture) {
    const focuses: MissionFocusKey[] = [
      'business_idea',
      'launch_plan',
      'startup_budget',
      'build_website',
      'step_guide',
    ];
    return {
      focuses,
      explicitFocusesUsed: false,
      mode: 'full_venture',
      needsInterview: !hasProfile,
      includeWebsite: true,
      includeBudget: true,
      includeBlueprint: true,
      includeBusinessIdea: true,
      includeLaunchPlan: true,
      includeStepGuide: true,
      promptDirective: buildPromptDirective({
        focuses,
        mode: 'full_venture',
        includeWebsite: true,
        includeBudget: true,
        includeBusinessIdea: true,
        includeLaunchPlan: true,
        includeStepGuide: true,
      }),
    };
  }

  // General Q&A / research / document task
  return {
    focuses: [],
    explicitFocusesUsed: false,
    mode: 'general',
    needsInterview: false,
    includeWebsite: false,
    includeBudget: false,
    includeBlueprint: false,
    includeBusinessIdea: false,
    includeLaunchPlan: false,
    includeStepGuide: false,
    promptDirective: '',
  };
}

function buildPromptDirective(opts: {
  focuses: MissionFocusKey[];
  mode: MissionIntentMode;
  includeWebsite: boolean;
  includeBudget: boolean;
  includeBusinessIdea: boolean;
  includeLaunchPlan: boolean;
  includeStepGuide: boolean;
}): string {
  if (opts.mode === 'website_only') {
    return `\nINTENT-MATCHED ROUTING DIRECTIVE (WEBSITE ONLY):
The client specifically requested ONLY a website prototype.
- Plan ONLY the 4 lean website steps:
  1. "starter_website_prototype.html" (tool: "llm_reasoning", stage: "EXECUTE")
  2. "artifact_validator" (toolType: "REAL", stage: "VERIFY_RECOVER", depending on step 1)
  3. "site_publisher" (toolType: "SIMULATED", requiresApproval: true, stage: "COORDINATE", depending on step 2)
  4. "verification_harness" (toolType: "REAL", stage: "DELIVER", depending on step 2 and step 3)
- DO NOT generate business_blueprint.md, cost_estimates.md, financial_model.csv, business idea brainstorms, or extra filler tasks.`;
  }

  if (opts.mode === 'focused_single' || opts.mode === 'multi_module') {
    const activeLabels = opts.focuses.join(', ');
    return `\nINTENT-MATCHED ROUTING DIRECTIVE (FOCUSED SCOPE: ${activeLabels}):
The client asked ONLY for: ${activeLabels}.
- Strictly honor ONLY the requested module(s). DO NOT generate unrequested modules.
${!opts.includeWebsite ? '- DO NOT generate starter_website_prototype.html or site_publisher steps.' : '- Include "starter_website_prototype.html" (llm_reasoning), "artifact_validator", and "site_publisher" (requiresApproval: true).'}
${opts.includeBudget ? '- Include "cost_estimates.md" (llm_reasoning) which triggers calculator-verified pricing & financial_model.csv.' : '- DO NOT generate unrequested cost_estimates.md / financial_model.csv unless the client asked for budget/pricing.'}
${opts.includeBusinessIdea || opts.includeLaunchPlan || opts.includeStepGuide ? '- Include ONE sharply scoped strategy document ("business_blueprint.md") covering ONLY the requested focus area(s): ' + [opts.includeBusinessIdea ? 'Business Idea & Offer Concept' : '', opts.includeLaunchPlan ? 'Launch Plan & Where to Focus First' : '', opts.includeStepGuide ? 'Step-by-Step Execution Coaching Checklist' : ''].filter(Boolean).join('; ') + '.' : '- DO NOT generate business_blueprint.md.'}
- Always finish with "verification_harness" in stage "DELIVER".`;
  }

  return '';
}

/**
 * Builds deterministic, intent-matched task pipelines (used both when planning locally/enforcing focus boundaries
 * and when Gemini over-generates unrequested modules).
 */
export function buildIntentMatchedTasks(params: {
  goal: string;
  intent: MissionIntentResolution;
  clarificationAnswers?: Record<string, string>;
  businessProfile?: BusinessInterviewProfile;
}): any[] {
  const { goal, intent, clarificationAnswers, businessProfile } = params;
  const extracted = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
  const localCtx = detectLocalContext(goal, clarificationAnswers, businessProfile);
  const bizLabel =
    businessProfile?.businessName?.trim() ||
    extracted.businessName ||
    businessProfile?.businessType ||
    extracted.businessType ||
    'Your Business';
  const currCode = businessProfile?.currencyCode || localCtx.currencyCode || 'USD';
  const currSym = businessProfile?.currencySymbol || localCtx.currencySymbol || '$';

  const tasks: any[] = [];
  const artifactProducerIds: string[] = [];

  if (intent.mode === 'website_only') {
    tasks.push(
      {
        id: 'step-website',
        title: `Build Starter Website for ${bizLabel}`,
        phase: 'Execution',
        stage: 'EXECUTE',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description: `Build a clean, responsive HTML5 starter website prototype tailored to "${goal}" with realistic domain-matched sample pricing/contact defaults labeled "(Estimated projection)", working service/pricing cards, inquiry preview, and an unpublished local preview disclosure.`,
        expectedArtifact: 'starter_website_prototype.html',
        estimatedDurationSec: 4,
        requiresApproval: false,
        approvalStatus: 'not_required',
        dependencies: [],
      },
      {
        id: 'step-validate',
        title: 'Validate Website Structure & Security',
        phase: 'Validation',
        stage: 'VERIFY_RECOVER',
        tool: 'artifact_validator',
        simulated: false,
        toolType: 'REAL',
        description:
          'Run deterministic HTML structure, XSS innerHTML safety check, JS syntax compilation, anchor navigation check, and prototype disclosure validation on starter_website_prototype.html.',
        expectedArtifact: 'website_validation.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        approvalStatus: 'not_required',
        dependencies: ['step-website'],
      },
      {
        id: 'step-publish',
        title: 'Publish Starter Website (Approval Required)',
        phase: 'Coordinate',
        stage: 'COORDINATE',
        tool: 'site_publisher',
        simulated: true,
        toolType: 'SIMULATED',
        requiresApproval: true,
        approvalStatus: 'pending_approval',
        approvalReason:
          'Publishing externally or connecting a live domain requires your explicit approval. Until approved, your website stays a local draft preview.',
        approvalActionType: 'Public Website Publishing',
        description:
          'Finalize local draft preview or skip external publishing based on operator choice.',
        expectedArtifact: 'deployment_manifest.json',
        estimatedDurationSec: 1,
        dependencies: ['step-validate'],
      },
      {
        id: 'step-verify',
        title: 'Verify Starter Website Deliverable',
        phase: 'Delivery',
        stage: 'DELIVER',
        tool: 'verification_harness',
        simulated: false,
        toolType: 'REAL',
        description:
          'Confirm starter_website_prototype.html passes structural, security, and local preview checks cleanly.',
        expectedArtifact: 'website_verification_report.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        approvalStatus: 'not_required',
        dependencies: ['step-validate', 'step-publish'],
      }
    );
    return tasks;
  }

  // Focused single or multi-module pipeline
  if (intent.includeBusinessIdea || intent.includeLaunchPlan || intent.includeStepGuide) {
    const requestedAngles = [
      intent.includeBusinessIdea ? 'Focused Business Idea, Target Customer Fit & Core Offer' : '',
      intent.includeLaunchPlan ? 'Where to Focus First & Practical 30-Day Launch Plan' : '',
      intent.includeStepGuide ? 'Beginner Step-by-Step Action Guide & First-Week Checklist' : '',
    ]
      .filter(Boolean)
      .join('; ');

    const stepTitle =
      intent.focuses.length === 1
        ? intent.includeBusinessIdea
          ? `Develop Business Idea & Offer (${bizLabel})`
          : intent.includeStepGuide
          ? `Build Step-by-Step Action Guide (${bizLabel})`
          : `Create Launch Plan & Priorities (${bizLabel})`
        : `Build Focused Launch Plan (${bizLabel})`;

    tasks.push({
      id: 'step-strategy',
      title: stepTitle,
      phase: 'Execution',
      stage: 'EXECUTE',
      tool: 'llm_reasoning',
      simulated: false,
      toolType: 'LLM_REASONING',
      description: `Synthesize ONLY the requested focus area(s) for "${goal}": ${requestedAngles}. Keep explanations plain, practical, and clearly labeled (Verified, Estimated projection, or Illustrative example). Do NOT include unrequested website code or padded filler.`,
      expectedArtifact: 'business_blueprint.md',
      estimatedDurationSec: 3,
      requiresApproval: false,
      approvalStatus: 'not_required',
      dependencies: [],
    });
    artifactProducerIds.push('step-strategy');
  }

  if (intent.includeBudget) {
    tasks.push({
      id: 'step-budget',
      title: `Estimate Startup Budget & Break-Even (${currCode})`,
      phase: 'Execution',
      stage: 'EXECUTE',
      tool: 'llm_reasoning',
      simulated: false,
      toolType: 'LLM_REASONING',
      description: `Compute realistic startup costs, unit pricing tiers, and monthly break-even targets in ${currCode} (${currSym}) for "${goal}" with calculator-verified spreadsheet formulas exported to financial_model.csv. Tag estimated assumptions clearly as "Estimated projection".`,
      expectedArtifact: 'cost_estimates.md',
      estimatedDurationSec: 3,
      requiresApproval: false,
      approvalStatus: 'not_required',
      dependencies: [],
    });
    artifactProducerIds.push('step-budget');
  }

  if (intent.includeWebsite) {
    tasks.push({
      id: 'step-website',
      title: `Build Starter Website for ${bizLabel}`,
      phase: 'Execution',
      stage: 'EXECUTE',
      tool: 'llm_reasoning',
      simulated: false,
      toolType: 'LLM_REASONING',
      description: `Build a responsive HTML5 starter website prototype tailored to "${goal}" with realistic domain-matched pricing in ${currCode} (${currSym}) labeled "(Estimated projection)", service cards, and working inquiry preview.`,
      expectedArtifact: 'starter_website_prototype.html',
      estimatedDurationSec: 4,
      requiresApproval: false,
      approvalStatus: 'not_required',
      dependencies: [],
    });
    artifactProducerIds.push('step-website');
  }

  tasks.push({
    id: 'step-validate',
    title: 'Validate Generated Deliverables',
    phase: 'Validation',
    stage: 'VERIFY_RECOVER',
    tool: 'artifact_validator',
    simulated: false,
    toolType: 'REAL',
    description: 'Run deterministic structural, security, and consistency checks across generated deliverables.',
    expectedArtifact: 'deliverables_validation.json',
    estimatedDurationSec: 1,
    requiresApproval: false,
    approvalStatus: 'not_required',
    dependencies: [...artifactProducerIds],
  });

  const verifyDeps = ['step-validate'];
  if (intent.includeWebsite) {
    tasks.push({
      id: 'step-publish',
      title: 'Publish Starter Website (Approval Required)',
      phase: 'Coordinate',
      stage: 'COORDINATE',
      tool: 'site_publisher',
      simulated: true,
      toolType: 'SIMULATED',
      requiresApproval: true,
      approvalStatus: 'pending_approval',
      approvalReason:
        'Publishing externally requires your explicit approval. Until approved, the starter site stays a local preview.',
      approvalActionType: 'Public Website Publishing',
      description: 'Await operator confirmation before external publishing.',
      expectedArtifact: 'deployment_manifest.json',
      estimatedDurationSec: 1,
      dependencies: ['step-validate'],
    });
    verifyDeps.push('step-publish');
  }

  tasks.push({
    id: 'step-verify',
    title: 'Verify & Package Deliverables',
    phase: 'Delivery',
    stage: 'DELIVER',
    tool: 'verification_harness',
    simulated: false,
    toolType: 'REAL',
    description: 'Reconcile generated files and verify completion criteria.',
    expectedArtifact: 'mission_verification_report.json',
    estimatedDurationSec: 1,
    requiresApproval: false,
    approvalStatus: 'not_required',
    dependencies: verifyDeps,
  });

  return tasks;
}
