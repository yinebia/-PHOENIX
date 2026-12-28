import type {
  Artifact,
  BusinessInterviewProfile,
  ChatMemoryState,
  ChatMessage,
  ConversationContextState,
  Mission,
  MissionAttachment,
  MissionFocusKey,
} from '../types/agent';

const MISSIONS_KEY_PREFIX = 'phoenix_missions_v1_';
const SELECTION_KEY_PREFIX = 'phoenix_active_sel_v1_';
const CHAT_STATE_KEY_PREFIX = 'phoenix_chat_v1_';
const PROTO_KEY_PREFIX = 'phoenix_proto_v1_';
const FOLLOWUP_KEY_PREFIX = 'phoenix_followup_v1_';
export const SIMULATE_AI_OFFLINE_KEY = 'phoenix_sim_ai_offline';
export const AI_OFFLINE_CHANGE_EVENT = 'phoenix-ai-offline-change';

export interface FollowUpQueueItem {
  id: string;
  goal: string;
  persona: string;
  executionDepth: string;
  targetDeadline: string;
  selectedFocuses?: MissionFocusKey[];
  demoMode?: boolean;
  businessProfile?: BusinessInterviewProfile;
  attachmentNames?: string[];
  missionId?: string;
  reason: string;
  createdAt: string;
}

export interface ActiveWorkspaceSelection {
  missionId: string | null;
  activeTab: string | null;
}

export function getActorStorageKey(uid?: string | null): string {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid) return 'guest';
  return `user_${cleanUid.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function sanitizeProtoId(missionId: string): string {
  return String(missionId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
}

function isValidHtmlContent(content: unknown): content is string {
  if (typeof content !== 'string') return false;
  const trimmed = content.trim();
  if (trimmed.length < 120) return false;
  return /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(trimmed);
}

export function saveLocalPrototypeHtml(missionId: string, html: string): void {
  const cleanId = sanitizeProtoId(missionId);
  if (!cleanId || !isValidHtmlContent(html)) return;
  try {
    localStorage.setItem(`${PROTO_KEY_PREFIX}${cleanId}`, html);
  } catch {
    // Best-effort if localStorage quota is full
  }
}

export function loadLocalPrototypeHtml(missionId: string): string | null {
  const cleanId = sanitizeProtoId(missionId);
  if (!cleanId) return null;
  try {
    const raw = localStorage.getItem(`${PROTO_KEY_PREFIX}${cleanId}`);
    return isValidHtmlContent(raw) ? raw : null;
  } catch {
    return null;
  }
}

function removeLocalPrototypeHtml(missionId: string): void {
  const cleanId = sanitizeProtoId(missionId);
  if (!cleanId) return;
  try {
    localStorage.removeItem(`${PROTO_KEY_PREFIX}${cleanId}`);
  } catch {
    // Ignore storage errors
  }
}

function stripHeavyAttachments(attachments?: MissionAttachment[]): MissionAttachment[] | undefined {
  if (!Array.isArray(attachments) || attachments.length === 0) return undefined;
  return attachments.slice(0, 4).map((att) => ({
    id: att.id,
    name: att.name,
    mimeType: att.mimeType,
    sizeBytes: att.sizeBytes,
    kind: att.kind,
    textContent: att.textContent ? att.textContent.slice(0, 4000) : undefined,
    sourceLabel: att.sourceLabel,
  }));
}

function hydrateMissionPrototypeFromCache(mission: Mission): Mission {
  const cachedHtml = loadLocalPrototypeHtml(mission.id);
  if (!cachedHtml) return mission;
  const artifacts = Array.isArray(mission.artifacts) ? [...mission.artifacts] : [];
  const htmlIdx = artifacts.findIndex(
    (a) => a.format === 'html' || String(a.name || '').toLowerCase().endsWith('.html')
  );
  if (htmlIdx !== -1) {
    if (!isValidHtmlContent(artifacts[htmlIdx].content)) {
      artifacts[htmlIdx] = { ...artifacts[htmlIdx], content: cachedHtml };
      return { ...mission, artifacts };
    }
    return mission;
  }
  const restoredArt: Artifact = {
    id: `art-proto-${mission.id}`,
    name: 'starter_website_prototype.html',
    format: 'html',
    content: cachedHtml,
    timestamp: mission.endedAt || mission.startedAt || new Date().toISOString(),
    isRealExecution: false,
    validated: true,
    sourceLabel: 'AI-generated draft',
  };
  return { ...mission, artifacts: [...artifacts, restoredArt] };
}

function prepareMissionForStorage(mission: Mission, compact = false): Mission {
  const artifacts = Array.isArray(mission.artifacts) ? mission.artifacts : [];
  for (const art of artifacts) {
    if ((art.format === 'html' || String(art.name || '').toLowerCase().endsWith('.html')) && isValidHtmlContent(art.content)) {
      saveLocalPrototypeHtml(mission.id, art.content);
    }
  }

  return {
    ...mission,
    attachments: stripHeavyAttachments(mission.attachments),
    logs: compact ? (mission.logs || []).slice(-30) : (mission.logs || []).slice(-120),
    versions: compact ? undefined : mission.versions?.slice(-4),
    artifacts: compact
      ? artifacts.map((art) =>
          art.format === 'html' || String(art.name || '').toLowerCase().endsWith('.html')
            ? art
            : { ...art, content: String(art.content || '').slice(0, 12000) }
        )
      : artifacts,
  };
}

export function loadLocalMissions(actorKey: string): Mission[] {
  try {
    const raw = localStorage.getItem(`${MISSIONS_KEY_PREFIX}${actorKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m): m is Mission => Boolean(m && typeof m.id === 'string' && typeof m.goal === 'string'))
      .map(hydrateMissionPrototypeFromCache)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  } catch {
    return [];
  }
}

