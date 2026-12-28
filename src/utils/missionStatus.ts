import { Artifact, BusinessInterviewProfile, Mission, MissionFocusKey, Task } from '../types/agent';

export interface BusinessMissionLike {
  goal?: string;
  businessProfile?: BusinessInterviewProfile | null;
  selectedFocuses?: MissionFocusKey[];
  tasks?: Task[];
  artifacts?: Artifact[];
  report?: Mission['report'];
}

/**
 * Returns true ONLY when this mission actually includes/requested a website prototype deliverable.
 * Prevents single-focus Budget / Launch Plan / Step-by-Step Guide missions from being marked incomplete for lacking HTML.
 */
export function missionExpectsWebsite(input: BusinessMissionLike | Mission): boolean {
  if (!input) return false;
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  const focuses = Array.isArray(input.selectedFocuses) ? input.selectedFocuses : [];

  if (tasks.length > 0) {
    return tasks.some((t) => {
      const exp = String(t?.expectedArtifact || '').toLowerCase();
      const tool = String(t?.tool || '').toLowerCase();
      const title = String(t?.title || '').toLowerCase();
      return (
        exp.endsWith('.html') ||
        tool === 'site_publisher' ||
        /\b(website|landing\s*page|prototype)\b/.test(title)
      );
    });
  }

  if (focuses.length > 0) {
    return focuses.includes('build_website');
  }

  return isBusinessOrWebsiteMission(input);
}

export function isBusinessOrWebsiteMission(input: BusinessMissionLike | Mission): boolean {
  if (!input) return false;
  if (input.businessProfile) return true;

  const goal = String(input.goal || '').trim();
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];

  const isPureMath =
    /^\s*calculate\b/i.test(goal) &&
    !/[a-z]{4,}/i.test(goal.replace(/calculate|multiplied|divided|plus|minus/gi, ''));
  if (isPureMath) return false;

  const hasHtmlTask = tasks.some((t) => {
    const exp = String(t?.expectedArtifact || '').toLowerCase();
    const title = String(t?.title || '').toLowerCase();
    return exp.endsWith('.html') || /\b(website|landing\s*page|prototype)\b/.test(title);
  });
  if (hasHtmlTask) return true;

  const hasBlueprintOrCostTask = tasks.some((t) =>
    /business_blueprint|cost_estimates|business_strategy|site_publisher/i.test(
      `${t?.expectedArtifact || ''} ${t?.tool || ''}`
    )
  );
  if (hasBlueprintOrCostTask) return true;

  return /\b(business|startup|company|bakery|shop|store|agency|salon|restaurant|cafe|coffee|brand|ecommerce|saas|website|landing\s*page|prototype)\b/i.test(
    goal
  );
}

export function getWebsitePrototypeArtifact(artifacts?: Artifact[]): Artifact | undefined {
  if (!Array.isArray(artifacts) || artifacts.length === 0) return undefined;
  const htmlArtifacts = artifacts.filter(
    (a) =>
      a &&
      typeof a.content === 'string' &&
      (a.format?.toLowerCase() === 'html' || a.name?.toLowerCase().endsWith('.html'))
  );
  if (htmlArtifacts.length === 0) return undefined;

  const priorityOrder = [
    'starter_website_prototype.html',
    'northern_style_website.html',
    'landing_page.html',
  ];
  for (const name of priorityOrder) {
    const found = htmlArtifacts.find((a) => a.name?.toLowerCase() === name);
    if (found) return found;
  }
  return htmlArtifacts[htmlArtifacts.length - 1];
}

export function isValidHtmlContent(content?: string): boolean {
  if (typeof content !== 'string') return false;
  const trimmed = content.trim();
  if (trimmed.length < 120) return false;
  const hasHtmlStructure =
    /<!doctype\s+html/i.test(trimmed) ||
    (/<html[\s>]/i.test(trimmed) && /<\/html>/i.test(trimmed)) ||
    (/<body[\s>]/i.test(trimmed) && /<\/body>/i.test(trimmed));
  if (!hasHtmlStructure) return false;
  // Reject obvious error stubs accidentally wrapped in tags
  if (/^\s*<html><body>(error|failed|null|undefined)/i.test(trimmed)) return false;
  return true;
}

