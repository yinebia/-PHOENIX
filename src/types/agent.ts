export type TaskStatus =
  | 'pending'
  | 'running'
  | 'retrying'
  | 'awaiting_approval'
  | 'completed'
  | 'simulated'
  | 'failed'
  | 'paused'
  | 'skipped';

export type LogLevel =
  | 'INFO'
  | 'REASONING'
  | 'EXEC'
  | 'SUCCESS'
  | 'WARN'
  | 'ARTIFACT'
  | 'RETRY'
  | 'ERROR'
  | 'APPROVAL'
  | 'CLARIFICATION';

export type ToolType = 'REAL' | 'SIMULATED' | 'LLM_REASONING';

export type PhoenixStage =
  | 'UNDERSTAND'
  | 'STRATEGISE'
  | 'EXECUTE'
  | 'COORDINATE'
  | 'VERIFY_RECOVER'
  | 'DELIVER';

export type ApprovalStatus =
  | 'not_required'
  | 'pending_approval'
  | 'approved'
  | 'rejected';

export type OverallMissionStatus =
  | 'completed'
  | 'partially completed'
  | 'awaiting approval'
  | 'failed';

export interface ActivityLog {
  id: string;
  timestamp: string;
  level: LogLevel;
  title: string;
  message: string;
  stepId?: string;
  stage?: PhoenixStage;
  simulated?: boolean;
  toolType?: ToolType;
  payload?: any;
}

export type SourceLabelKind =
  | 'Verified information'
  | 'System check'
  | 'Calculated result'
  | 'AI-generated draft'
  | 'Illustrative example'
  | 'Estimated projection'
  | 'User-provided information'
  | 'Awaiting external confirmation';

export interface MissionAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'document';
  dataBase64?: string;
  textContent?: string;
  previewDataUrl?: string;
  sourceLabel?: SourceLabelKind;
}

export interface Artifact {
  id: string;
  name: string;
  format: string; // 'json' | 'markdown' | 'html' | 'typescript' | 'yaml' | 'text'
  content: string;
  stepId?: string;
  timestamp: string;
  isRealExecution?: boolean;
  validated?: boolean;
  validationSummary?: string;
  sourceLabel?: SourceLabelKind;
}

export interface GroundingSource {
  title: string;
  uri: string;
  date?: string;
  sourceLabel?: SourceLabelKind;
}

export interface DeadlineAssessment {
  requestedDeadline: string;
  targetMs?: number | null;
  realistic: boolean;
  fastestAchievableMs: number;
  estimatedParallelMs: number;
  estimatedSequentialMs: number;
  explanation: string;
  alternativePlan?: string;
}

export interface DagAnalysisSummary {
  totalWaves: number;
  maxParallelism: number;
  criticalPathIds: string[];
  criticalPathEstimateMs: number;
  estimatedSequentialMs: number;
  estimatedParallelMs: number;
  estimatedTimeSavedMs: number;
  parallelWavesCount: number;
  cycleDetected?: boolean;
}

export interface PerformanceComparison {
  previousCompletedCount: number;
  avgPreviousDurationMs: number;
  fastestPreviousDurationMs: number;
  deltaMs: number;
  deltaPercent: number;
  verdict: 'FASTER' | 'SLOWER' | 'BASELINE' | 'COMPARABLE';
  summary: string;
}

export interface MissionPerformanceMetrics {
  understandMs: number;
  planMs: number;
  executionMs: number;
  verificationMs: number;
  recoveryMs: number;
  totalDurationMs: number;
  sequentialEquivalentMs: number;
  actualWaveWallClockMs: number;
  timeSavedByParallelMs: number;
  parallelWavesExecuted: number;
  maxConcurrencyAchieved: number;
  failedAttempts: number;
  completionRate: number;
  cachedReuses: number;
  bottleneckStepId?: string;
  bottleneckTitle?: string;
  bottleneckDurationMs?: number;
  bottleneckReason: string;
  comparedToPrevious?: PerformanceComparison;
}

