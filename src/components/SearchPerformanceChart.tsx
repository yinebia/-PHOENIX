import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Search,
  TrendingUp,
  Clock,
  Layers,
  ExternalLink,
  RotateCcw,
  Globe,
} from 'lucide-react';
import type { ChatMessage, Mission } from '../types/agent';
import { apiFetch, parseApiJson } from '../services/workspaceService';

type ChartScope = 'sessions' | 'queries';
type ValueFilter = 'all' | 'high_value';

export interface SearchPlotDatum {
  id: string;
  label: string;
  queryPreview: string;
  originType: 'mission' | 'chat';
  originTitle: string;
  missionRef?: Mission;
  isCurrentMission: boolean;
  queryCount: number;
  avgTermsPerQuery: number;
  queryIntensity: number;
  resultCount: number;
  elapsedMs: number;
  resultsPerSec: number;
  resultsPerQuery: number;
  valueTier: 'high' | 'moderate' | 'low';
  timestampEpoch: number;
}

interface SearchPerformanceChartProps {
  currentMission: Mission;
  missions?: Mission[];
  idToken?: string | null;
  onSelectMission?: (mission: Mission) => void;
  onForkGoal?: () => void;
}

function countQueryKeywords(query: string): number {
  const cleaned = String(query || '')
    .replace(/[^\p{L}\p{N}\s"-]/gu, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0ms';
  if (ms < 1) return '<1ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const secs = (ms / 1000).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  return `${secs}s`;
}

function extractMissionQueryRuns(mission: Mission): Array<{
  id: string;
  query: string;
  resultCount: number;
  elapsedMs: number;
  epoch: number;
}> {
  const runs: Array<{
    id: string;
    query: string;
    resultCount: number;
    elapsedMs: number;
    epoch: number;
  }> = [];

  const logsByStepId = new Map<
    string,
    { query?: string; elapsedMs?: number; resultCount?: number }
  >();
  for (const log of mission.logs || []) {
    if (!log) continue;
    const p = log.payload;
    if (p && typeof p === 'object' && log.stepId) {
      const prev = logsByStepId.get(log.stepId) || {};
      logsByStepId.set(log.stepId, {
        query: typeof p.query === 'string' ? p.query : prev.query,
        elapsedMs:
          typeof p.executionTimeMs === 'number' ? p.executionTimeMs : prev.elapsedMs,
        resultCount: typeof p.resultCount === 'number' ? p.resultCount : prev.resultCount,
      });
    } else if (log.stepId && /TAVILY_SEARCH|Search Result|Web Search Query Dispatched/i.test(log.title || log.message || '')) {
      const prev = logsByStepId.get(log.stepId) || {};
      const matchResults = String(log.message || '').match(/(\d+)\s+(?:result|source)\(s\)/i);
      const matchMs = String(log.message || '').match(/in\s+(\d+(?:\.\d+)?)\s*ms/i);
      logsByStepId.set(log.stepId, {
        query: prev.query,
        elapsedMs: matchMs ? Number(matchMs[1]) : prev.elapsedMs,
        resultCount: matchResults ? Number(matchResults[1]) : prev.resultCount,
      });
    }
  }

  for (const task of mission.tasks || []) {
    if ((task.tool || '').toLowerCase() !== 'web_search') continue;
    if (task.status !== 'completed') continue;
    if (task.toolOutput?.isFallback || task.toolOutput?.illustrativeExample) continue;

    const logMeta = logsByStepId.get(task.id);
    const query = String(
      task.toolInput?.query || task.toolOutput?.query || logMeta?.query || task.title || ''
    ).trim();
    if (!query) continue;

    const sourceCount = Array.isArray(task.groundingSources)
      ? task.groundingSources.length
      : Array.isArray(task.toolOutput?.groundingSources)
      ? task.toolOutput.groundingSources.length
      : 0;
    const resultCount = Array.isArray(task.toolOutput?.results)
      ? task.toolOutput.results.length
      : typeof logMeta?.resultCount === 'number'
      ? Math.max(logMeta.resultCount, sourceCount)
      : sourceCount;

    if (task.toolOutput?.ok !== true && resultCount === 0 && typeof logMeta?.resultCount !== 'number') {
      continue;
    }

    const elapsedMs =
      typeof task.executionTimeMs === 'number'
        ? Math.max(1, task.executionTimeMs)
        : typeof task.toolOutput?.executionTimeMs === 'number'
        ? Math.max(1, task.toolOutput.executionTimeMs)
        : typeof logMeta?.elapsedMs === 'number'
        ? Math.max(1, logMeta.elapsedMs)
        : 250;

    const parsedEpoch = Date.parse(task.completedAt || mission.startedAt || '');
    runs.push({
      id: `${mission.id}::${task.id}`,
      query,
      resultCount,
      elapsedMs,
      epoch: Number.isFinite(parsedEpoch) ? parsedEpoch : Date.now(),
    });
  }

  return runs;
}

function classifyValueTiers(items: Omit<SearchPlotDatum, 'valueTier'>[]): SearchPlotDatum[] {
  if (items.length === 0) return [];
  const yields = items
    .filter((d) => d.resultCount > 0)
    .map((d) => d.resultsPerSec)
    .sort((a, b) => a - b);
  const medianYield =
    yields.length > 0 ? yields[Math.floor(yields.length / 2)] : 1;
  const medianResults =
    d3.median(items, (d) => d.resultCount) ?? 1;

  return items.map((item) => {
    let valueTier: SearchPlotDatum['valueTier'] = 'low';
    if (
      item.resultCount >= Math.max(2, Math.round(medianResults)) &&
      item.resultsPerSec >= Math.max(0.8, medianYield * 0.9)
    ) {
      valueTier = 'high';
    } else if (item.resultCount >= 1) {
      valueTier = 'moderate';
    }
    return { ...item, valueTier };
  });
}

export const SearchPerformanceChart: React.FC<SearchPerformanceChartProps> = ({
  currentMission,
  missions = [],
  idToken = null,
  onSelectMission,
  onForkGoal,
}) => {
  const [scope, setScope] = useState<ChartScope>('sessions');
  const [valueFilter, setValueFilter] = useState<ValueFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(720);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingChat(true);
    apiFetch('/api/chat/history', { method: 'GET' }, idToken)
      .then(async (res) => {
        if (!active || !res.ok) return;
        const data = await parseApiJson<any>(res).catch(() => ({}));
        if (active && Array.isArray(data.history)) {
          setChatMessages(data.history);
        }
      })
      .catch(() => {
        // Non-blocking: mission search data renders independently
      })
      .finally(() => {
        if (active) setLoadingChat(false);
      });
    return () => {
      active = false;
    };
  }, [idToken, currentMission.id]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 220) setChartWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const allMissions = useMemo(() => {
    const list: Mission[] = [currentMission];
    const seen = new Set<string>([currentMission.id]);
    for (const m of missions) {
      if (m && !seen.has(m.id)) {
        seen.add(m.id);
        list.push(m);
      }
    }
    return list;
  }, [currentMission, missions]);

  const chatSearchRuns = useMemo(() => {
    const runs: Array<{
      id: string;
      query: string;
      resultCount: number;
      elapsedMs: number;
      epoch: number;
    }> = [];

    for (let i = 0; i < chatMessages.length; i++) {
      const msg = chatMessages[i];
      if (msg.role !== 'model') continue;
      const srcCount = Array.isArray(msg.groundingSources) ? msg.groundingSources.length : 0;
      const resultCount =
        typeof msg.searchResultCount === 'number' ? msg.searchResultCount : srcCount;
      const succeeded = (Boolean(msg.searchGrounded) || resultCount > 0) && !msg.fallbackUsed;
      if (!succeeded) continue;

      let q = (msg.searchQuery || msg.rewrittenQuestion || '').trim();
      if (!q) {
        for (let j = i - 1; j >= 0; j--) {
          if (chatMessages[j]?.role === 'user' && chatMessages[j].text.trim()) {
            q = chatMessages[j].text.trim();
            break;
          }
        }
      }
      if (!q) continue;

      const elapsedMs =
        typeof msg.searchElapsedMs === 'number'
          ? Math.max(1, msg.searchElapsedMs)
          : typeof msg.latencyMs === 'number'
          ? Math.max(1, msg.latencyMs)
          : 500;
      const parsedEpoch = Date.parse(msg.timestamp || '');
      runs.push({
        id: `chat::${msg.id}`,
        query: q,
        resultCount,
        elapsedMs,
        epoch: Number.isFinite(parsedEpoch) ? parsedEpoch : i + 1,
      });
    }
    return runs;
  }, [chatMessages]);

  const sessionPoints = useMemo(() => {
    const raw: Omit<SearchPlotDatum, 'valueTier'>[] = [];

    for (const m of allMissions) {
      const runs = extractMissionQueryRuns(m);
      if (runs.length === 0) continue;

      const queryCount = runs.length;
      const totalKeywords = runs.reduce((acc, r) => acc + countQueryKeywords(r.query), 0);
      const avgTerms = totalKeywords / queryCount;
      const queryIntensity = Number((queryCount * (1 + avgTerms / 8)).toFixed(2));
      const resultCount = runs.reduce((acc, r) => acc + r.resultCount, 0);
      const elapsedMs = Math.max(
        1,
        Math.round(runs.reduce((acc, r) => acc + r.elapsedMs, 0))
      );
      const resultsPerSec = Number((resultCount / Math.max(0.05, elapsedMs / 1000)).toFixed(2));
      const resultsPerQuery = Number((resultCount / queryCount).toFixed(2));
      const epoch = Math.max(...runs.map((r) => r.epoch));

      raw.push({
        id: `session-mission-${m.id}`,
        label: m.title || 'Untitled Mission',
        queryPreview: runs.map((r) => r.query).join(' · '),
        originType: 'mission',
        originTitle: m.id === currentMission.id ? `${m.title} (Current)` : m.title,
        missionRef: m,
        isCurrentMission: m.id === currentMission.id,
        queryCount,
        avgTermsPerQuery: Number(avgTerms.toFixed(1)),
        queryIntensity,
        resultCount,
        elapsedMs,
        resultsPerSec,
        resultsPerQuery,
        timestampEpoch: epoch,
      });
    }

    if (chatSearchRuns.length > 0) {
      const queryCount = chatSearchRuns.length;
      const totalKeywords = chatSearchRuns.reduce(
        (acc, r) => acc + countQueryKeywords(r.query),
        0
      );
      const avgTerms = totalKeywords / queryCount;
      const queryIntensity = Number((queryCount * (1 + avgTerms / 8)).toFixed(2));
      const resultCount = chatSearchRuns.reduce((acc, r) => acc + r.resultCount, 0);
      const elapsedMs = Math.max(
        1,
        Math.round(chatSearchRuns.reduce((acc, r) => acc + r.elapsedMs, 0))
      );
      const resultsPerSec = Number((resultCount / Math.max(0.05, elapsedMs / 1000)).toFixed(2));
      const resultsPerQuery = Number((resultCount / queryCount).toFixed(2));

      raw.push({
        id: 'session-chat-investigations',
        label: 'PHOENIX Chat Investigations',
        queryPreview: chatSearchRuns.slice(-3).map((r) => r.query).join(' · '),
        originType: 'chat',
        originTitle: 'Chat Panel',
        isCurrentMission: false,
        queryCount,
        avgTermsPerQuery: Number(avgTerms.toFixed(1)),
        queryIntensity,
        resultCount,
        elapsedMs,
        resultsPerSec,
        resultsPerQuery,
        timestampEpoch: Math.max(...chatSearchRuns.map((r) => r.epoch)),
      });
    }

    return classifyValueTiers(raw).sort((a, b) => b.resultsPerSec - a.resultsPerSec);
  }, [allMissions, currentMission.id, chatSearchRuns]);

  const queryPoints = useMemo(() => {
    const raw: Omit<SearchPlotDatum, 'valueTier'>[] = [];

    for (const m of allMissions) {
      const runs = extractMissionQueryRuns(m);
      for (const r of runs) {
        const terms = countQueryKeywords(r.query);
        const queryIntensity = Number((1 + terms / 6).toFixed(2));
        const resultsPerSec = Number(
          (r.resultCount / Math.max(0.05, r.elapsedMs / 1000)).toFixed(2)
        );
        raw.push({
          id: `query-${r.id}`,
          label: r.query,
          queryPreview: r.query,
          originType: 'mission',
          originTitle: m.id === currentMission.id ? `${m.title} (Current)` : m.title,
          missionRef: m,
          isCurrentMission: m.id === currentMission.id,
          queryCount: 1,
          avgTermsPerQuery: terms,
          queryIntensity,
          resultCount: r.resultCount,
          elapsedMs: Math.round(r.elapsedMs),
          resultsPerSec,
          resultsPerQuery: r.resultCount,
          timestampEpoch: r.epoch,
        });
      }
    }

    for (const r of chatSearchRuns) {
      const terms = countQueryKeywords(r.query);
      const queryIntensity = Number((1 + terms / 6).toFixed(2));
      const resultsPerSec = Number(
        (r.resultCount / Math.max(0.05, r.elapsedMs / 1000)).toFixed(2)
      );
      raw.push({
        id: `query-${r.id}`,
        label: r.query,
        queryPreview: r.query,
        originType: 'chat',
        originTitle: 'Chat Panel',
        isCurrentMission: false,
        queryCount: 1,
        avgTermsPerQuery: terms,
        queryIntensity,
        resultCount: r.resultCount,
        elapsedMs: Math.round(r.elapsedMs),
        resultsPerSec,
        resultsPerQuery: r.resultCount,
        timestampEpoch: r.epoch,
      });
    }

    return classifyValueTiers(raw).sort((a, b) => b.resultsPerSec - a.resultsPerSec);
  }, [allMissions, currentMission.id, chatSearchRuns]);

  // Default to individual queries if only 1 session exists but multiple queries exist
  useEffect(() => {
    if (sessionPoints.length <= 1 && queryPoints.length > 1) {
      setScope('queries');
    }
  }, [sessionPoints.length, queryPoints.length]);

  const activeDataset = scope === 'sessions' ? sessionPoints : queryPoints;

  const filteredData = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeDataset.filter((item) => {
      if (valueFilter === 'high_value' && item.valueTier !== 'high') return false;
      if (q) {
        const hay = `${item.label} ${item.queryPreview} ${item.originTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeDataset, valueFilter, searchTerm]);

  const activeSelection = useMemo(() => {
    const idToFind = hoveredId || selectedId;
    if (idToFind) {
      const found = filteredData.find((d) => d.id === idToFind);
      if (found) return found;
    }
    return (
      filteredData.find((d) => d.isCurrentMission) ||
      filteredData[0] ||
      null
    );
  }, [filteredData, hoveredId, selectedId]);

  const summaryStats = useMemo(() => {
    const totalResults = filteredData.reduce((acc, d) => acc + d.resultCount, 0);
    const totalElapsed = filteredData.reduce((acc, d) => acc + d.elapsedMs, 0);
    const highValueCount = filteredData.filter((d) => d.valueTier === 'high').length;
    const avgYield =
      filteredData.length > 0
        ? Number(
            (
              filteredData.reduce((acc, d) => acc + d.resultsPerSec, 0) /
              filteredData.length
            ).toFixed(2)
          )
        : 0;
    return {
      totalResults,
      totalElapsed,
      highValueCount,
      avgYield,
    };
  }, [filteredData]);

  // Render D3 Scatter / Bubble Plot
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (filteredData.length === 0) return;

    const width = Math.max(300, chartWidth);
    const height = width < 540 ? 290 : 340;
    const margin = {
      top: 26,
      right: width < 540 ? 18 : 28,
      bottom: 48,
      left: width < 540 ? 44 : 56,
    };
    const innerW = Math.max(180, width - margin.left - margin.right);
    const innerH = Math.max(160, height - margin.top - margin.bottom);

    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const maxIntensity = d3.max(filteredData, (d) => d.queryIntensity) ?? 5;
    const minIntensity = d3.min(filteredData, (d) => d.queryIntensity) ?? 0;
    const xPad = Math.max(0.6, (maxIntensity - minIntensity) * 0.18);
    const xDomainMin = Math.max(0, minIntensity - xPad * 0.6);
    const xDomainMax = maxIntensity + xPad;

    const maxResults = d3.max(filteredData, (d) => d.resultCount) ?? 5;
    const yDomainMax = Math.max(5, Math.ceil(maxResults * 1.2));

    const elapsedExtent = d3.extent(filteredData, (d) => d.elapsedMs) as [number, number];
    const minElapsed = elapsedExtent[0] ?? 100;
    const maxElapsed = Math.max(minElapsed + 1, elapsedExtent[1] ?? 1000);

    const xScale = d3.scaleLinear().domain([xDomainMin, xDomainMax]).range([0, innerW]).nice();
    const yScale = d3.scaleLinear().domain([0, yDomainMax]).range([innerH, 0]).nice();
    const rScale = d3.scaleSqrt().domain([0, maxElapsed]).range([7, 22]);

    // Gridlines
    const yTicks = yScale.ticks(5);
    g.append('g')
      .selectAll('line.h-grid')
      .data(yTicks)
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', '#E5E7EB')
      .attr('stroke-dasharray', '3,3');

    const xTicks = xScale.ticks(width < 540 ? 4 : 6);
    g.append('g')
      .selectAll('line.v-grid')
      .data(xTicks)
      .enter()
      .append('line')
      .attr('x1', (d) => xScale(d))
      .attr('x2', (d) => xScale(d))
      .attr('y1', 0)
      .attr('y2', innerH)
      .attr('stroke', '#F3F4F6');

    // High-Value Yield Zone (above median result threshold)
    const medianResultLine = Math.max(2, Math.round(d3.median(filteredData, (d) => d.resultCount) ?? 2));
    const zoneTop = 0;
    const zoneBottom = yScale(Math.min(yScale.domain()[1], medianResultLine));

    if (zoneBottom > zoneTop) {
      g.append('rect')
        .attr('x', 0)
        .attr('y', zoneTop)
        .attr('width', innerW)
        .attr('height', zoneBottom)
        .attr('fill', 'rgba(200, 155, 43, 0.06)');

      g.append('line')
        .attr('x1', 0)
        .attr('x2', innerW)
        .attr('y1', zoneBottom)
        .attr('y2', zoneBottom)
        .attr('stroke', '#C89B2B')
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', '5,4')
        .attr('opacity', 0.65);

      g.append('text')
        .attr('x', innerW - 6)
        .attr('y', Math.max(14, zoneBottom - 6))
        .attr('text-anchor', 'end')
        .attr('fill', '#8B6608')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .text(`High-value yield zone (≥ ${medianResultLine} results)`);
    }

    // Efficiency Reference Curve (average results per intensity unit)
    const totalRes = d3.sum(filteredData, (d) => d.resultCount);
    const totalInt = d3.sum(filteredData, (d) => d.queryIntensity);
    const avgSlope = totalInt > 0 ? totalRes / totalInt : 1;
    const linePoints: Array<[number, number]> = [
      [xScale.domain()[0], Math.min(yScale.domain()[1], xScale.domain()[0] * avgSlope)],
      [xScale.domain()[1], Math.min(yScale.domain()[1], xScale.domain()[1] * avgSlope)],
    ];
    const refLine = d3
      .line<[number, number]>()
      .x((d) => xScale(d[0]))
      .y((d) => yScale(d[1]));

    g.append('path')
      .datum(linePoints)
      .attr('d', refLine)
      .attr('fill', 'none')
      .attr('stroke', '#A3A3A3')
      .attr('stroke-width', 1.25)
      .attr('stroke-dasharray', '4,4')
      .attr('opacity', 0.7);

    // Axes
    const xAxis = d3.axisBottom(xScale).ticks(width < 540 ? 4 : 6);
    const yAxis = d3
      .axisLeft(yScale)
      .ticks(5)
      .tickFormat((v) => String(Math.round(Number(v))));

    const xAxisG = g
      .append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(xAxis);
    xAxisG.selectAll('path, line').attr('stroke', '#D4D4D4');
    xAxisG
      .selectAll('text')
      .attr('fill', '#525252')
      .attr('font-size', '11px')
      .style('font-family', '"JetBrains Mono", monospace');

    const yAxisG = g.append('g').call(yAxis);
    yAxisG.selectAll('path, line').attr('stroke', '#D4D4D4');
    yAxisG
      .selectAll('text')
      .attr('fill', '#525252')
      .attr('font-size', '11px')
      .style('font-family', '"JetBrains Mono", monospace');

    // Axis Labels
    g.append('text')
      .attr('x', innerW / 2)
      .attr('y', innerH + 38)
      .attr('text-anchor', 'middle')
      .attr('fill', '#404040')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .text(
        scope === 'sessions'
          ? 'Search Query Intensity (queries × keyword depth)'
          : 'Query Intensity (1 + keywords / 6)'
      );

    g.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('x', -innerH / 2)
      .attr('y', width < 540 ? -32 : -42)
      .attr('text-anchor', 'middle')
      .attr('fill', '#404040')
      .attr('font-size', '11px')
      .attr('font-weight', '600')
      .text('Retrieved Result Volume');

    // Bubbles (sorted large-to-small so smaller dots remain clickable on top)
    const sortedForPaint = [...filteredData].sort((a, b) => b.elapsedMs - a.elapsedMs);
    const activeId = activeSelection?.id || null;

    const nodes = g
      .selectAll('g.search-node')
      .data(sortedForPaint, (d: any) => d.id)
      .enter()
      .append('g')
      .attr('class', 'search-node')
      .attr(
        'transform',
        (d) => `translate(${xScale(d.queryIntensity)},${yScale(d.resultCount)})`
      )
      .style('cursor', 'pointer')
      .on('mouseenter', (_, d) => setHoveredId(d.id))
      .on('mouseleave', () => setHoveredId(null))
      .on('click', (_, d) => setSelectedId(d.id));

    // Outer highlight ring for active or current mission node
    nodes
      .filter((d) => d.id === activeId || d.isCurrentMission)
      .append('circle')
      .attr('r', (d) => rScale(d.elapsedMs) + 4)
      .attr('fill', 'none')
      .attr('stroke', (d) => (d.id === activeId ? '#0A0A0A' : '#8B6608'))
      .attr('stroke-width', (d) => (d.id === activeId ? 2 : 1.25))
      .attr('stroke-dasharray', (d) => (d.id === activeId ? 'none' : '3,2'));

    nodes
      .append('circle')
      .attr('r', (d) => rScale(d.elapsedMs))
      .attr('fill', (d) =>
        d.valueTier === 'high'
          ? '#C89B2B'
          : d.valueTier === 'moderate'
          ? '#0284C7'
          : '#94A3B8'
      )
      .attr('fill-opacity', (d) => (d.id === activeId ? 0.94 : 0.78))
      .attr('stroke', (d) =>
        d.valueTier === 'high'
          ? '#8B6608'
          : d.valueTier === 'moderate'
          ? '#0369A1'
          : '#64748B'
      )
      .attr('stroke-width', (d) => (d.id === activeId ? 2 : 1.25));

    // Direct numeric result label inside larger bubbles or beside high-value items
    nodes
      .filter((d) => rScale(d.elapsedMs) >= 12 || d.id === activeId)
      .append('text')
      .attr('dy', '0.35em')
      .attr('text-anchor', 'middle')
      .attr('fill', '#FFFFFF')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .style('font-family', '"JetBrains Mono", monospace')
      .style('pointer-events', 'none')
      .text((d) => String(d.resultCount));
  }, [filteredData, chartWidth, scope, activeSelection?.id]);

  const hasAnySearchData = sessionPoints.length > 0 || queryPoints.length > 0;

  return (
    <section
      aria-label="Search Performance Analysis"
      className="bg-white border border-neutral-200 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-neutral-200">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8B6608] font-semibold uppercase tracking-wider">
            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
            <span>Search Investigation Efficiency</span>
          </div>
          <h3 className="font-editorial font-bold text-lg sm:text-xl text-neutral-950">
            Query Intensity, Result Volume &amp; Time Elapsed
          </h3>
          <p className="text-xs sm:text-sm text-neutral-600">
            Bubble area scales with total time elapsed. Gold bubbles highlight high-value sessions delivering high verified result yield per second.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Scope Segmented Switch */}
          <div
            role="group"
            aria-label="Chart granularity"
            className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => {
                setScope('sessions');
                setSelectedId(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === 'sessions'
                  ? 'bg-white text-neutral-950 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              Sessions ({sessionPoints.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('queries');
                setSelectedId(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scope === 'queries'
                  ? 'bg-white text-neutral-950 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              Queries ({queryPoints.length})
            </button>
          </div>

          {/* Value Filter Segmented Switch */}
          <div
            role="group"
            aria-label="Filter by search value"
            className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setValueFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                valueFilter === 'all'
                  ? 'bg-white text-neutral-950 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setValueFilter('high_value')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                valueFilter === 'high_value'
                  ? 'bg-white text-[#8B6608] shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              High-Value
            </button>
          </div>
        </div>
      </div>

      {/* Filter Search Input + KPI Strip */}
      {hasAnySearchData && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter sessions or queries..."
              aria-label="Filter search sessions or queries"
              className="w-full pl-8 pr-3 py-2 text-xs bg-neutral-50 border border-neutral-200 focus:border-[#C89B2B] focus:bg-white rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600">
            <span>
              High-value:{' '}
              <strong className="font-mono tabular-nums text-[#8B6608]">
                {summaryStats.highValueCount}/{filteredData.length}
              </strong>
            </span>
            <span aria-hidden="true" className="text-neutral-300">
              ·
            </span>
            <span>
              Total results:{' '}
              <strong className="font-mono tabular-nums text-neutral-950">
                {summaryStats.totalResults}
              </strong>
            </span>
            <span aria-hidden="true" className="text-neutral-300">
              ·
            </span>
            <span>
              Total elapsed:{' '}
              <strong className="font-mono tabular-nums text-neutral-950">
                {formatElapsed(summaryStats.totalElapsed)}
              </strong>
            </span>
            <span aria-hidden="true" className="text-neutral-300">
              ·
            </span>
            <span>
              Avg yield:{' '}
              <strong className="font-mono tabular-nums text-emerald-700">
                {summaryStats.avgYield} res/s
              </strong>
            </span>
          </div>
        </div>
      )}

      {/* Main Chart + Inspector */}
      {loadingChat && !hasAnySearchData ? (
        <div className="h-[290px] rounded-xl bg-neutral-50 border border-neutral-200 animate-pulse flex items-center justify-center text-xs text-neutral-500">
          Loading search investigation telemetry...
        </div>
      ) : !hasAnySearchData ? (
        <div className="py-10 px-4 rounded-xl bg-neutral-50 border border-neutral-200 text-center space-y-3">
          <Globe className="w-6 h-6 text-[#B48418] mx-auto" />
          <div className="space-y-1 max-w-md mx-auto">
            <h4 className="font-semibold text-sm text-neutral-950">
              No live web search sessions recorded yet
            </h4>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Run a mission that includes live research steps or search in PHOENIX Chat to graph query intensity, result volume, and elapsed time here.
            </p>
          </div>
          {onForkGoal && (
            <button
              type="button"
              onClick={onForkGoal}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Start a Research Mission</span>
            </button>
          )}
        </div>
      ) : filteredData.length === 0 ? (
        <div className="py-8 px-4 rounded-xl bg-neutral-50 border border-neutral-200 text-center space-y-2.5">
          <p className="text-xs sm:text-sm text-neutral-700">
            No search sessions match the active filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setValueFilter('all');
              setSearchTerm('');
            }}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#B48418]" />
            <span>Reset filters</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* D3 SVG Canvas */}
          <div className="lg:col-span-8 space-y-2.5">
            <div
              ref={containerRef}
              className="w-full bg-neutral-50/50 border border-neutral-200 rounded-xl p-2 sm:p-3 overflow-hidden"
            >
              <svg
                ref={svgRef}
                role="img"
                aria-label="D3 scatter plot graphing search query intensity, retrieved result volume, and time elapsed"
                className="w-full h-auto block select-none"
              />
            </div>

            {/* Clean Legend (Zero-pill inline typography) */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-1 text-[11px] text-neutral-600">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#C89B2B] border border-[#8B6608]" />
                  <span>High-value yield</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7] border border-[#0369A1]" />
                  <span>Moderate yield</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#94A3B8] border border-[#64748B]" />
                  <span>Low yield</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-full border-2 border-neutral-950" />
                  <span>Selected</span>
                </span>
              </div>
              <span className="text-neutral-500">Bubble size = Total time elapsed</span>
            </div>
          </div>

          {/* Interactive Selected Session Inspector */}
          <div className="lg:col-span-4 border border-neutral-200 rounded-xl p-4 bg-neutral-50/60 space-y-3.5">
            {activeSelection ? (
              <>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500">
                    <span>
                      {activeSelection.originType === 'mission' ? 'Mission' : 'Chat'}
                      {activeSelection.isCurrentMission ? ' · Active report' : ''}
                    </span>
                    <span
                      className={`font-semibold ${
                        activeSelection.valueTier === 'high'
                          ? 'text-[#8B6608]'
                          : activeSelection.valueTier === 'moderate'
                          ? 'text-sky-700'
                          : 'text-neutral-600'
                      }`}
                    >
                      {activeSelection.valueTier === 'high'
                        ? 'High-value session'
                        : activeSelection.valueTier === 'moderate'
                        ? 'Moderate yield'
                        : 'Low yield'}
                    </span>
                  </div>
                  <h4 className="font-semibold text-sm text-neutral-950 leading-snug break-words">
                    {activeSelection.label}
                  </h4>
                  <p className="text-xs text-neutral-600 line-clamp-2">
                    {activeSelection.queryPreview}
                  </p>
                </div>

                <div className="divide-y divide-neutral-200 border-t border-b border-neutral-200 text-xs">
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-neutral-600">Query Intensity</span>
                    <span className="font-mono font-semibold text-neutral-950 tabular-nums">
                      {activeSelection.queryIntensity} ({activeSelection.queryCount}{' '}
                      {activeSelection.queryCount === 1 ? 'query' : 'queries'} ·{' '}
                      {activeSelection.avgTermsPerQuery} avg terms)
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-neutral-600">Retrieved Results</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {activeSelection.resultCount}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-neutral-600">Total Time Elapsed</span>
                    <span className="font-mono font-semibold text-neutral-950 tabular-nums">
                      {formatElapsed(activeSelection.elapsedMs)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-neutral-600">Yield Efficiency</span>
                    <span className="font-mono font-semibold text-[#8B6608] tabular-nums">
                      {activeSelection.resultsPerSec} res/s · {activeSelection.resultsPerQuery}{' '}
                      res/query
                    </span>
                  </div>
                </div>

                {activeSelection.missionRef &&
                  !activeSelection.isCurrentMission &&
                  onSelectMission && (
                    <button
                      type="button"
                      onClick={() => onSelectMission(activeSelection.missionRef!)}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-semibold text-neutral-900 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#B48418]" />
                      <span>Open this mission report</span>
                    </button>
                  )}
              </>
            ) : (
              <p className="text-xs text-neutral-500">
                Hover or tap any bubble to inspect search metrics.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Ranked Session Breakdown Table */}
      {filteredData.length > 0 && (
        <div className="overflow-x-auto border border-neutral-200 rounded-xl">
          <table className="w-full min-w-[560px] text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-[11px] font-semibold uppercase tracking-wider text-neutral-600">
                <th className="px-3.5 py-2.5">Search Session / Query</th>
                <th className="px-3.5 py-2.5 text-right">Intensity</th>
                <th className="px-3.5 py-2.5 text-right">Results</th>
                <th className="px-3.5 py-2.5 text-right">Elapsed</th>
                <th className="px-3.5 py-2.5 text-right">Yield</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-xs">
              {filteredData.slice(0, 8).map((row) => {
                const isSelected = activeSelection?.id === row.id;
                return (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedId(row.id)}
                    onMouseEnter={() => setHoveredId(row.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-amber-50/70' : 'hover:bg-neutral-50'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 max-w-[260px]">
                      <div className="font-medium text-neutral-950 truncate">{row.label}</div>
                      <div className="text-[11px] text-neutral-500 truncate">
                        {row.originTitle} ·{' '}
                        <span
                          className={
                            row.valueTier === 'high'
                              ? 'text-[#8B6608] font-medium'
                              : row.valueTier === 'moderate'
                              ? 'text-sky-700'
                              : 'text-neutral-500'
                          }
                        >
                          {row.valueTier === 'high'
                            ? 'High value'
                            : row.valueTier === 'moderate'
                            ? 'Moderate'
                            : 'Low yield'}
                        </span>
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-neutral-800">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <Layers className="w-3 h-3 text-neutral-400" />
                        {row.queryIntensity}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {row.resultCount}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-neutral-800">
                      <span className="inline-flex items-center gap-1 justify-end">
                        <Clock className="w-3 h-3 text-neutral-400" />
                        {formatElapsed(row.elapsedMs)}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#8B6608]">
                      {row.resultsPerSec} res/s
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