export function saveLocalMissions(actorKey: string, missions: Mission[]): void {
  const key = `${MISSIONS_KEY_PREFIX}${actorKey}`;
  const bounded = missions.slice(0, 20);
  try {
    const serialized = JSON.stringify(bounded.map((m) => prepareMissionForStorage(m, false)));
    localStorage.setItem(key, serialized);
  } catch {
    // QuotaExceededError or size limit fallback: compact older metadata while retaining latest 15 missions & HTML
    try {
      const compacted = bounded.slice(0, 15).map((m) => prepareMissionForStorage(m, true));
      localStorage.setItem(key, JSON.stringify(compacted));
    } catch {
      try {
        const minimal = bounded.slice(0, 5).map((m) => ({
          ...prepareMissionForStorage(m, true),
          artifacts: (m.artifacts || []).map((a) => ({
            ...a,
            content:
              a.format === 'html' || String(a.name || '').toLowerCase().endsWith('.html')
                ? ''
                : String(a.content || '').slice(0, 3000),
          })),
        }));
        localStorage.setItem(key, JSON.stringify(minimal));
      } catch {
        // Ignore if storage completely locked
      }
    }
  }
}

export function clearLocalMissions(actorKey: string, missionIds?: string[]): void {
  const existing = loadLocalMissions(actorKey);
  const idsToClean = missionIds || existing.map((m) => m.id);
  for (const id of idsToClean) {
    removeLocalPrototypeHtml(id);
  }
  try {
    localStorage.removeItem(`${MISSIONS_KEY_PREFIX}${actorKey}`);
    localStorage.removeItem(`${SELECTION_KEY_PREFIX}${actorKey}`);
  } catch {
    // Ignore storage restriction
  }
}

export function deleteLocalMission(actorKey: string, missionId: string): void {
  removeLocalPrototypeHtml(missionId);
  const remaining = loadLocalMissions(actorKey).filter((m) => m.id !== missionId);
  saveLocalMissions(actorKey, remaining);
  const sel = loadActiveWorkspaceSelection(actorKey);
  if (sel.missionId === missionId) {
    saveActiveWorkspaceSelection(actorKey, null, 'dashboard');
  }
}

export function loadActiveWorkspaceSelection(actorKey: string): ActiveWorkspaceSelection {
  try {
    const raw = localStorage.getItem(`${SELECTION_KEY_PREFIX}${actorKey}`);
    if (!raw) return { missionId: null, activeTab: null };
    const parsed = JSON.parse(raw);
    return {
      missionId: typeof parsed?.missionId === 'string' ? parsed.missionId : null,
      activeTab: typeof parsed?.activeTab === 'string' ? parsed.activeTab : null,
    };
  } catch {
    return { missionId: null, activeTab: null };
  }
}

