import React, { useState } from 'react';
import {
  X,
  Plus,
  History,
  CheckCircle2,
  Clock,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Trash2,
  ShieldCheck,
  LogIn,
  Loader2,
  AlertTriangle,
  AlertCircle,
  PauseCircle,
  Ban,
  HelpCircle,
  MessageSquare,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Sparkles,
  UserCheck,
  ShieldAlert,
  Keyboard,
  Search,
  BookmarkCheck,
  WifiOff,
  Play,
} from 'lucide-react';
import { Mission } from '../types/agent';
import { FollowUpQueueItem } from '../services/localPersistence';
import { BRAND_CONFIG } from '../config/brand';
import { PhoenixEmblem } from './PhoenixEmblem';
import { getMissionStatusBadgeMeta, HistoryBadgeTone } from '../utils/missionStatus';

type HistoryStatusFilter = 'all' | 'completed' | 'in_progress' | 'failed' | 'follow_up';

interface HistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  missions: Mission[];
  activeMissionId?: string;
  onSelectMission: (mission: Mission) => void;
  onNewMission?: () => void;
  onDeleteMission?: (missionId: string) => void;
  onClearHistory: () => void;
  followUpQueue?: FollowUpQueueItem[];
  onRetryFollowUp?: (item: FollowUpQueueItem) => void;
  onRemoveFollowUp?: (id: string) => void;
  simulateAiOffline?: boolean;
  onToggleSimulateAiOffline?: () => void;
  isGuest?: boolean;
  accountEmail?: string | null;
  accountName?: string | null;
  onOpenAuthModal?: (reason?: string) => void;
  advancedMode?: boolean;
  onToggleAdvancedMode?: () => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  animationsEnabled?: boolean;
  onToggleAnimations?: () => void;
  onOpenChat?: () => void;
  onOpenHelp?: () => void;
  onOpenShortcuts?: () => void;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
}

function renderStatusIcon(tone: HistoryBadgeTone) {
  switch (tone) {
    case 'planning':
    case 'executing':
      return <Loader2 className="w-3 h-3 shrink-0" />;
    case 'clarification':
      return <HelpCircle className="w-3 h-3 shrink-0" />;
    case 'approval':
    case 'incomplete':
      return <AlertTriangle className="w-3 h-3 shrink-0" />;
    case 'paused':
      return <PauseCircle className="w-3 h-3 shrink-0" />;
    case 'failed':
      return <AlertCircle className="w-3 h-3 shrink-0" />;
    case 'cancelled':
      return <Ban className="w-3 h-3 shrink-0" />;
    case 'verified':
    case 'completed':
      return <CheckCircle2 className="w-3 h-3 shrink-0" />;
  }
}

