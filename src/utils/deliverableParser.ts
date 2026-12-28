import { Artifact, Mission, VerificationReport } from '../types/agent';
import { getWebsitePrototypeArtifact, isBusinessOrWebsiteMission } from './missionStatus';

export type ItemProvenanceLabel = 'Verified' | 'Estimated' | 'Illustrative' | 'System check';

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'bullet_list'; items: Array<{ text: string; checked?: boolean }> }
  | { type: 'ordered_list'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] };

export interface BlueprintSection {
  id: string;
  title: string;
  blocks: MarkdownBlock[];
}

export interface CostPricingRow {
  cells: string[];
  label: ItemProvenanceLabel;
}

export interface CostPricingTable {
  id: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: CostPricingRow[];
  sourceArtifactName?: string;
}

export interface ExtraMarkdownDeliverable {
  id: string;
  name: string;
  title: string;
  label: ItemProvenanceLabel;
  sections: BlueprintSection[];
}

export interface InlineImageAsset {
  id: string;
  name: string;
  src: string;
  label: 'User-provided' | 'Generated';
  mimeType?: string;
}

export interface CurrencyContext {
  code: string;
  symbol: string;
  rateNote?: string;
  source?: string;
  updateDate?: string;
  creditLine?: string;
  rateLabel?: ItemProvenanceLabel;
}

export interface InlineResultsModel {
  isBusinessMission: boolean;
  currency: CurrencyContext;
  blueprintTitle?: string;
  blueprintLabel: ItemProvenanceLabel;
  blueprintSections: BlueprintSection[];
  costTables: CostPricingTable[];
  websiteArtifact?: Artifact;
  inlineImages: InlineImageAsset[];
  extraDeliverables: ExtraMarkdownDeliverable[];
}

export function normalizeProvenanceLabel(
  rawText: string,
  fallback: ItemProvenanceLabel = 'Estimated'
): ItemProvenanceLabel {
  const s = String(rawText || '').toLowerCase();
  if (
    /\bsystem\s*check\b|\bcalculator\b|\bformula\b|\bverified\s*sum\b|\bvalidator\b|\bbreak-?even\b|\bcontribution\s*margin\b/.test(
      s
    )
  ) {
    return 'System check';
  }
  if (/\billustrative\b|\bexample\b|\bdemo\b/.test(s)) {
    return 'Illustrative';
  }
  if (/\bverified\b|\bworld\s*bank\b|\bexchange\s*rate\s*api\b|\buser-?provided\b/.test(s)) {
    return 'Verified';
  }
  if (/\bestimated\b|\bprojection\b|\bassumption\b|\bawaiting\b/.test(s)) {
    return 'Estimated';
  }
  return fallback;
}

export function cleanCellText(raw: string): string {
  return String(raw || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

function isSeparatorRow(line: string): boolean {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const parts = inner.split('|').map((p) => p.trim());
  return parts.length > 0 && parts.every((p) => /^:?-{2,}:?$/.test(p));
}

function splitMarkdownTableRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return inner.split('|').map((cell) => cell.trim());
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      i++;
      continue;
    }

    // Code block
    if (trimmed.startsWith('```')) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      if (codeLines.length > 0) {
        blocks.push({ type: 'paragraph', text: codeLines.join('\n') });
      }
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i++;
      continue;
    }

    // Markdown Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      lines[i + 1].trim().includes('|') &&
      isSeparatorRow(lines[i + 1])
    ) {
      const headers = splitMarkdownTableRow(trimmed).map(cleanCellText);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        const rowCells = splitMarkdownTableRow(lines[i]);
        if (!isSeparatorRow(lines[i])) {
          rows.push(rowCells);
        }
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ').trim() });
      continue;
    }

    // Bullet / checklist list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: Array<{ text: string; checked?: boolean }> = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const rawItem = lines[i].trim().replace(/^[-*+]\s+/, '');
        const checkMatch = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
        if (checkMatch) {
          items.push({
            text: checkMatch[2].trim(),
            checked: checkMatch[1].toLowerCase() === 'x',
          });
        } else {
          items.push({ text: rawItem });
        }
        i++;
      }
      blocks.push({ type: 'bullet_list', items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push({ type: 'ordered_list', items });
      continue;
    }

    // Paragraph (gather contiguous non-structural lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isSeparatorRow(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
  }

  return blocks;
}

