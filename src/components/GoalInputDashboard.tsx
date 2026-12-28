import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  ShieldCheck,
  Cpu,
  Layers,
  Clock,
  Compass,
  BarChart3,
  ArrowRight,
  AlertTriangle,
  SlidersHorizontal,
  CheckCircle2,
  ShieldAlert,
  AlertCircle,
  Zap,
  Volume2,
  VolumeX,
  Play,
  Paperclip,
  Mic,
  MicOff,
  X,
  FileText,
  Image as ImageIcon,
  BookmarkCheck,
  WifiOff,
  Trash2,
  MapPin,
} from 'lucide-react';
import { PRESET_MISSIONS, ILLUSTRATIVE_DEMO_PRESET } from '../data/presetMissions';
import {
  BusinessInterviewProfile,
  GuestTrialInfo,
  Mission,
  MissionAttachment,
  MissionFocusKey,
  PresetMission,
} from '../types/agent';
import type { FollowUpQueueItem } from '../services/localPersistence';
import { PhoenixEmblem } from './PhoenixEmblem';
import { SourceLabel } from './SourceLabel';
import { BusinessInterviewPanel } from './BusinessInterviewPanel';
import { GoogleBusinessConnectCard } from './GoogleBusinessConnectCard';
import { AiDisclaimerFooter } from './AiDisclaimerFooter';
import { createVoiceInputController, isVoiceInputSupported, VoiceInputStatus } from '../utils/speech';

interface GoalInputDashboardProps {
  onStartMission: (params: {
    goal: string;
    persona: string;
    executionDepth: string;
    targetDeadline: string;
    selectedFocuses?: MissionFocusKey[];
    demoMode?: boolean;
    attachments?: MissionAttachment[];
    businessProfile?: BusinessInterviewProfile;
  }) => void;
  isPlanning: boolean;
  idToken?: string | null;
  pendingBusinessIdea?: { text: string; key: number } | null;
  onClearPendingBusinessIdea?: () => void;
  missions?: Mission[];
  activeMissionId?: string;
  onSelectMission?: (mission: Mission) => void;
  isGuest?: boolean;
  guestTrial?: GuestTrialInfo | null;
  accountEmail?: string | null;
  onOpenAuthModal?: (reason?: string) => void;
  defaultPersona?: string;
  defaultDepth?: string;
  advancedMode?: boolean;
  onToggleAdvancedMode?: () => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  animationsEnabled?: boolean;
  onToggleAnimations?: () => void;
  onOpenHistory?: () => void;
  resetKey?: number;
  aiOfflineNotice?: string | null;
  onDismissAiOfflineNotice?: () => void;
  followUpQueue?: FollowUpQueueItem[];
  onRetryFollowUpItem?: (item: FollowUpQueueItem) => void;
  onRemoveFollowUpItem?: (id: string) => void;
  simulateAiOffline?: boolean;
  onToggleSimulateAiOffline?: () => void;
}

const MAX_ATTACHMENTS = 4;
const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

const PERSONAS = [
  {
    id: 'Vanguard Architect',
    name: 'Vanguard',
    role: 'Systems & Web Architect',
    desc: 'Plans digital products, web applications, system contracts, and structured technical deliverables.',
    icon: Layers,
    color: 'from-[#DFBE4C] to-[#9A6F0F]',
    border: 'border-[#C89B2B]/50',
  },
  {
    id: 'Apex Growth',
    name: 'Apex',
    role: 'Business & Market Execution',
    desc: 'Turns business, recruitment, and growth intentions into strategies, catalogues, landing pages, and workflows.',
    icon: BarChart3,
    color: 'from-neutral-900 to-neutral-700',
    border: 'border-[#C89B2B]/40',
  },
  {
    id: 'Chronos Ops',
    name: 'Chronos',
    role: 'Calculation, Data & Ops',
    desc: 'Executes precision math, budget calculations, deterministic verification, and workflow coordination.',
    icon: Cpu,
    color: 'from-[#C89B2B] to-amber-700',
    border: 'border-[#C89B2B]/50',
  },
  {
    id: 'Cyber Sentinel',
    name: 'Sentinel',
    role: 'Risk & Policy Auditor',
    desc: 'Evaluates operational risks, enforces approval gates, and audits security configurations.',
    icon: ShieldCheck,
    color: 'from-neutral-800 to-[#8B6608]',
    border: 'border-[#C89B2B]/40',
  },
];

const DEPTHS = [
  { id: 'Rapid Sprint', title: 'Rapid Sprint', steps: '3-4 Tasks', time: '~4-8s' },
  { id: 'Standard DAG', title: 'Standard DAG', steps: '4-5 Tasks', time: '~8-14s' },
  { id: 'Deep Rigor', title: 'Deep Rigor', steps: '5-6 Tasks', time: '~14-22s' },
];

const FOCUS_OPTIONS: Array<{ id: MissionFocusKey; label: string }> = [
  { id: 'business_idea', label: 'Business Idea' },
  { id: 'launch_plan', label: 'Launch Plan & Focus' },
  { id: 'startup_budget', label: 'Startup Budget' },
  { id: 'build_website', label: 'Build Website' },
  { id: 'step_guide', label: 'Step-by-Step Guide' },
];

const HERO_QUICK_ACTIONS: Array<{
  id: MissionFocusKey;
  label: string;
  starterPrompt: string;
}> = [
  {
    id: 'business_idea',
    label: 'Business Idea',
    starterPrompt: 'Suggest a focused business idea and target customer offer I can start cleanly',
  },
  {
    id: 'build_website',
    label: 'Build Website',
    starterPrompt: 'Build a modern starter website for my business',
  },
  {
    id: 'startup_budget',
    label: 'Startup Budget',
    starterPrompt: 'Estimate a realistic startup budget and break-even numbers for my business',
  },
  {
    id: 'launch_plan',
    label: 'Launch Plan',
    starterPrompt: 'Create a practical launch plan and tell me where to focus first',
  },
  {
    id: 'step_guide',
    label: 'Coach Me',
    starterPrompt: 'Coach me step-by-step on launching my business from scratch',
  },
];

