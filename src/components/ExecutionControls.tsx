import React from 'react';
import {
  Pause,
  Play,
  Square,
  StepForward,
  RotateCcw,
  ShieldAlert,
  Activity,
  AlertCircle,
} from 'lucide-react';
import { Mission } from '../types/agent';

interface ExecutionControlsProps {
  mission: Mission;
  isLoopRunning?: boolean;
  advancedMode?: boolean;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onStepNext: () => void;
  onSetSpeed: (speed: number) => void;
  onRestart: () => void;
}

export const ExecutionControls: React.FC<ExecutionControlsProps> = ({
  mission,
  isLoopRunning = true,
  advancedMode = false,
  onPause,
  onResume,
  onCancel,
  onStepNext,
  onSetSpeed,
  onRestart,
}) => {
  const isExecuting = mission.status === 'executing' && isLoopRunning;
  const canResumeCheckpoint =
    mission.status === 'paused' || (mission.status === 'executing' && !isLoopRunning);
  const isAwaitingClarification = mission.status === 'awaiting_clarification';
  const isAwaitingApproval = mission.status === 'awaiting_approval';
  const isFailed = mission.status === 'failed';
  const isFinished =
    mission.status === 'completed' ||
    mission.status === 'cancelled' ||
    mission.status === 'failed';

  const friendlyStatus =
    isExecuting
      ? 'Working on your goal'
      : isAwaitingClarification
      ? 'Quick question below'
      : isAwaitingApproval
      ? 'Waiting for your approval'
      : canResumeCheckpoint
      ? 'Paused safely'
      : isFailed
      ? 'Needs your attention'
      : mission.status === 'completed'
      ? 'Finished'
      : mission.status === 'cancelled'
      ? 'Stopped'
      : 'Getting ready';

  return (
    <div className="bg-white border border-neutral-200 px-4 py-3 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-xs">
      {/* Left: Project status */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-neutral-50 border border-neutral-200 shrink-0">
          {isAwaitingApproval ? (
            <ShieldAlert className="w-4 h-4 text-[#B48418]" />
          ) : isFailed ? (
            <AlertCircle className="w-4 h-4 text-rose-600" />
          ) : (
            <Activity
              className={`w-4 h-4 ${
                isExecuting || isAwaitingClarification
                  ? 'text-[#B48418]'
                  : canResumeCheckpoint
                  ? 'text-amber-600'
                  : 'text-neutral-700'
              }`}
            />
          )}
        </div>
        <div className="min-w-0">
          <div className="text-xs text-neutral-500 flex flex-wrap items-center gap-1.5">
            {advancedMode && (
              <>
                <span className="font-mono uppercase tracking-wider">Controls</span>
                <span className="text-neutral-300">·</span>
              </>
            )}
            <span
              className={`font-semibold ${
                isExecuting || isAwaitingClarification
                  ? 'text-[#8B6608]'
                  : isAwaitingApproval || canResumeCheckpoint
                  ? 'text-amber-700'
                  : isFailed
                  ? 'text-rose-700'
                  : 'text-emerald-700'
              }`}
            >
              {advancedMode ? mission.status.replace('_', ' ').toUpperCase() : friendlyStatus}
            </span>
            {advancedMode && mission.currentStage && (
              <>
                <span className="text-neutral-300 hidden sm:inline">·</span>
                <span className="text-neutral-700 font-mono hidden sm:inline">
                  {mission.currentStage}
                </span>
              </>
            )}
          </div>
          <p className="text-xs font-medium text-neutral-950 truncate max-w-[200px] sm:max-w-sm">
            {mission.title}
          </p>
        </div>
      </div>

      {/* Center: Action Buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {isExecuting && (
          <button
            type="button"
            onClick={onPause}
            className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 transition-colors cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5 fill-current" />
            <span>Pause</span>
          </button>
        )}

        {canResumeCheckpoint && (
          <>
            <button
              type="button"
              onClick={onResume}
              className="min-h-[38px] flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-neutral-950 hover:bg-neutral-800 text-white transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current text-[#D4AF37]" />
              <span>Resume</span>
            </button>

            {advancedMode && mission.status === 'paused' && isLoopRunning && (
              <button
                type="button"
                onClick={onStepNext}
                className="min-h-[38px] flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-mono font-medium bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-300 transition-colors cursor-pointer"
              >
                <StepForward className="w-3.5 h-3.5 text-[#B48418]" />
                <span>Step Next</span>
              </button>
            )}
          </>
        )}

        {(isExecuting || canResumeCheckpoint || isAwaitingApproval || isAwaitingClarification) && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>{advancedMode ? 'Cancel' : 'Stop'}</span>
          </button>
        )}

        {isFinished && (
          <button
            type="button"
            onClick={onRestart}
            className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white hover:bg-neutral-50 text-neutral-900 border border-neutral-300 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#B48418]" />
            <span>{advancedMode ? 'Rerun' : 'Run Again'}</span>
          </button>
        )}
      </div>

      {/* Right: Speed Multipliers (Advanced Mode only) */}
      {advancedMode && (
        <div className="flex items-center gap-2 border-l border-neutral-200 pl-3">
          <span className="text-[11px] font-mono text-neutral-500 hidden md:inline">Speed:</span>
          <div className="flex items-center gap-1 bg-neutral-100 p-0.5 rounded-lg border border-neutral-200">
            {[1, 2, 4].map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => onSetSpeed(spd)}
                className={`px-2 py-1 rounded text-[11px] font-mono font-bold transition-all cursor-pointer ${
                  mission.executionSpeed === spd
                    ? 'bg-neutral-950 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