export function splitMarkdownIntoSections(markdown: string): {
  documentTitle?: string;
  sections: BlueprintSection[];
} {
  const blocks = parseMarkdownBlocks(markdown);
  let documentTitle: string | undefined;
  const sections: BlueprintSection[] = [];
  let current: BlueprintSection | null = null;

  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 1 && !documentTitle && sections.length === 0) {
      documentTitle = cleanCellText(block.text);
      continue;
    }

    if (block.type === 'heading' && block.level <= 2) {
      if (current) {
        sections.push(current);
      }
      current = {
        id: `sec-${sections.length + 1}`,
        title: cleanCellText(block.text),
        blocks: [],
      };
      continue;
    }

    if (!current) {
      current = {
        id: 'sec-intro',
        title: 'Overview',
        blocks: [],
      };
    }
    current.blocks.push(block);
  }

  if (current && current.blocks.length > 0) {
    sections.push(current);
  }

  return { documentTitle, sections };
}

function detectCurrencyContext(mission: Mission): CurrencyContext {
  const bp = mission.businessProfile;
  const exchangeTask = mission.tasks.find(
    (t) => t.tool === 'exchange_rates' && t.status === 'completed' && t.toolOutput
  );
  const erOut = exchangeTask?.toolOutput;
  const primaryConv = Array.isArray(erOut?.conversions) ? erOut.conversions[0] : undefined;

  let code = bp?.currencyCode || primaryConv?.currency || '';
  let symbol = bp?.currencySymbol || '';

  if (!code) {
    const combined = `${mission.goal} ${mission.artifacts.map((a) => a.content).join(' ').slice(0, 3000)}`;
    if (/\bGHS\b|GH₵|cedi/i.test(combined)) {
      code = 'GHS';
      symbol = 'GH₵';
    } else if (/\bNGN\b|₦|naira/i.test(combined)) {
      code = 'NGN';
      symbol = '₦';
    } else if (/\bKES\b|KSh|shilling/i.test(combined)) {
      code = 'KES';
      symbol = 'KSh';
    } else if (/\bGBP\b|£/i.test(combined)) {
      code = 'GBP';
      symbol = '£';
    } else if (/\bEUR\b|€/i.test(combined)) {
      code = 'EUR';
      symbol = '€';
    } else {
      code = 'USD';
      symbol = '$';
    }
  }

  if (!symbol) {
    const symMap: Record<string, string> = {
      USD: '$',
      GHS: 'GH₵',
      NGN: '₦',
      KES: 'KSh',
      GBP: '£',
      EUR: '€',
      ZAR: 'R',
      INR: '₹',
      CAD: 'CA$',
    };
    symbol = symMap[code] || code;
  }

  let rateNote: string | undefined;
  let rateLabel: ItemProvenanceLabel | undefined;
  if (primaryConv && erOut) {
    rateNote = `1 USD = ${primaryConv.ratePerUsd} ${primaryConv.currency}`;
    rateLabel = erOut.isFallback ? 'Estimated' : 'Verified';
  }

  return {
    code,
    symbol,
    rateNote,
    source: erOut?.source,
    updateDate: erOut?.updateDate,
    creditLine: erOut?.creditLine,
    rateLabel,
  };
}

