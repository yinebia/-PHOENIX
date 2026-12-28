import React from 'react';
import {
  Menu,
  Plus,
  MessageSquare,
  UserCheck,
  Compass,
  Activity,
} from 'lucide-react';
import { Mission } from '../types/agent';
import { BRAND_CONFIG } from '../config/brand';
import { PhoenixEmblem, EmblemMood } from './PhoenixEmblem';

interface NavbarProps {
  currentMission: Mission | null;
  historyCount: number;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  animationsEnabled: boolean;
  onToggleAnimations?: () => void;
  advancedMode: boolean;
  onToggleAdvancedMode?: () => void;
  onOpenHistory: () => void;
  onOpenHelp?: () => void;
  onNewMission: () => void;
  onOpenChat: () => void;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  accountEmail?: string | null;
  accountName?: string | null;
  isVerifiedAccount?: boolean;
  isAdmin?: boolean;
  onOpenAccount: () => void;
  onOpenAdmin?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentMission,
  historyCount,
  animationsEnabled,
  advancedMode,
  onOpenHistory,
  onNewMission,
  onOpenChat,
  activeTab,
  setActiveTab,
  accountEmail,
  accountName,
  onOpenAccount,
}) => {
  const emblemMood: EmblemMood = !currentMission
    ? 'idle'
    : currentMission.status === 'failed'
    ? 'error'
    : currentMission.status === 'completed'
    ? currentMission.report?.metrics?.failedSteps || currentMission.report?.metrics?.skippedSteps
      ? 'partial'
      : 'celebrating'
    : currentMission.status === 'executing' || currentMission.status === 'planning'
    ? 'active'
    : 'idle';

  const hasActiveProject = Boolean(currentMission && currentMission.status !== 'idle');
  const isDashboard = activeTab === 'dashboard';

  const getPlainStatusSummary = () => {
    if (!currentMission || currentMission.status === 'idle') return null;
    if (currentMission.status === 'planning') return 'Planning steps';
    if (currentMission.status === 'awaiting_clarification') return 'Quick question';
    if (currentMission.status === 'awaiting_approval') return 'Needs review';
    if (currentMission.status === 'executing') return `Working · ${Math.round(currentMission.progress)}%`;
    if (currentMission.status === 'paused') return 'Paused';
    if (currentMission.status === 'failed') return 'Needs attention';
    if (currentMission.status === 'completed') return 'Ready';
    if (currentMission.status === 'cancelled') return 'Stopped';
    return null;
  };

  const statusSummary = getPlainStatusSummary();

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-neutral-200/80">
      <div className="max-w-5xl mx-auto px-3 sm:px-6">
        <div className="flex items-center justify-between h-14 sm:h-16 gap-2">
          {/* Left: Corner Menu Drawer Toggle + Brand */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onOpenHistory}
              className="min-h-[44px] min-w-[44px] rounded-xl text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer flex items-center justify-center relative shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B2B]"
              aria-label={
                historyCount > 0
                  ? `Open menu and ${historyCount} saved projects`
                  : 'Open menu and settings'
              }
              title="Menu, past missions & settings"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B2B] rounded-xl cursor-pointer shrink-0 min-h-[44px] px-1"
            >
              <PhoenixEmblem
                size="sm"
                mood={emblemMood}
                surface="light"
                animationsEnabled={animationsEnabled}
              />
              <span className="font-editorial font-bold text-lg tracking-tight text-neutral-950 whitespace-nowrap">
                {BRAND_CONFIG.name}
              </span>
            </button>

            {!isDashboard && statusSummary && (
              <span className="hidden md:inline-block text-xs text-neutral-500 pl-2 border-l border-neutral-200 truncate tabular-nums">
                {statusSummary}
              </span>
            )}
          </div>

          {/* Right: Quick New Mission + Chat + Account */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {(hasActiveProject || !isDashboard || advancedMode) && (
              <button
                type="button"
                onClick={onNewMission}
                className="min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-medium text-neutral-800 hover:text-neutral-950 hover:bg-neutral-100 border border-neutral-200 bg-white transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="Start a new mission"
              >
                <Plus className="w-4 h-4 text-[#B48418]" />
                <span className="hidden sm:inline">New Mission</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenChat}
              className="min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-medium text-neutral-700 hover:text-neutral-950 hover:bg-neutral-100 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Open chat (⌘K / Ctrl+K)"
            >
              <MessageSquare className="w-4 h-4 text-[#B48418]" />
              <span>Chat</span>
            </button>

            <button
              type="button"
              onClick={onOpenAccount}
              className="min-h-[44px] px-3 rounded-xl border border-neutral-200 hover:border-[#C89B2B]/70 bg-white hover:bg-neutral-50 text-neutral-900 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89B2B]"
              title={
                accountEmail
                  ? 'Manage workspace account'
                  : 'Sign in or create a free account'
              }
            >
              {accountEmail ? (
                <>
                  <UserCheck className="w-4 h-4 text-emerald-600" />
                  <span className="hidden sm:inline">Account</span>
                </>
              ) : (
                <span>Sign in</span>
              )}
            </button>
          </div>
        </div>

        {/* Calm Workspace Navigation Strip when viewing an active project */}
        {hasActiveProject && currentMission && (!isDashboard || advancedMode) && (
          <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 border-t border-neutral-100 no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`min-h-[38px] px-3 py-1 rounded-lg text-xs whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'dashboard'
                  ? 'bg-neutral-950 text-white font-semibold'
                  : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
              }`}
            >
              <Compass className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Home</span>
            </button>

            {advancedMode && (
              <button
                type="button"
                onClick={() => setActiveTab('planner')}
                className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-mono whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                  activeTab === 'planner'
                    ? 'bg-[#C89B2B]/15 text-[#7A5907] border border-[#C89B2B]/40 font-semibold'
                    : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
                }`}
              >
                <span>Plan &amp; Steps</span>
                {currentMission.tasks.length > 0 && (
                  <span className="text-[10px] text-neutral-500 tabular-nums">
                    ({currentMission.tasks.length})
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('execution')}
              className={`min-h-[38px] px-3 py-1 rounded-lg text-xs whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'execution'
                  ? 'bg-neutral-950 text-white font-semibold'
                  : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
              }`}
            >
              <span>Progress</span>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  activeTab === 'execution' ? 'text-[#D4AF37]' : 'text-[#B48418]'
                }`}
              >
                {Math.round(currentMission.progress)}%
              </span>
            </button>

            {advancedMode && (
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-mono whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                  activeTab === 'logs'
                    ? 'bg-neutral-950 text-white font-semibold'
                    : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
                }`}
              >
                <Activity className="w-3.5 h-3.5 text-[#C89B2B]" />
                <span>Logs</span>
                {currentMission.logs.length > 0 && (
                  <span className="text-[10px] opacity-75 tabular-nums">
                    ({currentMission.logs.length})
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className={`min-h-[38px] px-3 py-1 rounded-lg text-xs whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'report'
                  ? 'bg-neutral-950 text-white font-semibold'
                  : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
              }`}
            >
              <span>Results</span>
              {currentMission.report && (
                <span
                  className={`text-[11px] font-mono font-bold tabular-nums ${
                    activeTab === 'report' ? 'text-[#D4AF37]' : 'text-[#B48418]'
                  }`}
                >
                  {currentMission.report.satisfactionScore}%
                </span>
              )}
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
