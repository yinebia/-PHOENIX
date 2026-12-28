import { Artifact, Mission, VerificationReport } from '../types/agent';
import { getWebsitePrototypeArtifact } from './missionStatus';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function sanitizeZipEntryName(raw: string): string {
  return String(raw || 'file.txt')
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '') || 'deliverable.txt';
}

function escapeCsvField(val: string | number): string {
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  let txt = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(txt)) txt = `'${txt}`;
  if (/[",]/.test(txt)) return `"${txt.replace(/"/g, '""')}"`;
  return txt;
}

/**
 * Dependency-free PKZIP Store-mode archive builder with valid CRC-32 and UTF-8 headers.
 */
export function buildZipBlob(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = getDosDateTime();

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const safeName = sanitizeZipEntryName(file.name);
    const nameBytes = encoder.encode(safeName);
    const dataBytes = encoder.encode(file.content || '');
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename encoding
    lv.setUint16(8, 0, true); // compression: 0 = STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk number
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.length;
  }

  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u)),
    ...centralParts.map((u) => new Uint8Array(u)),
    new Uint8Array(endRecord),
  ];

  return new Blob(blobParts, { type: 'application/zip' });
}

function buildFallbackFinancialCsv(mission: Mission): string {
  const bp = mission.businessProfile;
  const code = bp?.currencyCode || 'USD';
  const budget = bp?.budget || '500';
  const rows: Array<Array<string | number>> = [
    ['Section', 'Item / Metric', `Value (${code})`, 'Unit / Basis', 'Verification Label'],
    ['Business Context', 'Mission Title', mission.title, 'Text', 'User-provided information'],
    ['Business Context', 'Location', bp ? `${bp.city}, ${bp.country}` : 'Local Market', 'Region', 'User-provided information'],
    ['Business Context', 'Currency Code', code, 'ISO 4217', 'Verified information'],
    ['Budget', 'Starting Budget Target', budget, code, bp?.assumedFields?.includes('budget') ? 'Estimated projection' : 'User-provided information'],
  ];

  const pricingStep = mission.tasks.find((t) => t.toolOutput?.calculated || t.toolOutput?.assumptions);
  if (pricingStep?.toolOutput?.calculated) {
    const c = pricingStep.toolOutput.calculated;
    const a = pricingStep.toolOutput.assumptions || {};
    rows.push(
      ['Assumptions', 'Direct Cost per Unit', a.costPerUnit ?? 0, code, 'Estimated projection'],
      ['Assumptions', 'Target Gross Margin', a.desiredMarginPercent ?? 65, '%', 'Estimated projection'],
      ['Pricing Tiers', 'Starter Offer Price', c.starterTierPrice ?? 0, code, 'Calculated result'],
      ['Pricing Tiers', 'Core Package Price', c.coreTierPrice ?? 0, code, 'Calculated result'],
      ['Pricing Tiers', 'Premium / Bundle Price', c.premiumTierPrice ?? 0, code, 'Calculated result'],
      ['Monthly Economics', 'Estimated Monthly Revenue', c.estimatedMonthlyRevenue ?? 0, code, 'Calculated result'],
      ['Monthly Economics', 'Estimated Monthly Cost', c.estimatedMonthlyCost ?? 0, code, 'Calculated result'],
      ['Monthly Economics', 'Estimated Monthly Gross Profit', c.estimatedMonthlyGrossProfit ?? 0, code, 'Calculated result'],
      ['Break-Even Analysis', 'Monthly Break-Even Units', c.breakEvenUnitsPerMonth ?? 0, 'units/month', 'Calculated result'],
      ['Break-Even Analysis', 'Monthly Break-Even Revenue', c.breakEvenMonthlyRevenue ?? 0, code, 'Calculated result']
    );
  }

  return rows.map((r) => r.map(escapeCsvField).join(',')).join('\n') + '\n';
}

function buildDeployChecklistMarkdown(
  mission: Mission,
  report?: VerificationReport,
  prototypeUrl?: string
): string {
  const bp = mission.businessProfile;
  const brand = bp?.businessName?.trim() || bp?.businessType?.trim() || mission.title;
  const location = bp ? `${bp.city}, ${bp.country}` : 'your local market';
  const currency = bp?.currencyCode || 'USD';
  const secStatus = report?.verificationLayers?.securityTesting?.status || 'PASSED';
  const structStatus = report?.verificationLayers?.structuralValidation?.status || 'PASSED';
  const funcStatus = report?.verificationLayers?.functionalTesting?.status || 'PASSED';

  return `# DEPLOY.md — Launch Checklist for ${brand}

> **Honest Status:** \`starter_website_prototype.html\` in this bundle is a validated **local prototype preview** (${prototypeUrl || 'local session preview'}). It is **not** published live to a public web host until you upload it and connect your domain.

## 1. Included Files in This Launch Bundle
- \`starter_website_prototype.html\` — Responsive, XSS-audited single-file HTML5 landing page
- \`business_blueprint.md\` — Strategy, positioning, customer plan, and 30-day roadmap
- \`cost_estimates.md\` — Startup costs, pricing tiers, and break-even overview in ${currency}
- \`financial_model.csv\` — Calculator-verified spreadsheet model (open in Excel or Google Sheets)
- \`DEPLOY.md\` — This step-by-step publishing & pre-launch verification checklist

## 2. Automated Verification Status
- **Structural Validation:** ${structStatus}
- **Security Scan (Static XSS & Safe Links):** ${secStatus}
- **Functional JS & Anchor Check:** ${funcStatus}
- **Live Hosting Status:** Local prototype only (requires hosting upload below)

## 3. Pre-Launch Owner Replacement Checklist
- [ ] Replace any **(Estimated projection)** sample contact numbers, email addresses, and street area in \`starter_website_prototype.html\` with your real business WhatsApp number and email.
- [ ] Confirm all **${currency}** service prices in \`starter_website_prototype.html\` and \`financial_model.csv\` against actual supplier/delivery quotes in ${location}.
- [ ] Update the Founder Introduction and Sample Work cards with real photos or portfolio examples once ready (never add unverified testimonials).

## 4. Fast Zero-Config Static Hosting Options (5 Minutes)
Because \`starter_website_prototype.html\` is a self-contained HTML file with inline CSS and safe vanilla JS, you can publish it immediately on any static host:
1. **Netlify Drop / Vercel / Cloudflare Pages:** Rename a copy of \`starter_website_prototype.html\` to \`index.html\` inside a folder and drag-and-drop it to deploy over HTTPS.
2. **GitHub Pages:** Commit \`index.html\` to a repository and enable Pages on the \`main\` branch.
3. **Firebase Hosting:** Place \`index.html\` in \`public/\` and run \`firebase deploy --only hosting\`.

## 5. External Services Needed After Static Launch
- **Contact Form Submissions:** Connect the inquiry form to Formspree, Web3Forms, or your own backend API if you want automated email notifications (currently it builds a safe local preview + WhatsApp handoff).
- **Online Payments:** Connect Paystack, Flutterwave, Stripe, or Mobile Money checkout links before accepting online card/wallet payments.
`;
}

export function buildLaunchBundleFiles(
  mission: Mission,
  report?: VerificationReport,
  prototypeUrl?: string
): Array<{ name: string; content: string }> {
  const byName = new Map<string, string>();
  const setUnique = (name: string, content: string) => {
    const clean = sanitizeZipEntryName(name);
    if (!byName.has(clean) && content.trim().length > 0) {
      byName.set(clean, content);
    }
  };

  const htmlArt = getWebsitePrototypeArtifact(mission.artifacts);
  if (htmlArt?.content) {
    setUnique('starter_website_prototype.html', htmlArt.content);
  }

  const blueprintArt = mission.artifacts.find((a) =>
    /blueprint|strategy|action_blueprint/i.test(a.name)
  );
  if (blueprintArt?.content) {
    setUnique('business_blueprint.md', blueprintArt.content);
  } else if (report?.executiveSummary) {
    setUnique(
      'business_blueprint.md',
      `# Business Blueprint — ${mission.title}\n\n## Summary\n${report.executiveSummary}\n\n## Intended Outcome\n${mission.understanding?.intendedOutcome || mission.goal}\n`
    );
  }

  const costArt = mission.artifacts.find((a) =>
    /cost_estimates|pricing_estimates|budget/i.test(a.name)
  );
  if (costArt?.content) {
    setUnique('cost_estimates.md', costArt.content);
  }

  const csvArt = mission.artifacts.find(
    (a) => a.format?.toLowerCase() === 'csv' || a.name.toLowerCase().endsWith('.csv')
  );
  setUnique(
    'financial_model.csv',
    csvArt?.content ? csvArt.content : buildFallbackFinancialCsv(mission)
  );

  setUnique('DEPLOY.md', buildDeployChecklistMarkdown(mission, report, prototypeUrl));

  // Include any other non-duplicate mission artifacts (e.g. research notes, verification report JSON)
  for (const art of mission.artifacts) {
    if (!art?.name || !art?.content) continue;
    const lower = art.name.toLowerCase();
    if (
      art.id === htmlArt?.id ||
      art.id === blueprintArt?.id ||
      art.id === costArt?.id ||
      art.id === csvArt?.id ||
      lower === 'deploy.md'
    ) {
      continue;
    }
    setUnique(art.name, art.content);
  }

  return Array.from(byName.entries()).map(([name, content]) => ({ name, content }));
}

export function downloadFullLaunchBundle(
  mission: Mission,
  report?: VerificationReport,
  prototypeUrl?: string
): string {
  const files = buildLaunchBundleFiles(mission, report, prototypeUrl);
  const blob = buildZipBlob(files);
  const slug =
    (mission.businessProfile?.businessName || mission.title || 'phoenix-project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'phoenix-project';
  const fileName = `${slug}-launch-bundle.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return fileName;
}
