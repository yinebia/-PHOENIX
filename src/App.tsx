/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import confetti from 'canvas-confetti';
import { Activity, ShieldCheck, BookmarkCheck, X } from 'lucide-react';
import { buildShareablePrototypeUrl } from '../shared/prototypeShare';

import {
  BusinessInterviewProfile,
  ChatMemoryState,
  Mission,
  MissionAttachment,
  MissionFocusKey,
  MissionVersion,
  ChatFollowUpSuggestion,
  Task,
  ReasoningTraceEvent,
  ActivityLog,
  Artifact,
  PhoenixStage,
  ResponseFeedbackRating,
  GroundingSource,
  SourceLabelKind,
} from './types/agent';
import { sounds } from './utils/audio';
import { speechController, SpeechState, SpeechQueueItem } from './utils/speech';
import { evaluateMissionCelebration } from './utils/celebration';
import { getWebsitePrototypeArtifact, hasValidWebsitePrototype } from './utils/missionStatus';
import { toFriendlyCustomerError, toFriendlyRecoveryNote } from './utils/customerMessages';
import { BRAND_CONFIG } from './config/brand';
import { useAuth } from './contexts/AuthContext';
import {
  apiFetch,
  clearChatStateInFirestore,
  deleteBackendMission,
  deleteMissionFromFirestore,
  fetchBackendChatState,
  fetchBackendMissions,
  loadChatStateFromFirestore,
  loadUserWorkspaceFromFirestore,
  parseApiJson,
  publishSharedPrototypeToFirestore,
  saveBackendMission,
  saveChatStateToFirestore,
  saveMissionToFirestore,
  syncBackendChatState,
} from './services/workspaceService';
import {
  AI_OFFLINE_CHANGE_EVENT,
  FollowUpQueueItem,
  clearLocalChatState,
  clearLocalMissions,
  deleteLocalMission,
  enqueueFollowUpItem,
  getActorStorageKey,
  getSimulateAiOffline,
  loadActiveWorkspaceSelection,
  loadFollowUpQueue,
  loadLocalChatState,
  loadLocalMissions,
  loadLocalPrototypeHtml,
  mergeChatMemoryStates,
  mergeMissionLists,
  removeFollowUpItem,
  saveActiveWorkspaceSelection,
  saveLocalChatState,
  saveLocalMissions,
  saveLocalPrototypeHtml,
  setSimulateAiOffline,
} from './services/localPersistence';

import { Navbar } from './components/Navbar';
import { SystemNoticeBanner } from './components/SystemNoticeBanner';
import { GoalInputDashboard } from './components/GoalInputDashboard';
import { TaskPlannerView } from './components/TaskPlannerView';
import { ExecutionMonitor } from './components/ExecutionMonitor';
import { ExecutionControls } from './components/ExecutionControls';
import { ActivityLogView } from './components/ActivityLogView';
import { VerificationReportView } from './components/VerificationReportView';
import { ArtifactModal } from './components/ArtifactModal';
import { HistoryDrawer } from './components/HistoryDrawer';
import { HelpModal } from './components/HelpModal';
import { AuthAccountModal } from './components/AuthAccountModal';
import { GuestMigrationModal } from './components/GuestMigrationModal';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { AdminConsoleModal } from './components/AdminConsoleModal';
import { PhoenixChatPanel } from './components/PhoenixChatPanel';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';

const LEGACY_SHARED_STORAGE_KEY = 'phoenix_mission_history_v2';