function buildRowsWithLabels(
  headers: string[],
  rawRows: string[][],
  defaultLabel: ItemProvenanceLabel,
  sectionTitle: string
): { headers: string[]; rows: CostPricingRow[] } {
  const labelColIdx = headers.findIndex((h) => /^label$/i.test(h.trim()));
  const cleanHeaders =
    labelColIdx !== -1 ? headers.filter((_, idx) => idx !== labelColIdx) : headers;

  const rows: CostPricingRow[] = rawRows.map((row) => {
    const padded = headers.map((_, idx) => cleanCellText(row[idx] || ''));
    const explicitLabelCell = labelColIdx !== -1 ? padded[labelColIdx] : '';
    const joined = `${sectionTitle} ${padded.join(' ')}`;

    let label: ItemProvenanceLabel = defaultLabel;
    if (explicitLabelCell) {
      label = normalizeProvenanceLabel(explicitLabelCell, defaultLabel);
    } else {
      label = normalizeProvenanceLabel(joined, defaultLabel);
    }

    // Upgrade verified calculator / sum rows to 'System check' when formula-evaluated
    if (
      /\bverified\s*sum\b|\bformula\s*evaluated\b|\bcontribution\s*margin\b|\bbreak-?even\b|\bcalculator\b|\btotal\s+planned\b/i.test(
        joined
      ) ||
      headers.some((h) => /formula/i.test(h))
    ) {
      label = 'System check';
    }

    const cells =
      labelColIdx !== -1 ? padded.filter((_, idx) => idx !== labelColIdx) : padded;

    return { cells, label };
  });

  return { headers: cleanHeaders, rows };
}

function extractTablesFromMarkdown(
  markdown: string,
  sourceArtifactName: string,
  defaultLabel: ItemProvenanceLabel
): CostPricingTable[] {
  const { sections } = splitMarkdownIntoSections(markdown);
  const tables: CostPricingTable[] = [];

  for (const sec of sections) {
    const secDefault = normalizeProvenanceLabel(sec.title, defaultLabel);
    for (const block of sec.blocks) {
      if (block.type === 'table' && block.rows.length > 0) {
        const built = buildRowsWithLabels(block.headers, block.rows, secDefault, sec.title);
        tables.push({
          id: `tbl-${sourceArtifactName}-${tables.length + 1}`,
          title: sec.title,
          headers: built.headers,
          rows: built.rows,
          sourceArtifactName,
        });
      }
    }
  }
  return tables;
}

function buildSynthesizedTablesFromStructuredData(
  mission: Mission,
  currency: CurrencyContext
): CostPricingTable[] {
  const tables: CostPricingTable[] = [];

  // Calculator tool outputs (System check)
  const calcTasks = mission.tasks.filter(
    (t) => t.tool === 'calculator' && t.status === 'completed' && t.toolOutput
  );
  if (calcTasks.length > 0) {
    const rows: CostPricingRow[] = calcTasks.map((t) => ({
      cells: [
        t.title,
        String(t.toolOutput.expression || '—'),
        String(t.toolOutput.formattedResult ?? t.toolOutput.result ?? '—'),
      ],
      label: 'System check',
    }));
    tables.push({
      id: 'tbl-calc-system-check',
      title: `Verified Calculations (${currency.code})`,
      headers: ['Calculation', 'Formula', 'Result'],
      rows,
      sourceArtifactName: 'calculator',
    });
  }

  // Exchange rates tool output (Verified or Estimated)
  const fxTask = mission.tasks.find(
    (t) => t.tool === 'exchange_rates' && t.status === 'completed' && t.toolOutput
  );
  if (fxTask?.toolOutput?.conversions && Array.isArray(fxTask.toolOutput.conversions)) {
    const isFallback = Boolean(fxTask.toolOutput.isFallback);
    const fxLabel: ItemProvenanceLabel = isFallback ? 'Estimated' : 'Verified';
    const fxRows: CostPricingRow[] = fxTask.toolOutput.conversions.map((c: any) => ({
      cells: [
        `${c.currency} (${c.currencyName || c.currency})`,
        `1 USD = ${c.ratePerUsd} ${c.currency}`,
        `${fxTask.toolOutput.updateDate || 'Latest'}`,
      ],
      label: fxLabel,
    }));
    if (fxRows.length > 0) {
      tables.push({
        id: 'tbl-exchange-rates',
        title: 'Currency Exchange Reference',
        subtitle: fxTask.toolOutput.creditLine || fxTask.toolOutput.source,
        headers: ['Currency', 'Rate (vs USD)', 'Updated'],
        rows: fxRows,
        sourceArtifactName: fxTask.expectedArtifact || 'exchange_rates.md',
      });
    }
  }

  return tables;
}