export type ChatRolePreset = 'strategist' | 'researcher' | 'architect' | 'custom';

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

export interface PrototypePreviewRef {
  missionId: string;
  title: string;
  businessName: string;
  fileName?: string;
  previewUrl?: string;
  html?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  model?: string;
  latencyMs?: number;
  groundingSources?: GroundingSource[];
  searchGrounded?: boolean;
  searchQuery?: string;
  searchElapsedMs?: number;
  searchResultCount?: number;
  rewrittenQuestion?: string;
  searchFallbackNotice?: string;
  fallbackUsed?: boolean;
  canRetry?: boolean;
  sourceLabel?: SourceLabelKind;
  rating?: ResponseFeedbackRating | null;
  intent?: string;
  classification?: string;
  referencedMissionId?: string;
  prototypePreview?: PrototypePreviewRef;
  followUpSuggestions?: ChatFollowUpSuggestion[];
  topicRelation?: string;
  topicLabel?: string;
  useMissionContext?: boolean;
  conversationalAck?: boolean;
}

export interface ConversationContextState {
  currentSubject: string;
  subjectCategory: string;
  originalQuestion: string;
  latestClarification?: string;
  intendedOutcome?: string;
  runningSummary?: string;
  unresolvedQuestions: string[];
  referencedMissionId?: string;
  targetEntity?: string;
  userIdentity?: {
    name?: string;
    professionOrRole?: string;
    hometownOrPlace?: string;
    preferredLanguage?: string;
  };
  lastCreativeWork?: {
    workType: string;
    titleOrSummary: string;
    personalizedWithIdentity?: boolean;
  };
  adviceMemory?: {
    businessType?: string;
    businessName?: string;
    productOrService?: string;
    targetAudience?: string;
    location?: string;
    budget?: string;
    timeline?: string;
    preferences: string[];
    constraints: string[];
    hasNoCustomersYet?: boolean;
    adviceIntent?: 'information' | 'planning' | 'execution';
    topicKind?: 'website' | 'business' | 'product' | 'general_task';
  };
  lastAssistantSummary?: string;
  lastAssistantQuestion?: string;
  turnCount: number;
  updatedAt: string;
}

export interface ChatMemoryState {
  messages: ChatMessage[];
  conversationContext?: ConversationContextState;
  clearedAt?: string;
}

export interface ReasoningTraceEvent {
  id: string;
  phase: string;
  label: string;
  detail?: string;
  status: 'active' | 'done' | 'warn' | 'failed';
  timestampIso: string;
  elapsedMs?: number;
}

export interface Task {
  id: string;
  title: string;
  phase: string;
  stage: PhoenixStage;
  tool: string;
  simulated: boolean;
  toolType: ToolType;
  description: string;
  expectedArtifact: string;
  estimatedDurationSec: number;
  dependencies: string[];
  status: TaskStatus;
  subAgentRole?: string;
  modelUsed?: string;
  waveIndex?: number;
  isCriticalPath?: boolean;
  canRunInParallel?: boolean;
  parallelBatchId?: string;
  fastModelHint?: string;
  startedAt?: string;
  completedAt?: string;
  startedOffsetMs?: number;
  finishedOffsetMs?: number;
  reusedCachedResult?: boolean;
  requiresApproval?: boolean;
  approvalReason?: string;
  approvalActionType?: string;
  approvalStatus?: ApprovalStatus;
  toolInput?: any;
  toolOutput?: any;
  executionTimeMs?: number;
  retryCount?: number;
  maxRetries?: number;
  recoveryAttempts?: number;
  recoveryStrategy?: string;
  error?: string;
  reasoning?: string;
  reasoningTrace?: ReasoningTraceEvent[];
  streamedContent?: string;
  executionBadge?: string;
  logs?: string[];
  outputArtifact?: Artifact;
  verificationPassed?: boolean;
  verificationEvidence?: string;
  groundingSources?: GroundingSource[];
  sourceLabel?: SourceLabelKind;
  tavilyDiagnostic?: TavilyHeaderDiagnostic;
  modificationTargetArtifactName?: string;
  changeReason?: string;
  preservedFromVersion?: number;
  draftPreviewFinalized?: boolean;
}