const INTELLIGENCE_STAGES = [
  { num: '01', title: 'Understand Intention', desc: 'Clarifies outcome, constraints, and missing inputs' },
  { num: '02', title: 'Research & Strategise', desc: 'Identifies opportunities, risks, and tool fit' },
  { num: '03', title: 'Plan & Dependencies', desc: 'Builds an ordered, dependency-aware task DAG' },
  { num: '04', title: 'Coordinate & Execute', desc: 'Runs real tools, AI synthesis, or labeled sandboxes' },
  { num: '05', title: 'Verify & Recover', desc: 'Checks outputs deterministically & retries safely' },
  { num: '06', title: 'Deliver Real Evidence', desc: 'Packages files, approvals, and honest results' },
];

function inferMimeType(file: File): string {
  if (file.type && ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return file.type.toLowerCase();
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return file.type || '';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const GoalInputDashboard: React.FC<GoalInputDashboardProps> = ({
  onStartMission,
  isPlanning,
  idToken,
  pendingBusinessIdea,
  onClearPendingBusinessIdea,
  missions = [],
  activeMissionId,
  onSelectMission,
  isGuest = true,
  guestTrial,
  accountEmail,
  onOpenAuthModal,
  defaultPersona,
  defaultDepth,
  advancedMode = false,
  onToggleAdvancedMode,
  soundEnabled = true,
  onToggleSound,
  animationsEnabled = true,
  onToggleAnimations,
  onOpenHistory,
  resetKey = 0,
  aiOfflineNotice,
  onDismissAiOfflineNotice,
  followUpQueue = [],
  onRetryFollowUpItem,
  onRemoveFollowUpItem,
  simulateAiOffline = false,
  onToggleSimulateAiOffline,
}) => {
  const [goal, setGoal] = useState('');
  const [selectedFocuses, setSelectedFocuses] = useState<MissionFocusKey[]>([]);
  const [attachments, setAttachments] = useState<MissionAttachment[]>([]);
  const [selectedPersona, setSelectedPersona] = useState(defaultPersona || 'Apex Growth');
  const [executionDepth, setExecutionDepth] = useState(defaultDepth || 'Standard DAG');
  const [targetDeadline, setTargetDeadline] = useState('Immediate / Real-time');
  const [customDeadlineSec, setCustomDeadlineSec] = useState('');
  const [selectedDemoMode, setSelectedDemoMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isCheckingInterview, setIsCheckingInterview] = useState(false);
  const [isGoogleConnectOpen, setIsGoogleConnectOpen] = useState(false);
  const [interviewState, setInterviewState] = useState<{
    initialGoal: string;
    profile: BusinessInterviewProfile;
    pendingAttachments?: MissionAttachment[];
    pendingFocuses?: MissionFocusKey[];
  } | null>(null);
  const [voiceSupported] = useState(() => isVoiceInputSupported());
  const [voiceStatus, setVoiceStatus] = useState<VoiceInputStatus>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const goalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceControllerRef = useRef<ReturnType<typeof createVoiceInputController> | null>(null);

  useEffect(() => {
    if (resetKey > 0) {
      setGoal('');
      setSelectedFocuses([]);
      setAttachments([]);
      setSelectedDemoMode(false);
      setErrorMsg('');
      setInterviewState(null);
    }
  }, [resetKey]);

  const toggleFocusKey = (focusId: MissionFocusKey) => {
    setSelectedFocuses((prev) =>
      prev.includes(focusId) ? prev.filter((item) => item !== focusId) : [...prev, focusId]
    );
  };

  const handleHeroQuickAction = (focusId: MissionFocusKey, starterPrompt: string) => {
    if (isPlanning || isCheckingInterview) return;
    if (voiceStatus === 'listening') {
      voiceControllerRef.current?.stop();
    }
    const trimmed = goal.trim();
    const isJustPresetStarter = HERO_QUICK_ACTIONS.some(
      (item) => item.starterPrompt.trim() === trimmed
    );
    const effectiveGoal = trimmed && !isJustPresetStarter ? trimmed : starterPrompt;
    const nextFocuses: MissionFocusKey[] = [focusId];
    setSelectedFocuses(nextFocuses);
    setErrorMsg('');

    onStartMission({
      goal: effectiveGoal,
      persona: inferAutoPersona(effectiveGoal, nextFocuses),
      executionDepth,
      targetDeadline: effectiveDeadline,
      selectedFocuses: nextFocuses,
      demoMode: false,
      attachments: attachments.length > 0 ? attachments : undefined,
    });
  };

  useEffect(() => {
    if (defaultPersona) setSelectedPersona(defaultPersona);
  }, [defaultPersona]);

  useEffect(() => {
    if (defaultDepth) setExecutionDepth(defaultDepth);
  }, [defaultDepth]);

  useEffect(() => {
    return () => {
      voiceControllerRef.current?.stop();
    };
  }, []);

  const completedWithTime = missions.filter(
    (m) => m.status === 'completed' && (m.performanceMetrics?.totalDurationMs || m.elapsedMs || 0) > 0
  );
  const avgHistoryMs =
    completedWithTime.length > 0
      ? Math.round(
          completedWithTime.reduce(
            (sum, m) => sum + (m.performanceMetrics?.totalDurationMs || m.elapsedMs || 0),
            0
          ) / completedWithTime.length
        )
      : 0;
  const fastestHistoryMs =
    completedWithTime.length > 0
      ? Math.min(
          ...completedWithTime.map((m) => m.performanceMetrics?.totalDurationMs || m.elapsedMs || Infinity)
        )
      : 0;

  const effectiveDeadline =
    customDeadlineSec.trim() && Number(customDeadlineSec) > 0
      ? `${customDeadlineSec.trim()}s`
      : targetDeadline;

  const inferAutoPersona = (text: string, focusesOverride?: MissionFocusKey[]): string => {
    if (advancedMode) return selectedPersona;
    const activeFocuses = focusesOverride ?? selectedFocuses;
    if (activeFocuses.length === 1 && activeFocuses[0] === 'build_website') {
      return 'Vanguard Architect';
    }
    if (activeFocuses.length === 1 && activeFocuses[0] === 'startup_budget') {
      return 'Chronos Ops';
    }
    const lower = text.toLowerCase();
    if (/website|site|landing|page|app|portfolio|product|code|html/.test(lower)) {
      return 'Vanguard Architect';
    }
    if (/calc|math|budget|profit|margin|formula|automate|schedule|workflow/.test(lower)) {
      return 'Chronos Ops';
    }
    if (/security|audit|policy|risk|privacy|compliance/.test(lower)) {
      return 'Cyber Sentinel';
    }
    return defaultPersona || 'Apex Growth';
  };

  const handleToggleVoiceInput = () => {
    if (!voiceSupported) return;
    setErrorMsg('');

    if (voiceStatus === 'listening') {
      voiceControllerRef.current?.stop();
      setInterimTranscript('');
      return;
    }

    const ctrl = createVoiceInputController({
      onTranscript: (text, isFinal) => {
        if (isFinal) {
          setInterimTranscript('');
          setGoal((prev) => {
            const base = prev.trimEnd();
            return base ? `${base} ${text}` : text;
          });
        } else {
          setInterimTranscript(text);
        }
      },
      onStatusChange: (status) => {
        setVoiceStatus(status);
        if (status !== 'listening') {
          setInterimTranscript('');
        }
      },
      onError: (friendlyMessage) => {
        setErrorMsg(friendlyMessage);
      },
    });
    voiceControllerRef.current = ctrl;
    ctrl.start();
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const availableSlots = MAX_ATTACHMENTS - attachments.length;
    if (availableSlots <= 0) {
      setErrorMsg(`You can attach up to ${MAX_ATTACHMENTS} files per request.`);
      return;
    }

    const toProcess = fileList.slice(0, availableSlots);
    const newlyAdded: MissionAttachment[] = [];
    const errors: string[] = [];

    for (const file of toProcess) {
      const mimeType = inferMimeType(file);
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        errors.push(`"${file.name}" is not a supported file type (use PNG, JPG, WEBP, GIF, PDF, TXT, MD, CSV, or JSON).`);
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        errors.push(`"${file.name}" exceeds the 4 MB file size limit.`);
        continue;
      }

      const isImage = mimeType.startsWith('image/');
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file.'));
          reader.readAsDataURL(file);
        });
        const commaIdx = dataUrl.indexOf(',');
        const dataBase64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : '';

        let textContent: string | undefined;
        if (!isImage && mimeType !== 'application/pdf') {
          textContent = await file.text();
        }

        newlyAdded.push({
          id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          mimeType,
          sizeBytes: file.size,
          kind: isImage ? 'image' : 'document',
          dataBase64: dataBase64 || undefined,
          textContent: textContent ? textContent.slice(0, 24000) : undefined,
          previewDataUrl: isImage ? dataUrl : undefined,
          sourceLabel: 'User-provided information',
        });
      } catch {
        errors.push(`Unable to read "${file.name}".`);
      }
    }

    if (newlyAdded.length > 0) {
      setAttachments((prev) => [...prev, ...newlyAdded].slice(0, MAX_ATTACHMENTS));
    }
    if (errors.length > 0) {
      setErrorMsg(errors[0]);
    } else if (fileList.length > availableSlots) {
      setErrorMsg(`Attached the first ${availableSlots} file(s). Maximum ${MAX_ATTACHMENTS} files per request.`);
    } else {
      setErrorMsg('');
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const evaluateAndRouteGoal = async (
    effectiveGoal: string,
    effectiveAttachments?: MissionAttachment[],
    isDemo = false,
    focusesOverride?: MissionFocusKey[]
  ) => {
    const activeFocuses =
      focusesOverride && focusesOverride.length > 0
        ? focusesOverride
        : selectedFocuses.length > 0
        ? selectedFocuses
        : undefined;

    onStartMission({
      goal: effectiveGoal,
      persona: inferAutoPersona(effectiveGoal, activeFocuses),
      executionDepth,
      targetDeadline: effectiveDeadline,
      selectedFocuses: activeFocuses,
      demoMode: Boolean(isDemo),
      attachments: effectiveAttachments,
    });
  };

  useEffect(() => {
    if (!pendingBusinessIdea?.text) return;
    const text = pendingBusinessIdea.text.trim();
    if (!text) return;
    setGoal(text);
    setSelectedDemoMode(false);
    setErrorMsg('');
    onClearPendingBusinessIdea?.();
    void evaluateAndRouteGoal(text, undefined, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingBusinessIdea?.key]);

  const handleLaunch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isPlanning || isCheckingInterview) return;
    if (voiceStatus === 'listening') {
      voiceControllerRef.current?.stop();
    }
    const trimmed = goal.trim();
    const defaultGoalByFocus: Record<MissionFocusKey, string> = {
      business_idea: 'Suggest a focused business idea and target customer offer I can start cleanly.',
      launch_plan: 'Create a practical launch plan and tell me where to focus first.',
      startup_budget: 'Estimate a realistic startup budget, pricing tiers, and monthly break-even model.',
      build_website: 'Build a clean, responsive starter website preview for my business.',
      step_guide: 'Give me a plain-language step-by-step guide to launch my idea from scratch.',
    };
    if (!trimmed && attachments.length === 0 && selectedFocuses.length === 0) {
      setErrorMsg('Please tell PHOENIX what you would like to achieve, or pick one of the focus options below.');
      return;
    }
    const effectiveGoal =
      trimmed ||
      (selectedFocuses.length > 0
        ? selectedFocuses.map((f) => defaultGoalByFocus[f]).join(' ')
        : `Analyse the attached file${attachments.length === 1 ? '' : 's'} (${attachments.map((a) => a.name).join(', ')}) and summarise key insights and next steps.`);

    setErrorMsg('');
    void evaluateAndRouteGoal(
      effectiveGoal,
      attachments.length > 0 ? attachments : undefined,
      selectedDemoMode,
      selectedFocuses
    );
  };

  const handleLaunchIllustrativeDemo = () => {
    if (isPlanning) return;
    setErrorMsg('');
    onStartMission({
      goal: ILLUSTRATIVE_DEMO_PRESET.goal,
      persona: ILLUSTRATIVE_DEMO_PRESET.persona,
      executionDepth: ILLUSTRATIVE_DEMO_PRESET.depth,
      targetDeadline: 'Immediate / Real-time',
      demoMode: true,
    });
  };

  const handleApplyPreset = (preset: PresetMission) => {
    setGoal(preset.goal);
    setSelectedDemoMode(Boolean(preset.demoMode));
    setSelectedPersona(preset.persona);
    setExecutionDepth(preset.depth);
    setErrorMsg('');
  };

  const getMissionStatusText = (m: Mission) => {
    switch (m.status) {
      case 'completed': {
        const hasIssues =
          m.report &&
          (m.report.metrics.failedSteps > 0 ||
            m.report.metrics.skippedSteps > 0 ||
            (m.report.metrics.simulatedToolsRun ?? 0) > 0);
        return hasIssues
          ? {
              label: advancedMode ? 'Delivered (Partial)' : 'Draft ready',
              cls: 'text-amber-700',
            }
          : {
              label: advancedMode ? 'Delivered' : 'Ready to view',
              cls: 'text-emerald-700',
            };
      }
      case 'awaiting_clarification':
        return {
          label: advancedMode ? 'Clarification Needed' : 'Waiting for your answer',
          cls: 'text-amber-700',
        };
      case 'awaiting_approval':
        return {
          label: advancedMode ? 'Approval Required' : 'Needs your approval',
          cls: 'text-amber-700',
        };
      case 'failed':
        return {
          label: advancedMode ? 'Needs Recovery' : 'Paused safely',
          cls: 'text-rose-700',
        };
      case 'executing':
        return {
          label: `${advancedMode ? 'Executing' : 'Working'} (${Math.round(m.progress)}%)`,
          cls: 'text-[#8B6608]',
        };
      case 'planning':
        return {
          label: advancedMode ? 'Planning' : 'Planning steps',
          cls: 'text-[#8B6608]',
        };
      case 'paused':
        return {
          label: 'Paused',
          cls: 'text-amber-700',
        };
      default:
        return {
          label: m.status,
          cls: 'text-neutral-600',
        };
    }
  };

  // Shared hidden file input so both clean white welcome mode and Advanced Mode can attach files
  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      multiple
      accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.csv,.json"
      onChange={handleFilesSelected}
      className="sr-only"
      aria-label="Attach photos or documents"
    />
  );

  if (interviewState) {
    return (
      <BusinessInterviewPanel
        initialProfile={interviewState.profile}
        initialGoal={interviewState.initialGoal}
        attachments={interviewState.pendingAttachments}
        idToken={idToken}
        isLaunching={isPlanning}
        onBackToIdea={() => setInterviewState(null)}
        onLaunchMission={({ compiledGoal, profile }) => {
          const pendingAtts = interviewState.pendingAttachments;
          const pendingFocus = interviewState.pendingFocuses;
          setInterviewState(null);
          onStartMission({
            goal: compiledGoal,
            persona: inferAutoPersona(compiledGoal, pendingFocus),
            executionDepth,
            targetDeadline: effectiveDeadline,
            selectedFocuses: pendingFocus,
            demoMode: false,
            attachments: pendingAtts,
            businessProfile: profile,
          });
        }}
      />
    );
  }

  const focusSelectorBlock = (
    <div className="px-4 sm:px-5 py-2.5 border-t border-neutral-100 bg-white flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium text-neutral-500 mr-1">Focus (optional):</span>
      {FOCUS_OPTIONS.map((opt) => {
        const active = selectedFocuses.includes(opt.id);
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => toggleFocusKey(opt.id)}
            aria-pressed={active}
            className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              active
                ? 'bg-amber-50 border-[#C89B2B] text-[#8B6608] ring-1 ring-[#C89B2B]/30 font-semibold'
                : 'bg-neutral-50 hover:bg-neutral-100 border-neutral-200 text-neutral-700'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
      {selectedFocuses.length > 0 && (
        <button
          type="button"
          onClick={() => setSelectedFocuses([])}
          className="text-[11px] text-neutral-500 hover:text-neutral-900 underline underline-offset-2 ml-1 cursor-pointer"
        >
          Clear
        </button>
      )}
    </div>
  );

  const googleMapsCtaButton = (
    <button
      type="button"
      data-testid="connect-google-maps-btn"
      onClick={() => setIsGoogleConnectOpen(true)}
      className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-xl bg-white hover:bg-neutral-50 text-neutral-950 font-semibold text-xs sm:text-sm border border-neutral-300 border-b-4 border-b-[#B48418] shadow-[0_4px_12px_rgba(15,23,42,0.08)] active:border-b active:translate-y-[3px] transition-all inline-flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap"
    >
      <span className="w-6 h-6 rounded-lg bg-neutral-950 text-[#DFBE4C] flex items-center justify-center shrink-0">
        <MapPin className="w-3.5 h-3.5" />
      </span>
      <span>Connect to Google Maps</span>
      <ArrowRight className="w-3.5 h-3.5 text-[#8B6608]" />
    </button>
  );

  const googleConnectModal = (
    <GoogleBusinessConnectCard
      isOpen={isGoogleConnectOpen}
      onClose={() => setIsGoogleConnectOpen(false)}
      idToken={idToken}
      initialValues={
        goal.trim() && goal.trim().length <= 60
          ? { businessType: goal.trim() }
          : undefined
      }
    />
  );

  // =========================================================================
  // CLEAN MINIMAL WHITE CONVERSATIONAL WELCOME SCREEN (Unified Single Grid)
  // =========================================================================
  if (!advancedMode) {
    return (
      <div className="max-w-xl lg:max-w-2xl mx-auto min-h-[calc(100vh-10rem)] flex flex-col justify-center py-2 sm:py-6 px-1 sm:px-4 space-y-3 sm:space-y-5">
        {hiddenFileInput}
        {googleConnectModal}

        {/* Centered Bold Headline */}
        <div className="text-center">
          <h1 className="font-editorial text-[1.6rem] sm:text-[2.25rem] font-bold tracking-tight text-neutral-950 leading-[1.16] text-balance max-w-md sm:max-w-lg mx-auto">
            What would you like to build with PHOENIX?
          </h1>
        </div>

        {(simulateAiOffline || aiOfflineNotice || followUpQueue.length > 0) && (
          <div className="space-y-3" aria-live="polite">
            {simulateAiOffline && (
              <div className="rounded-xl border border-[#C89B2B]/50 bg-amber-50/70 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-950">
                <span className="flex items-center gap-2 font-medium">
                  <WifiOff className="w-4 h-4 text-[#B48418] shrink-0" />
                  <span>Simulated AI Offline is active — submissions save to Follow-Up.</span>
                </span>
                {onToggleSimulateAiOffline && (
                  <button
                    type="button"
                    onClick={onToggleSimulateAiOffline}
                    className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100/60 text-[11px] font-semibold text-neutral-900 shrink-0 cursor-pointer"
                  >
                    Turn off
                  </button>
                )}
              </div>
            )}

            {aiOfflineNotice && (
              <div
                role="status"
                className="rounded-2xl border border-[#C89B2B]/60 bg-amber-50/80 px-4 py-3.5 flex items-start justify-between gap-3 text-xs sm:text-sm text-neutral-900 shadow-2xs"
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
                {onDismissAiOfflineNotice && (
                  <button
                    type="button"
                    onClick={onDismissAiOfflineNotice}
                    className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-amber-100/70 cursor-pointer shrink-0"
                    aria-label="Dismiss offline notice"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {followUpQueue.length > 0 && (
              <div className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 sm:p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-neutral-900 flex items-center gap-1.5">
                    <BookmarkCheck className="w-4 h-4 text-[#B48418]" />
                    <span>Saved for Follow-Up ({followUpQueue.length})</span>
                  </span>
                  <span className="text-[11px] text-neutral-500">Ready when AI is back online</span>
                </div>
                <div className="space-y-2">
                  {followUpQueue.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-neutral-200 bg-white px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-medium text-neutral-950 line-clamp-1">{item.goal}</p>
                        <p className="text-[11px] text-neutral-500 line-clamp-1">{item.reason}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onRetryFollowUpItem && (
                          <button
                            type="button"
                            disabled={isPlanning}
                            onClick={() => onRetryFollowUpItem(item)}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            <Play className="w-3 h-3 text-[#DFBE4C]" />
                            <span>Run Now</span>
                          </button>
                        )}
                        {onRemoveFollowUpItem && (
                          <button
                            type="button"
                            onClick={() => onRemoveFollowUpItem(item.id)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            title="Remove from queue"
                            aria-label="Remove follow-up request"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Single Unified 3D Tactile Action Grid Above the Prompt Box */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 w-full max-w-md sm:max-w-xl mx-auto items-stretch">
          {HERO_QUICK_ACTIONS.map((action) => {
            const active = selectedFocuses.includes(action.id);
            return (
              <button
                key={action.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleHeroQuickAction(action.id, action.starterPrompt)}
                className={`min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2 rounded-[26px] font-editorial font-semibold text-[13px] sm:text-[15px] whitespace-nowrap cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B2B] ${
                  active ? 'tactile-pill-silver-active' : 'tactile-pill-silver'
                }`}
              >
                {action.label}
              </button>
            );
          })}

          <button
            type="button"
            data-testid="connect-google-maps-btn"
            onClick={() => setIsGoogleConnectOpen(true)}
            className="min-h-[46px] sm:min-h-[52px] px-3 sm:px-4 py-2 rounded-[26px] tactile-pill-silver cursor-pointer flex flex-col items-center justify-center text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B2B]"
          >
            <span className="font-editorial font-semibold text-[12.5px] sm:text-[14px] text-neutral-950 inline-flex items-center justify-center gap-1.5 leading-tight">
              <MapPin className="w-3.5 h-3.5 text-[#966B0C] shrink-0" />
              <span>Get My Business on Google</span>
            </span>
            <span className="text-[10px] sm:text-[11px] font-normal text-neutral-600 leading-tight mt-0.5 line-clamp-2">
              Set up and verify your business listing on Google Maps.
            </span>
          </button>
        </div>

        {/* Prompt Box With Attach, Speak & Start Mission Inside Bottom Toolbar */}
        <form onSubmit={handleLaunch} className="w-full">
          <div className="w-full rounded-2xl border border-neutral-300 bg-white px-3.5 sm:px-4 pt-3.5 pb-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.05)] focus-within:border-[#B48418] focus-within:ring-2 focus-within:ring-[#C89B2B]/15 transition-all">
            <label htmlFor="phoenix-main-goal-input" className="sr-only">
              Describe what you want to build or achieve
            </label>
            <textarea
              ref={goalTextareaRef}
              id="phoenix-main-goal-input"
              value={goal}
              onChange={(e) => {
                setGoal(e.target.value);
                if (selectedDemoMode) setSelectedDemoMode(false);
                if (errorMsg) setErrorMsg('');
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleLaunch();
                }
              }}
              rows={3}
              placeholder="Type your own business idea, e.g., A mobile car wash in Accra..."
              className="w-full bg-transparent border-0 text-neutral-950 placeholder:text-neutral-500 focus:outline-none font-sans text-sm sm:text-base resize-none min-h-[78px] sm:min-h-[94px] leading-relaxed"
            />

            {interimTranscript && (
              <p className="text-xs text-[#B48418] italic pb-1">
                Listening: &ldquo;{interimTranscript}&rdquo;
              </p>
            )}

            {/* Attached Files Preview Tray */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1.5 pb-1">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 pl-2 pr-1.5 py-1.5 rounded-xl border border-neutral-200 bg-neutral-50 max-w-full"
                  >
                    {att.kind === 'image' && att.previewDataUrl ? (
                      <img
                        src={att.previewDataUrl}
                        alt={att.name}
                        className="w-8 h-8 rounded-lg object-cover border border-neutral-200 shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center text-neutral-600 shrink-0">
                        {att.kind === 'image' ? (
                          <ImageIcon className="w-4 h-4" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-900 truncate max-w-[140px]">
                        {att.name}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[10px] text-neutral-500">
                          {formatFileSize(att.sizeBytes)}
                        </span>
                        <SourceLabel
                          kind="User-provided information"
                          surface="light"
                          compact
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-800 hover:bg-neutral-200/70 transition-colors cursor-pointer"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {selectedFocuses.length > 0 && (
              <div className="flex items-center justify-between gap-2 pb-1 text-[11px] text-neutral-600">
                <span className="truncate">
                  Selected:{' '}
                  <strong className="text-[#8B6608]">
                    {selectedFocuses
                      .map((id) => HERO_QUICK_ACTIONS.find((a) => a.id === id)?.label || id)
                      .join(', ')}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedFocuses([])}
                  className="text-neutral-500 hover:text-neutral-900 underline underline-offset-2 shrink-0 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="mt-1.5 mb-1 flex items-center gap-2 text-rose-700 text-xs bg-rose-50 px-3 py-2 rounded-xl border border-rose-200">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Prompt Box Bottom Toolbar: Attach + Speak (left) & Gold 3D Start Mission (right) */}
            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-neutral-100 mt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isPlanning || attachments.length >= MAX_ATTACHMENTS}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100 text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  title="Attach a photo or document"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach</span>
                  {attachments.length > 0 && (
                    <span className="text-[11px] text-[#B48418] font-semibold tabular-nums">
                      ({attachments.length})
                    </span>
                  )}
                </button>

                {voiceSupported && (
                  <button
                    type="button"
                    onClick={handleToggleVoiceInput}
                    disabled={isPlanning}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      voiceStatus === 'listening'
                        ? 'bg-amber-50 text-amber-900'
                        : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
                    }`}
                    title={voiceStatus === 'listening' ? 'Stop listening' : 'Speak your goal'}
                    aria-pressed={voiceStatus === 'listening'}
                  >
                    {voiceStatus === 'listening' ? (
                      <>
                        <MicOff className="w-3.5 h-3.5 text-[#B48418]" />
                        <span>Listening...</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>Speak</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={isPlanning || isCheckingInterview}
                aria-disabled={isPlanning || isCheckingInterview}
                className="min-h-[44px] px-4 sm:px-5 py-2 rounded-full font-editorial font-bold text-xs sm:text-sm whitespace-nowrap tactile-pill-gold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#966B0C]"
              >
                {isPlanning || isCheckingInterview ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-neutral-900/25 border-t-neutral-950 rounded-full animate-spin" />
                    <span>{isCheckingInterview ? 'Getting ready...' : 'Starting...'}</span>
                  </>
                ) : (
                  <>
                    <span>Start Mission</span>
                    <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Clean Centered Footer Row */}
        <div className="w-full flex flex-wrap items-center justify-center gap-2 text-xs text-neutral-500 pt-0.5">
          <button
            type="button"
            disabled={isPlanning}
            onClick={handleLaunchIllustrativeDemo}
            className="min-h-[36px] text-neutral-600 hover:text-neutral-950 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3 h-3 text-[#B48418]" />
            <span>Sample project</span>
          </button>
          <span className="text-neutral-300" aria-hidden="true">·</span>
          {isGuest ? (
            <span className="inline-flex items-center gap-1.5">
              <span>
                {guestTrial
                  ? `${guestTrial.missionsRemaining} free left`
                  : '5 free left'}
              </span>
              {onOpenAuthModal && (
                <>
                  <span className="text-neutral-300" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenAuthModal('Sign in or create a free account to keep your projects saved.')
                    }
                    className="min-h-[36px] text-neutral-700 hover:text-[#9A6E10] underline underline-offset-2 cursor-pointer"
                  >
                    Save work
                  </button>
                </>
              )}
            </span>
          ) : (
            <span>PHOENIX Workspace · Ready</span>
          )}
        </div>

        <AiDisclaimerFooter className="pt-0.5 px-2" />
      </div>
    );
  }

  // =========================================================================
  // ADVANCED MODE TECHNICAL COMMAND CENTRE (Unified White, Black & Gold)
  // =========================================================================
  return (
    <div className="space-y-8 max-w-5xl mx-auto py-3 sm:py-6 px-1 sm:px-4">
      {hiddenFileInput}
      {googleConnectModal}

      <div className="text-center space-y-3 max-w-2xl mx-auto">
        <div className="flex flex-col items-center gap-2.5">
          <PhoenixEmblem
            size="hero"
            mood="idle"
            surface="light"
            animationsEnabled={animationsEnabled}
          />
          <div className="text-[11px] font-mono uppercase tracking-[0.22em] text-[#8B6608] font-semibold">
            PHOENIX · COMMAND CENTRE
          </div>
        </div>

        <h1 className="font-editorial text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950">
          What would you like to achieve?
        </h1>
        <p className="text-xs sm:text-sm text-neutral-600 font-normal leading-relaxed">
          Configure execution persona, DAG granularity, deadlines, and attachments directly.
        </p>
      </div>

      {(simulateAiOffline || aiOfflineNotice || followUpQueue.length > 0) && (
        <div className="space-y-3" aria-live="polite">
          {simulateAiOffline && (
            <div className="rounded-xl border border-[#C89B2B]/50 bg-amber-50/70 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-950">
              <span className="flex items-center gap-2 font-medium">
                <WifiOff className="w-4 h-4 text-[#B48418] shrink-0" />
                <span>Simulated AI Offline mode is active — requests save to &ldquo;Saved for Follow-Up&rdquo;.</span>
              </span>
              {onToggleSimulateAiOffline && (
                <button
                  type="button"
                  onClick={onToggleSimulateAiOffline}
                  className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100/60 text-[11px] font-semibold text-neutral-900 shrink-0 cursor-pointer"
                >
                  Turn off
                </button>
              )}
            </div>
          )}

          {aiOfflineNotice && (
            <div
              role="status"
              className="rounded-2xl border border-[#C89B2B]/60 bg-amber-50/80 px-4 py-3.5 flex items-start justify-between gap-3 text-xs sm:text-sm text-neutral-900 shadow-2xs"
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
              {onDismissAiOfflineNotice && (
                <button
                  type="button"
                  onClick={onDismissAiOfflineNotice}
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-amber-100/70 cursor-pointer shrink-0"
                  aria-label="Dismiss offline notice"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {followUpQueue.length > 0 && (
            <div className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-neutral-900 flex items-center gap-1.5">
                  <BookmarkCheck className="w-4 h-4 text-[#B48418]" />
                  <span>Saved for Follow-Up ({followUpQueue.length})</span>
                </span>
                <span className="text-[11px] text-neutral-500">Queued for one-click retry</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {followUpQueue.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-neutral-950 line-clamp-1">{item.goal}</p>
                      <p className="text-[11px] text-neutral-500 line-clamp-1">{item.reason}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onRetryFollowUpItem && (
                        <button
                          type="button"
                          disabled={isPlanning}
                          onClick={() => onRetryFollowUpItem(item)}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="w-3 h-3 text-[#DFBE4C]" />
                          <span>Run Now</span>
                        </button>
                      )}
                      {onRemoveFollowUpItem && (
                        <button
                          type="button"
                          onClick={() => onRemoveFollowUpItem(item.id)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                          title="Remove from queue"
                          aria-label="Remove follow-up request"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Primary Command Input Card */}
      <div className="bg-white border border-neutral-200 p-5 sm:p-7 rounded-2xl relative overflow-hidden shadow-sm">
        <form onSubmit={handleLaunch} className="relative space-y-5">
          <div className="space-y-2">
            <label htmlFor="phoenix-main-goal-input" className="sr-only">
              Describe your mission goal
            </label>
            <textarea
              id="phoenix-main-goal-input"
              value={goal}
              onChange={(e) => {
                setGoal(e.target.value);
                if (selectedDemoMode) setSelectedDemoMode(false);
                if (errorMsg) setErrorMsg('');
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleLaunch();
                }
              }}
              rows={4}
              placeholder="Describe your mission objective, constraints, or attach an image/document..."
              className="w-full bg-neutral-50 border border-neutral-300 rounded-xl px-4 py-3.5 text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:bg-white focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15 transition-all font-sans text-sm sm:text-base resize-y min-h-[112px]"
            />

            {interimTranscript && (
              <p className="text-xs text-[#8B6608] italic">
                Listening: &ldquo;{interimTranscript}&rdquo;
              </p>
            )}

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 pl-2 pr-1.5 py-1.5 rounded-xl border border-neutral-200 bg-neutral-50"
                  >
                    {att.kind === 'image' && att.previewDataUrl ? (
                      <img
                        src={att.previewDataUrl}
                        alt={att.name}
                        className="w-8 h-8 rounded-lg object-cover border border-neutral-200"
                      />
                    ) : (
                      <FileText className="w-4 h-4 text-[#B48418]" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs text-neutral-900 truncate max-w-[140px]">
                        {att.name}
                      </div>
                      <SourceLabel kind="User-provided information" surface="light" compact />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      className="p-1 rounded text-neutral-400 hover:text-neutral-950 cursor-pointer"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {errorMsg && (
              <div className="flex items-center gap-2 text-rose-800 text-xs font-sans bg-rose-50 p-3 rounded-lg border border-rose-200">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-neutral-200 overflow-hidden">
            {focusSelectorBlock}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isPlanning || attachments.length >= MAX_ATTACHMENTS}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Paperclip className="w-3.5 h-3.5 text-[#B48418]" />
                <span>
                  Attach File ({attachments.length}/{MAX_ATTACHMENTS})
                </span>
              </button>

              {voiceSupported && (
                <button
                  type="button"
                  onClick={handleToggleVoiceInput}
                  className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    voiceStatus === 'listening'
                      ? 'bg-amber-50 border-[#C89B2B] text-[#8B6608]'
                      : 'bg-white hover:bg-neutral-50 border-neutral-300 text-neutral-800'
                  }`}
                >
                  {voiceStatus === 'listening' ? (
                    <MicOff className="w-3.5 h-3.5 text-[#B48418]" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-[#B48418]" />
                  )}
                  <span>{voiceStatus === 'listening' ? 'Listening...' : 'Voice Input'}</span>
                </button>
              )}

              {onToggleAnimations && (
                <button
                  type="button"
                  onClick={onToggleAnimations}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#B48418]" />
                  <span>{animationsEnabled ? 'FX On' : 'FX Off'}</span>
                </button>
              )}

              {onToggleSound && (
                <button
                  type="button"
                  onClick={onToggleSound}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-[#B48418]" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-neutral-500" />
                  )}
                  <span>{soundEnabled ? 'Audio On' : 'Audio Off'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 shrink-0">
              {googleMapsCtaButton}

              <button
                type="button"
                disabled={isPlanning}
                onClick={handleLaunchIllustrativeDemo}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 font-semibold text-xs flex items-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 text-[#B48418] fill-current" />
                <span>Run Illustrative Demo (&lt; 60s)</span>
              </button>

              <button
                type="submit"
                disabled={isPlanning || isCheckingInterview}
                aria-disabled={isPlanning || isCheckingInterview}
                className={`min-h-[44px] px-6 py-2.5 rounded-xl font-semibold text-sm text-neutral-950 bg-gradient-to-b from-[#DFBE4C] to-[#C08F1C] hover:from-[#E5C965] hover:to-[#C89B2B] border border-[#B48418]/40 shadow-sm flex items-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                  goal.trim().length > 0 || attachments.length > 0 || selectedFocuses.length > 0
                    ? 'ring-2 ring-[#C89B2B]/35'
                    : ''
                }`}
              >
                {isPlanning || isCheckingInterview ? (
                  <>
                    <div className="w-4 h-4 border-2 border-neutral-900/30 border-t-neutral-950 rounded-full animate-spin" />
                    <span>{isCheckingInterview ? 'Preparing...' : 'Planning...'}</span>
                  </>
                ) : (
                  <>
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>Create / Start Mission</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-neutral-200 space-y-5">
            <div className="space-y-2.5">
              <label className="text-xs font-mono uppercase tracking-wider text-neutral-700 flex items-center gap-1.5 font-semibold">
                <Compass className="w-4 h-4 text-[#B48418]" />
                Execution Focus Persona
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {PERSONAS.map((persona) => {
                  const Icon = persona.icon;
                  const isSelected = selectedPersona === persona.id;
                  return (
                    <button
                      key={persona.id}
                      type="button"
                      onClick={() => setSelectedPersona(persona.id)}
                      className={`p-3.5 rounded-xl text-left border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-amber-50/50 border-[#C89B2B] ring-1 ring-[#C89B2B]/35'
                          : 'bg-neutral-50/60 border-neutral-200 hover:border-neutral-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <div className={`p-1.5 rounded-lg bg-gradient-to-br ${persona.color} text-white`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-neutral-950">{persona.name}</div>
                          <div className="text-[11px] font-mono text-[#8B6608]">{persona.role}</div>
                        </div>
                      </div>
                      <p className="text-[11px] text-neutral-600 line-clamp-2 leading-relaxed font-sans">
                        {persona.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-mono uppercase tracking-wider text-neutral-700 flex items-center gap-1.5 font-semibold">
                  <Cpu className="w-4 h-4 text-[#B48418]" />
                  Task Granularity
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {DEPTHS.map((depth) => {
                    const isSelected = executionDepth === depth.id;
                    return (
                      <button
                        key={depth.id}
                        type="button"
                        onClick={() => setExecutionDepth(depth.id)}
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-amber-50 border-[#C89B2B] text-neutral-950'
                            : 'bg-neutral-50 border-neutral-200 text-neutral-700 hover:border-neutral-300'
                        }`}
                      >
                        <div className="text-xs font-semibold text-neutral-950">{depth.title}</div>
                        <div className="text-[10px] font-mono text-[#8B6608]">
                          {depth.steps} · {depth.time}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-mono uppercase tracking-wider text-neutral-700 flex items-center gap-1.5 font-semibold">
                  <Clock className="w-4 h-4 text-[#B48418]" />
                  Target Deadline &amp; Guardrail Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    'Immediate / Real-time',
                    'Under 10s Sprint',
                    'Under 25s Standard',
                    'Approval-Gated Audit',
                  ].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setTargetDeadline(d);
                        setCustomDeadlineSec('');
                      }}
                      className={`p-2 rounded-lg border text-center transition-all text-[11px] font-mono cursor-pointer ${
                        !customDeadlineSec && targetDeadline === d
                          ? 'bg-neutral-950 border-neutral-950 text-white font-semibold'
                          : 'bg-neutral-50 border-neutral-200 text-neutral-700 hover:border-neutral-300'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={customDeadlineSec}
                    onChange={(e) => setCustomDeadlineSec(e.target.value)}
                    placeholder="Custom deadline (sec), e.g. 8"
                    className="w-full bg-white border border-neutral-300 rounded-lg px-3 py-1.5 text-xs font-mono text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
                  />
                  {customDeadlineSec && (
                    <button
                      type="button"
                      onClick={() => setCustomDeadlineSec('')}
                      className="text-[11px] font-mono text-neutral-600 hover:text-neutral-950 px-2 py-1 rounded bg-neutral-100 border border-neutral-200 cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>

            {completedWithTime.length > 0 && (
              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="text-neutral-800 flex items-center gap-1.5 font-semibold">
                  <Zap className="w-3.5 h-3.5 text-[#B48418]" />
                  Workspace Speed Benchmark ({completedWithTime.length} Completed)
                </span>
                <span className="text-neutral-600 tabular-nums">
                  Avg: <strong className="text-neutral-950">{(avgHistoryMs / 1000).toFixed(2)}s</strong> · Fastest:{' '}
                  <strong className="text-emerald-700">{(fastestHistoryMs / 1000).toFixed(2)}s</strong>
                </span>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Six-Stage Architecture + Technical Benchmark Scenarios */}
      <div className="space-y-8 pt-2 border-t border-neutral-200">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-700 font-semibold">
              PHOENIX Intelligence Engine · Six-Stage Mission Lifecycle
            </h2>
            <span className="text-xs font-mono text-neutral-500">
              Understand · Strategise · Execute · Coordinate · Verify · Deliver
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {INTELLIGENCE_STAGES.map((stg) => (
              <div
                key={stg.num}
                className="p-3.5 rounded-xl bg-white border border-neutral-200 space-y-1 shadow-2xs"
              >
                <div className="text-[11px] font-mono text-[#B48418] font-bold tabular-nums">
                  {stg.num}
                </div>
                <div className="text-xs font-semibold text-neutral-950">
                  {stg.title}
                </div>
                <p className="text-[11px] text-neutral-600 font-sans leading-snug">
                  {stg.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-700 font-semibold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#B48418]" />
            <span>Technical Benchmark Scenarios</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {PRESET_MISSIONS.map((preset) => (
              <div
                key={preset.id}
                onClick={() => handleApplyPreset(preset)}
                className="bg-white border border-neutral-200 hover:border-[#C89B2B] p-4 rounded-xl cursor-pointer group flex flex-col justify-between transition-all shadow-2xs"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500">
                    <span className="text-[#8B6608] font-semibold">{preset.category}</span>
                    <span>{preset.badge}</span>
                  </div>
                  <h4 className="text-sm font-semibold text-neutral-950 group-hover:text-[#8B6608] transition-colors">
                    {preset.title}
                  </h4>
                  <p className="text-xs text-neutral-600 leading-relaxed font-sans">
                    {preset.goal}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-3 mt-3 border-t border-neutral-200 text-[11px] font-mono">
                  <span className="text-neutral-500">Focus: {preset.persona}</span>
                  <span className="text-[#8B6608] font-semibold flex items-center gap-1">
                    Load <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Missions Archive Preview */}
      {missions.length > 0 && onSelectMission && (
        <div className="space-y-3">
          <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-700 font-semibold">
            Active &amp; Archived Missions ({missions.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {missions.slice(0, 6).map((m) => {
              const st = getMissionStatusText(m);
              const isActive = m.id === activeMissionId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMission(m)}
                  className={`bg-white border p-4 rounded-xl text-left cursor-pointer flex flex-col justify-between gap-2.5 transition-all ${
                    isActive
                      ? 'border-[#C89B2B] bg-amber-50/30'
                      : 'border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <div className="space-y-1 w-full">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-neutral-500">
                        {m.artifacts.length} artifacts · {m.tasks.length} steps
                        {m.currentVersion && m.currentVersion > 1 ? ` · v${m.currentVersion}` : ''}
                      </span>
                      <span className={`font-medium shrink-0 flex items-center gap-1 ${st.cls}`}>
                        {m.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : m.status === 'awaiting_approval' ? (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        ) : m.status === 'failed' ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : null}
                        {st.label}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-neutral-950 line-clamp-1">
                      {m.title}
                    </h3>
                    <p className="text-xs text-neutral-600 font-sans line-clamp-2">{m.goal}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <AiDisclaimerFooter className="pt-2 px-2" />
    </div>
  );
};
