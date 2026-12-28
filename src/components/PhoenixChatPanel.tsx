import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Send,
  Globe,
  Trash2,
  ExternalLink,
  AlertCircle,
  Zap,
  User,
  Lock,
  ArrowRight,
  SlidersHorizontal,
  RefreshCw,
  Mic,
  MicOff,
  Wrench,
  FolderOpen,
  Sparkles,
  ClipboardList,
  History,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Check,
  Download,
  FileCode,
} from 'lucide-react';
import {
  ChatFollowUpSuggestion,
  ChatMemoryState,
  ChatMessage,
  ChatRolePreset,
  ConversationContextState,
  Mission,
  ResponseFeedbackRating,
} from '../types/agent';
import { apiFetch, parseApiJson, syncBackendChatState } from '../services/workspaceService';
import {
  loadLocalPrototypeHtml,
  mergeChatMemoryStates,
  saveLocalPrototypeHtml,
} from '../services/localPersistence';
import { buildShareablePrototypeUrl } from '../../shared/prototypeShare';
import { PhoenixEmblem } from './PhoenixEmblem';
import { SourceLabel } from './SourceLabel';
import { ResponseActionBar } from './ResponseActionBar';
import {
  UnboxedProse,
  cleanGroundedProseForDisplay,
  markdownToCleanPlainText,
} from './UnboxedProse';
import { AiDisclaimerFooter } from './AiDisclaimerFooter';
import { toFriendlyChatError } from '../utils/customerMessages';
import {
  SpeechState,
  VoiceInputController,
  createVoiceInputController,
  isVoiceInputSupported,
} from '../utils/speech';

interface PhoenixChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  idToken: string | null;
  actorKey: string;
  isAuthenticated?: boolean;
  persistedChatState?: ChatMemoryState;
  onPersistChatState?: (next: ChatMemoryState) => void;
  onClearChatState?: (clearedAt: string) => void;
  currentMission: Mission | null;
  missions?: Mission[];
  advancedMode?: boolean;
  speechState: SpeechState;
  onSpeak: (responseId: string, text: string, label?: string) => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  onReplaySpeech: (responseId: string, text: string, label?: string) => void;
  onLaunchGoalFromChat?: (goalText: string) => void;
  onExecuteChatSuggestion?: (suggestion: ChatFollowUpSuggestion) => void;
  onPublishSharedPrototype?: (proto: {
    id: string;
    title?: string;
    businessName?: string;
    html: string;
  }) => void;
  onNavigateToMission?: () => void;
}

const ROLE_OPTIONS: Array<{ id: ChatRolePreset; label: string }> = [
  { id: 'strategist', label: 'Execution Strategist' },
  { id: 'researcher', label: 'Search Researcher' },
  { id: 'architect', label: 'Speed & DAG Architect' },
  { id: 'custom', label: 'Custom System Role' },
];

function formatSearchElapsed(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const secs = (ms / 1000).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  return `${secs}s`;
}

function isNonProjectTopicLabel(label?: string | null, conversationalAck?: boolean): boolean {
  if (conversationalAck) return true;
  return /^(personal introduction|greeting|casual greeting|general conversation|live answer)$/i.test(
    String(label || '').trim()
  );
}