export function hasValidWebsitePrototype(artifacts?: Artifact[]): boolean {
  const htmlArtifact = getWebsitePrototypeArtifact(artifacts);
  if (!htmlArtifact) return false;
  return isValidHtmlContent(htmlArtifact.content);
}

export type HistoryBadgeTone =
  | 'planning'
  | 'clarification'
  | 'executing'
  | 'approval'
  | 'paused'
  | 'incomplete'
  | 'failed'
  | 'cancelled'
  | 'verified'
  | 'completed';

export interface HistoryStatusBadgeMeta {
  label: string;
  tone: HistoryBadgeTone;
  className: string;
}

export function getMissionStatusBadgeMeta(mission: Mission): HistoryStatusBadgeMeta {
  const status = mission.status;

  if (status === 'planning' || status === 'idle') {
    return {
      label: 'Planning',
      tone: 'planning',
      className: 'bg-amber-50 text-[#8B6608] border-amber-200',
    };
  }
  if (status === 'awaiting_clarification') {
    return {
      label: 'Needs Details',
      tone: 'clarification',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (status === 'executing') {
    return {
      label: 'Executing',
      tone: 'executing',
      className: 'bg-sky-50 text-sky-800 border-sky-200',
    };
  }
  if (status === 'awaiting_approval') {
    return {
      label: 'Awaiting Approval',
      tone: 'approval',
      className: 'bg-amber-50 text-amber-900 border-[#C89B2B]/50',
    };
  }
  if (status === 'paused') {
    return {
      label: 'Paused',
      tone: 'paused',
      className: 'bg-neutral-100 text-neutral-700 border-neutral-300',
    };
  }
  if (status === 'failed') {
    return {
      label: 'Needs Attention',
      tone: 'failed',
      className: 'bg-rose-50 text-rose-800 border-rose-200',
    };
  }
  if (status === 'cancelled') {
    return {
      label: 'Cancelled',
      tone: 'cancelled',
      className: 'bg-neutral-100 text-neutral-600 border-neutral-200',
    };
  }

  // Completed status: verify truthfulness (especially website prototype presence when a website was requested/planned)
  const needsWebsite = missionExpectsWebsite(mission);
  const websiteReady = hasValidWebsitePrototype(mission.artifacts);
  if (needsWebsite && !websiteReady) {
    return {
      label: 'Incomplete',
      tone: 'incomplete',
      className: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }

  if (
    mission.report?.verificationStatus === 'INCOMPLETE_PROTOTYPE' ||
    mission.report?.verificationStatus === 'PARTIAL_FAILURE' ||
    mission.report?.overallMissionStatus === 'partially completed'
  ) {
    return {
      label: 'Incomplete',
      tone: 'incomplete',
      className: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }

  if (mission.report?.overallMissionStatus === 'awaiting approval') {
    return {
      label: 'Awaiting Approval',
      tone: 'approval',
      className: 'bg-amber-50 text-amber-900 border-[#C89B2B]/50',
    };
  }

  const isResolvedPublish = (t: Task) =>
    t.tool === 'site_publisher' &&
    (t.status === 'skipped' ||
      (t.status === 'completed' &&
        Boolean(t.draftPreviewFinalized || t.toolOutput?.localPreviewFinalized || t.approvalStatus === 'approved')));

  const hasSimulatedOnly = mission.tasks.some(
    (t) =>
      !isResolvedPublish(t) &&
      (t.status === 'simulated' || t.status === 'completed') &&
      (t.toolType === 'SIMULATED' || t.simulated)
  );
  const hasFailedOrSkipped = mission.tasks.some(
    (t) => t.status === 'failed' || (t.status === 'skipped' && !isResolvedPublish(t))
  );

  if (!hasSimulatedOnly && !hasFailedOrSkipped) {
    return {
      label: 'Verified',
      tone: 'verified',
      className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }

  return {
    label: 'Completed',
    tone: 'completed',
    className: 'bg-emerald-50/70 text-emerald-800 border-emerald-200',
  };
}