export function extractInlineResultsModel(
  mission: Mission,
  report?: VerificationReport
): InlineResultsModel {
  const isBiz = isBusinessOrWebsiteMission(mission);
  const currency = detectCurrencyContext(mission);
  const isDemoExample = Boolean(report?.isDemoExample || mission.understanding?.isDemoExample);
  const websiteArtifact = getWebsitePrototypeArtifact(mission.artifacts);

  const defaultDocLabel: ItemProvenanceLabel = isDemoExample ? 'Illustrative' : 'Estimated';

  // 1. Blueprint artifact selection
  const blueprintArtifact =
    mission.artifacts.find((a) => /business_blueprint\.md$/i.test(a.name)) ||
    mission.artifacts.find((a) => /business_strategy\.md$/i.test(a.name)) ||
    mission.artifacts.find((a) => /northern_style_audit\.md$/i.test(a.name));

  let blueprintTitle: string | undefined;
  let blueprintSections: BlueprintSection[] = [];
  let blueprintLabel: ItemProvenanceLabel = defaultDocLabel;

  if (blueprintArtifact?.content) {
    const parsedBp = splitMarkdownIntoSections(blueprintArtifact.content);
    blueprintTitle = parsedBp.documentTitle;
    blueprintSections = parsedBp.sections;
    if (blueprintArtifact.sourceLabel) {
      blueprintLabel = normalizeProvenanceLabel(blueprintArtifact.sourceLabel, defaultDocLabel);
    }
  }

  // 2. Cost & Pricing Tables
  const costArtifact = mission.artifacts.find((a) =>
    /cost_estimate|pricing|financial|budget/i.test(a.name) && a.format !== 'json'
  );
  const costTables: CostPricingTable[] = [];

  if (costArtifact?.content) {
    const artDefault = costArtifact.sourceLabel
      ? normalizeProvenanceLabel(costArtifact.sourceLabel, defaultDocLabel)
      : defaultDocLabel;
    costTables.push(...extractTablesFromMarkdown(costArtifact.content, costArtifact.name, artDefault));
  }

  // Also pull Services & Prices / Startup Costs tables from blueprint if costArtifact didn't include them
  if (blueprintArtifact?.content) {
    const bpTables = extractTablesFromMarkdown(
      blueprintArtifact.content,
      blueprintArtifact.name,
      defaultDocLabel
    ).filter((t) => /price|cost|service|startup|budget|tier|unit|revenue/i.test(t.title));

    for (const bt of bpTables) {
      const alreadySimilar = costTables.some(
        (existing) => existing.title.toLowerCase() === bt.title.toLowerCase()
      );
      if (!alreadySimilar) {
        costTables.push(bt);
      }
    }
  }

  // Also include any pricing/competitor markdown tables from research deliverables
  for (const art of mission.artifacts) {
    if (
      art.id === costArtifact?.id ||
      art.id === blueprintArtifact?.id ||
      art.format === 'html' ||
      art.format === 'json' ||
      /exchange_rates\.md|country_indicators\.md/i.test(art.name)
    ) {
      continue;
    }
    if (typeof art.content === 'string' && art.content.includes('|')) {
      const extraTables = extractTablesFromMarkdown(art.content, art.name, defaultDocLabel).filter(
        (t) => /price|cost|competitor|budget|revenue|tier|break-?even|unit/i.test(t.title)
      );
      costTables.push(...extraTables);
    }
  }

  // Add Calculator (System check) & Exchange Rate tables if not already shown
  const structuredTables = buildSynthesizedTablesFromStructuredData(mission, currency);
  for (const st of structuredTables) {
    if (
      st.id === 'tbl-calc-system-check' &&
      costTables.some((t) => t.rows.some((r) => r.label === 'System check'))
    ) {
      // Only add standalone calculator table if those rows aren't already represented as System check
      const hasMathRows = costTables.some((t) =>
        /unit\s*economics|break-?even|calculations/i.test(t.title)
      );
      if (hasMathRows) continue;
    }
    costTables.push(st);
  }

  // 3. Inline Images (uploaded attachments + any generated image artifacts)
  const inlineImages: InlineImageAsset[] = [];
  if (Array.isArray(mission.attachments)) {
    for (const att of mission.attachments) {
      if (att.kind === 'image') {
        const src =
          att.previewDataUrl ||
          (att.dataBase64 ? `data:${att.mimeType || 'image/png'};base64,${att.dataBase64}` : '');
        if (src) {
          inlineImages.push({
            id: att.id,
            name: att.name,
            src,
            label: 'User-provided',
            mimeType: att.mimeType,
          });
        }
      }
    }
  }
  for (const art of mission.artifacts) {
    const isImageArtifact =
      art.format?.toLowerCase() === 'image' ||
      /\.(png|jpe?g|webp|gif|svg)$/i.test(art.name || '') ||
      (typeof art.content === 'string' && art.content.startsWith('data:image/'));
    if (isImageArtifact && art.content) {
      inlineImages.push({
        id: art.id,
        name: art.name,
        src: art.content,
        label: 'Generated',
      });
    }
  }

  // 4. Extra readable markdown deliverables shown inline so nothing stays hidden behind Open buttons
  const consumedIds = new Set<string>();
  if (blueprintArtifact) consumedIds.add(blueprintArtifact.id);
  if (websiteArtifact) consumedIds.add(websiteArtifact.id);
  // Keep costArtifact readable sections if it has non-table prose sections worth reading (e.g. assumptions or country context)
  const extraDeliverables: ExtraMarkdownDeliverable[] = [];

  for (const art of mission.artifacts) {
    if (consumedIds.has(art.id)) continue;
    if (art.format === 'html' || art.format === 'json' || art.format === 'image') continue;
    if (/\.(png|jpe?g|webp|gif|svg|html|json)$/i.test(art.name)) continue;
    if (!art.content || !art.content.trim()) continue;
    // Skip redundant raw cost_estimates if all its tables are already rendered cleanly, unless it's the only doc or has rich assumptions
    if (art.id === costArtifact?.id && costTables.length > 0) {
      const parsedCost = splitMarkdownIntoSections(art.content);
      const nonTableSections = parsedCost.sections.filter((s) =>
        s.blocks.some((b) => b.type !== 'table') &&
        !/currency\s*conversion\s*reference/i.test(s.title)
      );
      if (nonTableSections.length === 0) continue;
      extraDeliverables.push({
        id: art.id,
        name: art.name,
        title: parsedCost.documentTitle || 'Cost Assumptions & Roadmap',
        label: art.sourceLabel
          ? normalizeProvenanceLabel(art.sourceLabel, defaultDocLabel)
          : defaultDocLabel,
        sections: nonTableSections.map((s) => ({
          ...s,
          blocks: s.blocks.filter((b) => b.type !== 'table'),
        })),
      });
      continue;
    }

    const parsed = splitMarkdownIntoSections(art.content);
    if (parsed.sections.length === 0) continue;
    extraDeliverables.push({
      id: art.id,
      name: art.name,
      title: parsed.documentTitle || art.name,
      label: art.sourceLabel
        ? normalizeProvenanceLabel(art.sourceLabel, defaultDocLabel)
        : normalizeProvenanceLabel(art.name, defaultDocLabel),
      sections: parsed.sections,
    });
  }

  return {
    isBusinessMission: isBiz,
    currency,
    blueprintTitle,
    blueprintLabel,
    blueprintSections,
    costTables,
    websiteArtifact,
    inlineImages,
    extraDeliverables,
  };
}