function isConversationalGreetingBubble(
  msg: ChatMessage,
  prevUserPrompt: string | null
): boolean {
  if (msg.conversationalAck === true) return true;
  if (msg.searchGrounded || msg.prototypePreview || msg.fallbackUsed) return false;
  if (/^(personal introduction|greeting|casual greeting)$/i.test((msg.topicLabel || '').trim())) {
    return true;
  }
  if (prevUserPrompt) {
    const p = prevUserPrompt.trim();
    const cleaned = p
      .toLowerCase()
      .replace(/[,\s]+\b(?:phoenix|there|friend|assistant|everyone|today)\b(?=[,\s!?.]|$)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      /^(?:hi+|hello+|hey+|yo|greetings|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you(?:\s+doing)?|how'?s\s+it\s+going|what'?s\s+up|sup|nice\s+to\s+meet\s+you|pleased\s+to\s+meet\s+you|thanks?(?:\s+(?:so\s+much|a\s+lot|you|again))?|thank\s+you(?:\s+(?:so\s+much|very\s+much))?|bye|goodbye|see\s+you(?:\s+later)?|take\s+care)[,!?\s.]*$/i.test(
        cleaned
      ) ||
      /\b(?:my\s+name(?:'s|\s+is)|introduc(?:e|ing)\s+myself|nice\s+to\s+meet\s+you|call\s+me|i\s+go\s+by)\b/i.test(
        p
      )
    ) {
      return !/\b(build|create|website|prototype|mission|search|verify|price|cost)\b/i.test(p);
    }
  }
  return false;
}

export const PhoenixChatPanel: React.FC<PhoenixChatPanelProps> = ({
  isOpen,
  onClose,
  idToken,
  actorKey,
  isAuthenticated = false,
  persistedChatState,
  onPersistChatState,
  onClearChatState,
  currentMission,
  missions = [],
  advancedMode = false,
  speechState,
  onSpeak,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onReplaySpeech,
  onLaunchGoalFromChat,
  onExecuteChatSuggestion,
  onPublishSharedPrototype,
  onNavigateToMission,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => persistedChatState?.messages || []
  );
  const [input, setInput] = useState('');
  const [model, setModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>('gemini-3.5-flash-lite');
  const [rolePreset, setRolePreset] = useState<ChatRolePreset>('strategist');
  const [customInstruction, setCustomInstruction] = useState('');
  const [useSearchGrounding, setUseSearchGrounding] = useState(true);
  const [includeMissionContext, setIncludeMissionContext] = useState(true);
  const [showTechControls, setShowTechControls] = useState(false);
  const [isRecentSearchesOpen, setIsRecentSearchesOpen] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [activeStreamingId, setActiveStreamingId] = useState<string | null>(null);
  const [streamingStatus, setStreamingStatus] = useState<string>('PHOENIX is thinking...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedRetryText, setFailedRetryText] = useState<string | null>(null);
  const [canRetryError, setCanRetryError] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [copiedProtoMsgId, setCopiedProtoMsgId] = useState<string | null>(null);
  const [activeTopicLabel, setActiveTopicLabel] = useState<string | null>(() => {
    const lastModelMsg = (persistedChatState?.messages || []).slice().reverse().find((m) => m.role === 'model' && m.topicLabel);
    return lastModelMsg?.topicLabel || null;
  });
  const [pendingNewTopic, setPendingNewTopic] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceCtrlRef = useRef<VoiceInputController | null>(null);
  const conversationContextRef = useRef<ConversationContextState | undefined>(
    persistedChatState?.conversationContext
  );
  const voiceSupported = isVoiceInputSupported();

  useEffect(() => {
    setMessages(persistedChatState?.messages || []);
    conversationContextRef.current = persistedChatState?.conversationContext;
    const lastModelMsg = (persistedChatState?.messages || [])
      .slice()
      .reverse()
      .find((m) => m.role === 'model' && m.topicLabel);
    setActiveTopicLabel(lastModelMsg?.topicLabel || null);
    setPendingNewTopic(false);
    setErrorMsg(null);
  }, [actorKey]);

  useEffect(() => {
    if (isSending || !persistedChatState) return;
    conversationContextRef.current = persistedChatState.conversationContext;
    setMessages((prev) => {
      if (persistedChatState.clearedAt && persistedChatState.messages.length === 0) {
        return [];
      }
      const merged = mergeChatMemoryStates(
        { messages: prev, conversationContext: conversationContextRef.current },
        persistedChatState
      );
      return merged.messages;
    });
  }, [persistedChatState, isSending]);

  useEffect(() => {
    if (isOpen) {
      const frame = requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    } else {
      voiceCtrlRef.current?.stop();
      setIsListeningVoice(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      voiceCtrlRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadHistory = async () => {
      const hasCached = Boolean(persistedChatState?.messages?.length);
      if (!hasCached) {
        setIsLoadingHistory(true);
      }
      try {
        const res = await apiFetch('/api/chat/history', { method: 'GET' }, idToken);
        const data = await parseApiJson<any>(res);
        if (!active) return;
        if (res.ok) {
          const backendState: ChatMemoryState = {
            messages: Array.isArray(data.history) ? data.history : [],
            conversationContext:
              data.conversationContext && typeof data.conversationContext === 'object'
                ? data.conversationContext
                : undefined,
          };
          const fallbackLocal = persistedChatState || { messages: [] };
          const merged = mergeChatMemoryStates(fallbackLocal, backendState);
          conversationContextRef.current = merged.conversationContext;
          setMessages(merged.messages);
          if (!pendingNewTopic) {
            const latestModelMsg = merged.messages
              .slice()
              .reverse()
              .find((m) => m.role === 'model' && m.topicLabel);
            if (
              latestModelMsg?.topicLabel &&
              !isNonProjectTopicLabel(latestModelMsg.topicLabel, latestModelMsg.conversationalAck)
            ) {
              setActiveTopicLabel(latestModelMsg.topicLabel);
            } else {
              setActiveTopicLabel(null);
            }
          }

          // If local/Firestore held conversation that backend lacked (e.g. after server restart or cross-device login), push it up immediately
          if (
            merged.messages.length > backendState.messages.length ||
            (merged.conversationContext && !backendState.conversationContext)
          ) {
            void syncBackendChatState(merged, idToken).catch(() => {});
          }
          if (
            merged.messages.length > (fallbackLocal.messages?.length || 0) ||
            (merged.conversationContext && !fallbackLocal.conversationContext)
          ) {
            onPersistChatState?.(merged);
          }
        } else if (!hasCached) {
          setErrorMsg(toFriendlyChatError(data.error));
        }
      } catch (err: any) {
        if (active && !hasCached) setErrorMsg(toFriendlyChatError(err?.message));
      } finally {
        if (active) setIsLoadingHistory(false);
      }
    };
    void loadHistory();
    return () => {
      active = false;
    };
  }, [isOpen, idToken, actorKey]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  const recentSearches = useMemo(() => {
    interface RecentSearchItem {
      id: string;
      query: string;
      resultCount: number;
      elapsedMs?: number;
      originLabel: string;
      epoch: number;
    }

    const candidates: RecentSearchItem[] = [];

    // 1. Successful search-grounded chat turns
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role !== 'model') continue;
      const sourceCount = Array.isArray(msg.groundingSources) ? msg.groundingSources.length : 0;
      const resultCount =
        typeof msg.searchResultCount === 'number' ? msg.searchResultCount : sourceCount;
      const succeeded = (Boolean(msg.searchGrounded) || resultCount > 0) && !msg.fallbackUsed;
      if (!succeeded) continue;

      let candidateQuery = (msg.searchQuery || msg.rewrittenQuestion || '').trim();
      if (!candidateQuery) {
        for (let j = i - 1; j >= 0; j--) {
          if (messages[j]?.role === 'user' && messages[j].text.trim()) {
            candidateQuery = messages[j].text.trim();
            break;
          }
        }
      }
      if (!candidateQuery) continue;

      const elapsedMs =
        typeof msg.searchElapsedMs === 'number'
          ? msg.searchElapsedMs
          : typeof msg.latencyMs === 'number'
          ? msg.latencyMs
          : undefined;
      const parsedEpoch = Date.parse(msg.timestamp || '');
      candidates.push({
        id: `chat-${msg.id}`,
        query: candidateQuery,
        resultCount,
        elapsedMs,
        originLabel: 'Chat',
        epoch: Number.isFinite(parsedEpoch) ? parsedEpoch : i + 1,
      });
    }

    // 2. Successful mission web_search tool steps
    const allMissions: Mission[] = [];
    const seenMissionIds = new Set<string>();
    if (currentMission) {
      allMissions.push(currentMission);
      seenMissionIds.add(currentMission.id);
    }
    for (const m of missions || []) {
      if (m && !seenMissionIds.has(m.id)) {
        seenMissionIds.add(m.id);
        allMissions.push(m);
      }
    }

    for (const m of allMissions) {
      const tasks = Array.isArray(m.tasks) ? m.tasks : [];
      for (const t of tasks) {
        if ((t.tool || '').toLowerCase() !== 'web_search' || t.status !== 'completed') continue;
        if (t.toolOutput?.isFallback || t.toolOutput?.illustrativeExample) continue;
        const sourceCount = Array.isArray(t.groundingSources)
          ? t.groundingSources.length
          : Array.isArray(t.toolOutput?.groundingSources)
          ? t.toolOutput.groundingSources.length
          : 0;
        const resultCount = Array.isArray(t.toolOutput?.results)
          ? t.toolOutput.results.length
          : sourceCount;
        if (t.toolOutput?.ok !== true && resultCount === 0) continue;

        const q = String(t.toolInput?.query || t.toolOutput?.query || t.title || '').trim();
        if (!q) continue;

        const elapsedMs =
          typeof t.executionTimeMs === 'number'
            ? t.executionTimeMs
            : typeof t.toolOutput?.executionTimeMs === 'number'
            ? t.toolOutput.executionTimeMs
            : undefined;
        const parsedEpoch = Date.parse(t.completedAt || m.startedAt || '');
        candidates.push({
          id: `mission-${m.id}-${t.id}`,
          query: q,
          resultCount,
          elapsedMs,
          originLabel: m.title || 'Mission',
          epoch: Number.isFinite(parsedEpoch) ? parsedEpoch : 0,
        });
      }
    }

    candidates.sort((a, b) => b.epoch - a.epoch);

    const unique: RecentSearchItem[] = [];
    const seenQueries = new Set<string>();
    for (const item of candidates) {
      const norm = item.query.replace(/\s+/g, ' ').trim().toLowerCase();
      if (!norm || seenQueries.has(norm)) continue;
      seenQueries.add(norm);
      unique.push(item);
      if (unique.length >= 5) break;
    }

    return unique;
  }, [messages, missions, currentMission]);

  if (!isOpen) return null;

  const handleClearChat = async () => {
    setErrorMsg(null);
    onStopSpeech();
    const clearedAt = new Date().toISOString();
    try {
      const res = await apiFetch('/api/chat/history', { method: 'DELETE' }, idToken);
      if (res.ok) {
        setMessages([]);
        conversationContextRef.current = undefined;
        onClearChatState?.(clearedAt);
      } else {
        const data = await parseApiJson<any>(res).catch(() => ({}));
        setErrorMsg(toFriendlyChatError(data.error));
      }
    } catch (err: any) {
      setErrorMsg(toFriendlyChatError(err?.message));
    }
  };

  const buildMissionContextString = () => {
    if (!includeMissionContext || !currentMission) return undefined;
    const done = currentMission.tasks.filter((t) => t.status === 'completed').length;
    return [
      `Active Project: ${currentMission.title} (ID: ${currentMission.id})`,
      `Goal: ${currentMission.goal}`,
      `Status: ${currentMission.status} (${done}/${currentMission.tasks.length} steps finished, Version v${currentMission.currentVersion || 1})`,
      currentMission.understanding?.intendedOutcome
        ? `Outcome: ${currentMission.understanding.intendedOutcome}`
        : '',
      currentMission.artifacts.length > 0
        ? `Deliverables: ${currentMission.artifacts.map((a) => a.name).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const buildClientMissionSummaries = () => {
    return (missions || []).slice(0, 12).map((m) => ({
      id: m.id,
      title: m.title,
      goal: m.goal,
      status: m.status,
      progress: m.progress,
      currentVersion: m.currentVersion || 1,
      lastChangeSummary: m.lastChangeSummary,
      startedAt: m.startedAt,
      tasks: (m.tasks || []).map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        tool: t.tool,
        error: t.error,
        expectedArtifact: t.expectedArtifact,
      })),
      artifacts: (m.artifacts || []).map((a) => ({
        name: a.name,
        format: a.format,
      })),
      report: m.report
        ? {
            overallMissionStatus: m.report.overallMissionStatus,
            satisfactionScore: m.report.satisfactionScore,
            executiveSummary: m.report.executiveSummary,
          }
        : undefined,
    }));
  };

  const sendPrompt = async (promptText: string, options?: { forceSearch?: boolean }) => {
    const trimmed = promptText.trim();
    if (!trimmed || isSending) return;

    const effectiveUseSearch = options?.forceSearch ? true : useSearchGrounding;
    if (options?.forceSearch && !useSearchGrounding) {
      setUseSearchGrounding(true);
    }

    setErrorMsg(null);
    setFailedRetryText(null);
    setCanRetryError(false);
    setIsRecentSearchesOpen(false);
    setIsSending(true);
    setStreamingStatus('PHOENIX is thinking...');
    setInput('');

    const optimisticUserMsg: ChatMessage = {
      id: `opt-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    const tempStreamId = `stream-${Date.now()}`;
    setMessages((prev) => [...prev, optimisticUserMsg]);

    const applyCompletedPayload = (data: any) => {
      setActiveStreamingId(null);
      setPendingNewTopic(false);
      setActiveTopicLabel(
        isNonProjectTopicLabel(data.topicLabel, data.conversationalAck)
          ? null
          : data.topicLabel || null
      );
      if (data.conversationContext && typeof data.conversationContext === 'object') {
        conversationContextRef.current = data.conversationContext;
      }

      let preparedPreview: ChatMessage['prototypePreview'] | undefined;
      if (data.prototypePreview && typeof data.prototypePreview === 'object' && data.prototypePreview.missionId) {
        const pv = data.prototypePreview;
        const inlineHtml = typeof pv.html === 'string' && pv.html.trim().length >= 120 ? pv.html : undefined;
        if (inlineHtml) {
          saveLocalPrototypeHtml(pv.missionId, inlineHtml);
          onPublishSharedPrototype?.({
            id: pv.missionId,
            title: pv.title,
            businessName: pv.businessName,
            html: inlineHtml,
          });
        }
        const resolvedUrl =
          inlineHtml
            ? buildShareablePrototypeUrl(pv.missionId, inlineHtml)
            : pv.previewUrl || buildShareablePrototypeUrl(pv.missionId, loadLocalPrototypeHtml(pv.missionId));
        preparedPreview = {
          missionId: pv.missionId,
          title: pv.title || 'Starter Website Prototype',
          businessName: pv.businessName || pv.title || 'Starter Business',
          fileName: pv.fileName || 'starter_website_prototype.html',
          previewUrl: resolvedUrl,
        };
      }

      if (Array.isArray(data.history)) {
        const nextHistory: ChatMessage[] = data.history;
        if (nextHistory.length > 0) {
          const lastIdx = nextHistory.length - 1;
          nextHistory[lastIdx] = {
            ...nextHistory[lastIdx],
            searchGrounded: Boolean(data.searchGrounded),
            searchQuery: data.searchGrounded && data.searchQuery ? data.searchQuery : undefined,
            searchElapsedMs:
              data.searchGrounded && typeof data.searchElapsedMs === 'number'
                ? data.searchElapsedMs
                : undefined,
            searchResultCount:
              data.searchGrounded && typeof data.searchResultCount === 'number'
                ? data.searchResultCount
                : undefined,
            groundingSources:
              data.searchGrounded && Array.isArray(data.groundingSources)
                ? data.groundingSources
                : [],
            followUpSuggestions: Array.isArray(data.followUpSuggestions)
              ? data.followUpSuggestions
              : [],
            ...(data.searchFallbackNotice ? { searchFallbackNotice: data.searchFallbackNotice } : {}),
            ...(data.sourceLabel ? { sourceLabel: data.sourceLabel } : {}),
            ...(typeof data.conversationalAck === 'boolean'
              ? { conversationalAck: data.conversationalAck }
              : {}),
            ...(typeof data.fallbackUsed === 'boolean' ? { fallbackUsed: data.fallbackUsed } : {}),
            ...(typeof data.canRetry === 'boolean' ? { canRetry: data.canRetry } : {}),
            ...(preparedPreview ? { prototypePreview: preparedPreview } : {}),
          };
        }
        setMessages(nextHistory);
        onPersistChatState?.({
          messages: nextHistory,
          conversationContext: conversationContextRef.current,
        });
      } else {
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempStreamId);
          const nextHistory: ChatMessage[] = [
            ...withoutTemp,
            {
              id: `m-${Date.now()}`,
              role: 'model',
              text: data.reply,
              timestamp: new Date().toISOString(),
              model: data.modelUsed,
              latencyMs: data.latencyMs,
              searchGrounded: data.searchGrounded,
              searchQuery: data.searchQuery,
              searchElapsedMs: data.searchElapsedMs,
              searchResultCount: data.searchResultCount,
              searchFallbackNotice: data.searchFallbackNotice,
              groundingSources: data.groundingSources,
              intent: data.intent,
              topicRelation: data.topicRelation,
              topicLabel: data.topicLabel,
              useMissionContext: data.useMissionContext,
              referencedMissionId: data.referencedMissionId,
              followUpSuggestions: data.followUpSuggestions,
              fallbackUsed: data.fallbackUsed,
              canRetry: data.canRetry,
              conversationalAck: data.conversationalAck,
              sourceLabel: data.aiUnavailable ? 'System check' : data.sourceLabel,
              ...(preparedPreview ? { prototypePreview: preparedPreview } : {}),
            },
          ];
          onPersistChatState?.({
            messages: nextHistory,
            conversationContext: conversationContextRef.current,
          });
          return nextHistory;
        });
      }

      if (
        typeof data.launchMissionGoal === 'string' &&
        data.launchMissionGoal.trim() &&
        onLaunchGoalFromChat
      ) {
        setTimeout(() => {
          onLaunchGoalFromChat(data.launchMissionGoal);
        }, 350);
      }
    };

    try {
      const effectiveModel = options?.forceSearch ? 'gemini-4-hydrogen' : model;
      const res = await apiFetch(
        '/api/chat-stream',
        {
          method: 'POST',
          body: JSON.stringify({
            message: trimmed,
            model: effectiveModel,
            systemPreset: rolePreset,
            customInstruction: rolePreset === 'custom' ? customInstruction : undefined,
            useSearchGrounding: effectiveUseSearch,
            forceSearch: options?.forceSearch ? true : undefined,
            missionContext: pendingNewTopic ? undefined : buildMissionContextString(),
            activeMissionId: pendingNewTopic ? undefined : currentMission?.id,
            clientMissionSummaries: buildClientMissionSummaries(),
            newTopic: pendingNewTopic,
          }),
        },
        idToken
      );

      if (!res.ok) {
        const data = await parseApiJson<any>(res).catch(() => ({}));
        setErrorMsg(toFriendlyChatError(data.error));
        setCanRetryError(data.safeToRetry !== false && res.status !== 401 && res.status !== 403);
        setFailedRetryText(trimmed);
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id && m.id !== tempStreamId));
        setInput(trimmed);
        return;
      }

      const contentType = res.headers.get('content-type') || '';
      if (res.body && /ndjson/i.test(contentType)) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let doneReceived = false;

        const processLine = (line: string) => {
          const cleanLine = line.trim();
          if (!cleanLine) return;
          let evt: any;
          try {
            evt = JSON.parse(cleanLine);
          } catch {
            return;
          }
          if (evt.type === 'status' && typeof evt.message === 'string') {
            setStreamingStatus(evt.message);
          } else if (evt.type === 'reset') {
            accumulated = '';
            setMessages((prev) =>
              prev.map((m) => (m.id === tempStreamId ? { ...m, text: '' } : m))
            );
          } else if (evt.type === 'chunk' && typeof evt.delta === 'string') {
            accumulated += evt.delta;
            setActiveStreamingId(tempStreamId);
            setMessages((prev) => {
              const exists = prev.some((m) => m.id === tempStreamId);
              if (exists) {
                return prev.map((m) => (m.id === tempStreamId ? { ...m, text: accumulated } : m));
              }
              return [
                ...prev,
                {
                  id: tempStreamId,
                  role: 'model',
                  text: accumulated,
                  timestamp: new Date().toISOString(),
                },
              ];
            });
          } else if (evt.type === 'done') {
            doneReceived = true;
            applyCompletedPayload(evt);
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Chat stream interrupted');
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (value) {
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
              processLine(line);
            }
          }
          if (done) break;
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          processLine(buffer);
        }

        if (!doneReceived && accumulated.trim()) {
          applyCompletedPayload({
            reply: accumulated,
            modelUsed: effectiveModel,
            searchGrounded: false,
            groundingSources: [],
          });
        }
      } else {
        const data = await parseApiJson<any>(res);
        applyCompletedPayload(data);
      }
    } catch (err: any) {
      setActiveStreamingId(null);
      setErrorMsg(toFriendlyChatError(err?.message));
      setCanRetryError(true);
      setFailedRetryText(trimmed);
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id && m.id !== tempStreamId));
      setInput(trimmed);
    } finally {
      setActiveStreamingId(null);
      setIsSending(false);
    }
  };

  const handleRateMessage = async (
    messageId: string,
    rating: ResponseFeedbackRating | null
  ) => {
    const optimistic = messages.map((m) => (m.id === messageId ? { ...m, rating } : m));
    setMessages(optimistic);
    onPersistChatState?.({
      messages: optimistic,
      conversationContext: conversationContextRef.current,
    });
    try {
      const res = await apiFetch(
        '/api/chat/feedback',
        {
          method: 'POST',
          body: JSON.stringify({ messageId, rating }),
        },
        idToken
      );
      if (res.ok) {
        const data = await parseApiJson<any>(res).catch(() => ({}));
        if (Array.isArray(data.history)) {
          if (data.conversationContext && typeof data.conversationContext === 'object') {
            conversationContextRef.current = data.conversationContext;
          }
          setMessages(data.history);
          onPersistChatState?.({
            messages: data.history,
            conversationContext: conversationContextRef.current,
          });
        }
      }
    } catch {
      // Keep local selection silently without exposing backend errors
    }
  };

  const handleToggleVoice = () => {
    if (!voiceSupported) return;
    if (isListeningVoice) {
      voiceCtrlRef.current?.stop();
      setIsListeningVoice(false);
      return;
    }
    const ctrl = createVoiceInputController({
      onTranscript: (text, isFinal) => {
        if (isFinal) {
          setInput((prev) => (prev ? `${prev.trim()} ${text}` : text));
        }
      },
      onStatusChange: (st) => {
        setIsListeningVoice(st === 'listening');
      },
      onError: (msg) => {
        setErrorMsg(msg);
        setIsListeningVoice(false);
      },
    });
    voiceCtrlRef.current = ctrl;
    ctrl.start();
  };

  const handleSuggestionClick = (suggestion: ChatFollowUpSuggestion) => {
    if (suggestion.kind === 'prompt' && suggestion.prompt) {
      void sendPrompt(suggestion.prompt);
      return;
    }
    if (onExecuteChatSuggestion) {
      onExecuteChatSuggestion(suggestion);
      return;
    }
    if (
      (suggestion.kind === 'new_mission' || suggestion.kind === 'open_interview') &&
      onLaunchGoalFromChat &&
      suggestion.prompt
    ) {
      onClose();
      onLaunchGoalFromChat(suggestion.prompt);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await sendPrompt(input);
  };

  const starterPrompts =
    missions.length > 0
      ? [
          `What happened on my latest mission "${missions[0].title}"?`,
          'Help me plan pricing tiers in USD for a starter offer',
          'How can I improve my generated website before sharing it?',
        ]
      : [
          'Help me brainstorm a small business idea under $200',
          'What should I include on a starter website for my business?',
          'How does PHOENIX work step by step?',
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-neutral-950/35 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border-l border-neutral-200 h-full max-h-[100dvh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <PhoenixEmblem size="sm" surface="light" mood={isSending ? 'active' : 'idle'} />
            <div className="min-w-0">
              <h3 className="font-editorial font-bold text-sm sm:text-base text-neutral-950 truncate">
                Chat with PHOENIX
              </h3>
              <p className="text-xs text-neutral-500 truncate">
                {currentMission
                  ? `Connected to: ${currentMission.title}`
                  : missions.length > 0
                  ? `Aware of ${missions.length} saved mission${missions.length === 1 ? '' : 's'}`
                  : 'Ask questions, review previous work, or plan updates'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (onNavigateToMission) {
                  onNavigateToMission();
                } else {
                  onClose();
                }
              }}
              className="min-h-[38px] px-2.5 sm:px-3 rounded-lg text-xs font-medium border border-[#C89B2B]/45 bg-[#C89B2B]/10 text-[#8B6608] hover:bg-[#C89B2B]/20 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              title={currentMission ? 'Return to active mission workspace' : 'Go to mission workspace'}
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>{currentMission ? 'Back to Mission' : 'Mission Workspace'}</span>
            </button>
            {advancedMode && (
              <button
                type="button"
                onClick={() => setShowTechControls((v) => !v)}
                className={`min-h-[38px] px-2.5 rounded-lg text-xs font-mono border flex items-center gap-1 cursor-pointer ${
                  showTechControls
                    ? 'bg-[#C89B2B]/12 border-[#C89B2B]/60 text-[#8B6608]'
                    : 'text-neutral-600 border-neutral-200 hover:text-neutral-950 hover:bg-neutral-50'
                }`}
                title="Toggle model and prompt settings"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Settings</span>
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                className="min-h-[38px] px-2.5 rounded-lg text-xs text-neutral-500 hover:text-rose-700 hover:bg-rose-50 border border-neutral-200 flex items-center gap-1 cursor-pointer"
                title="Clear conversation history"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] p-2 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 cursor-pointer flex items-center justify-center"
              aria-label="Close chat"
              title="Close chat (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Context & Live Web Search Strip */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-1.5 text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useSearchGrounding}
                onChange={(e) => setUseSearchGrounding(e.target.checked)}
                className="accent-[#B48418] rounded"
              />
              <Globe className="w-3.5 h-3.5 text-[#B48418]" />
              <span>Include live web search</span>
            </label>

            {currentMission && (
              <label className="flex items-center gap-1.5 text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMissionContext}
                  onChange={(e) => setIncludeMissionContext(e.target.checked)}
                  className="accent-[#B48418] rounded"
                />
                <span>Reference active mission</span>
              </label>
            )}
          </div>

          <span className="text-[11px] text-neutral-500">
            {isAuthenticated
              ? 'Saved across logins · Remembered automatically'
              : "Guest session · Won't auto-start missions"}
          </span>
        </div>

        {/* Recent Searches Section (Collapsed by default, compact toggle bar) */}
        {recentSearches.length > 0 && (
          <section
            aria-label="Recent Searches"
            className="shrink-0 px-4 sm:px-5 py-2 bg-neutral-50/70 border-b border-neutral-200"
          >
            <button
              type="button"
              onClick={() => setIsRecentSearchesOpen((v) => !v)}
              aria-expanded={isRecentSearchesOpen}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer py-0.5 rounded hover:bg-neutral-200/40 transition-colors"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-neutral-800">
                <History className="w-3.5 h-3.5 text-[#B48418] shrink-0" />
                <span>Recent Searches</span>
                <span className="text-[11px] font-mono text-neutral-500 tabular-nums">
                  ({recentSearches.length}/5)
                </span>
              </div>
              <span className="text-[11px] text-neutral-500 inline-flex items-center gap-1">
                <span>{isRecentSearchesOpen ? 'Hide' : 'Show'}</span>
                {isRecentSearchesOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            </button>

            {isRecentSearchesOpen && (
              <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {recentSearches.map((item) => {
                  const elapsedLabel = formatSearchElapsed(item.elapsedMs);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isSending}
                      onClick={() => void sendPrompt(item.query, { forceSearch: true })}
                      title={`Re-run investigation: ${item.query}`}
                      className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg bg-white hover:bg-amber-50/50 border border-neutral-200 hover:border-[#C89B2B]/60 text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed group"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Globe className="w-3 h-3 text-[#B48418] shrink-0" />
                          <span className="text-xs text-neutral-900 font-medium truncate">
                            {item.query}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[18px] text-[11px] text-neutral-500">
                          <span className="truncate max-w-[130px]">{item.originLabel}</span>
                          <span aria-hidden="true" className="text-neutral-300">
                            ·
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              item.resultCount > 0 ? 'text-emerald-700 font-medium' : 'text-neutral-500'
                            }`}
                            title="Number of results retrieved"
                          >
                            {item.resultCount} {item.resultCount === 1 ? 'result' : 'results'}
                          </span>
                          {elapsedLabel && (
                            <>
                              <span aria-hidden="true" className="text-neutral-300">
                                ·
                              </span>
                              <span
                                className="inline-flex items-center gap-1 font-mono text-neutral-600 tabular-nums"
                                title="Time elapsed"
                              >
                                <Clock className="w-2.5 h-2.5 text-neutral-400 shrink-0" />
                                <span>{elapsedLabel}</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-medium text-[#8B6608] group-hover:text-neutral-950 pl-1">
                        <RefreshCw className="w-3 h-3" />
                        <span>Re-run</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {advancedMode && showTechControls && (
          <div className="shrink-0 px-5 py-3 bg-neutral-50 border-b border-neutral-200 space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-mono uppercase text-neutral-500 block mb-1">
                  Free-Tier Model
                </label>
                <select
                  value={model}
                  onChange={(e) =>
                    setModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite')
                  }
                  className="w-full bg-white border border-neutral-300 rounded-lg px-2.5 py-1.5 text-xs font-mono text-neutral-900"
                >
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (Fast)</option>
                  <option value="gemini-4-hydrogen">Gemini 4 Flash (General + Search)</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-neutral-500 block mb-1">
                  Assistant Role
                </label>
                <select
                  value={rolePreset}
                  onChange={(e) => setRolePreset(e.target.value as ChatRolePreset)}
                  className="w-full bg-white border border-neutral-300 rounded-lg px-2.5 py-1.5 text-xs font-mono text-neutral-900"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {rolePreset === 'custom' && (
              <textarea
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                rows={2}
                placeholder="Enter custom system instruction..."
                className="w-full bg-white border border-neutral-300 rounded-lg px-3 py-2 text-xs text-neutral-900 resize-none"
              />
            )}
            <span className="text-[10px] font-mono text-neutral-500 flex items-center gap-1">
              <Lock className="w-3 h-3" /> Free-tier routing active
            </span>
          </div>
        )}

        {/* Message List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5 bg-white">
          {activeTopicLabel && (
            <div className="mb-3 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200/90 flex items-center justify-between text-xs font-medium text-amber-950 shadow-xs">
              <div className="flex items-center gap-2 truncate">
                <Sparkles className="w-4 h-4 text-[#C89B2B] shrink-0" />
                <span className="truncate">Active Topic: <strong className="font-semibold">{activeTopicLabel}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTopicLabel(null);
                  setPendingNewTopic(true);
                  conversationContextRef.current = undefined;
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 transition-colors text-[11px] font-semibold shrink-0 cursor-pointer"
              >
                New topic
              </button>
            </div>
          )}
          {!activeTopicLabel && pendingNewTopic && (
            <div className="mb-3 px-3.5 py-2 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-between text-xs text-neutral-700">
              <span>Ready for a new topic (saved history remains intact).</span>
              <button
                type="button"
                onClick={() => setPendingNewTopic(false)}
                className="text-[11px] font-medium text-neutral-600 hover:text-neutral-900 underline cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
          {isLoadingHistory ? (
            <div className="py-12 text-center text-xs text-neutral-500">
              Loading your conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-4 max-w-md mx-auto">
              <div className="flex justify-center">
                <PhoenixEmblem size="lg" surface="light" mood="idle" />
              </div>
              <h4 className="font-editorial font-bold text-lg text-neutral-950">
                How can PHOENIX help today?
              </h4>
              <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
                Ask questions, explore ideas, check on previous missions, or tell me what you&apos;d like to improve.
              </p>
              <div className="flex flex-col gap-2 pt-1">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendPrompt(prompt)}
                    className="min-h-[42px] px-3.5 py-2.5 rounded-xl bg-neutral-50 hover:bg-white border border-neutral-200 hover:border-[#C89B2B]/70 text-xs font-medium text-neutral-800 cursor-pointer text-left transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, msgIdx) => {
              const isUser = msg.role === 'user';
              let previousUserPrompt: string | null = null;
              if (!isUser) {
                for (let j = msgIdx - 1; j >= 0; j--) {
                  if (messages[j]?.role === 'user' && messages[j].text.trim()) {
                    previousUserPrompt = messages[j].text.trim();
                    break;
                  }
                }
              }
              const isMsgStreaming = !isUser && msg.id === activeStreamingId;
              const isGreetingBubble =
                !isUser && !isMsgStreaming && isConversationalGreetingBubble(msg, previousUserPrompt);
              const displayBody = isUser
                ? msg.text
                : cleanGroundedProseForDisplay(msg.text, {
                    stripUrls: Boolean(msg.searchGrounded),
                    stripSourceSections: true,
                  });
              const plainActionText = isUser ? msg.text : markdownToCleanPlainText(displayBody || msg.text);
              const safeSources = Array.isArray(msg.groundingSources)
                ? msg.groundingSources.filter((s) => /^https?:\/\//i.test(s?.uri || ''))
                : [];
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                    {isUser ? (
                      <>
                        <span className="font-medium text-neutral-700">You</span>
                        <User className="w-3 h-3 text-neutral-500" />
                      </>
                    ) : (
                      <>
                        {isGreetingBubble && (
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#C89B2B]" aria-hidden="true" />
                        )}
                        <span className="text-[#8B6608] font-semibold">PHOENIX</span>
                        {!isMsgStreaming && !isGreetingBubble && (
                          <SourceLabel
                            kind={
                              msg.sourceLabel ||
                              (msg.searchGrounded ? 'Verified information' : 'AI-generated draft')
                            }
                            surface="light"
                            compact
                          />
                        )}
                        {advancedMode && msg.model && (
                          <span className="px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200 text-[10px] font-mono text-neutral-600">
                            {msg.model}
                          </span>
                        )}
                        {advancedMode && typeof msg.latencyMs === 'number' && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-700 tabular-nums">
                            <Zap className="w-2.5 h-2.5" />
                            {msg.latencyMs}ms
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {isUser ? (
                    <div className="max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap bg-neutral-950 text-white shadow-xs">
                      {msg.text}
                    </div>
                  ) : isGreetingBubble ? (
                    <div className="max-w-[92%] sm:max-w-[84%] space-y-1.5">
                      <div className="rounded-2xl rounded-tl-sm border border-[#E7DEC4] bg-[#FCF9F0] px-4 py-3 text-neutral-900 shadow-xs">
                        <UnboxedProse content={displayBody || msg.text} isStreaming={false} />
                      </div>
                      <div className="opacity-85 hover:opacity-100 transition-opacity">
                        <ResponseActionBar
                          responseId={msg.id}
                          missionId={msg.referencedMissionId || currentMission?.id || 'chat'}
                          label="PHOENIX Greeting"
                          textToCopy={plainActionText}
                          currentRating={msg.rating ?? null}
                          onRate={(respId, rating) => void handleRateMessage(respId, rating)}
                          speechState={speechState}
                          disabled={isSending}
                          borderless
                          onSpeak={(respId, _text, label) => onSpeak(respId, plainActionText, label)}
                          onPauseSpeech={onPauseSpeech}
                          onResumeSpeech={onResumeSpeech}
                          onStopSpeech={onStopSpeech}
                          onReplaySpeech={(respId, _text, label) =>
                            onReplaySpeech(respId, plainActionText, label)
                          }
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="w-full space-y-3 py-0.5">
                      <UnboxedProse content={displayBody || msg.text} isStreaming={isMsgStreaming} />

                      {msg.searchFallbackNotice && (
                        <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                          {msg.searchFallbackNotice}
                        </div>
                      )}

                      {safeSources.length > 0 && (
                        <div className="pt-2 border-t border-neutral-200/80 space-y-1.5 text-xs text-neutral-600">
                          <div className="flex items-center gap-1.5 font-medium text-neutral-700">
                            <Globe className="w-3.5 h-3.5 text-[#B48418]" />
                            <span>Sources</span>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                            {safeSources.map((src, idx) => (
                              <a
                                key={`${src.uri}-${idx}`}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#8B6608] hover:text-neutral-950 underline underline-offset-2 inline-flex items-center gap-1"
                              >
                                <span className="truncate max-w-[240px]">
                                  {src.title && !/^https?:\/\//i.test(src.title.trim())
                                    ? src.title
                                    : 'Source'}
                                </span>
                                {src.date && (
                                  <span className="text-[10px] font-mono text-neutral-500 shrink-0 tabular-nums no-underline">
                                    ({src.date})
                                  </span>
                                )}
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {!isMsgStreaming && msg.prototypePreview && (() => {
                        const pv = msg.prototypePreview;
                        const cachedHtml = pv.html || loadLocalPrototypeHtml(pv.missionId);
                        const shareUrl =
                          cachedHtml
                            ? buildShareablePrototypeUrl(pv.missionId, cachedHtml)
                            : pv.previewUrl || buildShareablePrototypeUrl(pv.missionId);
                        const fileName = pv.fileName || 'starter_website_prototype.html';
                        const isCopied = copiedProtoMsgId === msg.id;

                        const handleCopyLink = async () => {
                          try {
                            await navigator.clipboard.writeText(shareUrl);
                            setCopiedProtoMsgId(msg.id);
                            setTimeout(() => setCopiedProtoMsgId((prev) => (prev === msg.id ? null : prev)), 2000);
                          } catch {}
                        };

                        const handleDownloadHtml = async () => {
                          try {
                            let htmlToSave = cachedHtml;
                            if (!htmlToSave) {
                              const resp = await fetch(`/prototype/${encodeURIComponent(pv.missionId)}`);
                              if (resp.ok) htmlToSave = await resp.text();
                            }
                            if (!htmlToSave) return;
                            const blob = new Blob([htmlToSave], { type: 'text/html' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = fileName;
                            a.click();
                            URL.revokeObjectURL(url);
                          } catch {}
                        };

                        return (
                          <div className="rounded-xl border border-[#C89B2B]/40 bg-amber-50/45 p-3.5 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="p-1.5 rounded-lg bg-[#C89B2B]/15 border border-[#C89B2B]/35 text-[#8B6608] shrink-0">
                                  <FileCode className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-neutral-950 truncate">
                                    {pv.businessName || pv.title} — Branded Starter Website
                                  </div>
                                  <div className="text-[11px] font-mono text-neutral-600 truncate">
                                    {fileName} · Shareable prototype preview
                                  </div>
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={shareUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0A0A0A] hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                              >
                                <ExternalLink className="w-3.5 h-3.5 text-[#DFBE4C]" />
                                <span>Open Preview</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => void handleCopyLink()}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-emerald-700">Link Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5 text-neutral-500" />
                                    <span>Copy Link</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadHtml()}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 text-[#B48418]" />
                                <span>Download HTML</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      {!isMsgStreaming && (
                        <ResponseActionBar
                          responseId={msg.id}
                          missionId={msg.referencedMissionId || currentMission?.id || 'chat'}
                          label="PHOENIX Chat Reply"
                          textToCopy={plainActionText}
                          currentRating={msg.rating ?? null}
                          onRate={(respId, rating) => void handleRateMessage(respId, rating)}
                          speechState={speechState}
                          disabled={isSending || isMsgStreaming}
                          onSpeak={(respId, _text, label) => onSpeak(respId, plainActionText, label)}
                          onPauseSpeech={onPauseSpeech}
                          onResumeSpeech={onResumeSpeech}
                          onStopSpeech={onStopSpeech}
                          onReplaySpeech={(respId, _text, label) =>
                            onReplaySpeech(respId, plainActionText, label)
                          }
                        />
                      )}

                      {!isMsgStreaming && msg.topicRelation === 'refers_to_saved_mission' && (currentMission || (missions && missions.length > 0)) && (
                        <div className="mt-2.5 pt-2.5 border-t border-amber-200/80 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-amber-800 flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-[#C89B2B]" />
                            <span>Refers to saved mission</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const targetMissionId =
                                msg.referencedMissionId || currentMission?.id || missions[0]?.id;
                              const changeReq =
                                previousUserPrompt || msg.rewrittenQuestion || msg.text;
                              if (onExecuteChatSuggestion && targetMissionId) {
                                onExecuteChatSuggestion({
                                  id: `apply-change-${msg.id}`,
                                  label: 'Apply this change to mission',
                                  kind: 'improve_mission',
                                  missionId: targetMissionId,
                                  changeRequest: changeReq,
                                });
                              } else {
                                onNavigateToMission?.();
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-[#C89B2B] text-white hover:bg-[#A67822] text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            <span>Apply this change to mission</span>
                          </button>
                        </div>
                      )}

                      {!isMsgStreaming && msg.model === 'local-strategist' && msg.fallbackUsed && msg.canRetry && previousUserPrompt && (
                        <div className="pt-2 border-t border-neutral-200 flex items-center justify-end">
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() => void sendPrompt(previousUserPrompt!)}
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-900 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            <RefreshCw className="w-3 h-3 text-[#B48418]" />
                            <span>Try again with live AI</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Contextual Follow-Up Actions */}
                  {!isUser &&
                    !isMsgStreaming &&
                    !isGreetingBubble &&
                    Array.isArray(msg.followUpSuggestions) &&
                    (() => {
                      const visibleSuggestions = msg.followUpSuggestions.filter((sug) => {
                        const isMissionAction =
                          sug.kind === 'open_mission' ||
                          sug.kind === 'continue_mission' ||
                          sug.kind === 'improve_mission' ||
                          sug.kind === 'fix_mission' ||
                          /^(continue|open|fix)\s+["']/i.test(sug.label) ||
                          /apply\s+(?:this\s+change|my\s+details)\s+to/i.test(sug.label);
                        if (isMissionAction) {
                          return msg.topicRelation === 'refers_to_saved_mission';
                        }
                        return true;
                      });
                      if (visibleSuggestions.length === 0) return null;
                      return (
                        <div className="flex flex-wrap gap-1.5 max-w-[96%] pt-0.5">
                          {visibleSuggestions.map((sug) => (
                            <button
                              key={sug.id}
                              type="button"
                              onClick={() => handleSuggestionClick(sug)}
                              className={`px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                                sug.kind === 'prompt'
                                  ? 'bg-white hover:bg-neutral-50 border-neutral-200 text-neutral-700 hover:border-[#C89B2B]/60'
                                  : 'bg-[#C89B2B]/10 hover:bg-[#C89B2B]/20 border-[#C89B2B]/40 text-[#7A5907]'
                              }`}
                            >
                              {sug.kind === 'open_mission' ? (
                                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                              ) : sug.kind === 'fix_mission' ? (
                                <Wrench className="w-3.5 h-3.5 shrink-0" />
                              ) : sug.kind === 'open_interview' ? (
                                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                              ) : sug.kind === 'new_mission' ? (
                                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{sug.label}</span>
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                </div>
              );
            })
          )}

          {isSending && !activeStreamingId && (
            <div className="flex items-center gap-2 text-xs text-neutral-700 py-2">
              <div className="w-3.5 h-3.5 border-2 border-[#C89B2B] border-t-transparent rounded-full animate-spin" />
              <span>{streamingStatus}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="shrink-0 mx-5 mb-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {canRetryError && failedRetryText && (
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => void sendPrompt(failedRetryText)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setFailedRetryText(null);
                }}
                className="text-rose-700 hover:text-rose-950 text-xs cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="shrink-0 px-4 pt-3 pb-2 border-t border-neutral-200 bg-white flex items-end gap-2"
        >
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={2}
            placeholder="Ask a question, discuss a past mission, or plan an update..."
            className="flex-1 min-w-0 bg-neutral-50 border border-neutral-300 focus:border-[#C89B2B] focus:bg-white rounded-xl px-3.5 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none resize-none"
          />
          {voiceSupported && (
            <button
              type="button"
              onClick={handleToggleVoice}
              title={isListeningVoice ? 'Stop voice dictation' : 'Dictate message'}
              className={`min-h-[44px] min-w-[44px] p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center justify-center shrink-0 ${
                isListeningVoice
                  ? 'bg-[#C89B2B]/15 border-[#C89B2B] text-[#8B6608] animate-pulse'
                  : 'bg-white border-neutral-200 text-neutral-600 hover:text-neutral-950 hover:bg-neutral-50'
              }`}
            >
              {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}
          <button
            type="submit"
            disabled={isSending || !input.trim()}
            className="min-h-[44px] px-4 py-3 rounded-xl bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-300 text-white font-semibold text-xs flex items-center gap-1.5 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4 text-[#D4AF37]" />
            <span>Send</span>
          </button>
        </form>
        <div className="px-4 pb-2.5 pt-0 bg-white shrink-0">
          <AiDisclaimerFooter />
        </div>
      </div>
    </div>
  );
};