export type ResponseFeedbackRating = 'up' | 'down';

export interface ResponseFeedbackEntry {
  responseId: string;
  missionId: string;
  rating: ResponseFeedbackRating;
  label?: string;
  snippet?: string;
  timestamp: string;
}

export type VerificationLayerStatus =
  | 'PASSED'
  | 'FAILED'
  | 'WARNING'
  | 'NOT_RUN'
  | 'LOCAL_PROTOTYPE_ONLY';

export interface VerificationLayerDetail {
  name: string;
  status: VerificationLayerStatus;
  executed: boolean;
  summary: string;
  checks: string[];
  issues: string[];
}

export interface VerificationLayers {
  structuralValidation: VerificationLayerDetail;
  securityTesting: VerificationLayerDetail;
  functionalTesting: VerificationLayerDetail;
  browserTesting: VerificationLayerDetail;
  deploymentVerification: VerificationLayerDetail;
}

export interface ArtifactReconciliationItem {
  name: string;
  format: string;
  exists: boolean;
  structuralPass: boolean;
  securityPass: boolean;
  functionalPass: boolean;
  checks: string[];
  issues: string[];
}

export interface ArtifactReconciliation {
  totalGenerated: number;
  checkedCount: number;
  verifiedCount: number;
  failedCount: number;
  unverifiedCount: number;
  reconciled: boolean;
  artifactDetails: ArtifactReconciliationItem[];
}

export interface MissionUnderstanding {
  isDemoExample?: boolean;
  exampleLabel?: string;
  intendedOutcome: string;
  suppliedInformation?: string[];
  resourceConstraints: string[];
  missingInformation: string[];
  contradictionsDetected?: string[];
  needsClarification?: boolean;
  clarifyingQuestions?: string[];
  strategySummary: string;
  opportunities: string[];
  risks: string[];
  dagAnalysis?: DagAnalysisSummary;
  deadlineAssessment?: DeadlineAssessment;
}

export interface VerificationReport {
  isDemoExample?: boolean;
  exampleLabel?: string;
  verificationStatus: string;
  overallMissionStatus?: OverallMissionStatus;
  satisfactionScore: number;
  scoringBasis?: string;
  executiveSummary: string;
  environmentNote: string;
  userGoal?: string;
  requirementsUnderstood?: {
    outcome: string;
    suppliedInformation?: string[];
    constraints: string[];
    missingInformation: string[];
    contradictionsDetected?: string[];
    userSuppliedDetails?: string[];
  };
  executionPlanSummary?: Array<{
    id: string;
    title: string;
    stage: string;
    tool: string;
    toolType: ToolType;
    status: string;
    waveIndex?: number;
    parallelBatchId?: string;
    executionTimeMs?: number;
  }>;
  toolsActuallyUsed?: {
    realTools: string[];
    aiReasoning: string[];
    simulatedTools: string[];
  };
  verificationLayers?: VerificationLayers;
  artifactReconciliation?: ArtifactReconciliation;
  verificationEvidenceList?: string[];
  failuresOrLimitations?: string[];
  itemsRequiringApproval?: Array<{
    stepTitle: string;
    tool: string;
    reason: string;
    approvalStatus: string;
  }>;
  finalDeliverablesSummary?: Array<{
    name: string;
    format: string;
    status: string;
    validated?: boolean;
  }>;
  metrics: {
    totalSteps: number;
    verifiedSteps: number;
    failedSteps: number;
    skippedSteps: number;
    realToolsExecuted: number;
    llmReasoningSteps: number;
    simulatedToolsRun: number;
    artifactsCount: number;
    executionMode: string;
  };
  performanceMetrics?: MissionPerformanceMetrics;
  deadlineAssessment?: DeadlineAssessment;
  groundingSources?: GroundingSource[];
  verifiedArtifacts: Array<{
    title: string;
    status: string;
    summary: string;
    isReal?: boolean;
  }>;
  completedWorkSummary?: string[];
  unresolvedIssues?: string[];
  riskAssessment: string[];
  edgeCasesIdentified?: string[];
  humanRecommendations: string[];
}