function blocksToPlainText(blocks: MarkdownBlock[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.type === 'heading') {
      out.push(`\n${cleanCellText(b.text)}`);
    } else if (b.type === 'paragraph') {
      out.push(cleanCellText(b.text));
    } else if (b.type === 'blockquote') {
      out.push(`Key Note: ${cleanCellText(b.text)}`);
    } else if (b.type === 'bullet_list') {
      for (const item of b.items) {
        const prefix =
          typeof item.checked === 'boolean' ? (item.checked ? '[Done]' : '[Todo]') : '-';
        out.push(`${prefix} ${cleanCellText(item.text)}`);
      }
    } else if (b.type === 'ordered_list') {
      b.items.forEach((item, idx) => {
        out.push(`${idx + 1}. ${cleanCellText(item)}`);
      });
    } else if (b.type === 'table') {
      if (b.headers.length > 0) {
        out.push(b.headers.join(' | '));
      }
      for (const row of b.rows) {
        out.push(row.map(cleanCellText).join(' | '));
      }
    }
  }
  return out;
}

/**
 * Formats the entire on-screen executive briefing into clean, readable text
 * suitable for clipboard copy and browser SpeechSynthesis playback.
 */
export function buildExecutiveBriefingText(
  mission: Mission,
  report: VerificationReport,
  model: InlineResultsModel,
  prototypeUrl?: string
): string {
  const lines: string[] = [];

  lines.push(`${mission.title}`);
  lines.push(`Goal: ${report.userGoal || mission.goal}`);
  lines.push('');
  lines.push('EXECUTIVE SUMMARY');
  lines.push(report.executiveSummary);

  if (mission.businessProfile) {
    lines.push('');
    lines.push('BUSINESS CONTEXT');
    lines.push(
      `Location & Currency: ${mission.businessProfile.city}, ${mission.businessProfile.country} (${model.currency.code})`
    );
    lines.push(`Starting Budget: ${mission.businessProfile.budget} ${model.currency.code}`);
    lines.push(`Target Customers: ${mission.businessProfile.targetCustomers}`);
    lines.push(`Timeline: ${mission.businessProfile.timeline}`);
  }

  if (model.blueprintSections.length > 0) {
    lines.push('');
    lines.push((model.blueprintTitle || 'BUSINESS PLAN & STRATEGY').toUpperCase());
    for (const sec of model.blueprintSections) {
      lines.push(`\n${sec.title}`);
      lines.push(...blocksToPlainText(sec.blocks));
    }
  }

  for (const extra of model.extraDeliverables) {
    lines.push('');
    lines.push(extra.title.toUpperCase());
    for (const sec of extra.sections) {
      lines.push(`\n${sec.title}`);
      lines.push(...blocksToPlainText(sec.blocks));
    }
  }

  if (model.costTables.length > 0) {
    lines.push('');
    lines.push(`FINANCIAL BREAKDOWN (${model.currency.code})`);
    if (model.currency.rateNote) {
      lines.push(`Exchange Rate: ${model.currency.rateNote}`);
    }
    for (const tbl of model.costTables) {
      lines.push(`\n${tbl.title}`);
      if (tbl.headers.length > 0) {
        lines.push(`${tbl.headers.join(' | ')} | Tag`);
      }
      for (const row of tbl.rows) {
        lines.push(`${row.cells.join(' | ')} | ${row.label}`);
      }
    }
  }

  if (prototypeUrl) {
    lines.push('');
    lines.push('YOUR LIVE STARTER WEBSITE');
    lines.push(`Preview Link: ${prototypeUrl}`);
  }

  if (report.humanRecommendations.length > 0) {
    lines.push('');
    lines.push('RECOMMENDED ACTION STEPS');
    report.humanRecommendations.forEach((rec, idx) => {
      lines.push(`${idx + 1}. ${rec}`);
    });
  }

  if (report.groundingSources && report.groundingSources.length > 0) {
    lines.push('');
    lines.push('VERIFIED SOURCES CHECKED');
    for (const src of report.groundingSources) {
      lines.push(`- ${src.title}: ${src.uri}`);
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