export function saveActiveWorkspaceSelection(
  actorKey: string,
  missionId: string | null,
  activeTab: string | null
): void {
  try {
    localStorage.setItem(
      `${SELECTION_KEY_PREFIX}${actorKey}`,
      JSON.stringify({ missionId, activeTab })
    );
  } catch {
    // Ignore storage restriction
  }
}

export function loadFollowUpQueue(actorKey: string): FollowUpQueueItem[] {
  try {
    const raw = localStorage.getItem(`${FOLLOWUP_KEY_PREFIX}${actorKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FollowUpQueueItem =>
        Boolean(item && typeof item.id === 'string' && typeof item.goal === 'string')
    );
  } catch {
    return [];
  }
}

function saveFollowUpQueue(actorKey: string, items: FollowUpQueueItem[]): void {
  try {
    localStorage.setItem(
      `${FOLLOWUP_KEY_PREFIX}${actorKey}`,
      JSON.stringify(items.slice(0, 25))
    );
  } catch {
    // Ignore storage restriction
  }
}

export function enqueueFollowUpItem(
  actorKey: string,
  item: Omit<FollowUpQueueItem, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): FollowUpQueueItem[] {
  const existing = loadFollowUpQueue(actorKey);
  const normGoal = item.goal.trim().replace(/\s+/g, ' ').toLowerCase();
  const now = Date.now();

  // Deduplicate identical goal queued within the last 2 minutes (or linked to same missionId)
  const filtered = existing.filter((entry) => {
    if (item.missionId && entry.missionId === item.missionId) return false;
    const entryNorm = entry.goal.trim().replace(/\s+/g, ' ').toLowerCase();
    const ageMs = now - new Date(entry.createdAt).getTime();
    if (entryNorm === normGoal && ageMs < 120_000) return false;
    return true;
  });

  const nextItem: FollowUpQueueItem = {
    id: item.id || `followup-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    goal: item.goal,
    persona: item.persona || 'Apex Growth',
    executionDepth: item.executionDepth || 'Standard DAG',
    targetDeadline: item.targetDeadline || 'Immediate / Real-time',
    demoMode: item.demoMode,
    businessProfile: item.businessProfile,
    attachmentNames: item.attachmentNames,
    missionId: item.missionId,
    reason:
      item.reason ||
      'Automated AI processing was temporarily unavailable when this request was submitted.',
    createdAt: item.createdAt || new Date(now).toISOString(),
  };

  const next = [nextItem, ...filtered].slice(0, 25);
  saveFollowUpQueue(actorKey, next);
  return next;
}

export function removeFollowUpItem(actorKey: string, id: string): FollowUpQueueItem[] {
  const next = loadFollowUpQueue(actorKey).filter((item) => item.id !== id);
  saveFollowUpQueue(actorKey, next);
  return next;
}

export function clearFollowUpQueue(actorKey: string): void {
  try {
    localStorage.removeItem(`${FOLLOWUP_KEY_PREFIX}${actorKey}`);
  } catch {
    // Ignore storage restriction
  }
}

export function getSimulateAiOffline(): boolean {
  try {
    return localStorage.getItem(SIMULATE_AI_OFFLINE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSimulateAiOffline(enabled: boolean): void {
  try {
    localStorage.setItem(SIMULATE_AI_OFFLINE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage restriction
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_OFFLINE_CHANGE_EVENT, { detail: enabled }));
  }
}

function missionRichnessScore(m: Mission): number {
  const completedCount = (m.tasks || []).filter(
    (t) => t.status === 'completed' || t.status === 'simulated' || t.status === 'skipped'
  ).length;
  const ver = m.currentVersion || 1;
  const hasReport = m.report ? 1000 : 0;
  const statusWeight =
    m.status === 'completed'
      ? 500
      : m.status === 'awaiting_approval'
      ? 400
      : m.status === 'awaiting_clarification'
      ? 350
      : m.status === 'executing'
      ? 250
      : 100;
  const artCount = (m.artifacts || []).length * 10;
  const htmlBonus = (m.artifacts || []).some((a) => isValidHtmlContent(a.content)) ? 120 : 0;
  const logsBonus = Math.min(50, (m.logs || []).length);
  return ver * 10000 + hasReport + statusWeight + completedCount * 25 + artCount + htmlBonus + logsBonus;
}

export function mergeMissionLists(primary: Mission[], secondary: Mission[]): Mission[] {
  const byId = new Map<string, Mission>();

  const consider = (candidate: Mission) => {
    const hydrated = hydrateMissionPrototypeFromCache(candidate);
    const existing = byId.get(hydrated.id);
    if (!existing) {
      byId.set(hydrated.id, hydrated);
      return;
    }
    const existingScore = missionRichnessScore(existing);
    const candidateScore = missionRichnessScore(hydrated);
    const winner = candidateScore > existingScore ? hydrated : existing;
    const loser = candidateScore > existingScore ? existing : hydrated;

    // Preserve HTML prototype from whichever copy holds valid HTML
    const winnerHasHtml = (winner.artifacts || []).some((a) => isValidHtmlContent(a.content));
    const loserHtml = !winnerHasHtml
      ? (loser.artifacts || []).find((a) => isValidHtmlContent(a.content))
      : undefined;

    byId.set(
      hydrated.id,
      loserHtml
        ? {
            ...winner,
            artifacts: [
              ...(winner.artifacts || []).filter(
                (a) => a.name.toLowerCase() !== loserHtml.name.toLowerCase()
              ),
              loserHtml,
            ],
          }
        : winner
    );
  };

  for (const m of primary) consider(m);
  for (const m of secondary) consider(m);

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
}

function trimChatMessageForLocal(msg: ChatMessage): ChatMessage | null {
  if (!msg || typeof msg.id !== 'string' || typeof msg.text !== 'string') return null;
  const role = msg.role === 'model' ? 'model' : msg.role === 'user' ? 'user' : null;
  if (!role || !msg.text.trim()) return null;
  return {
    ...msg,
    id: msg.id.slice(0, 128),
    role,
    text: msg.text.slice(0, 12000),
    timestamp: msg.timestamp || new Date().toISOString(),
    groundingSources: Array.isArray(msg.groundingSources)
      ? msg.groundingSources.slice(0, 10)
      : undefined,
    followUpSuggestions: Array.isArray(msg.followUpSuggestions)
      ? msg.followUpSuggestions.slice(0, 6)
      : undefined,
  };
}

export function mergeConversationContexts(
  a?: ConversationContextState,
  b?: ConversationContextState
): ConversationContextState | undefined {
  if (!a) return b;
  if (!b) return a;
  const aTime = Date.parse(a.updatedAt || '') || 0;
  const bTime = Date.parse(b.updatedAt || '') || 0;
  const primary = bTime > aTime || (bTime === aTime && (b.turnCount || 0) >= (a.turnCount || 0)) ? b : a;
  const secondary = primary === b ? a : b;

  return {
    ...secondary,
    ...primary,
    userIdentity:
      primary.userIdentity || secondary.userIdentity
        ? { ...(secondary.userIdentity || {}), ...(primary.userIdentity || {}) }
        : undefined,
    adviceMemory:
      primary.adviceMemory || secondary.adviceMemory
        ? {
            ...(secondary.adviceMemory || {}),
            ...(primary.adviceMemory || {}),
            preferences: Array.from(
              new Set([
                ...(secondary.adviceMemory?.preferences || []),
                ...(primary.adviceMemory?.preferences || []),
              ])
            ).slice(0, 12),
            constraints: Array.from(
              new Set([
                ...(secondary.adviceMemory?.constraints || []),
                ...(primary.adviceMemory?.constraints || []),
              ])
            ).slice(0, 12),
          }
        : undefined,
    runningSummary:
      (primary.runningSummary || '').length >= (secondary.runningSummary || '').length
        ? primary.runningSummary
        : secondary.runningSummary,
    turnCount: Math.max(primary.turnCount || 0, secondary.turnCount || 0),
  };
}

export function mergeChatMemoryStates(
  primary: ChatMemoryState,
  secondary: ChatMemoryState
): ChatMemoryState {
  const pCleared = primary.clearedAt ? Date.parse(primary.clearedAt) || 0 : 0;
  const sCleared = secondary.clearedAt ? Date.parse(secondary.clearedAt) || 0 : 0;
  const effectiveClearedEpoch = Math.max(pCleared, sCleared);
  const effectiveClearedAt =
    effectiveClearedEpoch > 0
      ? pCleared >= sCleared
        ? primary.clearedAt
        : secondary.clearedAt
      : undefined;

  const byId = new Map<string, { msg: ChatMessage; order: number }>();
  let orderCounter = 0;

  const consider = (raw: ChatMessage) => {
    const clean = trimChatMessageForLocal(raw);
    if (!clean) return;
    const t = Date.parse(clean.timestamp || '') || 0;
    if (effectiveClearedEpoch > 0 && t > 0 && t <= effectiveClearedEpoch) return;
    const existing = byId.get(clean.id);
    if (!existing) {
      byId.set(clean.id, { msg: clean, order: orderCounter++ });
    } else {
      byId.set(clean.id, {
        msg: {
          ...clean,
          ...existing.msg,
          rating: existing.msg.rating ?? clean.rating,
        },
        order: existing.order,
      });
    }
  };

  for (const m of primary.messages || []) consider(m);
  for (const m of secondary.messages || []) consider(m);

  const mergedMessages = Array.from(byId.values())
    .sort((a, b) => {
      const ta = Date.parse(a.msg.timestamp || '') || 0;
      const tb = Date.parse(b.msg.timestamp || '') || 0;
      if (ta !== tb) return ta - tb;
      return a.order - b.order;
    })
    .map((e) => e.msg)
    .slice(-60);

  const pCtxTime = primary.conversationContext?.updatedAt
    ? Date.parse(primary.conversationContext.updatedAt) || 0
    : 0;
  const sCtxTime = secondary.conversationContext?.updatedAt
    ? Date.parse(secondary.conversationContext.updatedAt) || 0
    : 0;
  const validPrimaryCtx =
    effectiveClearedEpoch > 0 && pCtxTime > 0 && pCtxTime <= effectiveClearedEpoch
      ? undefined
      : primary.conversationContext;
  const validSecondaryCtx =
    effectiveClearedEpoch > 0 && sCtxTime > 0 && sCtxTime <= effectiveClearedEpoch
      ? undefined
      : secondary.conversationContext;

  return {
    messages: mergedMessages,
    conversationContext: mergeConversationContexts(validPrimaryCtx, validSecondaryCtx),
    ...(effectiveClearedAt ? { clearedAt: effectiveClearedAt } : {}),
  };
}

export function loadLocalChatState(actorKey: string): ChatMemoryState {
  try {
    const raw = localStorage.getItem(`${CHAT_STATE_KEY_PREFIX}${actorKey}`);
    if (!raw) return { messages: [] };
    const parsed = JSON.parse(raw);
    const messages = Array.isArray(parsed?.messages)
      ? parsed.messages
          .map(trimChatMessageForLocal)
          .filter((m: ChatMessage | null): m is ChatMessage => Boolean(m))
          .slice(-60)
      : [];
    return {
      messages,
      conversationContext:
        parsed?.conversationContext && typeof parsed.conversationContext === 'object'
          ? parsed.conversationContext
          : undefined,
      clearedAt: typeof parsed?.clearedAt === 'string' ? parsed.clearedAt : undefined,
    };
  } catch {
    return { messages: [] };
  }
}

export function saveLocalChatState(actorKey: string, state: ChatMemoryState): void {
  const key = `${CHAT_STATE_KEY_PREFIX}${actorKey}`;
  const cleanMessages = (state.messages || [])
    .map(trimChatMessageForLocal)
    .filter((m): m is ChatMessage => Boolean(m))
    .slice(-60);
  const payload: ChatMemoryState = {
    messages: cleanMessages,
    ...(state.conversationContext ? { conversationContext: state.conversationContext } : {}),
    ...(state.clearedAt ? { clearedAt: state.clearedAt } : {}),
  };
  try {
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          messages: cleanMessages.slice(-24).map((m) => ({ ...m, text: m.text.slice(0, 4000) })),
          ...(state.conversationContext ? { conversationContext: state.conversationContext } : {}),
          ...(state.clearedAt ? { clearedAt: state.clearedAt } : {}),
        })
      );
    } catch {
      // Ignore if localStorage quota is completely locked
    }
  }
}

export function clearLocalChatState(actorKey: string, clearedAt?: string): void {
  const key = `${CHAT_STATE_KEY_PREFIX}${actorKey}`;
  try {
    if (actorKey !== 'guest' && clearedAt) {
      localStorage.setItem(key, JSON.stringify({ messages: [], clearedAt }));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restriction
  }
}