export interface MissionVersionSnapshot {
  title: string;
  goal: string;
  status: Mission['status'];
  progress: number;
  tasks: Task[];
  artifacts: Artifact[];
  report?: VerificationReport;
  understanding?: MissionUnderstanding;
}

export interface MissionVersion {
  versionNumber: number;
  createdAt: string;
  changeRequest: string;
  changeSummary: string;
  actionMode?: 'continue' | 'improve' | 'add' | 'fix' | 'restore';
  snapshot: MissionVersionSnapshot;
}

export interface BusinessSpecificQuestion {
  id: string;
  question: string;
  placeholder?: string;
  answer: string;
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
  assumedFields?: Array<'country' | 'city' | 'budget' | 'targetCustomers' | 'assetsAndSkills' | 'timeline'>;
  specificQuestions: BusinessSpecificQuestion[];
  requiredComplete: boolean;
}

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

export interface Mission {
  id: string;
  ownerId?: string;
  migratedFromGuest?: boolean;
  title: string;
  goal: string;
  persona: string;
  executionDepth: string;
  targetDeadline: string;
  selectedFocuses?: MissionFocusKey[];
  status:
    | 'idle'
    | 'planning'
    | 'awaiting_clarification'
    | 'executing'
    | 'awaiting_approval'
    | 'paused'
    | 'completed'
    | 'cancelled'
    | 'failed';
  currentStage?: PhoenixStage;
  progress: number;
  currentStepId?: string;
  activeStepIds?: string[];
  lastCheckpointStepId?: string;
  businessProfile?: BusinessInterviewProfile;
  understanding?: MissionUnderstanding;
  dagAnalysis?: DagAnalysisSummary;
  deadlineAssessment?: DeadlineAssessment;
  performanceMetrics?: MissionPerformanceMetrics;
  groundingSources?: GroundingSource[];
  phaseTimings?: {
    understandMs?: number;
    planMs?: number;
    executionMs?: number;
    verificationMs?: number;
    recoveryMs?: number;
  };
  clarificationAnswers?: Record<string, string>;
  clarificationResolved?: boolean;
  attachments?: MissionAttachment[];
  tasks: Task[];
  logs: ActivityLog[];
  artifacts: Artifact[];
  report?: VerificationReport;
  responseFeedback?: Record<string, ResponseFeedbackEntry>;
  versions?: MissionVersion[];
  currentVersion?: number;
  lastChangeSummary?: string;
  lastChangedStepIds?: string[];
  startedAt: string;
  endedAt?: string;
  elapsedMs?: number;
  executionSpeed: number; // 1 | 2 | 4
  liveStreamText?: string;
  liveStreamStepTitle?: string;
}

export interface PresetMission {
  id: string;
  title: string;
  category: string;
  goal: string;
  persona: string;
  depth: string;
  badge: string;
  estimatedSec: number;
  hasRealTool?: boolean;
  isFlagship?: boolean;
  demoMode?: boolean;
}

export interface GuestTrialInfo {
  isGuest: boolean;
  missionsUsed: number;
  missionsLimit: number;
  missionsRemaining: number;
  stepsUsed: number;
  stepsLimit: number;
  chatUsed?: number;
  chatLimit?: number;
  expiresAt: string;
  continuityNotice: string;
}