export default function App() {
  const {
    user,
    idToken,
    authReady,
    isAdmin,
    guestTrial,
    pendingGuestMissions,
    pendingGuestChatCount,
    userPreferences,
    authModalOpen,
    openAuthModal,
    closeAuthModal,
    refreshSession,
    updateTrialInfo,
    savePreferences,
    confirmGuestMigration,
    declineGuestMigration,
  } = useAuth();

  const [missionHistory, setMissionHistory] = useState<Mission[]>([]);
  const [currentMission, setCurrentMission] = useState<Mission | null>(null);
  const [activeMissionId, setActiveMissionId] = useState<string | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);

  // Always land on the welcoming conversation-first Home view
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [advancedMode, setAdvancedMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('phoenix_pref_advanced_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(() => {
    try {
      const saved = sessionStorage.getItem('phoenix_pref_animations');
      if (saved === 'false') return false;
    } catch {}
    return true;
  });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return false;
  });
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [migrationDismissedForUid, setMigrationDismissedForUid] = useState<string | null>(null);
  const [selectedArtifact, setSelectedArtifact] = useState<Artifact | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isContinuing, setIsContinuing] = useState(false);
  const [isRetryingWebsite, setIsRetryingWebsite] = useState(false);
  const [isLoopRunning, setIsLoopRunning] = useState(false);
  const [newMissionSeq, setNewMissionSeq] = useState(0);
  const [pendingBusinessIdea, setPendingBusinessIdea] = useState<{ text: string; key: number } | null>(null);
  const [speechState, setSpeechState] = useState<SpeechState>(() => speechController.getState());
  const actorKey = getActorStorageKey(user?.uid);
  const [chatMemory, setChatMemory] = useState<ChatMemoryState>(() => loadLocalChatState('guest'));
  const [followUpQueue, setFollowUpQueue] = useState<FollowUpQueueItem[]>(() =>
    loadFollowUpQueue('guest')
  );
  const [simulateAiOffline, setSimulateAiOfflineState] = useState<boolean>(() =>
    getSimulateAiOffline()
  );
  const [aiOfflineNotice, setAiOfflineNotice] = useState<string | null>(null);

  // References to control execution loop state and prevent multi-mission / cross-user race conditions
  const isExecutingRef = useRef(false);
  const isPausedRef = useRef(false);
  const isCancelledRef = useRef(false);
  const activeRunIdRef = useRef(0);
  const missionRef = useRef<Mission | null>(currentMission);
  const missionHistoryRef = useRef<Mission[]>(missionHistory);
  const chatMemoryRef = useRef<ChatMemoryState>(chatMemory);
  const actorKeyRef = useRef<string>(actorKey);
  const prevActorKeyRef = useRef<string | null>(null);
  const persistQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const chatPersistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const registeredPrototypeKeyRef = useRef<string>('');

  useEffect(() => {
    missionHistoryRef.current = missionHistory;
  }, [missionHistory]);

  useEffect(() => {
    chatMemoryRef.current = chatMemory;
  }, [chatMemory]);

  useEffect(() => {
    actorKeyRef.current = actorKey;
  }, [actorKey]);

  useEffect(() => {
    const onOfflineChange = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setSimulateAiOfflineState(custom.detail);
      } else {
        setSimulateAiOfflineState(getSimulateAiOffline());
      }
    };
    window.addEventListener(AI_OFFLINE_CHANGE_EVENT, onOfflineChange);
    return () => window.removeEventListener(AI_OFFLINE_CHANGE_EVENT, onOfflineChange);
  }, []);

  useEffect(() => {
    missionRef.current = currentMission;
  }, [currentMission]);

  useEffect(() => {
    if (!currentMission) return;
    const htmlArtifact = getWebsitePrototypeArtifact(currentMission.artifacts);
    if (!htmlArtifact || !hasValidWebsitePrototype(currentMission.artifacts)) return;
    const syncKey = `${currentMission.id}:${htmlArtifact.name}:${htmlArtifact.content.length}:${htmlArtifact.timestamp}`;
    if (registeredPrototypeKeyRef.current === syncKey) return;
    registeredPrototypeKeyRef.current = syncKey;
    void apiFetch(
      '/api/prototype/register',
      {
        method: 'POST',
        body: JSON.stringify({
          missionId: currentMission.id,
          name: htmlArtifact.name,
          title: currentMission.title,
          content: htmlArtifact.content,
        }),
      },
      idToken
    ).catch(() => {
      registeredPrototypeKeyRef.current = '';
    });
    if (user?.emailVerified) {
      void publishSharedPrototypeToFirestore(user, {
        id: currentMission.id,
        title: currentMission.title,
        businessName: currentMission.businessProfile?.businessName || currentMission.title,
        html: htmlArtifact.content,
      });
    }
  }, [currentMission, idToken, user]);

  useEffect(() => {
    // Purge any legacy shared browser localStorage key so unrelated sessions can never leak data
    try {
      localStorage.removeItem(LEGACY_SHARED_STORAGE_KEY);
    } catch {}

    const unsubscribe = speechController.subscribe(setSpeechState);

    let mql: MediaQueryList | null = null;
    const onMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      setPrefersReducedMotion(mql.matches);
      mql.addEventListener?.('change', onMotionChange);
    }

    return () => {
      unsubscribe();
      speechController.stop();
      mql?.removeEventListener?.('change', onMotionChange);
    };
  }, []);

  useEffect(() => {
    if (typeof userPreferences?.soundEnabled === 'boolean') {
      setSoundEnabled(userPreferences.soundEnabled);
      sounds.enabled = userPreferences.soundEnabled;
    }
    if (typeof userPreferences?.advancedMode === 'boolean') {
      setAdvancedMode(userPreferences.advancedMode);
    }
    if (typeof userPreferences?.animationsEnabled === 'boolean') {
      setAnimationsEnabled(userPreferences.animationsEnabled);
    }
  }, [userPreferences?.soundEnabled, userPreferences?.advancedMode, userPreferences?.animationsEnabled]);

  const effectiveAnimationsEnabled = animationsEnabled && !prefersReducedMotion;

  // Load workspace strictly scoped to current verified actor + persist cleanly across refreshes
  const loadScopedWorkspace = useCallback(async () => {
    if (!authReady) return;
    const currentActorKey = getActorStorageKey(user?.uid);
    setWorkspaceLoading(true);

    const localSnapshot = loadLocalMissions(currentActorKey);
    const localChatSnapshot = loadLocalChatState(currentActorKey);
    const savedSelection = loadActiveWorkspaceSelection(currentActorKey);

    const applyRestoredSelection = (missionsList: Mission[]) => {
      if (missionsList.length === 0) return;
      const targetId = missionRef.current?.id || savedSelection.missionId;
      if (!targetId) return;
      const found = missionsList.find((m) => m.id === targetId);
      if (!found) return;

      // Normalize missions interrupted mid-execution by a page refresh
      let hydrated = found;
      if (
        (found.status === 'executing' || found.status === 'planning') &&
        !isExecutingRef.current &&
        !isPlanning
      ) {
        hydrated = {
          ...found,
          status: 'paused',
          activeStepIds: [],
          tasks: (found.tasks || []).map((t) =>
            t.status === 'running' ? { ...t, status: 'pending' as const } : t
          ),
          logs: [
            ...(found.logs || []),
            {
              id: `log-refresh-restore-${Date.now()}`,
              timestamp: new Date().toLocaleTimeString(),
              level: 'INFO',
              title: 'Workspace Restored After Refresh',
              message:
                'Saved mission progress and deliverables were restored cleanly. Click Resume to continue remaining steps.',
            },
          ],
        };
      }

      setCurrentMission(hydrated);
      setActiveMissionId(hydrated.id);
      missionRef.current = hydrated;

      const preferredTab = savedSelection.activeTab;
      if (preferredTab === 'report' && hydrated.report) {
        setActiveTab('report');
      } else if (preferredTab === 'execution' || preferredTab === 'planner' || preferredTab === 'logs') {
        setActiveTab(preferredTab);
      } else if (!preferredTab) {
        setActiveTab(hydrated.report ? 'report' : 'execution');
      } else {
        setActiveTab(preferredTab);
      }
    };

    if (localSnapshot.length > 0 && missionHistoryRef.current.length === 0) {
      setMissionHistory(localSnapshot);
      applyRestoredSelection(localSnapshot);
    }
    if (
      (localChatSnapshot.messages.length > 0 || localChatSnapshot.conversationContext) &&
      chatMemoryRef.current.messages.length === 0
    ) {
      setChatMemory(localChatSnapshot);
      chatMemoryRef.current = localChatSnapshot;
    }

    try {
      const [backendData, backendChatState] = await Promise.all([
        fetchBackendMissions(idToken),
        fetchBackendChatState(idToken).catch(() => ({ messages: [] } as ChatMemoryState)),
      ]);
      if (backendData.guestTrial) {
        updateTrialInfo(backendData.guestTrial);
      }

      let remoteMerged: Mission[] = backendData.missions;
      let firestoreChatState: ChatMemoryState | null = null;

      if (user && user.emailVerified) {
        try {
          const [firestoreMissions, fsChat] = await Promise.all([
            loadUserWorkspaceFromFirestore(user.uid),
            loadChatStateFromFirestore(user.uid).catch(() => null),
          ]);
          firestoreChatState = fsChat;
          remoteMerged = mergeMissionLists(firestoreMissions, backendData.missions);
          for (const bm of backendData.missions) {
            if (!firestoreMissions.some((fm) => fm.id === bm.id)) {
              void saveMissionToFirestore(user, bm).catch(() => {});
            }
          }
        } catch (fsErr) {
          console.warn('Firestore workspace sync fell back to server-isolated workspace:', fsErr);
        }
      }

      const combined = mergeMissionLists(remoteMerged, localSnapshot);
      setMissionHistory(combined);
      saveLocalMissions(currentActorKey, combined);
      applyRestoredSelection(combined);

      // Re-hydrate full 3-way chat conversation + PHOENIX memory across Firestore, backend, & local cache
      const mergedChat = mergeChatMemoryStates(
        firestoreChatState || { messages: [] },
        mergeChatMemoryStates(backendChatState, localChatSnapshot)
      );
      setChatMemory(mergedChat);
      chatMemoryRef.current = mergedChat;
      saveLocalChatState(currentActorKey, mergedChat);

      const backendNeedsSync =
        mergedChat.messages.length !== backendChatState.messages.length ||
        Boolean(mergedChat.conversationContext && !backendChatState.conversationContext) ||
        Boolean(mergedChat.clearedAt && backendChatState.messages.length > 0);
      if (backendNeedsSync && (mergedChat.messages.length > 0 || mergedChat.conversationContext || mergedChat.clearedAt)) {
        void syncBackendChatState(mergedChat, idToken).catch(() => {});
      }

      if (user && user.emailVerified) {
        const fsCount = firestoreChatState?.messages?.length || 0;
        const fsMissing = !firestoreChatState && (mergedChat.messages.length > 0 || Boolean(mergedChat.conversationContext));
        const fsBehind =
          mergedChat.messages.length > fsCount ||
          Boolean(mergedChat.conversationContext && !firestoreChatState?.conversationContext);
        if (fsMissing || fsBehind) {
          void saveChatStateToFirestore(user, mergedChat).catch(() => {});
        }
      }

      // Warm backend prototype preview store for recently restored missions so /prototype/:id links work immediately after server restarts
      for (const m of combined.slice(0, 5)) {
        const htmlArt = getWebsitePrototypeArtifact(m.artifacts);
        const content =
          htmlArt && hasValidWebsitePrototype(m.artifacts)
            ? htmlArt.content
            : loadLocalPrototypeHtml(m.id);
        if (content) {
          void apiFetch(
            '/api/prototype/register',
            {
              method: 'POST',
              body: JSON.stringify({
                missionId: m.id,
                name: htmlArt?.name || 'starter_website_prototype.html',
                title: m.title,
                content,
              }),
            },
            idToken
          ).catch(() => {});
          if (user?.emailVerified) {
            void publishSharedPrototypeToFirestore(user, {
              id: m.id,
              title: m.title,
              businessName: m.businessProfile?.businessName || m.title,
              html: content,
            });
          }
        }
      }
    } catch (err) {
      console.warn('Workspace load notice (using local cache):', err);
      setMissionHistory(localSnapshot);
      applyRestoredSelection(localSnapshot);
      setChatMemory(localChatSnapshot);
      chatMemoryRef.current = localChatSnapshot;
    } finally {
      setWorkspaceLoading(false);
    }
  }, [authReady, idToken, user, updateTrialInfo, isPlanning]);

  // Clear active UI state cleanly on account/guest switch, while restoring cleanly on browser refresh
  useEffect(() => {
    if (!authReady) return;
    const nextActorKey = getActorStorageKey(user?.uid);
    const isAccountSwitch =
      prevActorKeyRef.current !== null && prevActorKeyRef.current !== nextActorKey;
    prevActorKeyRef.current = nextActorKey;

    setFollowUpQueue(loadFollowUpQueue(nextActorKey));

    if (isAccountSwitch) {
      activeRunIdRef.current += 1;
      isExecutingRef.current = false;
      isPausedRef.current = false;
      isCancelledRef.current = false;
      setIsLoopRunning(false);
      setCurrentMission(null);
      setActiveMissionId(null);
      missionRef.current = null;
      setMissionHistory([]);
      setChatMemory({ messages: [] });
      chatMemoryRef.current = { messages: [] };
      setSelectedArtifact(null);
      setActiveTab('dashboard');
      setMigrationDismissedForUid(null);
      setAiOfflineNotice(null);
    }

    void loadScopedWorkspace();
  }, [authReady, user?.uid, user?.emailVerified, loadScopedWorkspace]);

  // Keep localStorage synced with missionHistory and active workspace selection across refreshes
  useEffect(() => {
    if (!authReady || workspaceLoading) return;
    saveLocalMissions(actorKey, missionHistory);
  }, [authReady, workspaceLoading, actorKey, missionHistory]);

  useEffect(() => {
    if (!authReady || workspaceLoading) return;
    saveActiveWorkspaceSelection(actorKey, activeMissionId || currentMission?.id || null, activeTab);
  }, [authReady, workspaceLoading, actorKey, activeMissionId, currentMission?.id, activeTab]);

  // Serialized per-mission persistence to backend + verified Cloud Firestore
  const queuePersistMission = useCallback(
    (missionSnapshot: Mission) => {
      const mId = missionSnapshot.id;
      const prev = persistQueueRef.current.get(mId) || Promise.resolve();
      const next = prev
        .catch(() => {})
        .then(async () => {
          try {
            await saveBackendMission(missionSnapshot, idToken);
          } catch (err) {
            console.warn('Backend mission persistence warning:', err);
          }
          if (user && user.emailVerified) {
            try {
              await saveMissionToFirestore(user, missionSnapshot);
            } catch (fsErr) {
              console.warn('Firestore mission persistence warning:', fsErr);
            }
          }
        });
      persistQueueRef.current.set(mId, next);
    },
    [idToken, user]
  );

  const handlePersistChatMemory = useCallback(
    (nextState: ChatMemoryState) => {
      const normalized: ChatMemoryState = {
        messages: Array.isArray(nextState.messages) ? nextState.messages.slice(-60) : [],
        ...(nextState.conversationContext ? { conversationContext: nextState.conversationContext } : {}),
        ...(nextState.clearedAt ? { clearedAt: nextState.clearedAt } : {}),
      };
      setChatMemory(normalized);
      chatMemoryRef.current = normalized;
      saveLocalChatState(actorKeyRef.current, normalized);

      if (user && user.emailVerified) {
        const snapshotUser = user;
        chatPersistQueueRef.current = chatPersistQueueRef.current
          .catch(() => {})
          .then(async () => {
            try {
              await saveChatStateToFirestore(snapshotUser, normalized);
            } catch (fsErr) {
              console.warn('Firestore chat persistence warning:', fsErr);
            }
          });
      }
    },
    [user]
  );

  const handleClearChatMemory = useCallback(
    (clearedAt: string) => {
      const clearedState: ChatMemoryState = { messages: [], clearedAt };
      setChatMemory(clearedState);
      chatMemoryRef.current = clearedState;
      clearLocalChatState(actorKeyRef.current, clearedAt);

      if (user && user.emailVerified) {
        const snapshotUser = user;
        chatPersistQueueRef.current = chatPersistQueueRef.current
          .catch(() => {})
          .then(async () => {
            try {
              await clearChatStateInFirestore(snapshotUser, clearedAt);
            } catch (fsErr) {
              console.warn('Firestore chat clear warning:', fsErr);
            }
          });
      }
    },
    [user]
  );

  const upsertMissionHistory = (mission: Mission) => {
    setMissionHistory((prev) => [mission, ...prev.filter((m) => m.id !== mission.id)]);
  };

  const commitMissionState = (mission: Mission) => {
    const owned: Mission = {
      ...mission,
      ownerId: user?.uid || mission.ownerId,
    };
    for (const art of owned.artifacts || []) {
      if (art.format === 'html' || String(art.name || '').toLowerCase().endsWith('.html')) {
        saveLocalPrototypeHtml(owned.id, art.content);
      }
    }
    setCurrentMission(owned);
    setActiveMissionId(owned.id);
    missionRef.current = owned;
    const nextHistory = [owned, ...missionHistoryRef.current.filter((m) => m.id !== owned.id)];
    missionHistoryRef.current = nextHistory;
    setMissionHistory(nextHistory);
    saveLocalMissions(actorKeyRef.current, nextHistory);
    queuePersistMission(owned);
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    sounds.enabled = next;
    if (user) {
      void savePreferences({ soundEnabled: next }).catch(() => {});
    }
  };

  const toggleAdvancedMode = () => {
    const next = !advancedMode;
    setAdvancedMode(next);
    try {
      sessionStorage.setItem('phoenix_pref_advanced_mode', String(next));
    } catch {}
    if (!next && (activeTab === 'planner' || activeTab === 'logs')) {
      setActiveTab('execution');
    }
    if (user) {
      void savePreferences({ advancedMode: next }).catch(() => {});
    }
  };

  const toggleAnimations = () => {
    const next = !animationsEnabled;
    setAnimationsEnabled(next);
    try {
      sessionStorage.setItem('phoenix_pref_animations', String(next));
    } catch {}
    if (user) {
      void savePreferences({ animationsEnabled: next }).catch(() => {});
    }
  };

  const handleConfirmMigration = async (selectedIds: string[], includeChat = true) => {
    const migrated = await confirmGuestMigration(selectedIds, includeChat);
    await loadScopedWorkspace();
    if (migrated.length > 0) {
      setCurrentMission(migrated[0]);
      setActiveMissionId(migrated[0].id);
      setIsHistoryOpen(false);
      setActiveTab(migrated[0].report && migrated[0].status === 'completed' ? 'report' : 'execution');
    }
  };

  const handleDeclineMigration = async () => {
    await declineGuestMigration();
    await loadScopedWorkspace();
  };

  const handleDeleteMission = async (missionId: string) => {
    deleteLocalMission(actorKeyRef.current, missionId);
    setMissionHistory((prev) => prev.filter((m) => m.id !== missionId));
    if (currentMission?.id === missionId) {
      setCurrentMission(null);
      setActiveMissionId(null);
      missionRef.current = null;
      setActiveTab('dashboard');
    }
    try {
      await deleteBackendMission(missionId, idToken);
      if (user && user.emailVerified) {
        await deleteMissionFromFirestore(user, missionId);
      }
    } catch (err) {
      console.warn('Delete mission error:', err);
    }
  };

  const handleClearHistory = async () => {
    const idsToDelete = missionHistory.map((m) => m.id);
    clearLocalMissions(actorKeyRef.current, idsToDelete);
    setMissionHistory([]);
    setCurrentMission(null);
    setActiveMissionId(null);
    missionRef.current = null;
    setActiveTab('dashboard');
    for (const id of idsToDelete) {
      try {
        await deleteBackendMission(id, idToken);
        if (user && user.emailVerified) {
          await deleteMissionFromFirestore(user, id);
        }
      } catch (err) {
        console.warn('Clear mission archive error:', err);
      }
    }
  };

  const handleNewMission = () => {
    if (
      currentMission &&
      currentMission.status !== 'executing' &&
      currentMission.status !== 'planning'
    ) {
      setCurrentMission(null);
      setActiveMissionId(null);
      missionRef.current = null;
    }
    setIsHistoryOpen(false);
    setActiveTab('dashboard');
    setNewMissionSeq((n) => n + 1);
  };

  const handleToggleSimulateAiOffline = () => {
    const next = !simulateAiOffline;
    setSimulateAiOffline(next);
    setSimulateAiOfflineState(next);
  };

  const queueMissionForFollowUp = useCallback(
    (params: {
      goal: string;
      persona: string;
      executionDepth: string;
      targetDeadline: string;
      selectedFocuses?: MissionFocusKey[];
      demoMode?: boolean;
      businessProfile?: BusinessInterviewProfile;
      attachments?: MissionAttachment[];
      missionId?: string;
      reason: string;
      dropUnstartedMissionId?: string;
    }) => {
      const nextQueue = enqueueFollowUpItem(actorKeyRef.current, {
        goal: params.goal,
        persona: params.persona,
        executionDepth: params.executionDepth,
        targetDeadline: params.targetDeadline,
        selectedFocuses: params.selectedFocuses,
        demoMode: params.demoMode,
        businessProfile: params.businessProfile,
        attachmentNames: params.attachments?.map((a) => a.name),
        missionId: params.missionId,
        reason: params.reason,
      });
      setFollowUpQueue(nextQueue);
      setAiOfflineNotice(params.reason);

      if (params.dropUnstartedMissionId) {
        const dropId = params.dropUnstartedMissionId;
        deleteLocalMission(actorKeyRef.current, dropId);
        setMissionHistory((prev) => prev.filter((m) => m.id !== dropId));
        if (missionRef.current?.id === dropId) {
          setCurrentMission(null);
          setActiveMissionId(null);
          missionRef.current = null;
        }
        setActiveTab('dashboard');
        void deleteBackendMission(dropId, idToken).catch(() => {});
      }
    },
    [idToken]
  );

  const handleRemoveFollowUpItem = (id: string) => {
    const next = removeFollowUpItem(actorKeyRef.current, id);
    setFollowUpQueue(next);
  };

  const handleResponseFeedback = async (
    responseId: string,
    rating: ResponseFeedbackRating | null,
    label?: string,
    snippet?: string
  ) => {
    const target = missionRef.current;
    if (!target) return;

    const nextFeedback = { ...(target.responseFeedback || {}) };
    if (rating === null) {
      delete nextFeedback[responseId];
    } else {
      nextFeedback[responseId] = {
        responseId,
        missionId: target.id,
        rating,
        label,
        snippet,
        timestamp: new Date().toISOString(),
      };
    }

    commitMissionState({
      ...target,
      responseFeedback: nextFeedback,
    });

    try {
      await apiFetch(
        '/api/feedback',
        {
          method: 'POST',
          body: JSON.stringify({
            missionId: target.id,
            responseId,
            rating,
            label,
            snippet,
          }),
        },
        idToken
      );
    } catch {}
  };

  const buildMissionSpeechSequence = (mission: Mission): SpeechQueueItem[] => {
    const items: SpeechQueueItem[] = [];
    if (mission.understanding) {
      items.push({
        id: `resp-understanding-${mission.id}`,
        label: 'Stage 1 & 2 Intention Analysis',
        text: `Intended outcome: ${mission.understanding.intendedOutcome}. Strategy: ${mission.understanding.strategySummary}.`,
      });
    }
    if (mission.understanding?.clarifyingQuestions?.length) {
      items.push({
        id: `resp-clarification-${mission.id}`,
        label: 'Clarification Questions',
        text: `Missing details requested: ${mission.understanding.clarifyingQuestions.join('. ')}`,
      });
    }
    mission.tasks.forEach((task, idx) => {
      if (task.reasoning) {
        items.push({
          id: `resp-task-${task.id}`,
          label: `Step ${idx + 1}: ${task.title}`,
          text: `Step ${idx + 1}, ${task.title}. ${task.reasoning}`,
        });
      }
    });
    if (mission.report?.executiveSummary) {
      items.push({
        id: `resp-summary-${mission.id}`,
        label: 'Delivery Summary',
        text: `Delivery Report Summary: ${mission.report.executiveSummary}`,
      });
    }
    if (mission.report?.humanRecommendations?.length) {
      items.push({
        id: `resp-recommendations-${mission.id}`,
        label: 'Recommended Next Steps',
        text: `Recommended next steps: ${mission.report.humanRecommendations.join('. ')}`,
      });
    }
    return items;
  };

  const handleSpeakSingle = (responseId: string, text: string, label?: string) => {
    speechController.speakSingle({ id: responseId, text, label });
  };

  const handleReplaySingle = (responseId: string, text: string, label?: string) => {
    speechController.replay({ id: responseId, text, label });
  };

  const handleSpeakAllMissionResponses = () => {
    if (!currentMission) return;
    const sequence = buildMissionSpeechSequence(currentMission);
    speechController.speakSequence(sequence);
  };

  // Internal planning & launch helper shared by initial submission and clarification resolution
  const planAndLaunchMission = async ({
    targetMission,
    clarificationAnswers,
    bypassClarification,
    demoMode,
  }: {
    targetMission: Mission;
    clarificationAnswers?: Record<string, string>;
    bypassClarification?: boolean;
    demoMode?: boolean;
  }) => {
    const isDemoMode = Boolean(demoMode || targetMission.understanding?.isDemoExample);
    setIsPlanning(true);
    try {
      const response = await apiFetch(
        '/api/plan',
        {
          method: 'POST',
          body: JSON.stringify({
            missionId: targetMission.id,
            goal: targetMission.goal,
            persona: targetMission.persona,
            executionDepth: targetMission.executionDepth,
            targetDeadline: targetMission.targetDeadline,
            selectedFocuses: targetMission.selectedFocuses,
            clarificationAnswers,
            bypassClarification: !!bypassClarification,
            demoMode: isDemoMode,
            attachments: targetMission.attachments,
            businessProfile: targetMission.businessProfile,
          }),
        },
        idToken
      );

      const data = await parseApiJson(response);
      if (data.guestTrial) {
        updateTrialInfo(data.guestTrial);
      }

      if (response.status === 429 && data.code === 'GUEST_TRIAL_LIMIT_REACHED') {
        const limitMission: Mission = {
          ...targetMission,
          status: 'paused',
          logs: [
            ...targetMission.logs,
            {
              id: `log-trial-limit-${Date.now()}`,
              timestamp: new Date().toLocaleTimeString(),
              level: 'WARN',
              stage: 'UNDERSTAND',
              title: 'Free Guest Trial Limit Reached',
              message: data.error,
            },
          ],
        };
        commitMissionState(limitMission);
        setIsPlanning(false);
        openAuthModal(data.error);
        return;
      }

      if (data?.aiUnavailable) {
        const politeReason =
          String(data.message || '').trim() ||
          'Automated AI processing is temporarily unavailable right now. Your mission request has been saved to your "Saved for Follow-Up" queue so nothing is lost.';
        if (targetMission.tasks.length === 0) {
          queueMissionForFollowUp({
            goal: targetMission.goal,
            persona: targetMission.persona,
            executionDepth: targetMission.executionDepth,
            targetDeadline: targetMission.targetDeadline,
            selectedFocuses: targetMission.selectedFocuses,
            demoMode: isDemoMode,
            businessProfile: targetMission.businessProfile,
            attachments: targetMission.attachments,
            reason: politeReason,
            dropUnstartedMissionId: targetMission.id,
          });
        } else {
          const pausedMission: Mission = {
            ...targetMission,
            status: 'paused',
            currentStage: 'UNDERSTAND',
            logs: [
              ...targetMission.logs,
              {
                id: `log-plan-offline-${Date.now()}`,
                timestamp: new Date().toLocaleTimeString(),
                level: 'WARN',
                stage: 'UNDERSTAND',
                title: 'AI Temporarily Unavailable — Saved for Follow-Up',
                message: politeReason,
              },
            ],
          };
          commitMissionState(pausedMission);
          queueMissionForFollowUp({
            goal: targetMission.goal,
            persona: targetMission.persona,
            executionDepth: targetMission.executionDepth,
            targetDeadline: targetMission.targetDeadline,
            selectedFocuses: targetMission.selectedFocuses,
            demoMode: isDemoMode,
            businessProfile: targetMission.businessProfile,
            attachments: targetMission.attachments,
            missionId: targetMission.id,
            reason: politeReason,
          });
        }
        sounds.playPause();
        setIsPlanning(false);
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || 'Planning request failed.');
      }

      const plan = data.plan;

      const tasks: Task[] = (plan.tasks || []).map((t: any, idx: number) => {
        const toolName = (t.tool || '').toLowerCase();
        const isReal =
          t.toolType === 'REAL' ||
          toolName === 'calculator' ||
          toolName === 'web_search' ||
          toolName === 'exchange_rates' ||
          toolName === 'country_data' ||
          toolName === 'artifact_validator' ||
          toolName === 'verification_harness';
        const isAi = t.toolType === 'LLM_REASONING' || toolName === 'llm_reasoning';
        const requiresApproval = !!t.requiresApproval;

        return {
          ...t,
          id: t.id || `step-${idx + 1}`,
          stage: (t.stage as PhoenixStage) || 'EXECUTE',
          status: 'pending',
          toolType: isReal ? 'REAL' : isAi ? 'LLM_REASONING' : 'SIMULATED',
          simulated: !isReal && !isAi,
          requiresApproval,
          approvalStatus:
            t.approvalStatus || (requiresApproval ? 'pending_approval' : 'not_required'),
          dependencies: Array.isArray(t.dependencies) ? t.dependencies : [],
        };
      });

      const realToolCount = tasks.filter((t) => t.toolType === 'REAL').length;
      const aiStepCount = tasks.filter((t) => t.toolType === 'LLM_REASONING').length;
      const gatedCount = tasks.filter((t) => t.requiresApproval).length;

      const needsClarification =
        !isDemoMode &&
        !clarificationAnswers &&
        !bypassClarification &&
        !!plan.understanding?.needsClarification &&
        Array.isArray(plan.understanding?.clarifyingQuestions) &&
        plan.understanding.clarifyingQuestions.length > 0;

      const understandingWithMeta = plan.understanding
        ? {
            ...plan.understanding,
            isDemoExample: isDemoMode || Boolean(plan.understanding.isDemoExample),
            exampleLabel:
              plan.understanding.exampleLabel ||
              (isDemoMode ? 'Illustrative example' : undefined),
            dagAnalysis: plan.dagAnalysis || plan.understanding.dagAnalysis,
            deadlineAssessment: plan.deadlineAssessment || plan.understanding.deadlineAssessment,
          }
        : undefined;
      const planTiming = data.timing || {};
      const nextPhaseTimings = {
        understandMs: Number(planTiming.understandMs) || 0,
        planMs: Number(planTiming.planMs) || 0,
        executionMs: targetMission.phaseTimings?.executionMs || 0,
        verificationMs: targetMission.phaseTimings?.verificationMs || 0,
        recoveryMs: targetMission.phaseTimings?.recoveryMs || 0,
      };

      if (needsClarification) {
        const clarificationMission: Mission = {
          ...targetMission,
          title: plan.missionName || targetMission.title,
          status: 'awaiting_clarification',
          currentStage: 'UNDERSTAND',
          progress: 10,
          understanding: understandingWithMeta,
          dagAnalysis: plan.dagAnalysis,
          deadlineAssessment: plan.deadlineAssessment,
          phaseTimings: nextPhaseTimings,
          tasks,
          logs: [
            ...targetMission.logs,
            {
              id: `log-clarify-${Date.now()}`,
              timestamp: new Date().toLocaleTimeString(),
              level: 'CLARIFICATION',
              stage: 'UNDERSTAND',
              title: 'Stage 1 Clarification Stop — Missing Essential Information',
              message: `PHOENIX paused before executing so business details are not invented. ${plan.understanding.clarifyingQuestions.length} question(s) requested from operator.`,
            },
          ],
        };
        sounds.playPause();
        commitMissionState(clarificationMission);
        setIsPlanning(false);
        return;
      }

      const deadlineWarnLog =
        plan.deadlineAssessment && plan.deadlineAssessment.realistic === false
          ? [
              {
                id: `log-deadline-${Date.now() + 3}`,
                timestamp: new Date().toLocaleTimeString(),
                level: 'WARN' as const,
                stage: 'STRATEGISE' as const,
                title: `Deadline Assessment: Target "${plan.deadlineAssessment.requestedDeadline}" Not Safely Achievable`,
                message: `${plan.deadlineAssessment.explanation} ${plan.deadlineAssessment.alternativePlan || ''}`.trim(),
              },
            ]
          : [];

      const plannedMission: Mission = {
        ...targetMission,
        title: plan.missionName || targetMission.title,
        status: 'executing',
        currentStage: 'EXECUTE',
        progress: 0,
        currentStepId: tasks[0]?.id,
        understanding: understandingWithMeta,
        dagAnalysis: plan.dagAnalysis,
        deadlineAssessment: plan.deadlineAssessment,
        phaseTimings: nextPhaseTimings,
        clarificationAnswers: clarificationAnswers || targetMission.clarificationAnswers,
        clarificationResolved: !!(
          clarificationAnswers ||
          bypassClarification ||
          targetMission.clarificationResolved
        ),
        tasks,
        logs: [
          ...targetMission.logs,
          ...deadlineWarnLog,
          {
            id: `log-understand-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'REASONING',
            stage: 'UNDERSTAND',
            title: 'Stage 1 — Goal & Constraints Interpreted',
            message: plan.understanding?.intendedOutcome
              ? `Intended Outcome: ${plan.understanding.intendedOutcome}`
              : `Interpreted mission objective: "${targetMission.goal}".`,
          },
          {
            id: `log-strategise-${Date.now() + 1}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'INFO',
            stage: 'STRATEGISE',
            title: 'Stage 2 — Execution Graph Formulated',
            message: `${tasks.length} steps planned across ${plan.dagAnalysis?.totalWaves || 1} wave(s) (max concurrency ${plan.dagAnalysis?.maxParallelism || 1}x · ${realToolCount} real backend tools, ${aiStepCount} AI synthesis steps, ${gatedCount} approval gate${gatedCount === 1 ? '' : 's'}). Strategy: ${plan.understanding?.strategySummary || plan.objectiveSummary || 'Coordinated DAG'}.`,
          },
        ],
      };

      commitMissionState(plannedMission);
      setIsPlanning(false);
      runExecutionPipeline(plannedMission, 0, 0);
    } catch (err: any) {
      const rawMsg = String(err?.message || '');
      const politeReason =
        'Automated AI processing is temporarily unavailable right now. Your mission request has been saved to your "Saved for Follow-Up" queue so nothing is lost and you can run it anytime.';
      console.warn('Mission planning saved for follow-up:', rawMsg || 'AI service unavailable');
      if (targetMission.tasks.length === 0) {
        queueMissionForFollowUp({
          goal: targetMission.goal,
          persona: targetMission.persona,
          executionDepth: targetMission.executionDepth,
          targetDeadline: targetMission.targetDeadline,
          selectedFocuses: targetMission.selectedFocuses,
          demoMode: isDemoMode,
          businessProfile: targetMission.businessProfile,
          attachments: targetMission.attachments,
          reason: politeReason,
          dropUnstartedMissionId: targetMission.id,
        });
      } else {
        const pausedPlanMission: Mission = {
          ...targetMission,
          status: 'paused',
          currentStage: 'VERIFY_RECOVER',
          logs: [
            ...targetMission.logs,
            {
              id: `log-plan-err-${Date.now()}`,
              timestamp: new Date().toLocaleTimeString(),
              level: 'WARN',
              stage: 'UNDERSTAND',
              title: 'Saved for Follow-Up',
              message: politeReason,
            },
          ],
        };
        commitMissionState(pausedPlanMission);
        queueMissionForFollowUp({
          goal: targetMission.goal,
          persona: targetMission.persona,
          executionDepth: targetMission.executionDepth,
          targetDeadline: targetMission.targetDeadline,
          demoMode: isDemoMode,
          businessProfile: targetMission.businessProfile,
          attachments: targetMission.attachments,
          missionId: targetMission.id,
          reason: politeReason,
        });
      }
      sounds.playPause();
      setIsPlanning(false);
    }
  };

  // Stage 1 & 2: Immediately create a tracked Mission, understand & plan it, then execute
  const handleStartMission = async ({
    goal,
    persona,
    executionDepth,
    targetDeadline,
    selectedFocuses,
    demoMode,
    attachments,
    businessProfile,
  }: {
    goal: string;
    persona: string;
    executionDepth: string;
    targetDeadline: string;
    selectedFocuses?: MissionFocusKey[];
    demoMode?: boolean;
    attachments?: MissionAttachment[];
    businessProfile?: BusinessInterviewProfile;
  }) => {
    if (isPlanning) return;
    activeRunIdRef.current += 1;
    isExecutingRef.current = false;
    isPausedRef.current = false;
    isCancelledRef.current = false;
    setIsLoopRunning(false);

    const missionId = `mission-${Date.now().toString(36)}`;
    const normalizedAttachments =
      Array.isArray(attachments) && attachments.length > 0 ? attachments : undefined;
    const normalizedFocuses =
      Array.isArray(selectedFocuses) && selectedFocuses.length > 0 ? selectedFocuses : undefined;
    const businessDisplayTitle = businessProfile
      ? `${businessProfile.businessName?.trim() || businessProfile.businessType} — ${businessProfile.city}, ${businessProfile.country}`
      : '';
    const draftMission: Mission = {
      id: missionId,
      ownerId: user?.uid,
      title: demoMode
        ? 'Artisan Coffee Studio Launch Kit (Illustrative example)'
        : businessDisplayTitle
        ? businessDisplayTitle.slice(0, 64)
        : goal.length > 48
        ? `${goal.slice(0, 48)}...`
        : goal,
      goal,
      persona,
      executionDepth,
      targetDeadline,
      selectedFocuses: normalizedFocuses,
      status: 'planning',
      currentStage: 'UNDERSTAND',
      progress: 5,
      businessProfile,
      attachments: normalizedAttachments,
      understanding: demoMode
        ? {
            isDemoExample: true,
            exampleLabel: 'Illustrative example',
            intendedOutcome: goal,
            resourceConstraints: [],
            missingInformation: [],
            strategySummary: '',
            opportunities: [],
            risks: [],
          }
        : undefined,
      tasks: [],
      logs: [
        {
          id: `log-submit-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'INFO',
          stage: 'UNDERSTAND',
          title: demoMode ? 'Illustrative Demo Mission Submitted' : 'Mission Submitted',
          message: `Received goal: "${goal}".${normalizedAttachments ? ` Attached ${normalizedAttachments.length} user-provided file(s): ${normalizedAttachments.map((a) => a.name).join(', ')}.` : ''} Focus: ${persona}.`,
        },
      ],
      artifacts: [],
      startedAt: new Date().toISOString(),
      elapsedMs: 0,
      executionSpeed: 1,
      liveStreamStepTitle: 'Thinking through your request...',
      liveStreamText: '',
    };

    setIsHistoryOpen(false);
    setIsChatOpen(false);
    setSelectedArtifact(null);
    setActiveMissionId(draftMission.id);
    commitMissionState(draftMission);
    setActiveTab('execution');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    sounds.playStepStart();

    await planAndLaunchMission({ targetMission: draftMission, demoMode });
  };

  const handleSubmitClarifications = async (answers: Record<string, string>) => {
    if (!currentMission || isPlanning) return;

    const answeredEntries = Object.entries(answers).filter(([, v]) => v.trim().length > 0);
    if (answeredEntries.length === 0) {
      await handleProceedWithPlaceholders();
      return;
    }

    const updatedMission: Mission = {
      ...currentMission,
      status: 'planning',
      clarificationAnswers: answers,
      clarificationResolved: true,
      logs: [
        ...currentMission.logs,
        {
          id: `log-clarify-answered-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'CLARIFICATION',
          stage: 'UNDERSTAND',
          title: 'Operator Supplied Missing Details',
          message: `Received ${answeredEntries.length} clarification answer(s). Re-formulating plan with supplied facts.`,
        },
      ],
    };

    commitMissionState(updatedMission);
    await planAndLaunchMission({
      targetMission: updatedMission,
      clarificationAnswers: answers,
    });
  };

  const handleProceedWithPlaceholders = async () => {
    if (!currentMission || isPlanning) return;

    const updatedMission: Mission = {
      ...currentMission,
      status: 'planning',
      clarificationResolved: true,
      logs: [
        ...currentMission.logs,
        {
          id: `log-clarify-placeholders-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'CLARIFICATION',
          stage: 'UNDERSTAND',
          title: 'Operator Selected Explicit Placeholders',
          message:
            'Proceeding without guessing business facts. Bracketed [PLACEHOLDER] tokens will be used where info was omitted.',
        },
      ],
    };

    commitMissionState(updatedMission);
    await planAndLaunchMission({
      targetMission: updatedMission,
      bypassClarification: true,
    });
  };

  const logClientFallbackToAdmin = async (payload: {
    operation: string;
    tool?: string;
    reason: string;
    category?: string;
    fallbackUsed?: string;
  }) => {
    try {
      await apiFetch(
        '/api/client-log-fallback',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        idToken
      );
    } catch {
      // Never surface admin telemetry errors to the user
    }
  };

  const finalizeVerificationReport = async (
    missionSnapshot: Mission,
    runId: number,
    options?: { keepStatus?: boolean; switchTab?: boolean }
  ) => {
    if (activeRunIdRef.current !== runId) return;

    const endedIso = new Date().toISOString();
    const startEpoch = new Date(missionSnapshot.startedAt).getTime();
    const wallTotalDurationMs = !Number.isNaN(startEpoch)
      ? Math.max(missionSnapshot.elapsedMs || 0, Date.now() - startEpoch)
      : missionSnapshot.elapsedMs || 1000;

    const activeMission: Mission = {
      ...missionSnapshot,
      currentStage: options?.keepStatus ? missionSnapshot.currentStage : 'DELIVER',
      activeStepIds: [],
      endedAt: options?.keepStatus ? missionSnapshot.endedAt : endedIso,
      elapsedMs: wallTotalDurationMs,
    };

    const durationSec = Math.max(1, Math.round(wallTotalDurationMs / 1000));
    const historicalMissions = missionHistory
      .filter((m) => m.id !== activeMission.id && m.status === 'completed')
      .map((m) => ({
        id: m.id,
        title: m.title,
        status: m.status,
        elapsedMs: m.performanceMetrics?.totalDurationMs || m.elapsedMs || 0,
        totalDurationMs: m.performanceMetrics?.totalDurationMs || m.elapsedMs || 0,
      }))
      .filter((m) => m.totalDurationMs > 0);

    try {
      const verifyStart = Date.now();
      const verifyRes = await apiFetch(
        '/api/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            goal: activeMission.goal,
            missionName: activeMission.title,
            tasks: activeMission.tasks,
            artifacts: activeMission.artifacts,
            durationSec,
            totalDurationMs: wallTotalDurationMs,
            phaseTimings: activeMission.phaseTimings,
            deadlineAssessment: activeMission.deadlineAssessment,
            groundingSources: activeMission.groundingSources,
            historicalMissions,
            understanding: activeMission.understanding,
            clarificationAnswers: activeMission.clarificationAnswers,
            demoMode: Boolean(activeMission.understanding?.isDemoExample),
            businessProfile: activeMission.businessProfile,
          }),
        },
        idToken
      );

      if (activeRunIdRef.current !== runId) return;

      const verifyData = await parseApiJson<any>(verifyRes);
      const verifyMs = Date.now() - verifyStart;
      activeMission.report = verifyData.report;
      if (verifyData.report?.performanceMetrics) {
        activeMission.performanceMetrics = verifyData.report.performanceMetrics;
      }
      if (verifyData.report?.groundingSources) {
        activeMission.groundingSources = verifyData.report.groundingSources;
      }
      if (verifyData.report?.deadlineAssessment) {
        activeMission.deadlineAssessment = verifyData.report.deadlineAssessment;
      }
      activeMission.phaseTimings = {
        ...(activeMission.phaseTimings || {}),
        verificationMs: (activeMission.phaseTimings?.verificationMs || 0) + verifyMs,
      };

      const perf = verifyData.report?.performanceMetrics;
      activeMission.logs = [
        ...activeMission.logs,
        {
          id: `log-verify-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: verifyData.report.metrics.failedSteps > 0 ? 'WARN' : 'SUCCESS',
          stage: 'DELIVER',
          title: 'Stage 6 Delivery & Verification Report Issued',
          message: `Score: ${verifyData.report.satisfactionScore}/100 [${verifyData.report.verificationStatus}]. Verified: ${verifyData.report.metrics.verifiedSteps}/${verifyData.report.metrics.totalSteps}. Duration: ${((perf?.totalDurationMs || wallTotalDurationMs) / 1000).toFixed(2)}s${perf?.timeSavedByParallelMs ? ` (${(perf.timeSavedByParallelMs / 1000).toFixed(2)}s saved via parallel waves)` : ''}.`,
        },
      ];

      const celebration = evaluateMissionCelebration(activeMission, verifyData.report);
      if (celebration.allowCelebrate && celebration.level >= 2) {
        sounds.playSuccessFanfare();
        if (celebration.level === 3 && effectiveAnimationsEnabled) {
          confetti({
            particleCount: 55,
            spread: 65,
            origin: { y: 0.62 },
            colors: ['#FBBF24', '#F59E0B', '#FDE68A', '#A855F7', '#06B6D4'],
          });
        }
      }
    } catch (vErr) {
      console.error('Error generating verification report:', vErr);
    }

    if (activeRunIdRef.current !== runId) return;
    commitMissionState(activeMission);
    isExecutingRef.current = false;
    setIsLoopRunning(false);
    void refreshSession();
    if (options?.switchTab !== false) {
      setActiveTab('report');
    }
  };

  // Real Six-Stage Parallel-Wave Execution Engine (Concurrent Promise.all Waves + Approval Gates + Recovery)
  const runExecutionPipeline = async (
    initialMission: Mission,
    _startIndex = 0,
    existingElapsedMs = 0
  ) => {
    const runId = ++activeRunIdRef.current;
    isExecutingRef.current = true;
    setIsLoopRunning(true);
    isPausedRef.current = false;
    isCancelledRef.current = false;

    const runStartedAt = Date.now();
    const missionStartEpoch = new Date(initialMission.startedAt).getTime();
    let accumulatedRecoveryMs = initialMission.phaseTimings?.recoveryMs || 0;
    let waveSeq = initialMission.tasks.reduce(
      (maxW, t) => (t.parallelBatchId ? Math.max(maxW, Number(t.parallelBatchId.replace('wave-', '')) || 0) : maxW),
      0
    );

    let activeMission: Mission = {
      ...initialMission,
      tasks: initialMission.tasks.map((t) => ({ ...t })),
      logs: [...initialMission.logs],
      artifacts: [...initialMission.artifacts],
      groundingSources: initialMission.groundingSources ? [...initialMission.groundingSources] : [],
    };
    const tasks = activeMission.tasks;
    const totalTasks = tasks.length;

    const mergeGroundingSources = (incoming?: GroundingSource[]) => {
      if (!incoming || incoming.length === 0) return;
      const existing = activeMission.groundingSources || [];
      const seen = new Set(existing.map((s) => s.uri));
      const merged = [...existing];
      for (const s of incoming) {
        if (s?.uri && !seen.has(s.uri)) {
          seen.add(s.uri);
          merged.push(s);
        }
      }
      activeMission.groundingSources = merged;
    };

    while (!isCancelledRef.current && activeRunIdRef.current === runId) {
      while (isPausedRef.current && !isCancelledRef.current && activeRunIdRef.current === runId) {
        await new Promise((r) => setTimeout(r, 200));
      }
      if (isCancelledRef.current || activeRunIdRef.current !== runId) break;

      const doneIds = new Set(
        tasks
          .filter((t) => t.status === 'completed' || t.status === 'simulated' || t.status === 'skipped')
          .map((t) => t.id)
      );
      const remaining = tasks.filter((t) => t.status === 'pending' || t.status === 'retrying');
      if (remaining.length === 0) break;

      let runnable = remaining.filter((t) =>
        (t.dependencies || []).every((depId) => doneIds.has(depId))
      );

      // Guard against deadlocks when upstream dependencies were absent or broken
      if (runnable.length === 0) {
        const blockedByFailed = remaining.some((t) =>
          (t.dependencies || []).some((depId) =>
            tasks.some((dt) => dt.id === depId && (dt.status === 'failed' || dt.status === 'awaiting_approval'))
          )
        );
        if (blockedByFailed) break;
        runnable = [remaining[0]];
      }

      const autoRunnable = runnable.filter(
        (t) => !t.requiresApproval || t.approvalStatus === 'approved'
      );
      const approvalBlocked = runnable.filter(
        (t) => t.requiresApproval && t.approvalStatus !== 'approved'
      );

      if (autoRunnable.length === 0 && approvalBlocked.length > 0) {
        const gateTask = approvalBlocked[0];
        const gateIdx = tasks.findIndex((t) => t.id === gateTask.id);
        gateTask.status = 'awaiting_approval';
        activeMission.status = 'awaiting_approval';
        activeMission.currentStepId = gateTask.id;
        activeMission.activeStepIds = [];
        activeMission.currentStage = gateTask.stage || 'EXECUTE';
        activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
        activeMission.logs.push({
          id: `log-approval-gate-${Date.now()}-${gateIdx}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'APPROVAL',
          stage: gateTask.stage || 'EXECUTE',
          title: `Human Approval Required: Step 0${gateIdx + 1}`,
          message: `${gateTask.title} (${gateTask.approvalActionType || gateTask.tool}) paused for operator authorization. Reason: ${gateTask.approvalReason || 'Sensitive external action.'}`,
          stepId: gateTask.id,
          simulated: gateTask.simulated,
          toolType: gateTask.toolType,
        });

        sounds.playPause();
        const noOtherNonApprovalPending = remaining.every(
          (t) => t.requiresApproval && t.approvalStatus !== 'approved'
        );
        if (activeMission.artifacts.length > 0 && noOtherNonApprovalPending) {
          await finalizeVerificationReport(activeMission, runId, {
            keepStatus: true,
            switchTab: false,
          });
          return;
        }
        commitMissionState(activeMission);
        isExecutingRef.current = false;
        setIsLoopRunning(false);
        return;
      }

      const waveTasks = autoRunnable;
      const isParallelWave = waveTasks.length >= 2;
      const batchId = isParallelWave ? `wave-${++waveSeq}` : undefined;
      const waveStartEpoch = Date.now();
      const completedCountBefore = tasks.filter(
        (t) => t.status === 'completed' || t.status === 'simulated' || t.status === 'skipped'
      ).length;

      // Immutable upstream snapshots for this wave so sibling tasks do not read uncommitted siblings
      const dependencyOutputsSnapshot = tasks
        .filter((t) => t.status === 'completed')
        .map((t) => ({
          id: t.id,
          title: t.title,
          tool: t.tool,
          toolOutput: t.toolOutput,
          reasoning: t.reasoning,
        }));
      const completedTitlesSnapshot = tasks
        .filter((t) => t.status === 'completed')
        .map((t) => t.title);
      const artifactsSnapshot = [...activeMission.artifacts];

      for (const wt of waveTasks) {
        wt.status = 'running';
        wt.startedAt = new Date(waveStartEpoch).toISOString();
        wt.startedOffsetMs = !Number.isNaN(missionStartEpoch)
          ? Math.max(0, waveStartEpoch - missionStartEpoch)
          : waveStartEpoch - runStartedAt;
        wt.parallelBatchId = batchId;
        const upstreamCount = (wt.dependencies || []).filter((id) => doneIds.has(id)).length;
        wt.reasoningTrace = [
          {
            id: `trace-dispatch-${wt.id}-${waveStartEpoch}`,
            phase: 'DISPATCH',
            label: isParallelWave
              ? `Dispatched in parallel wave (${waveTasks.length}x)`
              : 'Dispatched to sub-agent executor',
            detail:
              upstreamCount > 0
                ? `Coordinating ${upstreamCount} verified upstream dependency output(s)`
                : 'No blocking upstream dependencies — starting immediately',
            status: 'active',
            timestampIso: new Date(waveStartEpoch).toISOString(),
            elapsedMs: 0,
          },
        ];
      }

      activeMission.activeStepIds = waveTasks.map((t) => t.id);
      activeMission.currentStepId = waveTasks[0].id;
      activeMission.currentStage = waveTasks[0].stage || 'EXECUTE';
      activeMission.status = 'executing';
      activeMission.progress = (completedCountBefore / totalTasks) * 100;
      sounds.playStepStart();

      if (isParallelWave) {
        activeMission.logs.push({
          id: `log-wave-start-${Date.now()}-${waveSeq}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'EXEC',
          stage: 'COORDINATE',
          title: `Executing Parallel Wave ${batchId} (${waveTasks.length} Concurrent Steps)`,
          message: `Running simultaneously via Promise.all: ${waveTasks.map((w) => `${w.title} (${w.tool})`).join(' + ')}`,
          stepId: waveTasks[0].id,
        });
      } else {
        const single = waveTasks[0];
        const sIdx = tasks.findIndex((t) => t.id === single.id);
        activeMission.logs.push({
          id: `log-step-start-${Date.now()}-${sIdx}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'EXEC',
          stage: single.stage || 'EXECUTE',
          title: `Executing Step 0${sIdx + 1} [${single.toolType}]`,
          message: `${single.title} (Tool: ${single.tool})`,
          stepId: single.id,
          simulated: single.simulated,
          toolType: single.toolType,
        });
      }

      commitMissionState(activeMission);

      let lastStreamRenderAt = 0;
      const flushStreamToView = (force = false) => {
        if (activeRunIdRef.current !== runId) return;
        const now = Date.now();
        if (!force && now - lastStreamRenderAt < 45) return;
        lastStreamRenderAt = now;

        const runningTextParts = waveTasks
          .map((wt) => {
            const txt = (wt.streamedContent || '').trim();
            return txt ? txt : '';
          })
          .filter(Boolean);
        activeMission.liveStreamText = runningTextParts.join('\n\n');
        setCurrentMission({
          ...activeMission,
          tasks: activeMission.tasks.map((t) => ({ ...t })),
          artifacts: [...activeMission.artifacts],
        });
      };

      const invokeBackendStep = async (taskPayload: Task) => {
        const res = await apiFetch(
          '/api/execute-step-stream',
          {
            method: 'POST',
            body: JSON.stringify({
              missionId: activeMission.id,
              goal: activeMission.goal,
              task: taskPayload,
              completedTasks: completedTitlesSnapshot,
              dependencyOutputs: dependencyOutputsSnapshot,
              artifacts: artifactsSnapshot,
              persona: activeMission.persona,
              executionDepth: activeMission.executionDepth,
              targetDeadline: activeMission.targetDeadline,
              clarificationAnswers: activeMission.clarificationAnswers,
              bypassClarification:
                !!activeMission.clarificationResolved && !activeMission.clarificationAnswers,
              demoMode: Boolean(activeMission.understanding?.isDemoExample),
              attachments: activeMission.attachments,
              businessProfile: activeMission.businessProfile,
            }),
          },
          idToken
        );

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.body || contentType.includes('application/json') || contentType.includes('text/html')) {
          const body = await parseApiJson<any>(res);
          return { httpStatus: res.status, ...body };
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalPayload: any = null;
        let finalHttpStatus = res.status;
        const liveTask = tasks.find((t) => t.id === taskPayload.id);

        const processLine = (line: string) => {
          const trimmedLine = line.trim();
          if (!trimmedLine) return;
          try {
            const evt = JSON.parse(trimmedLine);
            if (evt.type === 'trace' && evt.entry && liveTask) {
              const incoming = evt.entry;
              const prevTrace = Array.isArray(liveTask.reasoningTrace)
                ? liveTask.reasoningTrace.map((item) =>
                    item.status === 'active' ? { ...item, status: 'done' as const } : item
                  )
                : [];
              liveTask.reasoningTrace = [
                ...prevTrace,
                {
                  id: String(incoming.id || `trace-${Date.now()}`),
                  phase: String(incoming.phase || 'EXEC'),
                  label: String(incoming.label || ''),
                  detail: typeof incoming.detail === 'string' ? incoming.detail : undefined,
                  status: (incoming.status || 'active') as 'active' | 'done' | 'warn' | 'failed',
                  timestampIso: String(incoming.timestampIso || new Date().toISOString()),
                  elapsedMs: typeof incoming.elapsedMs === 'number' ? incoming.elapsedMs : undefined,
                },
              ];
              flushStreamToView(true);
            } else if (evt.type === 'status' && typeof evt.message === 'string') {
              activeMission.liveStreamStepTitle = evt.message;
              flushStreamToView(true);
            } else if (evt.type === 'chunk' && typeof evt.delta === 'string') {
              if (liveTask) {
                liveTask.streamedContent = `${liveTask.streamedContent || ''}${evt.delta}`;
              }
              activeMission.liveStreamStepTitle = taskPayload.title;
              flushStreamToView(false);
            } else if (evt.type === 'done') {
              if (typeof evt.httpStatus === 'number') {
                finalHttpStatus = evt.httpStatus;
              }
              finalPayload = evt.payload || {};
            }
          } catch {
            // Ignore malformed intermediate line
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            processLine(line);
          }
        }
        if (buffer.trim()) {
          processLine(buffer);
        }
        flushStreamToView(true);

        if (!finalPayload) {
          throw new Error('Streaming step completed without a final payload.');
        }
        return { httpStatus: finalHttpStatus, ...finalPayload };
      };

      const waveResults = await Promise.all(
        waveTasks.map(async (task) => {
          let localRecoveryMs = 0;
          const isWebsiteHtmlTask = String(task.expectedArtifact || '')
            .toLowerCase()
            .endsWith('.html');
          try {
            let stepData = await invokeBackendStep(task);
            if (activeRunIdRef.current !== runId) {
              return { task, outcome: 'aborted' as const, localRecoveryMs, finishedEpoch: Date.now() };
            }

            // If a required HTML prototype step returned invalid/empty HTML or failed, automatically retry once cleanly
            if (
              isWebsiteHtmlTask &&
              (stepData.status === 'FAILED' ||
                !stepData.verificationPassed ||
                !stepData.artifactPayload?.content ||
                stepData.artifactPayload.content.trim().length < 120)
            ) {
              task.status = 'retrying';
              task.reasoningTrace = [
                ...(task.reasoningTrace || []).map((t) =>
                  t.status === 'active' ? { ...t, status: 'warn' as const } : t
                ),
                {
                  id: `trace-html-retry-${Date.now()}`,
                  phase: 'RECOVERY',
                  label: 'Retrying HTML prototype synthesis',
                  detail: stepData.error || 'Initial HTML website step returned incomplete output',
                  status: 'active',
                  timestampIso: new Date().toISOString(),
                },
              ];
              flushStreamToView(true);
              void logClientFallbackToAdmin({
                operation: 'client/runExecutionPipeline/html_retry',
                tool: task.tool,
                reason: stepData.error || 'Initial HTML website step returned incomplete output',
                category: 'HTML_STEP_RETRY',
                fallbackUsed: 'Automatic 1x HTML step retry',
              });
              stepData = await invokeBackendStep(task);
              if (activeRunIdRef.current !== runId) {
                return { task, outcome: 'aborted' as const, localRecoveryMs, finishedEpoch: Date.now() };
              }
            }

            if (stepData.guestTrial) {
              updateTrialInfo(stepData.guestTrial);
            }

            if (stepData.httpStatus === 429 && stepData.code === 'GUEST_TRIAL_LIMIT_REACHED') {
              return {
                task,
                outcome: 'trial_limit' as const,
                stepData,
                localRecoveryMs,
                finishedEpoch: Date.now(),
              };
            }

            if (stepData.aiUnavailable) {
              return {
                task,
                outcome: 'ai_offline' as const,
                stepData,
                localRecoveryMs,
                finishedEpoch: Date.now(),
              };
            }

            if (stepData.status === 'AWAITING_APPROVAL') {
              return {
                task,
                outcome: 'awaiting_approval' as const,
                stepData,
                localRecoveryMs,
                finishedEpoch: Date.now(),
              };
            }

            if (
              stepData.draftPreviewFinalized ||
              (stepData.status === 'SUCCESS' &&
                stepData.verificationPassed &&
                task.tool === 'site_publisher' &&
                task.approvalStatus === 'approved')
            ) {
              return {
                task,
                outcome: 'completed' as const,
                stepData,
                localRecoveryMs,
                finishedEpoch: Date.now(),
              };
            }

            if (
              stepData.status === 'SIMULATED' ||
              stepData.simulated === true ||
              task.toolType === 'SIMULATED'
            ) {
              return {
                task,
                outcome: 'simulated' as const,
                stepData,
                localRecoveryMs,
                finishedEpoch: Date.now(),
              };
            }

            if (stepData.status === 'FAILED' || !stepData.verificationPassed) {
              const recStart = Date.now();
              const initialError = stepData.error || 'Tool execution or verification failed.';
              task.status = 'retrying';
              task.reasoningTrace = [
                ...(task.reasoningTrace || []).map((t) =>
                  t.status === 'active' ? { ...t, status: 'warn' as const } : t
                ),
                {
                  id: `trace-recover-diag-${Date.now()}`,
                  phase: 'DIAGNOSE',
                  label: 'Diagnosing failure for self-recovery',
                  detail: initialError,
                  status: 'active',
                  timestampIso: new Date().toISOString(),
                },
              ];
              flushStreamToView(true);
              let recoverData: any = null;
              try {
                const recRes = await apiFetch(
                  '/api/recover',
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      goal: activeMission.goal,
                      failedTask: task,
                      errorMessage: initialError,
                      completedTasks: completedTitlesSnapshot,
                    }),
                  },
                  idToken
                );
                recoverData = await parseApiJson<any>(recRes);
              } catch {}

              if (activeRunIdRef.current !== runId) {
                return { task, outcome: 'aborted' as const, localRecoveryMs, finishedEpoch: Date.now() };
              }

              if (
                recoverData?.recoverableAutomatically &&
                recoverData?.repairedInput &&
                (task.recoveryAttempts || 0) < 1
              ) {
                task.recoveryAttempts = (task.recoveryAttempts || 0) + 1;
                task.toolInput = recoverData.repairedInput;
                task.reasoningTrace = [
                  ...(task.reasoningTrace || []).map((t) =>
                    t.status === 'active' ? { ...t, status: 'done' as const } : t
                  ),
                  {
                    id: `trace-recover-retry-${Date.now()}`,
                    phase: 'RECOVERY',
                    label: 'Re-executing with repaired tool input',
                    detail: recoverData.suggestedStrategy || 'Automatic parameter repair',
                    status: 'active',
                    timestampIso: new Date().toISOString(),
                  },
                ];
                flushStreamToView(true);
                stepData = await invokeBackendStep(task);
                localRecoveryMs += Date.now() - recStart;
                if (activeRunIdRef.current !== runId) {
                  return { task, outcome: 'aborted' as const, localRecoveryMs, finishedEpoch: Date.now() };
                }
              } else {
                localRecoveryMs += Date.now() - recStart;
              }

              if (stepData.status === 'FAILED' || !stepData.verificationPassed) {
                return {
                  task,
                  outcome: 'failed' as const,
                  stepData,
                  recoverData,
                  error: stepData.error || initialError,
                  localRecoveryMs,
                  finishedEpoch: Date.now(),
                };
              }
            }

            return {
              task,
              outcome: 'completed' as const,
              stepData,
              localRecoveryMs,
              finishedEpoch: Date.now(),
            };
          } catch (stepErr: any) {
            if (isWebsiteHtmlTask) {
              void logClientFallbackToAdmin({
                operation: 'client/runExecutionPipeline/html_exception',
                tool: task.tool,
                reason: String(stepErr?.message || 'HTML prototype request failed'),
                category: 'HTML_STEP_EXCEPTION',
                fallbackUsed: 'Automatic 1x HTML exception retry',
              });
              try {
                const retryData = await invokeBackendStep(task);
                if (
                  activeRunIdRef.current === runId &&
                  retryData.status !== 'FAILED' &&
                  retryData.verificationPassed &&
                  retryData.artifactPayload?.content
                ) {
                  return {
                    task,
                    outcome: 'completed' as const,
                    stepData: retryData,
                    localRecoveryMs,
                    finishedEpoch: Date.now(),
                  };
                }
              } catch (retryErr: any) {
                void logClientFallbackToAdmin({
                  operation: 'client/runExecutionPipeline/html_exception_retry_failed',
                  tool: task.tool,
                  reason: String(retryErr?.message || 'HTML prototype retry failed'),
                  category: 'HTML_STEP_FAILED',
                  fallbackUsed: 'Show Try Again on Results screen',
                });
              }
            }
            return {
              task,
              outcome: 'exception' as const,
              error: stepErr?.message || 'Network / server exception',
              localRecoveryMs,
              finishedEpoch: Date.now(),
            };
          }
        })
      );

      if (activeRunIdRef.current !== runId) return;

      activeMission.activeStepIds = [];
      for (const wr of waveResults) {
        accumulatedRecoveryMs += wr.localRecoveryMs;
      }

      // First process any successful completions in this wave so partial checkpoints are preserved
      for (const wr of waveResults) {
        if (wr.outcome !== 'completed') continue;
        const { task, stepData, finishedEpoch } = wr;
        const idx = tasks.findIndex((t) => t.id === task.id);

        task.status = 'completed';
        task.completedAt = new Date(finishedEpoch).toISOString();
        task.finishedOffsetMs = !Number.isNaN(missionStartEpoch)
          ? Math.max(0, finishedEpoch - missionStartEpoch)
          : finishedEpoch - runStartedAt;
        task.reasoning = stepData.reasoning;
        task.executionBadge = stepData.executionBadge;
        task.toolInput = stepData.toolInput;
        task.toolOutput = stepData.toolOutput;
        task.modelUsed =
          stepData.toolOutput?.modelUsed ||
          stepData.toolInput?.modelUsed ||
          task.fastModelHint;
        task.executionTimeMs =
          typeof stepData.executionTimeMs === 'number'
            ? stepData.executionTimeMs
            : Math.max(1, finishedEpoch - waveStartEpoch);
        task.retryCount = stepData.retryCount || 0;
        task.reusedCachedResult = !!stepData.reusedCachedResult;
        const rawTrace: ReasoningTraceEvent[] =
          task.reasoningTrace && task.reasoningTrace.length > 0
            ? task.reasoningTrace
            : Array.isArray(stepData.reasoningTrace)
            ? (stepData.reasoningTrace as ReasoningTraceEvent[])
            : [];
        const settledTrace: ReasoningTraceEvent[] = rawTrace.map((item) =>
          item.status === 'active' ? { ...item, status: 'done' as const } : item
        );
        if (stepData.verificationEvidence) {
          settledTrace.push({
            id: `trace-verified-${task.id}-${finishedEpoch}`,
            phase: 'VERIFIED',
            label: task.reusedCachedResult ? 'Reused verified cache' : 'Output verified',
            detail: String(stepData.verificationEvidence),
            status: 'done',
            timestampIso: new Date(finishedEpoch).toISOString(),
            elapsedMs: Math.round(task.executionTimeMs || 0),
          });
        }
        task.reasoningTrace = settledTrace;
        if (Array.isArray(stepData.groundingSources)) {
          task.groundingSources = stepData.groundingSources;
          mergeGroundingSources(stepData.groundingSources);
        }
        task.error = undefined;
        task.verificationPassed = true;
        task.verificationEvidence = stepData.verificationEvidence;
        if (stepData.sourceLabel) {
          task.sourceLabel = stepData.sourceLabel as SourceLabelKind;
        }
        if (stepData.draftPreviewFinalized) {
          task.draftPreviewFinalized = true;
        }
        if (stepData.tavilyDiagnostic) {
          task.tavilyDiagnostic = stepData.tavilyDiagnostic;
        }

        activeMission.lastCheckpointStepId = task.id;

        if (task.tool === 'artifact_validator' && activeMission.artifacts.length > 0) {
          const htmlIdx = [...activeMission.artifacts]
            .reverse()
            .findIndex((a) => a.format === 'html' || (a.name || '').endsWith('.html'));
          const targetIdx =
            htmlIdx !== -1
              ? activeMission.artifacts.length - 1 - htmlIdx
              : activeMission.artifacts.length - 1;
          activeMission.artifacts[targetIdx] = {
            ...activeMission.artifacts[targetIdx],
            validated: true,
            validationSummary: stepData.verificationEvidence,
          };
        }

        if (stepData.artifactPayload) {
          const resolvedName =
            stepData.artifactPayload.name || task.expectedArtifact || `artifact_${idx}.json`;
          const existingArtIdx = activeMission.artifacts.findIndex(
            (a) => a.name.toLowerCase() === resolvedName.toLowerCase()
          );
          const newArtifact: Artifact = {
            id:
              existingArtIdx !== -1
                ? activeMission.artifacts[existingArtIdx].id
                : `art-${finishedEpoch}-${idx}`,
            name: resolvedName,
            format: stepData.artifactPayload.format || 'json',
            content: stepData.artifactPayload.content || '',
            stepId: task.id,
            timestamp: new Date(finishedEpoch).toLocaleTimeString(),
            isRealExecution: task.toolType === 'REAL',
            validated: !!stepData.artifactPayload.validated,
            validationSummary: stepData.artifactPayload.validationSummary,
            sourceLabel: (stepData.artifactPayload.sourceLabel ||
              stepData.sourceLabel) as SourceLabelKind | undefined,
          };
          task.outputArtifact = newArtifact;
          if (existingArtIdx !== -1) {
            activeMission.artifacts = activeMission.artifacts.map((a, aIdx) =>
              aIdx === existingArtIdx ? newArtifact : a
            );
          } else {
            activeMission.artifacts = [...activeMission.artifacts, newArtifact];
          }
        }

        if (Array.isArray(stepData.secondaryArtifacts)) {
          stepData.secondaryArtifacts.forEach((secArt: any, secIdx: number) => {
            const secName = String(secArt?.name || '').trim();
            const secContent = typeof secArt?.content === 'string' ? secArt.content : '';
            if (!secName || !secContent) return;
            const existingSecIdx = activeMission.artifacts.findIndex(
              (a) => a.name.toLowerCase() === secName.toLowerCase()
            );
            const secArtifact: Artifact = {
              id:
                existingSecIdx !== -1
                  ? activeMission.artifacts[existingSecIdx].id
                  : `art-${finishedEpoch}-${idx}-sec-${secIdx}`,
              name: secName,
              format: secArt.format || 'csv',
              content: secContent,
              stepId: task.id,
              timestamp: new Date(finishedEpoch).toLocaleTimeString(),
              isRealExecution: secArt.sourceLabel === 'Calculated result' || task.toolType === 'REAL',
              validated: secArt.validated !== false,
              validationSummary: secArt.validationSummary,
              sourceLabel: (secArt.sourceLabel || 'Calculated result') as SourceLabelKind,
            };
            if (existingSecIdx !== -1) {
              activeMission.artifacts = activeMission.artifacts.map((a, aIdx) =>
                aIdx === existingSecIdx ? secArtifact : a
              );
            } else {
              activeMission.artifacts = [...activeMission.artifacts, secArtifact];
            }
          });
        }

        task.logs = Array.isArray(stepData.logs) ? stepData.logs : [];

        const newLogs: ActivityLog[] =
          Array.isArray(stepData.missionLogs) && stepData.missionLogs.length > 0
            ? stepData.missionLogs.map((entry: any, lIdx: number) => ({
                id: entry?.id || `log-res-${finishedEpoch}-${idx}-${lIdx}`,
                timestamp: entry?.timestamp || new Date(finishedEpoch).toLocaleTimeString(),
                level: (entry?.level || (lIdx === 0 ? 'EXEC' : 'INFO')) as ActivityLog['level'],
                stage: (entry?.stage || task.stage || 'EXECUTE') as ActivityLog['stage'],
                title: entry?.title || `Step 0${idx + 1} Telemetry`,
                message: String(entry?.message || ''),
                stepId: task.id,
                simulated: task.simulated,
                toolType: task.toolType,
                payload: entry?.payload,
              }))
            : (stepData.logs || []).map((l: string, lIdx: number) => ({
                id: `log-res-${finishedEpoch}-${idx}-${lIdx}`,
                timestamp: new Date(finishedEpoch).toLocaleTimeString(),
                level: lIdx === 0 ? 'REASONING' : 'INFO',
                stage: task.stage || 'EXECUTE',
                title: `Step 0${idx + 1} Telemetry`,
                message: l,
                stepId: task.id,
                simulated: task.simulated,
                toolType: task.toolType,
              }));

        activeMission.logs = [
          ...activeMission.logs,
          ...newLogs,
          {
            id: `log-done-${finishedEpoch}-${idx}`,
            timestamp: new Date(finishedEpoch).toLocaleTimeString(),
            level: 'SUCCESS',
            stage: task.stage || 'EXECUTE',
            title: `Step 0${idx + 1} Verified Complete (${Math.round(task.executionTimeMs || 0)}ms${task.parallelBatchId ? ` · ${task.parallelBatchId}` : ''})`,
            message: `Tool ${task.tool} verified: ${stepData.verificationEvidence || 'OK'}`,
            stepId: task.id,
            simulated: task.simulated,
            toolType: task.toolType,
          },
        ];

        sounds.playStepComplete();
      }

      // Process simulated-sandbox steps (explicitly non-completed & unverified externally)
      for (const wr of waveResults) {
        if (wr.outcome !== 'simulated') continue;
        const { task, stepData, finishedEpoch } = wr;
        const idx = tasks.findIndex((t) => t.id === task.id);

        task.status = 'simulated';
        task.completedAt = new Date(finishedEpoch).toISOString();
        task.finishedOffsetMs = !Number.isNaN(missionStartEpoch)
          ? Math.max(0, finishedEpoch - missionStartEpoch)
          : finishedEpoch - runStartedAt;
        task.reasoning = stepData.reasoning;
        task.executionBadge = stepData.executionBadge;
        task.toolInput = stepData.toolInput;
        task.toolOutput = stepData.toolOutput;
        task.executionTimeMs =
          typeof stepData.executionTimeMs === 'number'
            ? stepData.executionTimeMs
            : Math.max(1, finishedEpoch - waveStartEpoch);
        task.retryCount = stepData.retryCount || 0;
        task.error = undefined;
        task.verificationPassed = false;
        task.verificationEvidence =
          stepData.verificationEvidence ||
          'Simulated draft prepared in safe sandbox only — external action was NOT executed.';
        task.sourceLabel = (stepData.sourceLabel || 'Awaiting external confirmation') as SourceLabelKind;
        task.reasoningTrace = [
          ...(task.reasoningTrace || []).map((item) =>
            item.status === 'active' ? { ...item, status: 'done' as const } : item
          ),
          {
            id: `trace-sim-${task.id}-${finishedEpoch}`,
            phase: 'SANDBOX',
            label: 'Sandbox draft completed (external action isolated)',
            detail: task.verificationEvidence,
            status: 'warn',
            timestampIso: new Date(finishedEpoch).toISOString(),
            elapsedMs: Math.round(task.executionTimeMs || 0),
          },
        ];

        if (stepData.artifactPayload) {
          const resolvedName =
            stepData.artifactPayload.name || task.expectedArtifact || `draft_${idx}.json`;
          const existingArtIdx = activeMission.artifacts.findIndex(
            (a) => a.name.toLowerCase() === resolvedName.toLowerCase()
          );
          const draftArtifact: Artifact = {
            id:
              existingArtIdx !== -1
                ? activeMission.artifacts[existingArtIdx].id
                : `art-${finishedEpoch}-${idx}`,
            name: resolvedName,
            format: stepData.artifactPayload.format || 'json',
            content: stepData.artifactPayload.content || '',
            stepId: task.id,
            timestamp: new Date(finishedEpoch).toLocaleTimeString(),
            isRealExecution: false,
            validated: false,
            validationSummary: stepData.verificationEvidence,
            sourceLabel: 'Awaiting external confirmation',
          };
          task.outputArtifact = draftArtifact;
          if (existingArtIdx !== -1) {
            activeMission.artifacts = activeMission.artifacts.map((a, aIdx) =>
              aIdx === existingArtIdx ? draftArtifact : a
            );
          } else {
            activeMission.artifacts = [...activeMission.artifacts, draftArtifact];
          }
        }

        task.logs = Array.isArray(stepData.logs) ? stepData.logs : [];
        activeMission.logs = [
          ...activeMission.logs,
          ...(task.logs || []).map((l: string, lIdx: number) => ({
            id: `log-sim-${finishedEpoch}-${idx}-${lIdx}`,
            timestamp: new Date(finishedEpoch).toLocaleTimeString(),
            level: 'INFO' as const,
            stage: task.stage || 'EXECUTE',
            title: `Step 0${idx + 1} Sandbox Telemetry`,
            message: l,
            stepId: task.id,
            simulated: true,
            toolType: 'SIMULATED' as const,
          })),
          {
            id: `log-sim-done-${finishedEpoch}-${idx}`,
            timestamp: new Date(finishedEpoch).toLocaleTimeString(),
            level: 'WARN',
            stage: task.stage || 'EXECUTE',
            title: `Step 0${idx + 1} Simulated Only (Not Completed Externally)`,
            message: `Tool ${task.tool} prepared a sandbox draft only: ${task.verificationEvidence}`,
            stepId: task.id,
            simulated: true,
            toolType: 'SIMULATED',
          },
        ];
      }

      const trialHit = waveResults.find((wr) => wr.outcome === 'trial_limit');
      if (trialHit) {
        const idx = tasks.findIndex((t) => t.id === trialHit.task.id);
        trialHit.task.status = 'paused';
        activeMission.status = 'paused';
        activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
        activeMission.logs.push({
          id: `log-step-trial-limit-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'WARN',
          stage: trialHit.task.stage || 'EXECUTE',
          title: `Paused at Step 0${idx + 1} — Guest Step Limit Reached`,
          message: trialHit.stepData.error,
          stepId: trialHit.task.id,
        });
        sounds.playPause();
        commitMissionState(activeMission);
        isExecutingRef.current = false;
        setIsLoopRunning(false);
        openAuthModal(trialHit.stepData.error);
        return;
      }

      const backendGate = waveResults.find((wr) => wr.outcome === 'awaiting_approval');
      if (backendGate) {
        const idx = tasks.findIndex((t) => t.id === backendGate.task.id);
        backendGate.task.status = 'awaiting_approval';
        activeMission.status = 'awaiting_approval';
        activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
        activeMission.logs.push({
          id: `log-backend-gate-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'APPROVAL',
          stage: backendGate.task.stage || 'EXECUTE',
          title: `Backend Approval Gate Enforced: Step 0${idx + 1}`,
          message: backendGate.stepData.approvalReason || 'Operator approval required.',
          stepId: backendGate.task.id,
        });
        sounds.playPause();
        commitMissionState(activeMission);
        isExecutingRef.current = false;
        setIsLoopRunning(false);
        return;
      }

      const offlineHit = waveResults.find((wr) => wr.outcome === 'ai_offline');
      if (offlineHit) {
        for (const t of tasks) {
          if (t.status === 'running') {
            t.status = 'pending';
          }
        }
        const politeReason =
          String(offlineHit.stepData?.message || '').trim() ||
          'Automated AI processing is temporarily unavailable right now. Your mission progress has been preserved and saved to your "Saved for Follow-Up" queue.';
        activeMission.status = 'paused';
        activeMission.currentStepId = offlineHit.task.id;
        activeMission.currentStage = offlineHit.task.stage || 'EXECUTE';
        activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
        activeMission.logs.push({
          id: `log-ai-offline-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'WARN',
          stage: offlineHit.task.stage || 'EXECUTE',
          title: 'Paused Gracefully — Saved for Follow-Up',
          message: politeReason,
          stepId: offlineHit.task.id,
        });
        sounds.playPause();
        commitMissionState(activeMission);
        queueMissionForFollowUp({
          goal: activeMission.goal,
          persona: activeMission.persona,
          executionDepth: activeMission.executionDepth,
          targetDeadline: activeMission.targetDeadline,
          demoMode: Boolean(activeMission.understanding?.isDemoExample),
          businessProfile: activeMission.businessProfile,
          attachments: activeMission.attachments,
          missionId: activeMission.id,
          reason: politeReason,
        });
        isExecutingRef.current = false;
        setIsLoopRunning(false);
        return;
      }

      const fatalHit = waveResults.find(
        (wr) => wr.outcome === 'failed' || wr.outcome === 'exception'
      );
      if (fatalHit) {
        const idx = tasks.findIndex((t) => t.id === fatalHit.task.id);
        const task = fatalHit.task;
        task.status = 'failed';
        task.completedAt = new Date(fatalHit.finishedEpoch).toISOString();
        task.error = toFriendlyCustomerError(fatalHit.error, task.tool);
        task.reasoningTrace = [
          ...(task.reasoningTrace || []).map((item) =>
            item.status === 'active' ? { ...item, status: 'failed' as const } : item
          ),
          {
            id: `trace-failed-${task.id}-${fatalHit.finishedEpoch}`,
            phase: 'HALTED',
            label: 'Sub-agent paused safely',
            detail: task.error,
            status: 'failed',
            timestampIso: new Date(fatalHit.finishedEpoch).toISOString(),
          },
        ];
        if (fatalHit.outcome === 'failed') {
          task.retryCount = fatalHit.stepData?.retryCount || 0;
          task.verificationPassed = false;
          task.logs = fatalHit.stepData?.logs || [];
          task.recoveryStrategy = fatalHit.recoverData
            ? toFriendlyRecoveryNote(
                `${fatalHit.recoverData.diagnosis} — ${fatalHit.recoverData.suggestedStrategy}`,
                task.tool
              )
            : 'Choose "Continue with estimates" to apply sensible defaults and finish your mission.';
        } else {
          task.recoveryStrategy =
            'Your saved work is safe. Choose "Continue with estimates" or try this step again.';
        }

        activeMission.status = 'failed';
        activeMission.currentStepId = task.id;
        activeMission.currentStage = 'VERIFY_RECOVER';
        activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
        activeMission.phaseTimings = {
          ...(activeMission.phaseTimings || {}),
          executionMs: (activeMission.phaseTimings?.executionMs || 0) + (Date.now() - runStartedAt),
          recoveryMs: accumulatedRecoveryMs,
        };
        activeMission.logs.push({
          id: `log-err-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'WARN',
          stage: 'VERIFY_RECOVER',
          title: `Step 0${idx + 1} Paused Safely`,
          message: `${task.error} | Next step: ${task.recoveryStrategy}`,
          stepId: task.id,
          toolType: task.toolType,
        });

        sounds.playPause();
        commitMissionState(activeMission);
        isExecutingRef.current = false;
        setIsLoopRunning(false);
        return;
      }

      const completedNow = tasks.filter(
        (t) => t.status === 'completed' || t.status === 'simulated' || t.status === 'skipped'
      ).length;
      activeMission.progress = (completedNow / totalTasks) * 100;
      activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
      commitMissionState(activeMission);
    }

    if (activeRunIdRef.current !== runId) return;

    if (isCancelledRef.current) {
      activeMission.status = 'cancelled';
      activeMission.activeStepIds = [];
      activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
      activeMission.logs.push({
        id: `log-cancel-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(),
        level: 'WARN',
        title: 'Mission Aborted',
        message: 'Operator invoked safe cancellation. Completed checkpoints preserved.',
      });
      commitMissionState(activeMission);
      isExecutingRef.current = false;
      setIsLoopRunning(false);
      return;
    }

    activeMission.status = 'completed';
    activeMission.progress = 100;
    activeMission.activeStepIds = [];
    activeMission.elapsedMs = existingElapsedMs + (Date.now() - runStartedAt);
    activeMission.phaseTimings = {
      ...(activeMission.phaseTimings || {}),
      executionMs: (activeMission.phaseTimings?.executionMs || 0) + (Date.now() - runStartedAt),
      recoveryMs: accumulatedRecoveryMs,
    };
    await finalizeVerificationReport(activeMission, runId);
  };

  // Human Approval Gate Handlers
  const handleApproveTask = (taskId: string) => {
    if (!currentMission || isExecutingRef.current) return;
    const idx = currentMission.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;

    const updatedTasks = currentMission.tasks.map((t, i) =>
      i === idx
        ? { ...t, approvalStatus: 'approved' as const, status: 'pending' as const }
        : t
    );

    const updatedMission: Mission = {
      ...currentMission,
      status: 'executing',
      tasks: updatedTasks,
      logs: [
        ...currentMission.logs,
        {
          id: `log-approved-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'APPROVAL',
          stage: updatedTasks[idx].stage,
          title: `Operator Approved Step 0${idx + 1}`,
          message: `Authorization granted for "${updatedTasks[idx].title}" (${updatedTasks[idx].tool}). Resuming execution.`,
          stepId: taskId,
        },
      ],
    };

    commitMissionState(updatedMission);
    runExecutionPipeline(updatedMission, idx, updatedMission.elapsedMs || 0);
  };

  const handleRejectTask = (taskId: string) => {
    if (!currentMission || isExecutingRef.current) return;
    const idx = currentMission.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;

    const isSitePublisher = currentMission.tasks[idx].tool === 'site_publisher';
    const updatedTasks = currentMission.tasks.map((t, i) =>
      i === idx
        ? {
            ...t,
            approvalStatus: 'rejected' as const,
            status: 'skipped' as const,
            verificationPassed: isSitePublisher ? true : t.verificationPassed,
            reasoning: isSitePublisher
              ? 'Publishing skipped by operator — starter website kept as a local prototype preview.'
              : 'Operator declined approval; step skipped safely and upstream drafts preserved.',
          }
        : t
    );

    const updatedMission: Mission = {
      ...currentMission,
      status: 'executing',
      tasks: updatedTasks,
      progress: ((idx + 1) / updatedTasks.length) * 100,
      logs: [
        ...currentMission.logs,
        {
          id: `log-rejected-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'WARN',
          stage: updatedTasks[idx].stage,
          title: `Operator Declined Step 0${idx + 1}`,
          message: `Skipped "${updatedTasks[idx].title}" safely. Drafts and completed work preserved.`,
          stepId: taskId,
        },
      ],
    };

    commitMissionState(updatedMission);
    runExecutionPipeline(updatedMission, idx + 1, updatedMission.elapsedMs || 0);
  };

  // Stage 5 Failure Recovery Handlers
  const handleRetryFailedTask = (taskId: string) => {
    if (!currentMission || isExecutingRef.current) return;
    const idx = currentMission.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) return;

    const updatedTasks = currentMission.tasks.map((t, i) =>
      i === idx ? { ...t, status: 'retrying' as const, error: undefined } : t
    );

    const updatedMission: Mission = {
      ...currentMission,
      status: 'executing',
      tasks: updatedTasks,
      logs: [
        ...currentMission.logs,
        {
          id: `log-manual-retry-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'RETRY',
          stage: 'VERIFY_RECOVER',
          title: `Operator Triggered Checkpoint Retry`,
          message: `Retrying "${updatedTasks[idx].title}" from preserved checkpoint.`,
          stepId: taskId,
        },
      ],
    };

    commitMissionState(updatedMission);
    runExecutionPipeline(updatedMission, idx, updatedMission.elapsedMs || 0);
  };

  const handleContinueWithEstimates = async () => {
    if (!currentMission || isExecutingRef.current) return;

    if (currentMission.tasks.length === 0) {
      handleRetryPlanning();
      return;
    }

    const failedOrStalledIndices = currentMission.tasks
      .map((t, i) => (t.status === 'failed' || t.status === 'paused' || t.status === 'running' ? i : -1))
      .filter((i) => i !== -1);

    if (failedOrStalledIndices.length === 0) {
      handleResume();
      return;
    }

    sounds.playStepStart();
    isExecutingRef.current = true;
    setIsLoopRunning(true);

    const updatedTasks = currentMission.tasks.map((t) => ({ ...t }));
    const updatedArtifacts = [...currentMission.artifacts];
    const extraLogs: ActivityLog[] = [];

    for (const idx of failedOrStalledIndices) {
      const targetTask = updatedTasks[idx];
      let resolvedStepData: any = null;
      try {
        const res = await apiFetch(
          '/api/execute-step',
          {
            method: 'POST',
            body: JSON.stringify({
              missionId: currentMission.id,
              goal: currentMission.goal,
              task: { ...targetTask, status: 'pending' },
              completedTasks: updatedTasks.filter((t) => t.status === 'completed').map((t) => t.title),
              dependencyOutputs: [],
              artifacts: updatedArtifacts,
              persona: currentMission.persona,
              executionDepth: currentMission.executionDepth,
              targetDeadline: currentMission.targetDeadline,
              clarificationAnswers: currentMission.clarificationAnswers,
              bypassClarification: true,
              demoMode: Boolean(currentMission.understanding?.isDemoExample),
              continueWithEstimates: true,
              attachments: currentMission.attachments,
              businessProfile: currentMission.businessProfile,
            }),
          },
          idToken
        );
        if (res.ok) {
          resolvedStepData = await parseApiJson<any>(res);
        }
      } catch {
        // Offline client-side estimate fallback below ensures mission never stalls
      }

      const nowEpoch = Date.now();
      const friendlyReasoning =
        resolvedStepData?.reasoning ||
        'I used sensible estimates for the pricing step so we can keep moving.';

      targetTask.status = 'completed';
      targetTask.completedAt = new Date(nowEpoch).toISOString();
      targetTask.error = undefined;
      targetTask.recoveryStrategy = undefined;
      targetTask.verificationPassed = true;
      targetTask.reasoning = friendlyReasoning;
      targetTask.sourceLabel =
        (resolvedStepData?.sourceLabel as SourceLabelKind | undefined) || 'Estimated projection';
      targetTask.executionBadge =
        resolvedStepData?.executionBadge || '[ESTIMATED PROJECTION · CONTINUED]';
      targetTask.toolInput = resolvedStepData?.toolInput || { mode: 'continue_with_estimates' };
      targetTask.toolOutput = resolvedStepData?.toolOutput || {
        label: 'Estimated projection',
        friendlyCustomerNote: friendlyReasoning,
      };
      targetTask.verificationEvidence =
        resolvedStepData?.verificationEvidence || 'Completed step cleanly using Estimated projection.';

      if (resolvedStepData?.artifactPayload) {
        const resolvedName =
          resolvedStepData.artifactPayload.name ||
          targetTask.expectedArtifact ||
          `estimated_projection_${idx + 1}.md`;
        const existingArtIdx = updatedArtifacts.findIndex(
          (a) => a.name.toLowerCase() === resolvedName.toLowerCase()
        );
        const newArtifact: Artifact = {
          id:
            existingArtIdx !== -1
              ? updatedArtifacts[existingArtIdx].id
              : `art-est-${nowEpoch}-${idx}`,
          name: resolvedName,
          format: resolvedStepData.artifactPayload.format || 'markdown',
          content: resolvedStepData.artifactPayload.content || '',
          stepId: targetTask.id,
          timestamp: new Date(nowEpoch).toLocaleTimeString(),
          isRealExecution: targetTask.toolType === 'REAL',
          validated: true,
          validationSummary:
            resolvedStepData.artifactPayload.validationSummary ||
            'Estimated projection deliverable prepared.',
          sourceLabel:
            (resolvedStepData.artifactPayload.sourceLabel as SourceLabelKind | undefined) ||
            'Estimated projection',
        };
        targetTask.outputArtifact = newArtifact;
        if (existingArtIdx !== -1) {
          updatedArtifacts[existingArtIdx] = newArtifact;
        } else {
          updatedArtifacts.push(newArtifact);
        }
      }

      if (Array.isArray(resolvedStepData?.secondaryArtifacts)) {
        resolvedStepData.secondaryArtifacts.forEach((secArt: any, secIdx: number) => {
          const secName = String(secArt?.name || '').trim();
          const secContent = typeof secArt?.content === 'string' ? secArt.content : '';
          if (!secName || !secContent) return;
          const existingSecIdx = updatedArtifacts.findIndex(
            (a) => a.name.toLowerCase() === secName.toLowerCase()
          );
          const secArtifact: Artifact = {
            id:
              existingSecIdx !== -1
                ? updatedArtifacts[existingSecIdx].id
                : `art-est-${nowEpoch}-${idx}-sec-${secIdx}`,
            name: secName,
            format: secArt.format || 'csv',
            content: secContent,
            stepId: targetTask.id,
            timestamp: new Date(nowEpoch).toLocaleTimeString(),
            isRealExecution: secArt.sourceLabel === 'Calculated result' || targetTask.toolType === 'REAL',
            validated: secArt.validated !== false,
            validationSummary: secArt.validationSummary,
            sourceLabel: (secArt.sourceLabel || 'Calculated result') as SourceLabelKind,
          };
          if (existingSecIdx !== -1) {
            updatedArtifacts[existingSecIdx] = secArtifact;
          } else {
            updatedArtifacts.push(secArtifact);
          }
        });
      }

      targetTask.logs = Array.isArray(resolvedStepData?.logs) ? resolvedStepData.logs : targetTask.logs;
      if (Array.isArray(resolvedStepData?.groundingSources)) {
        targetTask.groundingSources = resolvedStepData.groundingSources;
      }

      if (Array.isArray(resolvedStepData?.missionLogs) && resolvedStepData.missionLogs.length > 0) {
        resolvedStepData.missionLogs.forEach((entry: any, lIdx: number) => {
          extraLogs.push({
            id: entry?.id || `log-retry-step-${nowEpoch}-${idx}-${lIdx}`,
            timestamp: entry?.timestamp || new Date(nowEpoch).toLocaleTimeString(),
            level: (entry?.level || 'INFO') as ActivityLog['level'],
            stage: (entry?.stage || targetTask.stage || 'EXECUTE') as ActivityLog['stage'],
            title: entry?.title || `Step 0${idx + 1} Telemetry`,
            message: String(entry?.message || ''),
            stepId: targetTask.id,
            simulated: targetTask.simulated,
            toolType: targetTask.toolType,
            payload: entry?.payload,
          });
        });
      }

      extraLogs.push({
        id: `log-est-${nowEpoch}-${idx}`,
        timestamp: new Date(nowEpoch).toLocaleTimeString(),
        level: 'SUCCESS',
        stage: targetTask.stage || 'EXECUTE',
        title: `Step 0${idx + 1} Continued With Estimates`,
        message: friendlyReasoning,
        stepId: targetTask.id,
        toolType: targetTask.toolType,
      });
    }

    const doneCount = updatedTasks.filter(
      (t) => t.status === 'completed' || t.status === 'skipped'
    ).length;

    const updatedMission: Mission = {
      ...currentMission,
      status: 'executing',
      tasks: updatedTasks,
      artifacts: updatedArtifacts,
      progress: (doneCount / updatedTasks.length) * 100,
      logs: [...currentMission.logs, ...extraLogs],
    };

    commitMissionState(updatedMission);
    isExecutingRef.current = false;
    setIsLoopRunning(false);

    const nextPendingIdx = updatedTasks.findIndex(
      (t) => t.status === 'pending' || t.status === 'retrying'
    );
    if (nextPendingIdx !== -1) {
      runExecutionPipeline(updatedMission, nextPendingIdx, updatedMission.elapsedMs || 0);
    } else {
      const runId = ++activeRunIdRef.current;
      await finalizeVerificationReport({ ...updatedMission, status: 'completed', progress: 100 }, runId);
    }
  };

  const handleFinalizePartialDelivery = async () => {
    if (!currentMission || isExecutingRef.current) return;
    const runId = ++activeRunIdRef.current;
    await finalizeVerificationReport(currentMission, runId);
  };

  const handleRetryWebsitePrototype = async () => {
    const active = missionRef.current;
    if (!active || isRetryingWebsite || isExecutingRef.current) return;
    setIsRetryingWebsite(true);
    sounds.playStepStart();

    const existingWebTask = active.tasks.find((t) =>
      String(t.expectedArtifact || '').toLowerCase().endsWith('.html')
    );
    const webTask: Task = existingWebTask
      ? { ...existingWebTask, status: 'pending', error: undefined }
      : {
          id: 'step-website-retry',
          title: 'Build Starter Website Prototype',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Create a responsive single-file HTML5 starter website prototype tailored to "${active.goal}" with a clear unpublished local preview notice.`,
          expectedArtifact: 'starter_website_prototype.html',
          estimatedDurationSec: 4,
          requiresApproval: false,
          approvalStatus: 'not_required',
          dependencies: [],
          status: 'pending',
        };

    const dependencyOutputs = active.tasks
      .filter((t) => t.status === 'completed' && t.id !== webTask.id)
      .map((t) => ({
        id: t.id,
        title: t.title,
        tool: t.tool,
        toolOutput: t.toolOutput,
        reasoning: t.reasoning,
      }));

    const attemptWebsiteStep = async () => {
      const res = await apiFetch(
        '/api/execute-step',
        {
          method: 'POST',
          body: JSON.stringify({
            goal: active.goal,
            task: webTask,
            completedTasks: active.tasks
              .filter((t) => t.status === 'completed')
              .map((t) => t.title),
            dependencyOutputs,
            artifacts: active.artifacts,
            persona: active.persona,
            executionDepth: active.executionDepth,
            targetDeadline: active.targetDeadline,
            clarificationAnswers: active.clarificationAnswers,
            bypassClarification: true,
            demoMode: Boolean(active.understanding?.isDemoExample),
            attachments: active.attachments,
            businessProfile: active.businessProfile,
          }),
        },
        idToken
      );
      const data = await parseApiJson<any>(res);
      if (!res.ok || data.status === 'FAILED' || !data.artifactPayload?.content) {
        throw new Error(data.error || 'Website prototype step did not return HTML content');
      }
      return data;
    };

    try {
      let stepData: any = null;
      try {
        stepData = await attemptWebsiteStep();
      } catch (firstErr: any) {
        void logClientFallbackToAdmin({
          operation: 'client/retryWebsitePrototype_attempt_1',
          tool: webTask.tool,
          reason: String(firstErr?.message || 'First website preview retry failed'),
          category: 'WEBSITE_RETRY_ATTEMPT_1',
          fallbackUsed: 'Automatic second retry',
        });
        stepData = await attemptWebsiteStep();
      }

      const finishedEpoch = Date.now();
      const resolvedName =
        stepData.artifactPayload.name || webTask.expectedArtifact || 'starter_website_prototype.html';
      const newArtifact: Artifact = {
        id: `art-web-${finishedEpoch}`,
        name: resolvedName,
        format: 'html',
        content: stepData.artifactPayload.content,
        stepId: webTask.id,
        timestamp: new Date(finishedEpoch).toLocaleTimeString(),
        isRealExecution: false,
        validated: true,
        validationSummary: stepData.verificationEvidence || 'Website prototype rebuilt cleanly.',
        sourceLabel: (stepData.artifactPayload.sourceLabel || stepData.sourceLabel || 'AI-generated draft') as SourceLabelKind,
      };

      const updatedTask: Task = {
        ...webTask,
        status: 'completed',
        completedAt: new Date(finishedEpoch).toISOString(),
        reasoning: stepData.reasoning,
        executionBadge: stepData.executionBadge,
        toolOutput: stepData.toolOutput,
        verificationPassed: true,
        verificationEvidence: stepData.verificationEvidence,
        outputArtifact: newArtifact,
      };

      const updatedTasks = existingWebTask
        ? active.tasks.map((t) => (t.id === existingWebTask.id ? updatedTask : t))
        : [...active.tasks, updatedTask];

      const existingArtIdx = active.artifacts.findIndex(
        (a) => a.name.toLowerCase() === resolvedName.toLowerCase()
      );
      const updatedArtifacts =
        existingArtIdx !== -1
          ? active.artifacts.map((a, idx) => (idx === existingArtIdx ? newArtifact : a))
          : [...active.artifacts, newArtifact];

      const pendingApprovalLeft = updatedTasks.some(
        (t) => t.status === 'awaiting_approval' || (t.requiresApproval && t.approvalStatus === 'pending_approval')
      );

      const refreshedMission: Mission = {
        ...active,
        status: pendingApprovalLeft ? 'awaiting_approval' : 'completed',
        tasks: updatedTasks,
        artifacts: updatedArtifacts,
        logs: [
          ...active.logs,
          {
            id: `log-web-retry-${finishedEpoch}`,
            timestamp: new Date(finishedEpoch).toLocaleTimeString(),
            level: 'SUCCESS',
            stage: 'EXECUTE',
            title: 'Website Prototype Generated',
            message: `Rebuilt '${resolvedName}' cleanly for local preview.`,
            stepId: webTask.id,
          },
        ],
      };

      const runId = ++activeRunIdRef.current;
      await finalizeVerificationReport(refreshedMission, runId, {
        keepStatus: pendingApprovalLeft,
        switchTab: true,
      });
      sounds.playStepComplete();
    } catch (finalErr: any) {
      void logClientFallbackToAdmin({
        operation: 'client/retryWebsitePrototype_failed',
        tool: webTask.tool,
        reason: String(finalErr?.message || 'Website prototype Try Again failed after retry'),
        category: 'WEBSITE_RETRY_FAILED',
        fallbackUsed: 'Kept incomplete notice for user',
      });
    } finally {
      setIsRetryingWebsite(false);
    }
  };

  // Standard Execution Control Handlers
  const handlePause = () => {
    isPausedRef.current = true;
    sounds.playPause();
    if (currentMission) {
      const updated: Mission = {
        ...currentMission,
        status: 'paused',
        logs: [
          ...currentMission.logs,
          {
            id: `log-pause-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'WARN',
            title: 'Operator Pause',
            message: 'Execution loop frozen by operator. State preserved at checkpoint.',
          },
        ],
      };
      commitMissionState(updated);
    }
  };

  const handleResume = () => {
    isPausedRef.current = false;
    sounds.playStepStart();
    if (currentMission) {
      // Any task left in 'running' or 'paused' state from a disconnected session resets cleanly to 'pending'
      const normalizedTasks = currentMission.tasks.map((t) =>
        t.status === 'running' || t.status === 'paused'
          ? { ...t, status: 'pending' as const }
          : t
      );

      const updated: Mission = {
        ...currentMission,
        status: 'executing',
        tasks: normalizedTasks,
        logs: [
          ...currentMission.logs,
          {
            id: `log-resume-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'INFO',
            title: 'Execution Resumed from Checkpoint',
            message: 'Continuing autonomous pipeline without repeating already-completed steps.',
          },
        ],
      };
      commitMissionState(updated);

      if (updated.tasks.length === 0) {
        void planAndLaunchMission({ targetMission: updated });
        return;
      }

      if (!isExecutingRef.current) {
        const nextIdx = updated.tasks.findIndex(
          (t) => t.status === 'pending' || t.status === 'retrying'
        );
        if (nextIdx !== -1) {
          runExecutionPipeline(updated, nextIdx, updated.elapsedMs || 0);
        } else {
          const runId = ++activeRunIdRef.current;
          void finalizeVerificationReport({ ...updated, status: 'completed', progress: 100 }, runId);
        }
      }
    }
  };

  const handleCancel = () => {
    isCancelledRef.current = true;
    isPausedRef.current = false;
    sounds.playPause();
    if (!isExecutingRef.current && currentMission) {
      const updated: Mission = {
        ...currentMission,
        status: 'cancelled',
        logs: [
          ...currentMission.logs,
          {
            id: `log-cancel-idle-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'WARN',
            title: 'Mission Cancelled',
            message: 'Operator cancelled mission at gate/checkpoint.',
          },
        ],
      };
      commitMissionState(updated);
    }
  };

  const handleStepNext = () => {
    if (isPausedRef.current) {
      isPausedRef.current = false;
      setTimeout(() => {
        isPausedRef.current = true;
      }, 500);
    }
  };

  const handleSetSpeed = (speed: number) => {
    if (currentMission) {
      commitMissionState({
        ...currentMission,
        executionSpeed: speed,
      });
    }
  };

  const handleRetryPlanning = () => {
    if (!currentMission || isPlanning) return;
    const retryMission: Mission = {
      ...currentMission,
      status: 'planning',
      currentStage: 'UNDERSTAND',
      logs: [
        ...currentMission.logs,
        {
          id: `log-retry-plan-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'RETRY',
          stage: 'UNDERSTAND',
          title: 'Retrying Mission Planning',
          message: 'Re-running planning on the same project without creating a duplicate.',
        },
      ],
    };
    commitMissionState(retryMission);
    void planAndLaunchMission({
      targetMission: retryMission,
      clarificationAnswers: retryMission.clarificationAnswers,
      bypassClarification: Boolean(retryMission.clarificationResolved),
    });
  };

  const handleRestartMission = () => {
    if (!currentMission || isPlanning) return;
    if (currentMission.tasks.length === 0 && currentMission.status === 'failed') {
      handleRetryPlanning();
      return;
    }
    handleStartMission({
      goal: currentMission.goal,
      persona: currentMission.persona,
      executionDepth: currentMission.executionDepth,
      targetDeadline: currentMission.targetDeadline,
      demoMode: Boolean(currentMission.understanding?.isDemoExample),
      attachments: currentMission.attachments,
      businessProfile: currentMission.businessProfile,
    });
  };

  const handleSelectMission = (m: Mission) => {
    speechController.stop();
    setIsHistoryOpen(false);
    setIsChatOpen(false);
    setSelectedArtifact(null);
    setActiveMissionId(m.id);
    setCurrentMission(m);
    missionRef.current = m;
    setActiveTab(m.report && m.status === 'completed' ? 'report' : 'execution');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleRetryFollowUpItem = async (item: FollowUpQueueItem) => {
    if (isPlanning || isExecutingRef.current) return;
    handleRemoveFollowUpItem(item.id);
    if (item.missionId) {
      const existing = missionHistoryRef.current.find((m) => m.id === item.missionId);
      if (existing && existing.tasks.length > 0 && existing.status === 'paused') {
        setIsHistoryOpen(false);
        setIsChatOpen(false);
        setSelectedArtifact(null);
        setActiveMissionId(existing.id);
        setCurrentMission(existing);
        missionRef.current = existing;
        setActiveTab('execution');
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        const normalizedTasks = existing.tasks.map((t) =>
          t.status === 'running' || t.status === 'paused' ? { ...t, status: 'pending' as const } : t
        );
        const resumed: Mission = { ...existing, status: 'executing', tasks: normalizedTasks };
        commitMissionState(resumed);
        const nextIdx = resumed.tasks.findIndex(
          (t) => t.status === 'pending' || t.status === 'retrying'
        );
        if (nextIdx !== -1) {
          void runExecutionPipeline(resumed, nextIdx, resumed.elapsedMs || 0);
        } else {
          const runId = ++activeRunIdRef.current;
          void finalizeVerificationReport({ ...resumed, status: 'completed', progress: 100 }, runId);
        }
        return;
      }
    }
    setAiOfflineNotice(null);
    await handleStartMission({
      goal: item.goal,
      persona: item.persona,
      executionDepth: item.executionDepth,
      targetDeadline: item.targetDeadline,
      selectedFocuses: item.selectedFocuses,
      demoMode: item.demoMode,
      businessProfile: item.businessProfile,
    });
  };

  const handleForkGoal = () => {
    setActiveTab('dashboard');
  };

  const handleContinueMission = async (
    instruction: string,
    actionMode?: 'continue' | 'improve' | 'add' | 'fix',
    targetMissionOverride?: Mission
  ) => {
    const baseMission = targetMissionOverride || missionRef.current;
    const trimmed = instruction.trim();
    if (!baseMission || !trimmed || isPlanning || isContinuing) return;

    activeRunIdRef.current += 1;
    isExecutingRef.current = false;
    isPausedRef.current = false;
    isCancelledRef.current = false;
    setIsLoopRunning(false);
    setIsContinuing(true);
    setIsHistoryOpen(false);
    setIsChatOpen(false);
    setSelectedArtifact(null);
    setActiveMissionId(baseMission.id);
    setCurrentMission(baseMission);
    missionRef.current = baseMission;
    setActiveTab('execution');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    speechController.stop();

    const previousVersionNum = baseMission.currentVersion || 1;
    const nextVersionNum = previousVersionNum + 1;

    // Preserve a deep checkpoint snapshot before applying incremental updates
    const snapshotEntry: MissionVersion = {
      versionNumber: previousVersionNum,
      createdAt: new Date().toISOString(),
      changeRequest: trimmed,
      changeSummary:
        baseMission.lastChangeSummary ||
        `Saved checkpoint (Version ${previousVersionNum}) before applying: "${trimmed.slice(0, 90)}"`,
      actionMode: actionMode || 'improve',
      snapshot: {
        title: baseMission.title,
        goal: baseMission.goal,
        status: baseMission.status,
        progress: baseMission.progress,
        tasks: baseMission.tasks.map((t) => ({ ...t })),
        artifacts: baseMission.artifacts.map((a) => ({ ...a })),
        report: baseMission.report,
        understanding: baseMission.understanding,
      },
    };
    const nextVersions = [...(baseMission.versions || []), snapshotEntry].slice(-8);

    try {
      const response = await apiFetch(
        '/api/mission/continue',
        {
          method: 'POST',
          body: JSON.stringify({
            missionId: baseMission.id,
            goal: baseMission.goal,
            title: baseMission.title,
            changeRequest: trimmed,
            actionMode,
            existingTasks: baseMission.tasks,
            existingArtifacts: baseMission.artifacts,
            clarificationAnswers: baseMission.clarificationAnswers,
            businessProfile: baseMission.businessProfile,
          }),
        },
        idToken
      );

      const data = await parseApiJson(response);
      if (data?.aiUnavailable) {
        const politeReason =
          String(data.message || '').trim() ||
          'Automated AI processing is temporarily unavailable right now. Your follow-up request has been saved to your "Saved for Follow-Up" queue.';
        queueMissionForFollowUp({
          goal: `${baseMission.title}: ${trimmed}`,
          persona: baseMission.persona,
          executionDepth: baseMission.executionDepth,
          targetDeadline: baseMission.targetDeadline,
          demoMode: Boolean(baseMission.understanding?.isDemoExample),
          businessProfile: baseMission.businessProfile,
          missionId: baseMission.id,
          reason: politeReason,
        });
        setIsContinuing(false);
        return;
      }
      if (!response.ok) {
        throw new Error(data.error || 'Unable to prepare mission continuation right now.');
      }

      const preserveIds = new Set<string>(
        Array.isArray(data.preserveTaskIds) ? data.preserveTaskIds : []
      );
      const existingById = new Map<string, Task>(
        baseMission.tasks.map((t) => [t.id, { ...t }])
      );

      const normalizeTask = (raw: any, idx: number): Task => {
        const toolName = String(raw.tool || '').toLowerCase();
        const isReal =
          raw.toolType === 'REAL' ||
          toolName === 'calculator' ||
          toolName === 'web_search' ||
          toolName === 'exchange_rates' ||
          toolName === 'country_data' ||
          toolName === 'artifact_validator' ||
          toolName === 'verification_harness';
        const isAi = raw.toolType === 'LLM_REASONING' || toolName === 'llm_reasoning';
        const requiresApproval = Boolean(raw.requiresApproval);
        return {
          ...raw,
          id: raw.id || `cont-step-${Date.now().toString(36)}-${idx + 1}`,
          stage: (raw.stage as PhoenixStage) || 'EXECUTE',
          status:
            raw.status === 'completed' && preserveIds.has(raw.id)
              ? 'completed'
              : 'pending',
          toolType: isReal ? 'REAL' : isAi ? 'LLM_REASONING' : 'SIMULATED',
          simulated: !isReal && !isAi,
          requiresApproval,
          approvalStatus:
            raw.approvalStatus || (requiresApproval ? 'pending_approval' : 'not_required'),
          dependencies: Array.isArray(raw.dependencies) ? raw.dependencies : [],
        };
      };

      const preservedTasks: Task[] = baseMission.tasks
        .filter((t) => preserveIds.has(t.id) && t.status === 'completed')
        .map((t) => ({
          ...t,
          preservedFromVersion: t.preservedFromVersion || previousVersionNum,
        }));

      const incomingTargetTasks: Task[] = Array.isArray(data.targetTasks)
        ? data.targetTasks.map((t: any, idx: number) => {
            const base = existingById.get(t.id);
            const normalized = normalizeTask(t, idx);
            if (base && !preserveIds.has(t.id)) {
              return {
                ...base,
                ...normalized,
                status: 'pending',
                error: undefined,
                verificationPassed: undefined,
              };
            }
            return normalized;
          })
        : [];

      const mergedTasks: Task[] =
        incomingTargetTasks.length > 0
          ? [...preservedTasks, ...incomingTargetTasks]
          : Array.isArray(data.combinedTasks)
          ? data.combinedTasks.map((t: any, idx: number) => normalizeTask(t, idx))
          : [...preservedTasks];

      const changedIds = incomingTargetTasks.map((t) => t.id);
      const changeSummary =
        String(data.changeSummary || '').trim() ||
        `Preserved ${preservedTasks.length} completed step(s) and updated ${changedIds.length} targeted step(s).`;

      const updatedMission: Mission = {
        ...baseMission,
        title: data.updatedTitle || baseMission.title,
        goal: data.updatedGoal || baseMission.goal,
        businessProfile: data.updatedBusinessProfile || baseMission.businessProfile,
        status: data.needsClarification ? 'awaiting_clarification' : 'executing',
        currentStage: data.needsClarification ? 'UNDERSTAND' : 'EXECUTE',
        progress:
          mergedTasks.length > 0
            ? Math.round(
                (mergedTasks.filter((t) => t.status === 'completed').length / mergedTasks.length) *
                  100
              )
            : 10,
        tasks: mergedTasks,
        dagAnalysis: data.dagAnalysis || baseMission.dagAnalysis,
        versions: nextVersions,
        currentVersion: nextVersionNum,
        lastChangeSummary: changeSummary,
        lastChangedStepIds: changedIds,
        understanding:
          data.needsClarification && Array.isArray(data.clarifyingQuestions)
            ? {
                ...(baseMission.understanding || {
                  intendedOutcome: baseMission.goal,
                  resourceConstraints: [],
                  missingInformation: [],
                  strategySummary: changeSummary,
                  opportunities: [],
                  risks: [],
                }),
                needsClarification: true,
                clarifyingQuestions: data.clarifyingQuestions,
              }
            : baseMission.understanding,
        logs: [
          ...baseMission.logs,
          {
            id: `log-continue-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'INFO',
            stage: 'STRATEGISE',
            title: `Started Version ${nextVersionNum} (${String(data.actionMode || actionMode || 'improve').toUpperCase()})`,
            message: changeSummary,
          },
        ],
      };

      commitMissionState(updatedMission);
      setActiveTab('execution');
      setIsContinuing(false);

      if (!data.needsClarification) {
        const nextPendingIdx = updatedMission.tasks.findIndex(
          (t) => t.status === 'pending' || t.status === 'retrying'
        );
        if (nextPendingIdx !== -1) {
          void runExecutionPipeline(updatedMission, nextPendingIdx, updatedMission.elapsedMs || 0);
        } else {
          const runId = ++activeRunIdRef.current;
          await finalizeVerificationReport(
            { ...updatedMission, status: 'completed', progress: 100 },
            runId
          );
        }
      }
    } catch (err: any) {
      setIsContinuing(false);
      const politeReason =
        'Automated AI processing is temporarily unavailable right now. Your follow-up request has been saved to your "Saved for Follow-Up" queue so nothing is lost.';
      queueMissionForFollowUp({
        goal: `${baseMission.title}: ${trimmed}`,
        persona: baseMission.persona,
        executionDepth: baseMission.executionDepth,
        targetDeadline: baseMission.targetDeadline,
        demoMode: Boolean(baseMission.understanding?.isDemoExample),
        businessProfile: baseMission.businessProfile,
        missionId: baseMission.id,
        reason: politeReason,
      });
      const fallbackPaused: Mission = {
        ...baseMission,
        logs: [
          ...baseMission.logs,
          {
            id: `log-continue-err-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString(),
            level: 'WARN',
            stage: 'VERIFY_RECOVER',
            title: 'Saved for Follow-Up',
            message: politeReason,
          },
        ],
      };
      commitMissionState(fallbackPaused);
    }
  };

  const handleRestoreMissionVersion = (versionNumber: number) => {
    const active = missionRef.current;
    if (!active || isPlanning || isContinuing || isExecutingRef.current) return;
    const found = (active.versions || []).find((v) => v.versionNumber === versionNumber);
    if (!found) return;

    speechController.stop();
    const restored: Mission = {
      ...active,
      title: found.snapshot.title,
      goal: found.snapshot.goal,
      status: found.snapshot.status,
      progress: found.snapshot.progress,
      tasks: found.snapshot.tasks.map((t) => ({ ...t })),
      artifacts: found.snapshot.artifacts.map((a) => ({ ...a })),
      report: found.snapshot.report,
      understanding: found.snapshot.understanding || active.understanding,
      currentVersion: found.versionNumber,
      lastChangeSummary: `Restored saved checkpoint from Version ${found.versionNumber}.`,
      lastChangedStepIds: [],
      logs: [
        ...active.logs,
        {
          id: `log-restore-${Date.now()}`,
          timestamp: new Date().toLocaleTimeString(),
          level: 'INFO',
          stage: 'DELIVER',
          title: `Restored Version ${found.versionNumber}`,
          message: `Reverted deliverables and step states to saved checkpoint Version ${found.versionNumber}.`,
        },
      ],
    };

    commitMissionState(restored);
    setActiveTab(restored.report ? 'report' : 'execution');
  };

  const handleLaunchGoalFromChat = async (goalText: string) => {
    const trimmed = goalText.trim();
    if (!trimmed) return;
    setIsChatOpen(false);
    // Preserve full conversation context and hand off straight into the six-stage mission engine
    // without bouncing the user back into an empty interview form.
    void handleStartMission({
      goal: trimmed,
      persona: userPreferences?.defaultPersona || 'Apex Growth',
      executionDepth: userPreferences?.defaultDepth || 'Standard DAG',
      targetDeadline: 'Immediate / Real-time',
    });
  };

  const handleExecuteChatSuggestion = (suggestion: ChatFollowUpSuggestion) => {
    const findTargetMission = () =>
      (suggestion.missionId
        ? missionHistory.find((m) => m.id === suggestion.missionId) ||
          (currentMission?.id === suggestion.missionId ? currentMission : undefined)
        : currentMission) || missionHistory[0];

    if (suggestion.kind === 'open_mission') {
      const target = findTargetMission();
      if (target) {
        setIsChatOpen(false);
        handleSelectMission(target);
      }
      return;
    }

    if (
      suggestion.kind === 'continue_mission' ||
      suggestion.kind === 'improve_mission' ||
      suggestion.kind === 'fix_mission'
    ) {
      const target = findTargetMission();
      const promptText = (suggestion.changeRequest || suggestion.prompt || '').trim();
      if (target && promptText) {
        setIsChatOpen(false);
        const mode =
          suggestion.kind === 'fix_mission'
            ? 'fix'
            : suggestion.kind === 'improve_mission'
            ? 'improve'
            : 'continue';
        void handleContinueMission(promptText, mode, target);
      } else if (target) {
        setIsChatOpen(false);
        handleSelectMission(target);
      }
      return;
    }

    if (suggestion.kind === 'open_interview') {
      const promptText = (suggestion.prompt || '').trim();
      setIsChatOpen(false);
      setActiveTab('dashboard');
      if (promptText) {
        setPendingBusinessIdea({ text: promptText, key: Date.now() });
      }
      return;
    }

    if (suggestion.kind === 'new_mission') {
      const promptText = (suggestion.prompt || '').trim();
      if (promptText) {
        handleLaunchGoalFromChat(promptText);
      } else {
        setIsChatOpen(false);
        setActiveTab('dashboard');
      }
    }
  };

  const showMigrationPrompt =
    Boolean(user) &&
    (pendingGuestMissions.length > 0 || pendingGuestChatCount > 0) &&
    migrationDismissedForUid !== user?.uid;

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName?.toUpperCase() || '';
      const isEditableTarget =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(targetEl?.isContentEditable);

      // Command+K (macOS) or Ctrl+K (Windows/Linux) opens/toggles PHOENIX Chat
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isChatOpen) {
          setIsChatOpen(false);
        } else {
          // Close any lower overlays so chat opens cleanly on top
          setSelectedArtifact(null);
          setIsShortcutsOpen(false);
          setIsHistoryOpen(false);
          setIsHelpOpen(false);
          setIsPrivacyOpen(false);
          setIsAdminOpen(false);
          if (authModalOpen) closeAuthModal();
          setIsChatOpen(true);
        }
        return;
      }

      // Escape closes the topmost active modal, drawer, or panel
      if (e.key === 'Escape') {
        if (isShortcutsOpen) {
          e.preventDefault();
          setIsShortcutsOpen(false);
        } else if (isChatOpen) {
          e.preventDefault();
          setIsChatOpen(false);
        } else if (isAdminOpen) {
          e.preventDefault();
          setIsAdminOpen(false);
        } else if (isPrivacyOpen) {
          e.preventDefault();
          setIsPrivacyOpen(false);
        } else if (showMigrationPrompt) {
          e.preventDefault();
          setMigrationDismissedForUid(user?.uid || null);
        } else if (authModalOpen) {
          e.preventDefault();
          closeAuthModal();
        } else if (isHelpOpen) {
          e.preventDefault();
          setIsHelpOpen(false);
        } else if (isHistoryOpen) {
          e.preventDefault();
          setIsHistoryOpen(false);
        } else if (selectedArtifact) {
          e.preventDefault();
          setSelectedArtifact(null);
        }
        return;
      }

      if (isEditableTarget || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      // '?' toggles the Overview of Keyboard Shortcuts overlay
      if (e.key === '?') {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
        return;
      }

      const anyOverlayOpen =
        isShortcutsOpen ||
        isChatOpen ||
        isAdminOpen ||
        isPrivacyOpen ||
        showMigrationPrompt ||
        authModalOpen ||
        isHelpOpen ||
        isHistoryOpen ||
        Boolean(selectedArtifact);
      if (anyOverlayOpen) return;

      const lowerKey = e.key.toLowerCase();
      if (e.key === '1') {
        e.preventDefault();
        setActiveTab('dashboard');
      } else if (e.key === '2' && currentMission) {
        e.preventDefault();
        setActiveTab('execution');
      } else if (e.key === '3' && currentMission?.report) {
        e.preventDefault();
        setActiveTab('report');
      } else if (lowerKey === 'h') {
        e.preventDefault();
        setIsHistoryOpen(true);
      } else if (lowerKey === 'p' && currentMission) {
        if (currentMission.status === 'executing') {
          e.preventDefault();
          handlePause();
        } else if (currentMission.status === 'paused') {
          e.preventDefault();
          handleResume();
        }
      } else if (lowerKey === 'n' && currentMission?.status === 'paused') {
        e.preventDefault();
        handleStepNext();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    isShortcutsOpen,
    isChatOpen,
    isAdminOpen,
    isPrivacyOpen,
    showMigrationPrompt,
    authModalOpen,
    isHelpOpen,
    isHistoryOpen,
    selectedArtifact,
    closeAuthModal,
    user?.uid,
    currentMission,
  ]);

  const currentShareablePrototypeUrl = useMemo(() => {
    if (!currentMission) return undefined;
    const htmlArt = getWebsitePrototypeArtifact(currentMission.artifacts);
    const html =
      htmlArt && hasValidWebsitePrototype(currentMission.artifacts)
        ? htmlArt.content
        : loadLocalPrototypeHtml(currentMission.id);
    if (html) {
      return buildShareablePrototypeUrl(currentMission.id, html);
    }
    return hasValidWebsitePrototype(currentMission.artifacts)
      ? buildShareablePrototypeUrl(currentMission.id)
      : undefined;
  }, [currentMission]);

  const isWelcomeLight = activeTab === 'dashboard' && !advancedMode;

  return (
    <div
      className={`min-h-screen flex flex-col font-sans text-neutral-950 selection:bg-amber-200 selection:text-neutral-950 ${
        isWelcomeLight ? 'bg-[#F7F7F8]' : 'bg-white'
      }`}
    >
      <Navbar
        currentMission={currentMission}
        historyCount={missionHistory.length}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        animationsEnabled={effectiveAnimationsEnabled}
        onToggleAnimations={toggleAnimations}
        advancedMode={advancedMode}
        onToggleAdvancedMode={toggleAdvancedMode}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onNewMission={handleNewMission}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        accountEmail={user?.email}
        accountName={user?.displayName}
        isVerifiedAccount={Boolean(user?.emailVerified)}
        isAdmin={isAdmin}
        onOpenAccount={() => openAuthModal()}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onOpenChat={() => setIsChatOpen(true)}
      />

      {!isWelcomeLight && <SystemNoticeBanner />}

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-6">
        {aiOfflineNotice && activeTab !== 'dashboard' && (
          <div
            role="status"
            className="rounded-2xl border border-[#C89B2B]/60 bg-amber-50/85 px-4 py-3 flex items-start justify-between gap-3 text-xs sm:text-sm text-neutral-900 shadow-2xs"
          >
            <div className="flex items-start gap-2.5">
              <BookmarkCheck className="w-4 h-4 text-[#8B6608] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-neutral-950">
                  Automated AI processing is temporarily unavailable
                </div>
                <p className="text-xs text-neutral-700 leading-relaxed">{aiOfflineNotice}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAiOfflineNotice(null)}
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-amber-100/70 cursor-pointer shrink-0"
              aria-label="Dismiss offline notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {advancedMode &&
          currentMission &&
          currentMission.status !== 'idle' &&
          activeTab !== 'dashboard' && (
            <ExecutionControls
              mission={currentMission}
              isLoopRunning={isLoopRunning}
              advancedMode={advancedMode}
              onPause={handlePause}
              onResume={handleResume}
              onCancel={handleCancel}
              onStepNext={handleStepNext}
              onSetSpeed={handleSetSpeed}
              onRestart={handleRestartMission}
            />
          )}

        {activeTab === 'dashboard' && (
          <GoalInputDashboard
            onStartMission={handleStartMission}
            isPlanning={isPlanning}
            idToken={idToken}
            pendingBusinessIdea={pendingBusinessIdea}
            onClearPendingBusinessIdea={() => setPendingBusinessIdea(null)}
            missions={workspaceLoading ? [] : missionHistory}
            activeMissionId={activeMissionId || currentMission?.id}
            onSelectMission={handleSelectMission}
            isGuest={!user}
            guestTrial={guestTrial}
            accountEmail={user?.email}
            onOpenAuthModal={openAuthModal}
            defaultPersona={userPreferences?.defaultPersona}
            defaultDepth={userPreferences?.defaultDepth}
            advancedMode={advancedMode}
            onToggleAdvancedMode={toggleAdvancedMode}
            soundEnabled={soundEnabled}
            onToggleSound={toggleSound}
            animationsEnabled={effectiveAnimationsEnabled}
            onToggleAnimations={toggleAnimations}
            onOpenHistory={() => setIsHistoryOpen(true)}
            resetKey={newMissionSeq}
            aiOfflineNotice={aiOfflineNotice}
            onDismissAiOfflineNotice={() => setAiOfflineNotice(null)}
            followUpQueue={followUpQueue}
            onRetryFollowUpItem={handleRetryFollowUpItem}
            onRemoveFollowUpItem={handleRemoveFollowUpItem}
            simulateAiOffline={simulateAiOffline}
            onToggleSimulateAiOffline={handleToggleSimulateAiOffline}
          />
        )}

        {activeTab === 'planner' && currentMission && (
          <TaskPlannerView
            mission={currentMission}
            onSelectArtifact={(art) => setSelectedArtifact(art)}
            onRateResponse={handleResponseFeedback}
            speechState={speechState}
            onSpeak={handleSpeakSingle}
            onPauseSpeech={() => speechController.pause()}
            onResumeSpeech={() => speechController.resume()}
            onStopSpeech={() => speechController.stop()}
            onReplaySpeech={handleReplaySingle}
          />
        )}

        {activeTab === 'execution' && currentMission && (
          <ExecutionMonitor
            mission={currentMission}
            advancedMode={advancedMode}
            animationsEnabled={effectiveAnimationsEnabled}
            idToken={idToken}
            prototypeUrl={currentShareablePrototypeUrl}
            onSelectArtifact={(art) => setSelectedArtifact(art)}
            onViewReport={() => setActiveTab('report')}
            onApproveTask={handleApproveTask}
            onRejectTask={handleRejectTask}
            onRetryFailedTask={handleRetryFailedTask}
            onRetryPlanning={handleRetryPlanning}
            onContinueWithEstimates={handleContinueWithEstimates}
            onFinalizePartialDelivery={handleFinalizePartialDelivery}
            onSubmitClarifications={handleSubmitClarifications}
            onProceedWithPlaceholders={handleProceedWithPlaceholders}
            onResumeMission={handleResume}
            onPauseMission={handlePause}
            onCancelMission={handleCancel}
            onRerun={handleRestartMission}
            onForkGoal={handleForkGoal}
            onContinueMission={handleContinueMission}
            onRestoreVersion={handleRestoreMissionVersion}
            isContinuing={isContinuing}
            isLoopRunning={isLoopRunning}
            onRateResponse={handleResponseFeedback}
            speechState={speechState}
            onSpeak={handleSpeakSingle}
            onSpeakSequence={handleSpeakAllMissionResponses}
            onPauseSpeech={() => speechController.pause()}
            onResumeSpeech={() => speechController.resume()}
            onStopSpeech={() => speechController.stop()}
            onReplaySpeech={handleReplaySingle}
          />
        )}

        {activeTab === 'logs' && currentMission && (
          <ActivityLogView
            logs={currentMission.logs}
            onClearLogs={() => {
              if (currentMission) {
                commitMissionState({ ...currentMission, logs: [] });
              }
            }}
          />
        )}

        {activeTab === 'report' &&
          currentMission &&
          (currentMission.report ? (
            <VerificationReportView
              report={currentMission.report}
              mission={currentMission}
              missions={missionHistory}
              idToken={idToken}
              prototypeUrl={currentShareablePrototypeUrl}
              advancedMode={advancedMode}
              animationsEnabled={effectiveAnimationsEnabled}
              onToggleAdvancedMode={toggleAdvancedMode}
              onSelectArtifact={(art) => setSelectedArtifact(art)}
              onSelectMission={handleSelectMission}
              onRerun={handleRestartMission}
              onForkGoal={handleForkGoal}
              onRetryWebsitePrototype={handleRetryWebsitePrototype}
              isRetryingWebsite={isRetryingWebsite}
              onApproveTask={handleApproveTask}
              onRejectTask={handleRejectTask}
              onContinueMission={handleContinueMission}
              onRestoreVersion={handleRestoreMissionVersion}
              isContinuing={isContinuing}
              onRateResponse={handleResponseFeedback}
              speechState={speechState}
              onSpeak={handleSpeakSingle}
              onSpeakSequence={handleSpeakAllMissionResponses}
              onPauseSpeech={() => speechController.pause()}
              onResumeSpeech={() => speechController.resume()}
              onStopSpeech={() => speechController.stop()}
              onReplaySpeech={handleReplaySingle}
            />
          ) : (
            <div className="bg-white border border-neutral-200 shadow-sm p-8 sm:p-10 rounded-2xl text-center space-y-4 max-w-lg mx-auto">
              <div className="p-3 rounded-full bg-amber-50 border border-amber-200 text-[#B48418] w-12 h-12 mx-auto flex items-center justify-center">
                <Activity className="w-6 h-6 animate-pulse" />
              </div>
              <h3 className="font-display font-bold text-lg text-neutral-950">
                {currentMission.status === 'awaiting_clarification'
                  ? 'Quick question waiting for you'
                  : currentMission.status === 'awaiting_approval'
                  ? 'Waiting for your approval'
                  : currentMission.status === 'failed'
                  ? 'Paused on a snag — ready to retry'
                  : 'Still working on your project'}
              </h3>
              <p className="text-xs sm:text-sm text-neutral-600 font-sans">
                Your completed results and files will appear here as soon as the steps finish.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('execution')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0A0A0A] hover:bg-neutral-800 text-white font-display font-bold text-xs transition-colors cursor-pointer"
              >
                View Live Progress ({Math.round(currentMission.progress)}%)
              </button>
            </div>
          ))}
      </main>

      <ArtifactModal
        artifact={selectedArtifact}
        prototypeUrl={currentShareablePrototypeUrl}
        onClose={() => setSelectedArtifact(null)}
      />

      <HistoryDrawer
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        missions={missionHistory}
        activeMissionId={activeMissionId || currentMission?.id}
        onSelectMission={handleSelectMission}
        onNewMission={handleNewMission}
        onDeleteMission={handleDeleteMission}
        onClearHistory={handleClearHistory}
        followUpQueue={followUpQueue}
        onRetryFollowUp={handleRetryFollowUpItem}
        onRemoveFollowUp={handleRemoveFollowUpItem}
        simulateAiOffline={simulateAiOffline}
        onToggleSimulateAiOffline={handleToggleSimulateAiOffline}
        isGuest={!user}
        accountEmail={user?.email}
        accountName={user?.displayName}
        onOpenAuthModal={openAuthModal}
        advancedMode={advancedMode}
        onToggleAdvancedMode={toggleAdvancedMode}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        animationsEnabled={effectiveAnimationsEnabled}
        onToggleAnimations={toggleAnimations}
        onOpenChat={() => setIsChatOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        isAdmin={isAdmin}
        onOpenAdmin={() => setIsAdminOpen(true)}
      />

      <HelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
      />

      <KeyboardShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
        hasActiveMission={Boolean(currentMission)}
        hasReport={Boolean(currentMission?.report)}
      />

      <AuthAccountModal
        isOpen={authModalOpen}
        onClose={closeAuthModal}
        onOpenPrivacy={() => setIsPrivacyOpen(true)}
        missionCount={missionHistory.length}
      />

      {showMigrationPrompt && (
        <GuestMigrationModal
          pendingMissions={pendingGuestMissions}
          pendingChatCount={pendingGuestChatCount}
          onConfirm={handleConfirmMigration}
          onDecline={handleDeclineMigration}
          onKeepLater={() => setMigrationDismissedForUid(user?.uid || null)}
        />
      )}

      <PrivacyPolicyModal
        isOpen={isPrivacyOpen}
        onClose={() => setIsPrivacyOpen(false)}
      />

      <AdminConsoleModal
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
      />

      <PhoenixChatPanel
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        idToken={idToken}
        actorKey={actorKey}
        isAuthenticated={Boolean(user)}
        persistedChatState={chatMemory}
        onPersistChatState={handlePersistChatMemory}
        onClearChatState={handleClearChatMemory}
        currentMission={currentMission}
        missions={missionHistory}
        advancedMode={advancedMode}
        speechState={speechState}
        onSpeak={handleSpeakSingle}
        onPauseSpeech={() => speechController.pause()}
        onResumeSpeech={() => speechController.resume()}
        onStopSpeech={() => speechController.stop()}
        onReplaySpeech={handleReplaySingle}
        onLaunchGoalFromChat={handleLaunchGoalFromChat}
        onExecuteChatSuggestion={handleExecuteChatSuggestion}
        onPublishSharedPrototype={(proto) => {
          if (user?.emailVerified) {
            void publishSharedPrototypeToFirestore(user, proto);
          }
        }}
        onNavigateToMission={() => {
          setIsChatOpen(false);
          if (currentMission) {
            setActiveTab(currentMission.report ? 'report' : 'execution');
          } else {
            setActiveTab('dashboard');
          }
        }}
      />

      <footer className="border-t border-neutral-200 bg-white py-5 text-xs text-neutral-600">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>
            <strong className="text-neutral-950 font-display">{BRAND_CONFIG.name}</strong> ·{' '}
            Results are clearly labelled as Verified, Estimated or Illustrative.
          </span>
          <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-600">
            <button
              type="button"
              onClick={() => setIsHelpOpen(true)}
              className="hover:text-neutral-950 transition-colors cursor-pointer"
            >
              How PHOENIX works
            </button>
            <button
              type="button"
              onClick={() => setIsShortcutsOpen(true)}
              className="hover:text-neutral-950 transition-colors cursor-pointer"
            >
              Shortcuts (?)
            </button>
            <button
              type="button"
              onClick={() => setIsChatOpen(true)}
              className="hover:text-neutral-950 transition-colors cursor-pointer"
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="hover:text-neutral-950 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Privacy &amp; Data Policy</span>
            </button>
            <span className="text-neutral-400 hidden md:inline">
              {BRAND_CONFIG.copyrightNotice}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
