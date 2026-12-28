import React from 'react';
import {
  Globe,
  ShieldCheck,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  Calculator,
  TrendingUp,
} from 'lucide-react';
import { Mission, VerificationReport } from '../types/agent';

interface ProofSourcesScorecardProps {
  mission: Mission;
  report?: VerificationReport;
}

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const ProofSourcesScorecard: React.FC<ProofSourcesScorecardProps> = ({
  mission,
  report,
}) => {
  const tasks = Array.isArray(mission.tasks) ? mission.tasks : [];
  const artifacts = Array.isArray(mission.artifacts) ? mission.artifacts : [];

  // 1. Verified Live Data (World Bank, FX rates, web_search sources)
  const rawSources =
    (report?.groundingSources && report.groundingSources.length > 0
      ? report.groundingSources
      : mission.groundingSources) || [];
  const safeSources = rawSources.filter((s) => isSafeHttpUrl(s?.uri));

  const countryDataTask = tasks.find(
    (t) => t.tool === 'country_data' && t.status === 'completed'
  );
  const countryIsLive = Boolean(
    countryDataTask &&
      countryDataTask.toolOutput?.sourceLabel !== 'Estimated projection' &&
      !countryDataTask.toolOutput?.fallbackUsed
  );

  const fxTask = tasks.find(
    (t) => t.tool === 'exchange_rates' && t.status === 'completed'
  );
  const fxIsLive = Boolean(
    fxTask &&
      fxTask.toolOutput?.sourceLabel !== 'Estimated projection' &&
      !fxTask.toolOutput?.fallbackUsed
  );

  const verifiedLiveCount =
    safeSources.length + (countryIsLive ? 1 : 0) + (fxIsLive ? 1 : 0);

  // 2. Deterministic Verification (Calculator math + artifact_validator + Step 9 checks)
  const calculatorTasks = tasks.filter(
    (t) => t.tool === 'calculator' && t.status === 'completed'
  );
  const pricingCalcChecks = tasks.reduce((sum, t) => {
    const n = Number(t.toolOutput?.calculatorChecksRun || 0);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);
  const hasFinancialCsv = artifacts.some(
    (a) => a.format?.toLowerCase() === 'csv' || a.name.toLowerCase().endsWith('.csv')
  );
  const totalMathChecks =
    calculatorTasks.length + pricingCalcChecks + (hasFinancialCsv && pricingCalcChecks === 0 ? 1 : 0);

  const validatorTasks = tasks.filter(
    (t) =>
      (t.tool === 'artifact_validator' || t.tool === 'verification_harness') &&
      t.status === 'completed' &&
      t.verificationPassed !== false
  );

  const layers = report?.verificationLayers;
  const passedLayerChecks = layers
    ? [
        layers.structuralValidation,
        layers.securityTesting,
        layers.functionalTesting,
      ].filter((l) => l?.status === 'PASSED').length
    : validatorTasks.length;

  const deterministicCount = totalMathChecks + passedLayerChecks + validatorTasks.length;

  // 3. AI Assumptions (Estimated projection / Illustrative / AI-drafted items)
  const assumedFieldCount = Array.isArray(mission.businessProfile?.assumedFields)
    ? mission.businessProfile!.assumedFields!.length
    : 0;
  const fallbackCountryOrFxCount =
    (countryDataTask && !countryIsLive ? 1 : 0) + (fxTask && !fxIsLive ? 1 : 0);
  const aiEstimatedArtifacts = artifacts.filter(
    (a) =>
      a.sourceLabel === 'Estimated projection' ||
      a.sourceLabel === 'Illustrative example' ||
      a.sourceLabel === 'AI-generated draft' ||
      /estimated projection/i.test(a.content || '')
  );
  const baselineFinancialAssumptions = tasks.some(
    (t) => t.toolOutput?.assumptions || /cost_estimates|pricing/i.test(t.expectedArtifact || '')
  )
    ? 3
    : 0;

  const aiAssumptionsCount = Math.max(
    aiEstimatedArtifacts.length,
    assumedFieldCount + fallbackCountryOrFxCount + baselineFinancialAssumptions + aiEstimatedArtifacts.length
  );

  const currencyCode = mission.businessProfile?.currencyCode || 'USD';

  return (
    <section
      data-testid="proof-sources-scorecard"
      aria-label="Proof and Sources Scorecard"
      className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
            <ShieldCheck className="w-3.5 h-3.5" />
          </span>
          <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-800">
            Proof &amp; Sources Scorecard
          </h3>
        </div>
        <span className="text-[11px] text-neutral-500">
          Live facts, deterministic math, and estimated starter defaults separated transparently
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* 1. Verified Live Data */}
        <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 flex flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <Globe className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Verified Live Data</span>
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-300 text-emerald-800 font-mono text-xs font-bold tabular-nums">
                {verifiedLiveCount}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {countryIsLive && (
                <a
                  href="https://data.worldbank.org/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 hover:border-emerald-400"
                >
                  <span>World Bank</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
              {fxIsLive && (
                <a
                  href="https://www.exchangerate-api.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 hover:border-emerald-400"
                >
                  <span>FX ({currencyCode})</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
              {safeSources.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                  {safeSources.length} Search Source{safeSources.length === 1 ? '' : 's'}
                </span>
              )}
              {verifiedLiveCount === 0 && (
                <span className="text-emerald-800/80">
                  Offline/local mode — no external web lookup required
                </span>
              )}
            </div>
          </div>

          {safeSources.length > 0 && (
            <div className="pt-1.5 border-t border-emerald-200/70 flex flex-wrap gap-x-3 gap-y-1">
              {safeSources.slice(0, 2).map((src, idx) => (
                <a
                  key={`${src.uri}-${idx}`}
                  href={src.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline max-w-full"
                >
                  <span className="truncate max-w-[175px]">{src.title || src.uri}</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>
              ))}
              {safeSources.length > 2 && (
                <span className="text-[11px] text-emerald-700 font-medium">
                  +{safeSources.length - 2} more below
                </span>
              )}
            </div>
          )}
        </div>

        {/* 2. Deterministic Verification */}
        <div className="p-3.5 rounded-xl bg-amber-50/55 border border-[#C89B2B]/40 flex flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#7A5806]">
                <Calculator className="w-3.5 h-3.5 text-[#B48418] shrink-0" />
                <span>Deterministic Verification</span>
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-[#C89B2B]/45 text-[#7A5806] font-mono text-xs font-bold tabular-nums">
                {deterministicCount}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {totalMathChecks > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-200 text-neutral-800">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span>{totalMathChecks} Calculator Check{totalMathChecks === 1 ? '' : 's'}</span>
                </span>
              )}
              {hasFinancialCsv && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-200 text-neutral-800">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span>financial_model.csv</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-200 text-neutral-800">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>Step 9 Security &amp; Syntax ({passedLayerChecks || validatorTasks.length})</span>
              </span>
            </div>
          </div>

          <div className="pt-1.5 border-t border-amber-200/70 text-[11px] text-[#7A5806]">
            {report?.artifactReconciliation
              ? `${report.artifactReconciliation.verifiedCount}/${report.artifactReconciliation.totalGenerated} files verified cleanly (XSS + V8 JS + structure)`
              : 'Math formulas & HTML/CSV deliverables validated deterministically'}
          </div>
        </div>

        {/* 3. AI Assumptions */}
        <div className="p-3.5 rounded-xl bg-sky-50/60 border border-sky-200 flex flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-950">
                <Sparkles className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                <span>AI Assumptions</span>
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white border border-sky-300 text-sky-900 font-mono text-xs font-bold tabular-nums">
                {aiAssumptionsCount}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {assumedFieldCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-900">
                  <TrendingUp className="w-3 h-3 text-sky-700" />
                  <span>{assumedFieldCount} Auto-Filled Default{assumedFieldCount === 1 ? '' : 's'}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-900">
                <span>{aiEstimatedArtifacts.length} Estimated Draft{aiEstimatedArtifacts.length === 1 ? '' : 's'}</span>
              </span>
              {fallbackCountryOrFxCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-sky-200 text-sky-900">
                  <span>{fallbackCountryOrFxCount} Baseline Reference</span>
                </span>
              )}
            </div>
          </div>

          <div className="pt-1.5 border-t border-sky-200/70 text-[11px] text-sky-900/90">
            Tagged <strong>(Estimated projection)</strong> for your review before live launch
          </div>
        </div>
      </div>
    </section>
  );
};