export interface PendingGuestMissionSummary {
  id: string;
  title: string;
  goal: string;
  status: string;
  artifactsCount: number;
  startedAt: string;
}

export interface UserPreferences {
  defaultPersona?: string;
  defaultDepth?: string;
  soundEnabled?: boolean;
  advancedMode?: boolean;
  animationsEnabled?: boolean;
  privacyAcceptedAt?: string;
}

export interface WorkspaceSessionState {
  actorType: 'guest' | 'user';
  uid?: string;
  emailVerified?: boolean;
  isAdmin: boolean;
  guestToken?: string;
  guestTrial: GuestTrialInfo | null;
  preferences?: UserPreferences | null;
  pendingGuestMissions: PendingGuestMissionSummary[];
  pendingGuestChatCount?: number;
}

export interface FallbackLogEntry {
  id: string;
  timestamp: string;
  operation: string;
  tool?: string;
  reason: string;
  category: string;
  fallbackUsed: string;
  demoMode?: boolean;
}

export interface ChatClassificationLogEntry {
  id: string;
  timestamp: string;
  actorType: 'guest' | 'user';
  classification:
    | 'ordinary_question'
    | 'follow_up'
    | 'new_mission'
    | 'improve_previous_work'
    | 'question_about_my_own_mistake'
    | 'topic_change';
  rewrittenQuestion: string;
  originalMessagePreview: string;
  source: 'gemini' | 'local';
  isUnclear?: boolean;
  modelUsed?: string;
  latencyMs?: number;
  topicRelation?: string;
  topicLabel?: string;
  useMissionContext?: boolean;
}

export type TavilyKeyFormatStatus =
  | 'unset'
  | 'placeholder_or_malformed'
  | 'missing_tvly_prefix'
  | 'tvly_format_ok';

export interface TavilyHeaderDiagnostic {
  envVarName: 'TAVILY_API_KEY';
  headerName: 'x-api-key';
  tavilyKeyPresent: boolean;
  tavilyKeyFormatValid: boolean;
  keyFormatStatus: TavilyKeyFormatStatus;
  xApiKeyHeaderInjected: boolean;
  checkedAt: string;
}

export interface TavilySearchLastTestResult {
  timestamp: string;
  query: string;
  ok: boolean;
  requestSent: boolean;
  httpStatus: number | null;
  reason: string;
  errorCategory?: string;
  resultsCount: number;
  executionTimeMs: number;
  source: 'live_search' | 'admin_test';
  xApiKeyHeaderInjected?: boolean;
  tavilyKeyPresent?: boolean;
  tavilyKeyFormatValid?: boolean;
}

export interface TavilySearchAdminStatus {
  configured: boolean;
  envVarName: string;
  authHeaderMode?: string;
  keyFormatStatus?: TavilyKeyFormatStatus;
  headerDiagnostic?: TavilyHeaderDiagnostic;
  utcDate: string;
  used: number;
  limit: number;
  remaining: number;
  monthly?: {
    utcMonth: string;
    used: number;
    limit: number;
    remaining: number;
  };
  cache?: {
    entries: number;
    hits: number;
    ttlMs: number;
  };
  queue?: {
    active: number;
    queued: number;
    maxConcurrency: number;
    maxQueueSize: number;
    queuedTotal: number;
    deduplicatedHits: number;
    rejected: number;
  };
  lastTestResult: TavilySearchLastTestResult | null;
}

export interface AdminAggregateOverview {
  activeGuestSessions: number;
  registeredWorkspaces: number;
  totalGuestMissions: number;
  totalUserMissions: number;
  statusBreakdown: Record<string, number>;
  fallbackCount: number;
  fallbackEvents: FallbackLogEntry[];
  chatClassificationCount?: number;
  chatClassificationLogs?: ChatClassificationLogEntry[];
  tavilySearch?: TavilySearchAdminStatus;
  privacyGuarantee: string;
}