function getFriendlyDrawerStatusLabel(m: Mission, badgeLabel: string, advancedMode: boolean): string {
  if (advancedMode) return badgeLabel;
  switch (m.status) {
    case 'completed':
      return m.report &&
        (m.report.metrics.failedSteps > 0 ||
          m.report.metrics.skippedSteps > 0 ||
          (m.report.metrics.simulatedToolsRun ?? 0) > 0)
        ? 'Draft ready'
        : 'Ready';
    case 'awaiting_clarification':
      return 'Quick question';
    case 'awaiting_approval':
      return 'Needs approval';
    case 'executing':
      return `Working · ${Math.round(m.progress)}%`;
    case 'planning':
      return 'Planning';
    case 'failed':
      return 'Paused';
    case 'cancelled':
      return 'Stopped';
    default:
      return badgeLabel;
  }
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  isOpen,
  onClose,
  missions,
  activeMissionId,
  onSelectMission,
  onNewMission,
  onDeleteMission,
  onClearHistory,
  followUpQueue = [],
  onRetryFollowUp,
  onRemoveFollowUp,
  simulateAiOffline = false,
  onToggleSimulateAiOffline,
  isGuest = true,
  accountEmail,
  accountName,
  onOpenAuthModal,
  advancedMode = false,
  onToggleAdvancedMode,
  soundEnabled = true,
  onToggleSound,
  animationsEnabled = true,
  onToggleAnimations,
  onOpenChat,
  onOpenHelp,
  onOpenShortcuts,
  isAdmin,
  onOpenAdmin,
}) => {
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>('all');

  if (!isOpen) return null;

  const isInProgressStatus = (status: Mission['status']) =>
    status === 'planning' ||
    status === 'executing' ||
    status === 'awaiting_clarification' ||
    status === 'awaiting_approval' ||
    status === 'paused';

  const isFailedStatus = (status: Mission['status']) =>
    status === 'failed' || status === 'cancelled';

  const completedCount = missions.filter((m) => m.status === 'completed').length;
  const inProgressCount = missions.filter((m) => isInProgressStatus(m.status)).length;
  const failedCount = missions.filter((m) => isFailedStatus(m.status)).length;

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredMissions = missions.filter((m) => {
    if (statusFilter === 'completed' && m.status !== 'completed') return false;
    if (statusFilter === 'in_progress' && !isInProgressStatus(m.status)) return false;
    if (statusFilter === 'failed' && !isFailedStatus(m.status)) return false;
    if (statusFilter === 'follow_up') return false;
    if (!normalizedQuery) return true;
    const haystack = `${m.title} ${m.goal} ${m.persona}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const filteredFollowUps = followUpQueue.filter((item) => {
    if (!normalizedQuery) return true;
    return `${item.goal} ${item.reason} ${item.persona}`.toLowerCase().includes(normalizedQuery);
  });

  const filterChips: Array<{ id: HistoryStatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: missions.length },
    { id: 'completed', label: 'Completed', count: completedCount },
    { id: 'in_progress', label: 'In Progress', count: inProgressCount },
    { id: 'failed', label: 'Failed', count: failedCount },
    { id: 'follow_up', label: 'Follow-Up', count: followUpQueue.length },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-neutral-950/35 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Workspace menu and saved projects"
    >
      <aside
        className="w-[88vw] max-w-[360px] bg-white border-r border-neutral-200 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Corner Header + Quick Actions */}
        <div className="p-4 border-b border-neutral-200 space-y-3 bg-white">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <PhoenixEmblem size="sm" surface="light" animationsEnabled={animationsEnabled} />
              <div className="min-w-0">
                <div className="font-editorial font-bold text-base tracking-tight text-neutral-950">
                  {BRAND_CONFIG.name}
                </div>
                <p className="text-[11px] text-neutral-500 truncate">
                  {isGuest ? 'Guest workspace' : 'PHOENIX Workspace'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] rounded-xl text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer flex items-center justify-center"
              aria-label="Close menu drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onNewMission && (
              <button
                type="button"
                onClick={() => {
                  onNewMission();
                  onClose();
                }}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-2xs"
              >
                <Plus className="w-4 h-4 text-[#D4AF37]" />
                <span>New Mission</span>
              </button>
            )}

            {onOpenChat && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenChat();
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-800 text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                title="Open chat assistant"
              >
                <MessageSquare className="w-4 h-4 text-[#B48418]" />
                <span>Chat</span>
              </button>
            )}
          </div>
        </div>

        {/* Workspace Notice Banner */}
        <div className="px-4 py-2.5 bg-neutral-50 border-b border-neutral-200 text-xs flex items-center justify-between gap-2">
          {isGuest ? (
            <>
              <span className="text-neutral-600">Saved on this device (24h)</span>
              {onOpenAuthModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuthModal(
                      'Sign in or create a free account to keep your projects saved permanently.'
                    );
                  }}
                  className="min-h-[32px] text-[#8B6608] hover:underline font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Save to account</span>
                </button>
              )}
            </>
          ) : (
            <span className="text-emerald-800 flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Private account workspace synced</span>
            </span>
          )}
        </div>

        {/* Past Missions / Saved Items List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 bg-white">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-neutral-700 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#B48418]" />
              <span>Past missions &amp; saved work ({missions.length})</span>
            </span>
            {missions.length > 0 && statusFilter !== 'follow_up' && (
              <button
                type="button"
                onClick={onClearHistory}
                className="min-h-[32px] px-2 rounded-lg text-xs text-neutral-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer inline-flex items-center gap-1"
                title="Clear all saved projects"
                aria-label="Delete all saved projects"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {/* Search Bar & Filter Chips */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search missions..."
                aria-label="Search past missions"
                className="w-full min-h-[38px] pl-8 pr-8 py-1.5 rounded-xl border border-neutral-200 bg-neutral-50 focus:bg-white focus:border-[#C89B2B] focus:outline-none text-xs text-neutral-900 placeholder:text-neutral-400 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-800 cursor-pointer"
                  aria-label="Clear mission search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter saved missions">
              {filterChips.map((chip) => {
                const isActive = statusFilter === chip.id;
                const isFollowUpBadge = chip.id === 'follow_up' && chip.count > 0 && !isActive;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setStatusFilter(chip.id)}
                    className={`min-h-[30px] px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-neutral-950 border-neutral-950 text-white'
                        : isFollowUpBadge
                        ? 'bg-amber-50 border-[#C89B2B]/50 text-[#8B6608] hover:bg-amber-100/70'
                        : 'bg-neutral-50 border-neutral-200 text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`text-[10px] tabular-nums ${
                        isActive ? 'text-[#DFBE4C]' : 'text-neutral-500'
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {statusFilter === 'all' && followUpQueue.length > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter('follow_up')}
              className="w-full p-2.5 rounded-xl border border-[#C89B2B]/45 bg-amber-50/70 hover:bg-amber-50 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
            >
              <span className="text-xs font-medium text-[#8B6608] flex items-center gap-1.5">
                <BookmarkCheck className="w-4 h-4 shrink-0" />
                <span>
                  {followUpQueue.length} saved for follow-up
                </span>
              </span>
              <span className="text-[11px] font-semibold text-neutral-900 inline-flex items-center gap-0.5">
                <span>View</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </button>
          )}

          {statusFilter === 'follow_up' ? (
            filteredFollowUps.length === 0 ? (
              <div className="py-10 px-4 flex flex-col items-center justify-center text-center text-neutral-500 space-y-2">
                <BookmarkCheck className="w-8 h-8 opacity-30" />
                <p className="text-xs leading-relaxed max-w-[240px]">
                  {followUpQueue.length === 0
                    ? 'No missions in your Saved for Follow-Up queue right now.'
                    : 'No follow-up items match your search.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredFollowUps.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl border border-[#C89B2B]/40 bg-amber-50/35 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-[11px] font-medium text-[#8B6608]">
                        <BookmarkCheck className="w-3 h-3 shrink-0" />
                        <span>Saved for Follow-Up</span>
                      </span>
                      {onRemoveFollowUp && (
                        <button
                          type="button"
                          onClick={() => onRemoveFollowUp(item.id)}
                          className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                          title="Remove from queue"
                          aria-label="Remove saved follow-up item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-xs font-medium text-neutral-950 line-clamp-2">{item.goal}</p>
                    <p className="text-[11px] text-neutral-600 line-clamp-2">{item.reason}</p>
                    <div className="flex items-center justify-between pt-2 border-t border-amber-200/60">
                      <span className="text-[11px] text-neutral-500 tabular-nums">
                        {new Date(item.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {onRetryFollowUp && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRetryFollowUp(item);
                          }}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3 h-3 text-[#DFBE4C]" />
                          <span>Run Now</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : filteredMissions.length === 0 ? (
            <div className="py-10 px-4 flex flex-col items-center justify-center text-center text-neutral-500 space-y-2.5">
              <History className="w-9 h-9 opacity-25" />
              <p className="text-xs leading-relaxed max-w-[240px]">
                {missions.length === 0
                  ? 'Your past missions and saved results will appear here so you can reopen them anytime.'
                  : 'No missions match this search or filter.'}
              </p>
              {(searchQuery || statusFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  className="min-h-[34px] px-3 py-1 rounded-lg border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-xs font-medium text-neutral-800 cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            filteredMissions.map((m) => {
              const badge = getMissionStatusBadgeMeta(m);
              const friendlyStatus = getFriendlyDrawerStatusLabel(m, badge.label, advancedMode);
              const isSelected = m.id === activeMissionId;

              return (
                <div
                  key={m.id}
                  onClick={() => {
                    onSelectMission(m);
                    onClose();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectMission(m);
                      onClose();
                    }
                  }}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer group ${
                    isSelected
                      ? 'bg-amber-50/45 border-[#C89B2B] shadow-2xs'
                      : 'bg-white border-neutral-200 hover:border-[#C89B2B]/70 hover:bg-neutral-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-semibold text-sm text-neutral-950 group-hover:text-[#8B6608] transition-colors line-clamp-1">
                      {m.title}
                    </h4>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${badge.className}`}
                      >
                        {renderStatusIcon(badge.tone)}
                        <span>{friendlyStatus}</span>
                      </span>
                      {onDeleteMission && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteMission(m.id);
                          }}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                          title="Delete this project"
                          aria-label={`Delete ${m.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-neutral-600 line-clamp-2 mt-1">{m.goal}</p>

                  <div className="flex items-center justify-between pt-2.5 mt-2.5 border-t border-neutral-100 text-[11px] text-neutral-500">
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-neutral-400" />
                        {new Date(m.startedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {m.artifacts.length > 0 && (
                        <span>
                          · {m.artifacts.length} file{m.artifacts.length === 1 ? '' : 's'}
                        </span>
                      )}
                      {advancedMode && m.currentVersion && m.currentVersion > 1 && (
                        <span className="font-mono text-neutral-700">· v{m.currentVersion}</span>
                      )}
                    </div>
                    <span className="text-neutral-600 group-hover:text-neutral-950 inline-flex items-center gap-0.5 font-medium">
                      <span>{m.status === 'paused' ? 'Resume' : 'Open'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Workspace & Settings Section (Collapsible at bottom of Corner Drawer) */}
        <div className="border-t border-neutral-200 bg-neutral-50/80">
          <button
            type="button"
            onClick={() => setSettingsExpanded((prev) => !prev)}
            aria-expanded={settingsExpanded}
            className="w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-neutral-800 hover:bg-neutral-100/80 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#B48418]" />
              <span>Workspace &amp; Settings</span>
            </span>
            <span className="flex items-center gap-1.5 text-[11px] font-normal text-neutral-500">
              <span>{advancedMode ? 'Technical details on' : 'Simple mode'}</span>
              {settingsExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {settingsExpanded && (
            <div className="px-4 pb-4 pt-1 space-y-2 border-t border-neutral-200/80 bg-white max-h-[45vh] overflow-y-auto">
              {/* Toggle Technical Details */}
              {onToggleAdvancedMode && (
                <button
                  type="button"
                  onClick={onToggleAdvancedMode}
                  role="switch"
                  aria-checked={advancedMode}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-neutral-200 hover:border-neutral-300 bg-white flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-900">
                      Show technical details
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      Step diagrams, tool logs &amp; expert options
                    </div>
                  </div>
                  <span
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                      advancedMode ? 'bg-neutral-950 justify-end' : 'bg-neutral-200 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
              )}

              {/* Subtle Simulate AI Offline Failover Test Toggle */}
              {onToggleSimulateAiOffline && (
                <button
                  type="button"
                  onClick={onToggleSimulateAiOffline}
                  role="switch"
                  aria-checked={simulateAiOffline}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-3 text-left cursor-pointer transition-colors ${
                    simulateAiOffline
                      ? 'border-[#C89B2B] bg-amber-50/70'
                      : 'border-neutral-200 hover:border-neutral-300 bg-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-900 flex items-center gap-1.5">
                      <WifiOff className="w-3.5 h-3.5 text-[#B48418] shrink-0" />
                      <span>Simulate AI Offline</span>
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      Test offline notice &amp; Follow-Up queue fallback
                    </div>
                  </div>
                  <span
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                      simulateAiOffline ? 'bg-[#C89B2B] justify-end' : 'bg-neutral-200 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
              )}

              {/* Sound & Visual Effects */}
              <div className="grid grid-cols-2 gap-2">
                {onToggleSound && (
                  <button
                    type="button"
                    onClick={onToggleSound}
                    aria-pressed={soundEnabled}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors ${
                      soundEnabled
                        ? 'bg-amber-50/70 border-[#C89B2B]/45 text-[#8B6608]'
                        : 'bg-white border-neutral-200 text-neutral-600'
                    }`}
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <VolumeX className="w-4 h-4 shrink-0" />
                    )}
                    <span>Sound {soundEnabled ? 'on' : 'off'}</span>
                  </button>
                )}

                {onToggleAnimations && (
                  <button
                    type="button"
                    onClick={onToggleAnimations}
                    aria-pressed={animationsEnabled}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 cursor-pointer transition-colors ${
                      animationsEnabled
                        ? 'bg-amber-50/70 border-[#C89B2B]/45 text-[#8B6608]'
                        : 'bg-white border-neutral-200 text-neutral-600'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span>Effects {animationsEnabled ? 'on' : 'off'}</span>
                  </button>
                )}
              </div>

              {/* Account, Help, Shortcuts, Admin */}
              <div className="pt-1 space-y-1">
                {onOpenAuthModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuthModal();
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-neutral-100 text-xs font-medium text-neutral-800 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      {isGuest ? (
                        <LogIn className="w-4 h-4 text-[#B48418]" />
                      ) : (
                        <UserCheck className="w-4 h-4 text-emerald-600" />
                      )}
                      <span>{isGuest ? 'Sign in or create account' : 'Account & workspace'}</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                )}

                {onOpenHelp && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenHelp();
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-neutral-100 text-xs font-medium text-neutral-800 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <HelpCircle className="w-4 h-4 text-neutral-500" />
                      <span>How PHOENIX works</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                )}

                {onOpenShortcuts && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenShortcuts();
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-neutral-100 text-xs font-medium text-neutral-800 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Keyboard className="w-4 h-4 text-neutral-500" />
                      <span>Keyboard shortcuts</span>
                    </span>
                    <kbd className="text-[10px] font-mono text-neutral-500 border border-neutral-200 rounded px-1.5 py-0.5">
                      ?
                    </kbd>
                  </button>
                )}

                {isAdmin && onOpenAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdmin();
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl hover:bg-amber-50 text-xs font-medium text-amber-900 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-700" />
                      <span>Admin overview</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-amber-600" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
