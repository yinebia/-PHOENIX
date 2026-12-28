import React, { useState, useRef, useEffect } from 'react';
import { Terminal, Search, Download, Trash2 } from 'lucide-react';
import { ActivityLog, LogLevel } from '../types/agent';

interface ActivityLogViewProps {
  logs: ActivityLog[];
  onClearLogs?: () => void;
}

export const ActivityLogView: React.FC<ActivityLogViewProps> = ({ logs, onClearLogs }) => {
  const [filterLevel, setFilterLevel] = useState<LogLevel | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const logContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoScroll && logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const filteredLogs = logs.filter((log) => {
    const matchesFilter = filterLevel === 'ALL' || log.level === filterLevel;
    const matchesSearch =
      searchQuery === '' ||
      log.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.message.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (log.stepId && log.stepId.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesFilter && matchesSearch;
  });

  const getLevelBadge = (level: LogLevel) => {
    switch (level) {
      case 'REASONING':
        return (
          <span className="text-neutral-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-300 font-semibold">
            [AI_THOUGHT]
          </span>
        );
      case 'EXEC':
        return (
          <span className="text-[#8B6608] font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/40 font-semibold">
            [EXEC_DISPATCH]
          </span>
        );
      case 'SUCCESS':
        return (
          <span className="text-emerald-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-semibold">
            [GATE_PASS]
          </span>
        );
      case 'ARTIFACT':
        return (
          <span className="text-neutral-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200 font-semibold">
            [ARTIFACT]
          </span>
        );
      case 'APPROVAL':
        return (
          <span className="text-amber-900 font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 font-semibold">
            [APPROVAL_GATE]
          </span>
        );
      case 'CLARIFICATION':
        return (
          <span className="text-sky-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 font-semibold">
            [CLARIFICATION]
          </span>
        );
      case 'RETRY':
        return (
          <span className="text-amber-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-semibold">
            [RECOVERY_RETRY]
          </span>
        );
      case 'ERROR':
        return (
          <span className="text-rose-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 font-semibold">
            [EXEC_ERROR]
          </span>
        );
      case 'WARN':
        return (
          <span className="text-amber-800 font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 font-semibold">
            [ADVISORY]
          </span>
        );
      default:
        return (
          <span className="text-neutral-700 font-mono text-[10px] px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200 font-semibold">
            [SYSTEM]
          </span>
        );
    }
  };

  const handleExportText = () => {
    const content = logs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.level}]${l.stage ? ` [${l.stage}]` : ''} ${l.title} - ${l.message} ${
            l.simulated ? '(SIMULATED)' : ''
          }`
      )
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phoenix_audit_log_${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs flex flex-col h-[600px]">
      {/* Header & Toolbar */}
      <div className="p-4 bg-white border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-[#B48418]" />
          <h3 className="font-semibold text-sm text-neutral-950 uppercase tracking-wider">
            Agent Operational Telemetry Stream
          </h3>
          <span className="text-xs font-mono text-[#8B6608] px-2 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/35 tabular-nums">
            {logs.length} Events
          </span>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoScroll(!autoScroll)}
            className={`px-2.5 py-1 rounded text-xs font-mono border transition-all cursor-pointer ${
              autoScroll
                ? 'bg-neutral-950 text-white border-neutral-950'
                : 'bg-white text-neutral-600 border-neutral-300 hover:text-neutral-950'
            }`}
            title="Auto-scroll to latest event"
          >
            Auto-Scroll: {autoScroll ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={handleExportText}
            className="p-1.5 rounded-lg bg-white border border-neutral-300 text-neutral-700 hover:text-neutral-950 hover:bg-neutral-50 transition-colors cursor-pointer"
            title="Export plain text log"
            aria-label="Export plain text log"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {onClearLogs && (
            <button
              type="button"
              onClick={onClearLogs}
              className="p-1.5 rounded-lg bg-white border border-neutral-300 text-neutral-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
              title="Clear telemetry buffer"
              aria-label="Clear telemetry buffer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-3 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(
            [
              'ALL',
              'REASONING',
              'CLARIFICATION',
              'EXEC',
              'APPROVAL',
              'RETRY',
              'ERROR',
              'ARTIFACT',
              'SUCCESS',
              'WARN',
            ] as const
          ).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFilterLevel(lvl)}
              className={`px-2.5 py-1 rounded text-[11px] font-mono transition-all uppercase whitespace-nowrap cursor-pointer ${
                filterLevel === lvl
                  ? 'bg-neutral-950 text-white font-semibold'
                  : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-200/70'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>

        <div className="relative flex-1 sm:w-48 sm:flex-none">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search telemetry..."
            className="w-full bg-white border border-neutral-300 rounded-lg pl-8 pr-3 py-1 text-xs text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] font-mono"
          />
        </div>
      </div>

      {/* Log Content Window */}
      <div
        ref={logContainerRef}
        className="flex-1 p-4 overflow-y-auto space-y-2 bg-white font-mono text-xs select-text"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-neutral-400 text-center space-y-2">
            <Terminal className="w-8 h-8 opacity-40" />
            <p className="font-mono text-xs">No telemetry logs matching criteria.</p>
          </div>
        ) : (
          filteredLogs.map((log) => (
            <div
              key={log.id}
              className="p-2.5 rounded-lg hover:bg-neutral-50 transition-colors flex flex-wrap sm:flex-nowrap items-start gap-2.5 leading-relaxed border border-neutral-100 hover:border-neutral-200"
            >
              <span className="text-neutral-500 text-[11px] shrink-0 select-none tabular-nums">
                {log.timestamp}
              </span>
              <div className="shrink-0">{getLevelBadge(log.level)}</div>
              <div className="flex-1 min-w-0">
                {log.stage && (
                  <span className="mr-1.5 text-[10px] text-neutral-700 bg-neutral-100 px-1.5 py-0.5 rounded border border-neutral-200">
                    {log.stage}
                  </span>
                )}
                <span className="text-neutral-950 font-semibold mr-1.5">{log.title}:</span>
                <span className="text-neutral-600 font-normal">{log.message}</span>
                {log.toolType === 'REAL' && (
                  <span className="ml-2 text-[10px] text-emerald-800 bg-emerald-50 px-1 rounded border border-emerald-200">
                    [REAL TOOL]
                  </span>
                )}
                {log.toolType === 'LLM_REASONING' && (
                  <span className="ml-2 text-[10px] text-[#8B6608] bg-amber-50 px-1 rounded border border-[#C89B2B]/35">
                    [AI SYNTHESIS]
                  </span>
                )}
                {log.simulated && (
                  <span className="ml-2 text-[10px] text-neutral-700 bg-neutral-100 px-1 rounded border border-neutral-200">
                    [SIMULATED]
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
