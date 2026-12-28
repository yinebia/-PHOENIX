import React, { useEffect, useState } from 'react';
import { X, ShieldAlert, BarChart3, RefreshCw, Lock, Activity, Globe, Play } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchAdminOverview, fetchTavilyDiagnostic, runAdminSearchTest } from '../services/workspaceService';
import type { AdminAggregateOverview, TavilyHeaderDiagnostic } from '../types/agent';

interface AdminConsoleModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminConsoleModal: React.FC<AdminConsoleModalProps> = ({ isOpen, onClose }) => {
  const { idToken, isAdmin } = useAuth();
  const [overview, setOverview] = useState<AdminAggregateOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [testingSearch, setTestingSearch] = useState(false);
  const [checkingHeaderDiag, setCheckingHeaderDiag] = useState(false);
  const [headerDiagnostic, setHeaderDiagnostic] = useState<TavilyHeaderDiagnostic | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverview = async () => {
    if (!idToken || !isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [data, diag] = await Promise.all([
        fetchAdminOverview(idToken),
        fetchTavilyDiagnostic(idToken).catch(() => null),
      ]);
      setOverview(data);
      if (diag) {
        setHeaderDiagnostic(diag);
      } else if (data.tavilySearch?.headerDiagnostic) {
        setHeaderDiagnostic(data.tavilySearch.headerDiagnostic);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load aggregate system overview.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckHeaderDiagnostic = async () => {
    if (!idToken || !isAdmin || checkingHeaderDiag) return;
    setCheckingHeaderDiag(true);
    setErrorMsg(null);
    try {
      const diag = await fetchTavilyDiagnostic(idToken);
      setHeaderDiagnostic(diag);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to verify x-api-key header diagnostic.');
    } finally {
      setCheckingHeaderDiag(false);
    }
  };

  const handleRunSearchTest = async () => {
    if (!idToken || !isAdmin || testingSearch) return;
    setTestingSearch(true);
    setErrorMsg(null);
    try {
      const result = await runAdminSearchTest(idToken, 'Yinebia Ghana artist');
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              tavilySearch: result.status,
            }
          : prev
      );
      if (result.status.headerDiagnostic) {
        setHeaderDiagnostic(result.status.headerDiagnostic);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to run live search check.');
    } finally {
      setTestingSearch(false);
    }
  };

  useEffect(() => {
    if (isOpen && isAdmin && idToken) {
      void loadOverview();
    }
  }, [isOpen, isAdmin, idToken]);

  if (!isOpen || !isAdmin) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-neutral-200 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial font-bold text-base text-neutral-950">
                System Operator Telemetry (Admin Only)
              </h2>
              <p className="text-xs text-neutral-500">
                Aggregate platform metrics &amp; fallback log · Never shown to customers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 cursor-pointer"
            aria-label="Close admin telemetry"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1 bg-white">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-xs font-mono text-neutral-500">
              Loading verified aggregate telemetry...
            </div>
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <div className="text-[11px] font-mono text-neutral-500">Active Guest Sessions</div>
                  <div className="text-2xl font-display font-black text-neutral-950 mt-1 tabular-nums">
                    {overview.activeGuestSessions}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <div className="text-[11px] font-mono text-neutral-500">Registered Workspaces</div>
                  <div className="text-2xl font-display font-black text-neutral-950 mt-1 tabular-nums">
                    {overview.registeredWorkspaces}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <div className="text-[11px] font-mono text-neutral-500">Guest Missions</div>
                  <div className="text-2xl font-display font-black text-neutral-950 mt-1 tabular-nums">
                    {overview.totalGuestMissions}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <div className="text-[11px] font-mono text-neutral-500">Account Missions</div>
                  <div className="text-2xl font-display font-black text-emerald-700 mt-1 tabular-nums">
                    {overview.totalUserMissions}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-[#C89B2B]/40 col-span-2 sm:col-span-2">
                  <div className="text-[11px] font-mono text-[#8B6608]">Fallback Events Logged</div>
                  <div className="text-2xl font-display font-black text-[#8B6608] mt-1 tabular-nums">
                    {overview.fallbackCount ?? 0}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-neutral-600 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-[#B48418]" />
                  <span>Aggregate Mission Status Counts</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(overview.statusBreakdown).length === 0 ? (
                    <span className="text-xs font-mono text-neutral-500">No active records yet.</span>
                  ) : (
                    Object.entries(overview.statusBreakdown).map(([st, count]) => (
                      <span
                        key={st}
                        className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200 text-xs font-mono text-neutral-700"
                      >
                        {st}: <strong className="text-neutral-950 tabular-nums">{count}</strong>
                      </span>
                    ))
                  )}
                </div>
              </div>

              {/* Admin-Only Live Search Status */}
              <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-neutral-800 flex items-center gap-1.5 font-semibold">
                    <Globe className="w-3.5 h-3.5 text-[#B48418]" />
                    <span>Search Status (Admin Only)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCheckHeaderDiagnostic}
                      disabled={checkingHeaderDiag || loading}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-[11px] font-medium text-neutral-900 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 text-[#8B6608] ${checkingHeaderDiag ? 'animate-spin' : ''}`} />
                      <span>{checkingHeaderDiag ? 'Verifying...' : 'Verify x-api-key Header'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRunSearchTest}
                      disabled={testingSearch || loading}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-[11px] font-medium text-neutral-900 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3 text-[#8B6608]" />
                      <span>{testingSearch ? 'Checking...' : 'Run Search Check'}</span>
                    </button>
                  </div>
                </div>

                {overview.tavilySearch ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <div className="text-[10px] font-mono text-neutral-500">
                          Configured ({overview.tavilySearch.envVarName})
                        </div>
                        <div
                          className={`text-sm font-mono font-bold mt-0.5 ${
                            overview.tavilySearch.configured ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {overview.tavilySearch.configured ? 'Yes' : 'No'}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <div className="text-[10px] font-mono text-neutral-500">
                          Searches Used Today
                        </div>
                        <div className="text-sm font-mono font-bold text-neutral-950 mt-0.5 tabular-nums">
                          {overview.tavilySearch.used} / {overview.tavilySearch.limit}
                          <span className="text-[10px] font-normal text-neutral-500 ml-1">
                            ({overview.tavilySearch.remaining} left)
                          </span>
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                        <div className="text-[10px] font-mono text-neutral-500">UTC Window</div>
                        <div className="text-sm font-mono font-semibold text-neutral-800 mt-0.5 tabular-nums">
                          {overview.tavilySearch.utcDate}
                        </div>
                      </div>
                      {overview.tavilySearch.monthly && (
                        <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                          <div className="text-[10px] font-mono text-neutral-500">
                            Monthly ({overview.tavilySearch.monthly.utcMonth})
                          </div>
                          <div className="text-sm font-mono font-bold text-neutral-950 mt-0.5 tabular-nums">
                            {overview.tavilySearch.monthly.used} / {overview.tavilySearch.monthly.limit}
                            <span className="text-[10px] font-normal text-neutral-500 ml-1">
                              ({overview.tavilySearch.monthly.remaining} left)
                            </span>
                          </div>
                        </div>
                      )}
                      {overview.tavilySearch.cache && (
                        <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                          <div className="text-[10px] font-mono text-neutral-500">Shared Cache</div>
                          <div className="text-sm font-mono font-bold text-emerald-700 mt-0.5 tabular-nums">
                            {overview.tavilySearch.cache.hits} hits
                            <span className="text-[10px] font-normal text-neutral-500 ml-1">
                              ({overview.tavilySearch.cache.entries} cached)
                            </span>
                          </div>
                        </div>
                      )}
                      {overview.tavilySearch.queue && (
                        <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                          <div className="text-[10px] font-mono text-neutral-500">Queue &amp; Dedup</div>
                          <div className="text-sm font-mono font-semibold text-neutral-900 mt-0.5 tabular-nums">
                            {overview.tavilySearch.queue.active}/{overview.tavilySearch.queue.maxConcurrency} active ·{' '}
                            {overview.tavilySearch.queue.deduplicatedHits} dedup
                          </div>
                        </div>
                      )}
                    </div>

                    {(headerDiagnostic || overview.tavilySearch.headerDiagnostic) && (() => {
                      const diag = headerDiagnostic || overview.tavilySearch!.headerDiagnostic!;
                      return (
                        <div className="p-2.5 rounded-lg bg-white border border-neutral-200 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                          <div>
                            <span className="text-neutral-500">Key Present:</span>{' '}
                            <strong className={diag.tavilyKeyPresent ? 'text-emerald-700' : 'text-rose-700'}>
                              {diag.tavilyKeyPresent ? 'true' : 'false'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-neutral-500">Format Valid:</span>{' '}
                            <strong className={diag.tavilyKeyFormatValid ? 'text-emerald-700' : 'text-rose-700'}>
                              {diag.tavilyKeyFormatValid ? 'true' : 'false'}
                            </strong>{' '}
                            <span className="text-[10px] text-neutral-500">({diag.keyFormatStatus})</span>
                          </div>
                          <div>
                            <span className="text-neutral-500">x-api-key Injected:</span>{' '}
                            <strong className={diag.xApiKeyHeaderInjected ? 'text-emerald-700' : 'text-rose-700'}>
                              {diag.xApiKeyHeaderInjected ? 'true' : 'false'}
                            </strong>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="p-2.5 rounded-lg bg-white border border-neutral-200 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-500">
                          Last Test Result
                        </span>
                        {overview.tavilySearch.lastTestResult && (
                          <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                            {new Date(overview.tavilySearch.lastTestResult.timestamp).toLocaleString()}
                          </span>
                        )}
                      </div>

                      {overview.tavilySearch.lastTestResult ? (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                                overview.tavilySearch.lastTestResult.ok
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-rose-50 border-rose-200 text-rose-800'
                              }`}
                            >
                              {overview.tavilySearch.lastTestResult.ok ? 'PASSED' : 'UNAVAILABLE'}
                            </span>
                            <span className="text-neutral-700">
                              Request sent:{' '}
                              <strong>
                                {overview.tavilySearch.lastTestResult.requestSent ? 'Yes' : 'No'}
                              </strong>
                            </span>
                            <span className="text-neutral-700 tabular-nums">
                              HTTP:{' '}
                              <strong>
                                {overview.tavilySearch.lastTestResult.httpStatus ?? 'None'}
                              </strong>
                            </span>
                            <span className="text-neutral-600 tabular-nums">
                              ({overview.tavilySearch.lastTestResult.executionTimeMs}ms)
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-700">
                            <span className="font-mono text-neutral-500">Query:</span> &ldquo;
                            {overview.tavilySearch.lastTestResult.query}&rdquo;
                          </div>
                          <div className="text-[11px] text-neutral-700">
                            <span className="font-mono text-neutral-500">Result:</span>{' '}
                            {overview.tavilySearch.lastTestResult.reason}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] font-mono text-neutral-500">
                          No live or test search executed yet in this server session.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-mono text-neutral-500">
                    Search telemetry not available.
                  </div>
                )}
              </div>

              {/* Admin-Only Fallback Telemetry & Exact Reasons */}
              <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#8B6608] flex items-center gap-1.5 font-semibold">
                    <Activity className="w-3.5 h-3.5" />
                    <span>Fallback Telemetry &amp; Reasons (Admin Only)</span>
                  </div>
                  <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                    Showing latest {(overview.fallbackEvents || []).length}
                  </span>
                </div>

                {!overview.fallbackEvents || overview.fallbackEvents.length === 0 ? (
                  <div className="text-xs font-mono text-neutral-500 py-2">
                    No fallbacks triggered yet — all external calls succeeded cleanly.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {overview.fallbackEvents.map((evt) => (
                      <div
                        key={evt.id}
                        className="p-2.5 rounded-xl bg-white border border-neutral-200 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[#8B6608] text-[10px] font-semibold">
                              {evt.category}
                            </span>
                            <span className="text-neutral-950 font-semibold">{evt.operation}</span>
                            {evt.tool && (
                              <span className="text-neutral-600 text-[11px]">({evt.tool})</span>
                            )}
                            {evt.demoMode && (
                              <span className="text-[10px] text-[#8B6608]">[DEMO]</span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                            {new Date(evt.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[11px] text-neutral-700 font-sans">
                          <span className="text-neutral-500 font-mono">Reason:</span> {evt.reason}
                        </div>
                        <div className="text-[11px] text-emerald-800 font-mono">
                          Fallback Used: {evt.fallbackUsed}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Admin-Only Chat Classification & Rewrite Log */}
              <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-neutral-800 flex items-center gap-1.5 font-semibold">
                    <Activity className="w-3.5 h-3.5 text-[#B48418]" />
                    <span>Chat Classification &amp; Rewritten Questions (Admin Only)</span>
                  </div>
                  <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                    Total {overview.chatClassificationCount ?? 0} · Latest{' '}
                    {(overview.chatClassificationLogs || []).length}
                  </span>
                </div>

                {!overview.chatClassificationLogs || overview.chatClassificationLogs.length === 0 ? (
                  <div className="text-xs font-mono text-neutral-500 py-2">
                    No chat messages classified yet.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {overview.chatClassificationLogs.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-2.5 rounded-xl bg-white border border-neutral-200 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-neutral-900 text-white text-[10px] font-semibold">
                              {entry.topicRelation || entry.classification}
                            </span>
                            {entry.topicLabel && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px]">
                                {entry.topicLabel}
                              </span>
                            )}
                            {typeof entry.useMissionContext === 'boolean' && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                  entry.useMissionContext
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                                }`}
                              >
                                {entry.useMissionContext ? 'mission_ctx: on' : 'mission_ctx: off'}
                              </span>
                            )}
                            <span className="text-neutral-600 text-[10px]">
                              {entry.source} · {entry.actorType}
                              {entry.modelUsed ? ` · ${entry.modelUsed}` : ''}
                            </span>
                            {entry.isUnclear && (
                              <span className="text-[10px] text-amber-700 font-semibold">
                                [UNCLEAR]
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                            {new Date(entry.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[11px] text-neutral-900 font-sans">
                          <span className="text-neutral-500 font-mono">Rewritten:</span>{' '}
                          {entry.rewrittenQuestion}
                        </div>
                        {entry.originalMessagePreview &&
                          entry.originalMessagePreview !== entry.rewrittenQuestion && (
                            <div className="text-[11px] text-neutral-500 font-sans truncate">
                              <span className="font-mono">Original:</span>{' '}
                              {entry.originalMessagePreview}
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-start gap-2">
                <Lock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{overview.privacyGuarantee}</span>
              </div>
            </>
          ) : null}

          <div className="flex justify-between pt-3 border-t border-neutral-200 shrink-0">
            <button
              type="button"
              onClick={loadOverview}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-xs font-medium text-neutral-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
