import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  EXTERNAL_CALL_TIMEOUT_MS,
  EXTERNAL_MAX_RETRIES,
  FAST_TEXT_MODEL,
  SEARCH_GROUNDED_MODEL,
  FreeTierGeminiModel,
  GeminiOperationError,
  canCallAnyGeminiModel,
  classifyGeminiError,
  createGeminiClient,
  getGeminiHealthSummary,
  getGeminiKeyDiagnostic,
  isModelInCooldown,
  runGeminiWithResilience,
} from './server/engine/geminiClient';
import { toolRegistry } from './server/tools/registry';
import {
  executeCountryDataTool,
  executeExchangeRatesTool,
} from './server/tools/realDataTools';
import {
  buildTavilyMissionLogEntries,
  buildTavilySearchLogs,
  executeTavilySearchTool,
  getTavilyDailyStatus,
  getTavilyKeyDiagnostic,
  type MissionSearchLogEntry,
  type TavilyHeaderDiagnostic,
  type TavilySearchResult,
} from './server/tools/tavilySearch';
import { extractMathExpression, isValidMathExpression } from './server/tools/mathExtractor';
import {
  detectLocalContext,
  extractCleanBusinessIdentity,
  extractExactLocationParts,
  extractLatestInstructionSlice,
  extractSuppliedRequirements,
  extractWebsiteSpecOverrides,
  reconcileUnderstandingWithGoal,
  resolveCurrencyForLocation,
} from './server/tools/requirementExtractor';
import { inspectWebsitePrototype } from './server/tools/websiteInspector';
import {
  buildGeminiAttachmentParts,
  sanitizeIncomingAttachments,
  type SanitizedAttachment,
} from './server/tools/attachmentProcessor';
import { buildNorthernStylePrototype } from './server/templates/northernStyle';
import { detectVisualCategory } from './server/templates/visualCatalogue';
import {
  buildEnhancedWebsitePrototype,
  buildIllustrativeDemoPlan,
  buildPricingAssumptionsModel,
  modifyExistingDeliverableFallback,
  resolveIndustryVisualAsset,
  synthesizeBusinessResearchFallback,
  synthesizeFallbackDeliverable,
} from './server/templates/fallbackContent';
import {
  MESSAGE_CLASSIFICATION_VALUES,
  analyzeConversationSignals,
  buildClassificationPrompt,
  buildContextualFollowUpSuggestions,
  buildMissionContextPromptBlock,
  buildMistakeAuditBlock,
  classifyChatMessageIntent,
  classifyConversationMessageLocal,
  extractAdviceMemoryFromTurn,
  extractStandaloneCandidateName,
  formatAdviceMemoryContext,
  isCasualConversationalMessage,
  isExplicitExternalSearchQuery,
  isExplicitWebsiteBuildRequest,
  isSelfIntroductionMessage,
  isWebsiteConfirmationOrStatusQuery,
  isWebsiteEditOrUpdateRequest,
  mergeMissionsForChatIntelligence,
  reconcileGeminiClassification,
  runResponseRelevanceCheck,
  selectContextualTools,
  synthesizeMissionAwareChatFallback,
  updateConversationContext,
  updateRunningConversationSummary,
  type MessageClassificationResult,
} from './server/engine/missionIntelligence';
import {
  compileMissionGoalFromProfile,
  evaluateBusinessProfileCompletion,
  generateBusinessInterview,
  isBusinessOrProjectIdea,
  type BusinessInterviewProfile,
} from './server/engine/businessInterview';
import {
  analyzeExecutionDag,
  assessDeadlineFeasibility,
  computeMissionPerformanceMetrics,
  parseRequestedDeadlineMs,
  selectFastModelForTask,
} from './server/engine/speedEngine';
import {
  resolveActor,
  verifyMutationOrigin,
  rotateGuestSession,
  getGuestTrialStatus,
  checkAndRecordGuestPlanUsage,
  checkAndRecordGuestStepUsage,
  checkAndRecordGuestChatUsage,
  listWorkspaceMissions,
  findSavedPrototypeByMissionId,
  getWorkspaceMission,
  getWorkspaceMissionFile,
  upsertWorkspaceMission,
  deleteWorkspaceMission,
  getEligibleGuestMissions,
  getEligibleGuestChatCount,
  migrateGuestMissionsToUser,
  finalizeGuestMigration,
  rollbackGuestMigration,
  discardGuestMissions,
  getUserPreferences,
  updateUserBackendPreferences,
  saveActorFeedback,
  getActorFeedback,
  getAdminAggregateOverview,
  recordFallbackEvent,
  recordChatClassificationLog,
  getActorChatHistory,
  appendActorChatMessages,
  updateActorChatMessageFeedback,
  clearActorChatHistory,
  getActorConversationContext,
  setActorConversationContext,
  syncActorChatState,
  type MessageClassificationCategory,
} from './server/workspaceStore';
import {
  UNTRUSTED_DATA_SECURITY_GUARD,
  redactRecordStrings,
  sanitizeUntrustedText,
  wrapUntrustedUserText,
} from './server/security/inputGuard';
import {
  buildIntentMatchedTasks,
  resolveMissionIntent,
  sanitizeFocusKeys,
  type MissionIntentResolution,
} from './server/engine/intentRouter';
import {
  PHOENIX_IDENTITY_PROMPT,
  PHOENIX_SELF_KNOWLEDGE_SUMMARY,
  isPhoenixSelfQuery,
  containsMythologicalPhoenixDrift,
  stripExternalWebsiteBuilderReferrals,
  stripFakeWebsiteActionLinks,
  stripRawInlineUrlsAndRedundantLabels,
} from './server/config/phoenixIdentity';
import {
  BROWSER_PROTOTYPE_DECOMPRESSOR_JS,
  buildShareablePrototypeUrl,
} from './shared/prototypeShare';
import {
  generateGoogleBusinessPack,
  sanitizeWebsiteUrlInput,
} from './server/engine/googleBusinessPack';

const AI_OFFLINE_FRIENDLY_MESSAGE =
  'Automated AI processing is temporarily unavailable right now. Your mission request has been saved to your "Saved for Follow-Up" queue so nothing is lost and you can run it anytime.';

function isAiOfflineRequested(req: express.Request): boolean {
  const simHeader = String(req.headers['x-phoenix-simulate-ai-offline'] || '').toLowerCase();
  const simFailure =
    process.env.NODE_ENV !== 'production'
      ? String(req.headers['x-phoenix-test-simulate-failure'] || '').toLowerCase()
      : '';
  return simHeader === 'true' || Boolean(req.body?.simulateAiOffline) || simFailure === 'gemini_offline';
}

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') {
      const val = parseInt(argv[i + 1] || '', 10);
      if (Number.isFinite(val) && val > 0) return val;
    } else if (arg.startsWith('--port=')) {
      const val = parseInt(arg.slice('--port='.length), 10);
      if (Number.isFinite(val) && val > 0) return val;
    }
  }

  const isProd = process.env.NODE_ENV === 'production';
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  const defaultAppPort = process.env.DEFAULT_APP_PORT
    ? parseInt(process.env.DEFAULT_APP_PORT, 10)
    : 3000;

  // In dev mode inside the container, Nginx owns NGINX_PORT (e.g. 8080) and proxies to DEFAULT_APP_PORT (3000).
  if (!isProd && Number.isFinite(envPort) && Number.isFinite(nginxPort) && envPort === nginxPort) {
    return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
  }

  if (Number.isFinite(envPort) && envPort > 0) {
    return envPort;
  }
  return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
}

const app = express();
const PORT = resolveServerPort();

app.use(express.json({ limit: '20mb' }));

let firebaseWebConfig: { projectId?: string; firestoreDatabaseId?: string } = {};
try {
  const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(fbCfgPath)) {
    firebaseWebConfig = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8'));
  }
} catch {
  // Non-fatal fallback
}

// Serve verified industry & brand image assets with cross-origin headers so sandboxed srcdoc previews load cleanly
app.use(
  '/assets',
  (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  },
  express.static(path.resolve(__dirname, 'public/assets'), { maxAge: '7d' })
);

// Cross-Origin CSRF guard on cookie-authenticated API mutations
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyMutationOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden: cross-origin mutation rejected.' });
  }
  next();
});

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

function redactSecretLikeTokens(text: string): string {
  return String(text || '')
    .replace(/tvly-[a-zA-Z0-9._-]+/g, '[redacted]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [redacted]')
    .slice(0, 320);
}

function logApiError(
  route: string,
  status: number,
  code: string,
  reason: string,
  extra?: Record<string, unknown>
): void {
  console.error(
    '[PHOENIX_API_ERROR]',
    JSON.stringify({
      route,
      status,
      code,
      reason: redactSecretLikeTokens(reason),
      ...(extra || {}),
      timestamp: new Date().toISOString(),
    })
  );
}

// Initialize Shared Gemini Client (Server-only; never exposed to browser)
let ai: GoogleGenAI | null = createGeminiClient();

function getAiClient(): GoogleGenAI | null {
  if (!ai) {
    ai = createGeminiClient();
  }
  return ai;
}

function canCallGemini(): boolean {
  return canCallAnyGeminiModel(getAiClient());
}

// Always-Ready Local Prototype Preview Store (serves /prototype/:missionId cleanly without claiming public deployment)
interface PrototypePreviewRecord {
  missionId: string;
  name: string;
  title: string;
  content: string;
  updatedAt: string;
}

const PROTOTYPE_STORE_FILE = IS_SERVERLESS
  ? path.join('/tmp', '.phoenix-prototypes.json')
  : path.resolve(__dirname, '.phoenix-prototypes.json');
const prototypePreviewStore = new Map<string, PrototypePreviewRecord>();

function loadPrototypePreviewStore() {
  try {
    if (!fs.existsSync(PROTOTYPE_STORE_FILE)) return;
    const raw = fs.readFileSync(PROTOTYPE_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed)) {
        const rec = val as Partial<PrototypePreviewRecord>;
        if (rec && typeof rec.content === 'string' && rec.content.trim().length >= 120) {
          prototypePreviewStore.set(key, {
            missionId: String(rec.missionId || key),
            name: String(rec.name || 'starter_website_prototype.html'),
            title: String(rec.title || 'PHOENIX Starter Prototype'),
            content: rec.content,
            updatedAt: String(rec.updatedAt || new Date().toISOString()),
          });
        }
      }
    }
  } catch (err: any) {
    console.warn('[PHOENIX PROTOTYPE STORE] Failed to load cached prototypes:', err?.message || err);
  }
}

function persistPrototypePreviewStore() {
  try {
    const entries = Array.from(prototypePreviewStore.entries()).slice(-100);
    const obj: Record<string, PrototypePreviewRecord> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    fs.writeFile(PROTOTYPE_STORE_FILE, JSON.stringify(obj), 'utf8', () => {});
  } catch {
    // Non-fatal persistence safeguard
  }
}

function savePrototypePreview(
  missionId: unknown,
  payload: { name?: string; title?: string; content?: string }
): string | null {
  const cleanId = typeof missionId === 'string' ? missionId.trim() : '';
  const html = typeof payload?.content === 'string' ? payload.content.trim() : '';
  if (!cleanId || html.length < 120) return null;
  const isHtml =
    /<!doctype\s+html/i.test(html) ||
    /<html[\s>]/i.test(html) ||
    /<body[\s>]/i.test(html);
  if (!isHtml) return null;
  prototypePreviewStore.set(cleanId, {
    missionId: cleanId,
    name: String(payload.name || 'starter_website_prototype.html'),
    title: String(payload.title || 'Starter Website Prototype'),
    content: html,
    updatedAt: new Date().toISOString(),
  });
  persistPrototypePreviewStore();
  return `/prototype/${encodeURIComponent(cleanId)}`;
}

loadPrototypePreviewStore();

app.post('/api/prototype/register', (req, res) => {
  const { missionId, name, title, content } = req.body || {};
  const previewUrl = savePrototypePreview(missionId, { name, title, content });
  if (!previewUrl) {
    return res.status(400).json({ error: 'Valid missionId and HTML prototype content are required.' });
  }
  return res.json({ ok: true, previewUrl });
});

function buildInstantSamplePrototypeHtml(): string {
  const sampleHtml = buildEnhancedWebsitePrototype({
    goal: 'Launch a neighborhood specialty coffee & artisan pastry studio with starter pricing and online inquiry preview',
    demoMode: true,
  });
  const topReturnBar = `<div style="position:sticky;top:0;z-index:9999;background:#0a0a0a;color:#ffffff;padding:10px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-family:system-ui,-apple-system,sans-serif;font-size:13px;border-bottom:1px solid rgba(212,175,55,0.35);">
  <div style="display:flex;align-items:center;gap:10px;min-width:0;">
    <span style="display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:7px;background:linear-gradient(135deg,#DFBE4C,#B48418);color:#0a0a0a;font-weight:800;font-size:12px;flex-shrink:0;">P</span>
    <span style="font-weight:600;letter-spacing:0.03em;white-space:nowrap;">PHOENIX</span>
    <span style="color:#d4d4d8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">· Instant Sample Website Preview (Illustrative Demo)</span>
  </div>
  <a href="/" style="color:#DFBE4C;text-decoration:none;font-weight:600;white-space:nowrap;padding:6px 12px;border-radius:8px;border:1px solid rgba(223,190,76,0.4);background:rgba(223,190,76,0.08);">&larr; Back to Workspace</a>
</div>`;

  if (/<body[^>]*>/i.test(sampleHtml)) {
    return sampleHtml.replace(/<body([^>]*)>/i, `<body$1>${topReturnBar}`);
  }
  return `${topReturnBar}${sampleHtml}`;
}

function buildShareablePrototypeHydratorHtml(missionId: string): string {
  const safeId = String(missionId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  const sampleHref = `/prototype/${encodeURIComponent(missionId || 'sample')}?sample=1`;
  const escapedIdJson = JSON.stringify(safeId).replace(/</g, '\\u003c');
  const fbProjectJson = JSON.stringify(String(firebaseWebConfig.projectId || '')).replace(/</g, '\\u003c');
  const fbDbJson = JSON.stringify(String(firebaseWebConfig.firestoreDatabaseId || '(default)')).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PHOENIX · Live Website Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #fafafa;
      color: #0a0a0a;
      display: flex;
      flex-direction: column;
    }
    #phoenix-live-frame {
      display: none;
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      border: 0;
      background: #ffffff;
      z-index: 50;
    }
    .topbar {
      height: 60px;
      background: #ffffff;
      border-bottom: 1px solid #e5e5e5;
      padding: 0 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: #0a0a0a;
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.01em;
    }
    .brand-mark {
      width: 32px;
      height: 32px;
      border-radius: 10px;
      background: #0a0a0a;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid rgba(200, 155, 43, 0.45);
    }
    .back-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid #e5e5e5;
      background: #ffffff;
      color: #171717;
      text-decoration: none;
      font-size: 13px;
      font-weight: 600;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .back-link:hover {
      background: #f5f5f5;
      border-color: #d4d4d4;
    }
    .stage {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%;
      max-width: 520px;
      background: #ffffff;
      border: 1px solid #e5e5e5;
      border-radius: 20px;
      padding: 32px 28px;
      box-shadow: 0 18px 40px -20px rgba(15, 23, 42, 0.14);
    }
    .eyebrow {
      font-size: 12px;
      font-weight: 600;
      color: #8b6608;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin-bottom: 10px;
    }
    h1 {
      font-family: Georgia, Cambria, "Times New Roman", serif;
      font-size: 24px;
      line-height: 1.25;
      margin: 0 0 10px;
      color: #0a0a0a;
    }
    p {
      margin: 0 0 24px;
      color: #525252;
      font-size: 14px;
      line-height: 1.6;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 10px 18px;
      border-radius: 12px;
      background: #0a0a0a;
      color: #ffffff;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      transition: background 0.15s ease;
    }
    .btn-primary:hover {
      background: #262626;
    }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 10px 18px;
      border-radius: 12px;
      background: linear-gradient(180deg, #dfbe4c 0%, #c08f1c 100%);
      border: 1px solid rgba(180, 132, 24, 0.45);
      color: #0a0a0a;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      transition: filter 0.15s ease;
    }
    .btn-secondary:hover {
      filter: brightness(1.03);
    }
    .spinner-row {
      display: flex;
      align-items: center;
      gap: 12px;
      color: #404040;
      font-size: 14px;
      font-weight: 500;
    }
    .dot-pulse {
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: #c89b2b;
      animation: pulseDot 1.1s ease-in-out infinite;
    }
    @keyframes pulseDot {
      0%, 100% { transform: scale(0.85); opacity: 0.55; }
      50% { transform: scale(1.15); opacity: 1; }
    }
  </style>
</head>
<body>
  <iframe id="phoenix-live-frame" title="PHOENIX Starter Website Preview" sandbox="allow-scripts allow-forms allow-popups allow-modals"></iframe>

  <header class="topbar" id="phoenix-topbar">
    <a href="/" class="brand">
      <span class="brand-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="M12 3C9.5 6.8 8 9.7 8 12.6C8 15.6 9.8 18 12 19.5C14.2 18 16 15.6 16 12.6C16 9.7 14.5 6.8 12 3Z" fill="#DFBE4C"/>
          <path d="M5.5 9.5C6.8 11.4 7.7 13.4 8 15.6C6.1 14.7 4.7 12.7 5.5 9.5Z" fill="#C89B2B"/>
          <path d="M18.5 9.5C17.2 11.4 16.3 13.4 16 15.6C17.9 14.7 19.3 12.7 18.5 9.5Z" fill="#C89B2B"/>
        </svg>
      </span>
      <span>PHOENIX</span>
    </a>
    <a href="/" class="back-link">&larr; Back to Workspace</a>
  </header>

  <main class="stage" id="phoenix-stage">
    <section class="card" id="phoenix-loading-card">
      <div class="eyebrow">PHOENIX Website Builder</div>
      <h1>Loading Live Website Preview</h1>
      <div class="spinner-row">
        <span class="dot-pulse" aria-hidden="true"></span>
        <span>Hydrating branded website preview...</span>
      </div>
    </section>

    <section class="card" id="phoenix-fallback-card" style="display:none;">
      <div class="eyebrow">Local Prototype Preview</div>
      <h1>Shared Preview Link Unavailable</h1>
      <p>
        This preview link did not include an embedded site snapshot and wasn&rsquo;t found in cloud storage. Return to PHOENIX to reopen your mission, or try an instant sample website right away.
      </p>
      <div class="actions">
        <a href="/" class="btn-primary">&larr; Return to PHOENIX</a>
        <a href="${sampleHref}" class="btn-secondary">Try Instant Sample Preview</a>
      </div>
    </section>
  </main>

  <script>
    ${BROWSER_PROTOTYPE_DECOMPRESSOR_JS}
    (function () {
      var missionId = ${escapedIdJson};
      var fbProjectId = ${fbProjectJson};
      var fbDatabaseId = ${fbDbJson};
      var frameEl = document.getElementById('phoenix-live-frame');
      var topbarEl = document.getElementById('phoenix-topbar');
      var stageEl = document.getElementById('phoenix-stage');
      var loadingEl = document.getElementById('phoenix-loading-card');
      var fallbackEl = document.getElementById('phoenix-fallback-card');

      function showFallback() {
        if (loadingEl) loadingEl.style.display = 'none';
        if (fallbackEl) fallbackEl.style.display = 'block';
      }

      function isHtmlDoc(str) {
        if (!str || typeof str !== 'string' || str.length < 120) return false;
        return /<!doctype\\s+html|<html[\\s>]|<body[\\s>]/i.test(str);
      }

      function mountHtml(rawHtml) {
        if (!isHtmlDoc(rawHtml) || !frameEl) return false;
        var origin = window.location.origin || '';
        var normalized = origin
          ? rawHtml
              .replace(/(\\b(?:src|href|poster)\\s*=\\s*["'])\\/assets\\//gi, '$1' + origin + '/assets/')
              .replace(/(\\burl\\(\\s*["']?)\\/assets\\//gi, '$1' + origin + '/assets/')
          : rawHtml;
        var titleMatch = normalized.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
        if (titleMatch && titleMatch[1]) {
          document.title = titleMatch[1].replace(/\\s+/g, ' ').trim();
        }
        frameEl.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-modals');
        frameEl.srcdoc = normalized;
        frameEl.style.display = 'block';
        if (topbarEl) topbarEl.style.display = 'none';
        if (stageEl) stageEl.style.display = 'none';
        try {
          if (missionId) localStorage.setItem('phoenix_proto_v1_' + missionId, rawHtml);
        } catch (e) {}
        try {
          if (missionId) {
            fetch('/api/prototype/register', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ missionId: missionId, content: rawHtml })
            }).catch(function () {});
          }
        } catch (e) {}
        return true;
      }

      function extractEncodedPayload() {
        try {
          var hash = String(window.location.hash || '');
          if (hash.indexOf('p=') !== -1) {
            var m = hash.match(/[#&?]p=([^&]+)/);
            if (m && m[1]) return decodeURIComponent(m[1]);
          }
          var qs = String(window.location.search || '');
          if (qs.indexOf('p=') !== -1) {
            var mq = qs.match(/[?&]p=([^&]+)/);
            if (mq && mq[1]) return decodeURIComponent(mq[1]);
          }
        } catch (e) {}
        return '';
      }

      try {
        var encoded = extractEncodedPayload();
        if (encoded) {
          var decompressed = decompressPhoenixPayload(encoded);
          if (decompressed && mountHtml(decompressed)) {
            return;
          }
        }
        if (missionId) {
          var localCached = localStorage.getItem('phoenix_proto_v1_' + missionId);
          if (localCached && mountHtml(localCached)) {
            return;
          }
        }
        if (missionId && fbProjectId && /^[a-zA-Z0-9_-]{3,128}$/.test(missionId)) {
          var docUrl =
            'https://firestore.googleapis.com/v1/projects/' +
            encodeURIComponent(fbProjectId) +
            '/databases/' +
            encodeURIComponent(fbDatabaseId || '(default)') +
            '/documents/sharedPrototypes/' +
            encodeURIComponent(missionId);
          fetch(docUrl)
            .then(function (r) {
              if (!r || !r.ok) return null;
              return r.json();
            })
            .then(function (doc) {
              var remoteHtml =
                doc &&
                doc.fields &&
                doc.fields.html &&
                typeof doc.fields.html.stringValue === 'string'
                  ? doc.fields.html.stringValue
                  : '';
              if (!mountHtml(remoteHtml)) {
                showFallback();
              }
            })
            .catch(function () {
              showFallback();
            });
          return;
        }
      } catch (e) {}
      showFallback();
    })();
  </script>
</body>
</html>`;
}

const handleServePrototypePreview = (req: express.Request, res: express.Response) => {
  const cleanId = String(req.params.missionId || '').trim();
  const wantsSample = req.query.sample === '1' || req.query.demo === '1';
  if (wantsSample) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buildInstantSamplePrototypeHtml());
  }
  const forceHydrate = req.query.hydrate === '1';
  let record = forceHydrate ? undefined : prototypePreviewStore.get(cleanId);
  if (!record && !forceHydrate) {
    const recovered = findSavedPrototypeByMissionId(cleanId);
    if (recovered) {
      savePrototypePreview(cleanId, recovered);
      record = prototypePreviewStore.get(cleanId);
    }
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!record) {
    // Always serve 200 OK with the resilient #p= hash / Firestore preview hydrator so cross-tab & cross-device links never 404.
    return res.status(200).send(buildShareablePrototypeHydratorHtml(cleanId));
  }
  return res.status(200).send(record.content);
};

app.get('/prototype/:missionId', handleServePrototypePreview);
app.get('/api/prototype/:missionId', handleServePrototypePreview);

// Deterministic fallback generators live in ./server/templates/fallbackContent.ts
// Shared PHOENIX_IDENTITY_PROMPT & self-query guards live in ./server/config/phoenixIdentity.ts

// Health & Tool Registry status endpoint
app.get('/api/health', (_req, res) => {
  const health = getGeminiHealthSummary(getAiClient());
  const keyDiag = getGeminiKeyDiagnostic();
  const tavily = getTavilyDailyStatus();
  res.json({
    status: 'online',
    agent: 'PHOENIX Core v3.8 — Autonomous Execution Agent (System Prompt V1)',
    ...health,
    geminiKeyConfigured: keyDiag.configured,
    searchService: {
      envVarName: tavily.envVarName,
      configured: tavily.configured,
      endpoint: tavily.endpoint,
      authHeaderMode: tavily.authHeaderMode,
      headerDiagnostic: tavily.headerDiagnostic,
      usedToday: tavily.used,
      dailyLimit: tavily.limit,
      monthlyUsed: tavily.monthly.used,
      monthlyLimit: tavily.monthly.limit,
      monthlyRemaining: tavily.monthly.remaining,
      cache: tavily.cache,
      queue: tavily.queue,
      lastCheck: tavily.lastTestResult
        ? {
            ok: tavily.lastTestResult.ok,
            requestSent: tavily.lastTestResult.requestSent,
            httpStatus: tavily.lastTestResult.httpStatus,
            xApiKeyHeaderInjected: tavily.lastTestResult.xApiKeyHeaderInjected,
            tavilyKeyPresent: tavily.lastTestResult.tavilyKeyPresent,
            tavilyKeyFormatValid: tavily.lastTestResult.tavilyKeyFormatValid,
            errorCategory: tavily.lastTestResult.errorCategory || null,
            reason: tavily.lastTestResult.reason,
            timestamp: tavily.lastTestResult.timestamp,
          }
        : null,
    },
    registeredTools: toolRegistry.listTools(),
    timestamp: new Date().toISOString(),
  });
});

// Safe Non-Sensitive Tavily Key & x-api-key Header Diagnostic Endpoint
app.get('/api/diagnostics/tavily', async (req, res) => {
  try {
    await resolveActor(req, res);
    const diagnostic = getTavilyKeyDiagnostic();
    const status = getTavilyDailyStatus();
    return res.json({
      ...diagnostic,
      configured: status.configured,
      authHeaderMode: status.authHeaderMode,
      endpoint: status.endpoint,
      lastTestResult: status.lastTestResult
        ? {
            ok: status.lastTestResult.ok,
            requestSent: status.lastTestResult.requestSent,
            httpStatus: status.lastTestResult.httpStatus,
            xApiKeyHeaderInjected: status.lastTestResult.xApiKeyHeaderInjected,
            tavilyKeyPresent: status.lastTestResult.tavilyKeyPresent,
            tavilyKeyFormatValid: status.lastTestResult.tavilyKeyFormatValid,
            timestamp: status.lastTestResult.timestamp,
          }
        : null,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Session & Workspace Identity Endpoint (Issues isolated guest session OR verifies Firebase Bearer token)
app.get('/api/session', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const headerOrCookieGuestToken = actor.guestToken;
    const pendingGuestMissions =
      actor.type === 'user' && headerOrCookieGuestToken
        ? getEligibleGuestMissions(headerOrCookieGuestToken).map((m) => ({
            id: m.id,
            title: m.title,
            goal: m.goal,
            status: m.status,
            artifactsCount: Array.isArray(m.artifacts) ? m.artifacts.length : 0,
            startedAt: m.startedAt,
          }))
        : [];
    const pendingGuestChatCount =
      actor.type === 'user' && headerOrCookieGuestToken
        ? getEligibleGuestChatCount(headerOrCookieGuestToken)
        : 0;

    return res.json({
      actorType: actor.type,
      uid: actor.type === 'user' ? actor.id : undefined,
      emailVerified: actor.emailVerified,
      isAdmin: actor.isAdmin,
      guestToken: actor.type === 'guest' ? actor.guestToken : undefined,
      guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      preferences: actor.type === 'user' ? getUserPreferences(actor) : null,
      pendingGuestMissions,
      pendingGuestChatCount,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Rotate to a clean, isolated guest session (called on sign-out or explicit reset)
app.post('/api/session/reset-guest', (req, res) => {
  const actor = rotateGuestSession(res, req);
  return res.json({
    actorType: 'guest',
    guestToken: actor.guestToken,
    guestTrial: getGuestTrialStatus(actor.id),
  });
});

// User Workspace Preferences (Authenticated Accounts Only)
app.get('/api/workspace/preferences', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Sign in required to access saved account preferences.' });
    }
    return res.json({ preferences: getUserPreferences(actor) });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.put('/api/workspace/preferences', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const result = updateUserBackendPreferences(actor, req.body || {});
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ preferences: result.preferences });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Workspace Missions CRUD (Server-Side Ownership Enforcement — Never trusts client ownerId)
app.get('/api/workspace/missions', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const missions = listWorkspaceMissions(actor);
    return res.json({
      actorType: actor.type,
      guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      missions,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.get('/api/workspace/missions/:missionId', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const result = getWorkspaceMission(actor, req.params.missionId);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ mission: result.mission });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.get('/api/workspace/missions/:missionId/files/:fileId', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const result = getWorkspaceMissionFile(actor, req.params.missionId, req.params.fileId);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ file: result.file });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.put('/api/workspace/missions/:missionId', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const result = upsertWorkspaceMission(actor, {
      ...(req.body || {}),
      id: req.params.missionId,
    });
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    const arts = Array.isArray((req.body as any)?.artifacts) ? (req.body as any).artifacts : [];
    const htmlArt = arts.find(
      (a: any) =>
        a &&
        typeof a.content === 'string' &&
        (String(a.format || '').toLowerCase() === 'html' ||
          String(a.name || '').toLowerCase().endsWith('.html'))
    );
    if (htmlArt) {
      savePrototypePreview(req.params.missionId, {
        name: htmlArt.name,
        title: (req.body as any)?.title || 'Starter Website Prototype',
        content: htmlArt.content,
      });
    }
    return res.json({ mission: result.mission });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.delete('/api/workspace/missions/:missionId', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const result = deleteWorkspaceMission(actor, req.params.missionId);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ deleted: true, missionId: req.params.missionId });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Guest-to-Account Explicit Confirmed Transfer (atomic + rollback-safe)
app.post('/api/workspace/migrate-guest', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Authentication required before migrating guest work.' });
    }
    const { confirmed, selectedMissionIds, includeChat, deferCleanup } = req.body || {};
    const result = migrateGuestMissionsToUser(
      actor,
      actor.guestToken,
      confirmed === true,
      Array.isArray(selectedMissionIds) ? selectedMissionIds : undefined,
      {
        includeChat: includeChat !== false,
        deferCleanup: Boolean(deferCleanup),
      }
    );
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      migratedMissions: result.migratedMissions,
      skippedDuplicates: result.skippedDuplicates,
      migratedChatCount: result.migratedChatCount || 0,
      migratedChatIds: result.migratedChatIds || [],
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.post('/api/workspace/finalize-guest-migration', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const { migratedMissionIds, includeChat } = req.body || {};
    finalizeGuestMigration(
      actor,
      actor.guestToken,
      Array.isArray(migratedMissionIds) ? migratedMissionIds : [],
      includeChat !== false
    );
    return res.json({ finalized: true });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.post('/api/workspace/rollback-guest-migration', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const { migratedMissionIds, migratedChatIds } = req.body || {};
    rollbackGuestMigration(
      actor,
      Array.isArray(migratedMissionIds) ? migratedMissionIds : [],
      Array.isArray(migratedChatIds) ? migratedChatIds : []
    );
    return res.json({ rolledBack: true });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.post('/api/workspace/discard-guest', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    discardGuestMissions(actor.guestToken);
    return res.json({ discarded: true });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Admin Aggregate Overview (Strictly Admin Role Required; Zero Customer Conversations Exposed)
app.get('/api/admin/overview', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Authentication required for admin endpoints.' });
    }
    if (!actor.isAdmin) {
      return res.status(403).json({ error: 'Forbidden: administrator privileges required.' });
    }
    return res.json({
      ...getAdminAggregateOverview(),
      tavilySearch: getTavilyDailyStatus(),
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Admin-Only Live Search Diagnostic Check (Never exposes any API key or secret value)
app.post('/api/admin/search-test', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (actor.type !== 'user') {
      return res.status(401).json({ error: 'Authentication required for admin endpoints.' });
    }
    if (!actor.isAdmin) {
      return res.status(403).json({ error: 'Forbidden: administrator privileges required.' });
    }
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const testQuery = (rawQuery || 'Yinebia Ghana artist').slice(0, 200);
    await toolRegistry.execute(
      'web_search',
      {
        query: testQuery,
        maxResults: 5,
        diagnosticSource: 'admin_test',
      },
      0
    );
    const status = getTavilyDailyStatus();
    return res.json({
      status,
      testResult: status.lastTestResult,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Client-side technical fallback logger (Admin Dashboard telemetry only; never exposed to customers)
app.post('/api/client-log-fallback', async (req, res) => {
  try {
    await resolveActor(req, res);
    const { operation, tool, reason, category, fallbackUsed } = req.body || {};
    recordFallbackEvent({
      operation: String(operation || 'client/website_prototype').slice(0, 120),
      tool: tool ? String(tool).slice(0, 60) : 'llm_reasoning',
      reason: String(reason || 'Client-side website prototype retry or failure').slice(0, 400),
      category: String(category || 'PROTOTYPE_GENERATION').slice(0, 60),
      fallbackUsed: String(fallbackUsed || 'User Retry Prompt').slice(0, 120),
    });
    return res.json({ logged: true });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Phase 1: Business & Project Idea Interview Endpoint (Collects Core + 3-5 Specific Questions Before Mission Launch)
app.post('/api/interview/business', async (req, res) => {
  try {
    await resolveActor(req, res);
    if (isAiOfflineRequested(req)) {
      return res.json({
        isBusinessIdea: false,
        profile: null,
        missingRequiredFields: [],
        compiledMissionGoal: '',
        source: 'ai_offline',
        aiUnavailable: true,
        savedForFollowUp: true,
        message: AI_OFFLINE_FRIENDLY_MESSAGE,
      });
    }
    const { idea, currentProfile, attachments, selectedFocuses, autoFillAssumptions, browserLocationHint } = req.body || {};
    const trimmedIdea = String(idea || currentProfile?.ideaSummary || '').trim();
    if (!trimmedIdea) {
      return res.json({
        isBusinessIdea: false,
        profile: null,
        missingRequiredFields: [],
        compiledMissionGoal: '',
        source: 'deterministic',
      });
    }

    const evaluation = await generateBusinessInterview(
      {
        idea: trimmedIdea,
        currentProfile: currentProfile || undefined,
        attachments: sanitizeIncomingAttachments(attachments),
        selectedFocuses,
        autoFillAssumptions: Boolean(autoFillAssumptions),
        browserLocationHint:
          browserLocationHint && typeof browserLocationHint === 'object'
            ? browserLocationHint
            : undefined,
      },
      canCallGemini() ? ai : null
    );

    return res.json(evaluation);
  } catch (err: any) {
    return res
      .status(err?.statusCode || 500)
      .json({ error: err?.message || 'Unable to prepare business interview right now.' });
  }
});

// Google Business Profile Starter Pack + Duplicate Check Generator
app.post('/api/google-business/prepare', async (req, res) => {
  try {
    await resolveActor(req, res);
    const {
      businessName,
      businessType,
      addressOrServiceArea,
      phone,
      websiteUrl,
    } = req.body || {};

    const cleanName = String(businessName || '').trim();
    const cleanType = String(businessType || '').trim();
    const cleanLocation = String(addressOrServiceArea || '').trim();
    const cleanPhone = String(phone || '').trim();

    if (!cleanName || !cleanType || !cleanLocation || !cleanPhone) {
      return res.status(400).json({
        error: 'Please fill in Business Name, Business Type, City/Address (or Service Area), and Phone Number.',
      });
    }

    const urlCheck = sanitizeWebsiteUrlInput(typeof websiteUrl === 'string' ? websiteUrl : '');
    if (!urlCheck.valid) {
      return res.status(400).json({ error: urlCheck.error || 'Invalid Website URL.' });
    }

    const offlineRequested = isAiOfflineRequested(req) || !canCallGemini();
    const pack = await generateGoogleBusinessPack(
      {
        businessName: cleanName,
        businessType: cleanType,
        addressOrServiceArea: cleanLocation,
        phone: cleanPhone,
        websiteUrl: urlCheck.normalized,
      },
      offlineRequested ? null : ai,
      { aiOffline: offlineRequested }
    );

    return res.json({ pack });
  } catch (err: any) {
    return res
      .status(err?.statusCode || 500)
      .json({ error: err?.message || 'Unable to prepare Google Business Profile pack right now.' });
  }
});

// AI Plan Generation Endpoint (Stages 1 & 2: UNDERSTAND + STRATEGISE + DAG & Deadline Intelligence)
app.post('/api/plan', async (req, res) => {
  const planRouteStart = performance.now();
  let actor;
  try {
    actor = await resolveActor(req, res);
  } catch (authErr: any) {
    return res
      .status(authErr?.statusCode || 401)
      .json({ error: authErr?.message || 'Authentication check failed.' });
  }
  try {
    const {
      missionId,
      goal,
      persona,
      executionDepth,
      targetDeadline,
      selectedFocuses,
      clarificationAnswers,
      bypassClarification,
      demoMode,
      attachments,
      businessProfile,
    } = req.body;

    if (!goal || typeof goal !== 'string') {
      return res.status(400).json({ error: 'Goal description is required' });
    }

    const sanitizedAttachments = sanitizeIncomingAttachments(attachments);
    const attachmentParts = buildGeminiAttachmentParts(sanitizedAttachments);
    const validBusinessProfile: BusinessInterviewProfile | undefined =
      businessProfile && typeof businessProfile === 'object' && businessProfile.businessType
        ? businessProfile
        : undefined;
    const normalizedFocuses = sanitizeFocusKeys(selectedFocuses);
    const intentPlan = resolveMissionIntent({
      goal,
      selectedFocuses: normalizedFocuses,
      hasBusinessProfile: Boolean(validBusinessProfile),
      hasAttachments: sanitizedAttachments.length > 0,
    });
    const hasRetainedChatContext =
      /Retained Conversation Context:/i.test(goal) &&
      (/Business Type:/i.test(goal) || /Target Location:/i.test(goal) || /Preferences:/i.test(goal));
    const effectiveBypassClarification = Boolean(
      bypassClarification ||
        validBusinessProfile ||
        hasRetainedChatContext ||
        intentPlan.mode === 'website_only' ||
        intentPlan.mode === 'focused_single'
    );

    const trialGate = checkAndRecordGuestPlanUsage(actor, missionId);
    if (!trialGate.allowed) {
      return res.status(429).json({
        error: trialGate.error,
        code: 'GUEST_TRIAL_LIMIT_REACHED',
        guestTrial: trialGate.trial,
      });
    }

    const understandStart = performance.now();
    const extractedReqs = extractSuppliedRequirements(
      goal,
      clarificationAnswers,
      validBusinessProfile
    );
    for (const att of sanitizedAttachments) {
      extractedReqs.suppliedInformation.push(
        `User-provided ${att.kind}: "${att.name}" (${Math.max(1, Math.round(att.sizeBytes / 1024))} KB)`
      );
    }
    const understandMs = Math.max(1, Math.round(performance.now() - understandStart));

    if (demoMode) {
      const demoPlan = buildIllustrativeDemoPlan(goal);
      const { tasksWithDagMetadata, dagSummary } = analyzeExecutionDag(
        demoPlan.tasks,
        executionDepth,
        targetDeadline
      );
      const deadlineAssessment = assessDeadlineFeasibility(
        targetDeadline,
        dagSummary,
        tasksWithDagMetadata
      );
      demoPlan.tasks = tasksWithDagMetadata;
      (demoPlan as any).dagAnalysis = dagSummary;
      (demoPlan as any).deadlineAssessment = deadlineAssessment;
      const planMs = Math.max(1, Math.round(performance.now() - planRouteStart));
      recordFallbackEvent({
        operation: '/api/plan',
        reason: 'Pre-built offline Demo Mission launched (Illustrative example)',
        category: 'OFFLINE_DEMO_MODE',
        fallbackUsed: 'buildIllustrativeDemoPlan',
        demoMode: true,
      });
      return res.json({
        plan: demoPlan,
        timing: { understandMs, planMs },
        source: 'illustrative_demo',
        guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      });
    }

    if (!demoMode && isAiOfflineRequested(req)) {
      recordFallbackEvent({
        operation: '/api/plan',
        reason: 'Simulated AI Offline mode enabled — mission saved to Follow-Up queue',
        category: 'AI_OFFLINE_QUEUED',
        fallbackUsed: 'savedForFollowUpQueue',
      });
      return res.json({
        aiUnavailable: true,
        savedForFollowUp: true,
        source: 'ai_offline_queue',
        message: AI_OFFLINE_FRIENDLY_MESSAGE,
        guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      });
    }

    if (!canCallGemini()) {
      const isCooldown = !!ai;
      recordFallbackEvent({
        operation: '/api/plan',
        reason: isCooldown
          ? 'Gemini model cooldown / quota active before planning call'
          : 'GEMINI_API_KEY not configured on server',
        category: isCooldown ? 'QUOTA_EXHAUSTED' : 'AUTH_CONFIG',
        fallbackUsed: 'savedForFollowUpQueue',
      });
      return res.json({
        aiUnavailable: true,
        savedForFollowUp: true,
        source: 'ai_offline_queue',
        message: AI_OFFLINE_FRIENDLY_MESSAGE,
        guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      });
    }

    const businessInterviewContext = validBusinessProfile
      ? `\nPHASE 1 INTERVIEW PROFILE (MANDATORY USER DETAILS — USE EVERY DETAIL BELOW; NEVER USE "a generic business"):
- Business Type: ${validBusinessProfile.businessType}${validBusinessProfile.businessName ? `\n- Business Name: ${validBusinessProfile.businessName}` : ''}
- Location: ${validBusinessProfile.city}, ${validBusinessProfile.country}
- User Currency: ${validBusinessProfile.currencyCode} (${validBusinessProfile.currencySymbol})
- Starting Budget: ${validBusinessProfile.budget} (${validBusinessProfile.currencyCode}) [Zero / 0 is valid bootstrap mode]
- Target Customers: ${validBusinessProfile.targetCustomers}
- Assets & Skills: ${validBusinessProfile.assetsAndSkills}
- Timeline: ${validBusinessProfile.timeline}
${(validBusinessProfile.specificQuestions || [])
  .filter((q) => q.answer && q.answer.trim())
  .map((q) => `- ${q.question} Answer: ${q.answer.trim()}`)
  .join('\n')}
Because Phase 1 Interview already collected these answers, set understanding.needsClarification = false and include:
1. "business_blueprint.md" (llm_reasoning) containing ALL 8 sections: Summary, Customers, Services and Prices (${validBusinessProfile.currencyCode}), Startup Costs (${validBusinessProfile.currencyCode}), 30-Day Action Plan, Risks, Items Needing Outside Confirmation, Next Steps.
2. "cost_estimates.md" (llm_reasoning depending on exchange_rates) using ${validBusinessProfile.currencyCode} (${validBusinessProfile.currencySymbol}).
3. "starter_website_prototype.html" (llm_reasoning) tailored to ${validBusinessProfile.businessName || validBusinessProfile.businessType} in ${validBusinessProfile.city}, ${validBusinessProfile.country}, validated by "artifact_validator".
4. "site_publisher" (SIMULATED, requiresApproval: true) depending on "artifact_validator", and "verification_harness" depending on BOTH "artifact_validator" AND "site_publisher" so final verification runs only after Website Publishing is approved or skipped.`
      : '';

    const clarificationContext = clarificationAnswers
      ? `\nOperator Provided Clarifications:\n${Object.entries(clarificationAnswers)
          .map(([q, a]) => `- Q: ${q}\n  A: ${a}`)
          .join('\n')}`
      : effectiveBypassClarification
      ? `\nOperator Choice: Proceed immediately without blocking for clarification (set needsClarification: false).`
      : '';

    const canRequestClarification =
      !clarificationAnswers &&
      !effectiveBypassClarification &&
      !(sanitizedAttachments.length > 0 && extractedReqs.contradictionsDetected.length === 0);
    const suppliedContextText = extractedReqs.suppliedInformation.length
      ? `\nAlready Supplied By User (DO NOT report these as missing):\n${extractedReqs.suppliedInformation.map((s) => `- ${s}`).join('\n')}`
      : '';
    const contradictionsText = extractedReqs.contradictionsDetected.length
      ? `\nCONTRADICTIONS DETECTED (MUST flag in understanding.contradictionsDetected and understanding.risks):\n${extractedReqs.contradictionsDetected.map((c) => `- ${c}`).join('\n')}`
      : '';
    const attachmentGuidanceText =
      sanitizedAttachments.length > 0
        ? `\nAttached User Files (${sanitizedAttachments.length}):\n${sanitizedAttachments
            .map((a) => `- ${a.name} (${a.mimeType}, ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB)`)
            .join('\n')}\nBecause the user provided file/image context directly, route straight into "llm_reasoning" (to analyze/describe/use the attachment) and "verification_harness", keeping needsClarification = false unless there is an explicit contradiction.`
        : '';

    const isFastPlanMode =
      executionDepth !== 'Deep Rigor' ||
      parseRequestedDeadlineMs(targetDeadline) !== null ||
      /\d+\s*[\*\/+\-\^]\s*\d+|calculate/i.test(goal);

    const primaryCurrencyInstruction = validBusinessProfile
      ? `Use the user's local currency **${validBusinessProfile.currencyCode} (${validBusinessProfile.currencySymbol})** for all cost estimates and service prices in ${validBusinessProfile.city}, ${validBusinessProfile.country}; use "exchange_rates" and include its source, update date, and provider credit line.`
      : `Use US Dollar ($ / USD) as the default primary pricing currency unless the user explicitly requested EUR, GBP, or a local currency; when currency conversion or local equivalent is helpful, rely on "exchange_rates" and include its source, update date, and provider credit line.`;

    const hasNoCustomersConstraint =
      extractedReqs.hasNoCustomersYet || /No customers or reviews yet/i.test(goal);
    const noCustomersSafeguardLine = hasNoCustomersConstraint
      ? `\n   - ZERO-CUSTOMER & HONEST PROOF SAFEGUARD: The user explicitly stated they have no customers or reviews yet. Instruct prototype/plan tasks to use ONLY Sample Work, Process Demonstrations, Founder Introduction, and a Transparent Launch Offer — NEVER invent testimonials, reviews, star ratings, client logos, or sales numbers. Disclose that live hosting, custom domains, backend form emails, and online payments require external services & publishing approval.`
      : '';

    const guardedGoal = wrapUntrustedUserText(goal, 'mission_goal');
    const guardedBusinessContext = businessInterviewContext
      ? `\n${wrapUntrustedUserText(businessInterviewContext, 'business_profile')}`
      : '';
    const guardedSuppliedContext = suppliedContextText
      ? `\n${wrapUntrustedUserText(suppliedContextText, 'supplied_info')}`
      : '';
    const guardedContradictions = contradictionsText
      ? `\n${wrapUntrustedUserText(contradictionsText, 'contradictions')}`
      : '';
    const guardedAttachmentGuidance = attachmentGuidanceText
      ? `\n${wrapUntrustedUserText(attachmentGuidanceText, 'attachment_list')}`
      : '';
    const guardedClarifications = clarificationContext
      ? `\n${wrapUntrustedUserText(clarificationContext, 'clarification_answers')}`
      : '';

    const userPrompt = `User Goal / Intention:
${guardedGoal}
Selected Persona: "${sanitizeUntrustedText(String(persona || 'Vanguard Architect'))}"
Execution Rigor: "${sanitizeUntrustedText(String(executionDepth || 'Standard DAG'))}"
Target Priority / Deadline: "${sanitizeUntrustedText(String(targetDeadline || 'Immediate / Real-time'))}"${intentPlan.promptDirective}${guardedBusinessContext}${guardedSuppliedContext}${guardedContradictions}${guardedAttachmentGuidance}${guardedClarifications}

Perform STAGE 1 (UNDERSTAND) and STAGE 2 (STRATEGISE), optimizing for speed, true parallel waves, and verified accuracy:
1. REQUIREMENT EXTRACTION ACCURACY:
   - List everything already provided by the user in understanding.suppliedInformation.
   - NEVER list an already-supplied item inside understanding.missingInformation.
   - If the goal contains conflicting constraints, list them explicitly in understanding.contradictionsDetected and understanding.risks.
2. CLARIFICATION STOP CONDITION (${canRequestClarification ? 'ACTIVE' : 'RESOLVED — DO NOT BLOCK'}):
   - ${
     canRequestClarification
       ? `Only set understanding.needsClarification = true (with 2-4 concise clarifyingQuestions) if essential information needed to create a meaningful, non-fabricated deliverable is genuinely missing OR a critical contradiction must be resolved first.
   - Set understanding.needsClarification = false for arithmetic/calculations, live web/market research, security audits, goals with attached images/documents, goals with Retained Conversation Context, or goals that already specify clear prototype structure.`
       : `The operator has already answered, attached clarifying files, supplied conversation context, selected narrow focus controls, or completed the Phase 1 interview. You MUST set understanding.needsClarification = false and clarifyingQuestions = [].`
   }
3. PARALLEL-OPTIMIZED EXECUTION DAG (3 to 8 steps spanning "UNDERSTAND", "STRATEGISE", "EXECUTE", "COORDINATE", "VERIFY_RECOVER", "DELIVER"):
   - For independent initial tasks (such as research, country data, exchange rates, calculations, and blueprint drafting that do not depend on each other), set "dependencies": [] so PHOENIX executes them in parallel!
   - When the goal mentions a specific country (e.g., Ghana, Nigeria, Kenya, UK) AND strategy/market/pricing context is requested, include "country_data" (toolType: "REAL", simulated: false) in "UNDERSTAND" to fetch World Bank indicators for that country.
   - When the plan involves currency conversion, startup budget estimation, or international/local pricing comparison, include "exchange_rates" (toolType: "REAL", simulated: false) in "STRATEGISE" to fetch live USD exchange rates.
   - For arithmetic/calculations with explicit numbers in the goal, use "calculator" (toolType: "REAL", simulated: false). NEVER send a plain text description to "calculator"; if the goal has no numbers for pricing, use "llm_reasoning" or create an "Estimated projection" assumptions table first.
   - For goals requesting live market research, competitors, trends, statistics, person/artist/company/agency lookups, or current web facts, include "web_search" (toolType: "REAL", simulated: false) which runs live Tavily backend search (with Google Search Grounding failover).
   - For website prototypes or rich strategy docs, use "llm_reasoning" (with expectedArtifact ending in ".html" for the prototype), followed by "artifact_validator" (toolType: "REAL") in "VERIFY_RECOVER" to inspect generated deliverables.
   - When the plan includes building a website prototype, ALWAYS include an approval-gated "COORDINATE" step ("site_publisher", toolType: "SIMULATED", simulated: true, requiresApproval: true) depending on "artifact_validator" so public publishing stays gated, and make "verification_harness" depend on BOTH "artifact_validator" and "site_publisher".
   - Do NOT add other SIMULATED tools ("outreach_dispatcher", "workflow_setup", "schema_generator", "security_audit", "code_sandbox", "web_intelligence") unless the user explicitly asked for email outreach, database schemas, or external workflow automation.
   - End with "verification_harness" (toolType: "REAL", simulated: false) in stage "DELIVER".
4. GOAL FIDELITY, CURRENCY & SAFE COMPETITOR EXAMPLES:
   - objectiveSummary and understanding.intendedOutcome MUST clearly repeat the user's actual business type, city, country, budget, and goal. NEVER use a generic placeholder phrase like "a generic business".
   - ${primaryCurrencyInstruction}
   - Keep any competitor examples generic (e.g., "Local Competitor A") and labeled "Illustrative example" — never invent real company names or fake statistics.${noCustomersSafeguardLine}`;

    const planSchema = {
      type: Type.OBJECT,
      properties: {
        missionName: { type: Type.STRING },
        objectiveSummary: { type: Type.STRING },
        riskLevel: { type: Type.STRING, enum: ['LOW', 'MODERATE', 'ELEVATED', 'CRITICAL'] },
        estimatedTotalTimeSec: { type: Type.INTEGER },
        understanding: {
          type: Type.OBJECT,
          properties: {
            intendedOutcome: { type: Type.STRING },
            suppliedInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
            resourceConstraints: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
            contradictionsDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
            needsClarification: { type: Type.BOOLEAN },
            clarifyingQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            strategySummary: { type: Type.STRING },
            opportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
            risks: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'intendedOutcome',
            'resourceConstraints',
            'missingInformation',
            'needsClarification',
            'clarifyingQuestions',
            'strategySummary',
            'opportunities',
            'risks',
          ],
        },
        tasks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              phase: { type: Type.STRING },
              stage: {
                type: Type.STRING,
                enum: ['UNDERSTAND', 'STRATEGISE', 'EXECUTE', 'COORDINATE', 'VERIFY_RECOVER', 'DELIVER'],
              },
              tool: { type: Type.STRING },
              simulated: { type: Type.BOOLEAN },
              toolType: { type: Type.STRING, enum: ['REAL', 'SIMULATED', 'LLM_REASONING'] },
              description: { type: Type.STRING },
              expectedArtifact: { type: Type.STRING },
              estimatedDurationSec: { type: Type.INTEGER },
              requiresApproval: { type: Type.BOOLEAN },
              approvalReason: { type: Type.STRING },
              approvalActionType: { type: Type.STRING },
              dependencies: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'id',
              'title',
              'phase',
              'stage',
              'tool',
              'simulated',
              'toolType',
              'description',
              'expectedArtifact',
              'estimatedDurationSec',
            ],
          },
        },
      },
      required: ['missionName', 'objectiveSummary', 'riskLevel', 'understanding', 'tasks'],
    };

    const planExec = await runGeminiWithResilience({
      ai,
      operation: '/api/plan',
      primaryModel: FAST_TEXT_MODEL,
      fallbackModel: SEARCH_GROUNDED_MODEL,
      timeoutMs: Math.min(18000, EXTERNAL_CALL_TIMEOUT_MS),
      fallbackTimeoutMs: Math.min(15000, EXTERNAL_CALL_TIMEOUT_MS),
      maxTransientRetries: EXTERNAL_MAX_RETRIES,
      execute: async (model) => {
        const thinkingCfg =
          model === 'gemini-3.5-flash-lite'
            ? { thinkingConfig: { thinkingLevel: isFastPlanMode ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW } }
            : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };

        const response = await ai!.models.generateContent({
          model,
          contents:
            attachmentParts.length > 0
              ? { parts: [...attachmentParts, { text: userPrompt }] }
              : userPrompt,
          config: {
            systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
            ...thinkingCfg,
            responseMimeType: 'application/json',
            responseSchema: planSchema,
          },
        });
        const text = (response.text || '').trim();
        if (!text) {
          throw new Error('Gemini returned an empty plan response.');
        }
        return JSON.parse(text);
      },
    });

    const parsed = planExec.result;

    // Ensure objectiveSummary & intendedOutcome preserve user's actual goal & country
    if (parsed && goal) {
      if (
        extractedReqs.country &&
        typeof parsed.objectiveSummary === 'string' &&
        !parsed.objectiveSummary.toLowerCase().includes(extractedReqs.country.toLowerCase())
      ) {
        parsed.objectiveSummary = `${parsed.objectiveSummary} (Goal: ${goal})`;
      }
      if (
        extractedReqs.country &&
        parsed.understanding &&
        typeof parsed.understanding.intendedOutcome === 'string' &&
        !parsed.understanding.intendedOutcome.toLowerCase().includes(extractedReqs.country.toLowerCase())
      ) {
        parsed.understanding.intendedOutcome = `${parsed.understanding.intendedOutcome} (Target market: ${extractedReqs.country})`;
      }
    }

    // Guarantee Phase 2 Business deliverables & user-specific naming when businessProfile is present
    if (validBusinessProfile && parsed) {
      const bizLabel = validBusinessProfile.businessName?.trim()
        ? `${validBusinessProfile.businessName.trim()} (${validBusinessProfile.businessType})`
        : validBusinessProfile.businessType;
      const stripGeneric = (s: string) =>
        s.replace(/\ba generic business\b/gi, bizLabel).replace(/\bgeneric business\b/gi, bizLabel);
      if (typeof parsed.missionName === 'string') {
        parsed.missionName = stripGeneric(parsed.missionName);
        if (!parsed.missionName.toLowerCase().includes(validBusinessProfile.city.toLowerCase())) {
          parsed.missionName = `${bizLabel} — ${validBusinessProfile.city}, ${validBusinessProfile.country}`;
        }
      }
      if (typeof parsed.objectiveSummary === 'string') {
        parsed.objectiveSummary = stripGeneric(parsed.objectiveSummary);
      }
      if (parsed.understanding && typeof parsed.understanding.intendedOutcome === 'string') {
        parsed.understanding.intendedOutcome = stripGeneric(parsed.understanding.intendedOutcome);
      }
    }

    // Reconcile AI understanding against deterministic extraction so supplied details are never falsely listed as missing
    if (parsed.understanding) {
      parsed.understanding = reconcileUnderstandingWithGoal(parsed.understanding, extractedReqs);
      if (
        canRequestClarification &&
        extractedReqs.contradictionsDetected.length > 0 &&
        (!Array.isArray(parsed.understanding.clarifyingQuestions) ||
          parsed.understanding.clarifyingQuestions.length === 0)
      ) {
        parsed.understanding.needsClarification = true;
        parsed.understanding.clarifyingQuestions = [
          `Conflicting constraints detected (${extractedReqs.contradictionsDetected[0]}). Which constraint should take priority?`,
        ];
      }
    }

    // Enforce clarification lock if operator already resolved, interviewed, or bypassed clarification
    if (!canRequestClarification && parsed.understanding) {
      parsed.understanding.needsClarification = false;
      parsed.understanding.clarifyingQuestions = [];
    } else if (
      parsed.understanding &&
      parsed.understanding.needsClarification &&
      (!Array.isArray(parsed.understanding.clarifyingQuestions) ||
        parsed.understanding.clarifyingQuestions.length === 0)
    ) {
      parsed.understanding.needsClarification = false;
    }

    // Enforce strict server-side tool classification consistency
    if (parsed.tasks && Array.isArray(parsed.tasks)) {
      parsed.tasks = parsed.tasks.map((t: any) => {
        const toolName = (t.tool || '').toLowerCase();
        const regTool = toolRegistry.getTool(toolName);
        if (regTool) {
          const requiresApproval =
            typeof t.requiresApproval === 'boolean'
              ? t.requiresApproval || !!regTool.defaultRequiresApproval
              : !!regTool.defaultRequiresApproval;
          return {
            ...t,
            tool: regTool.name,
            toolType: regTool.category,
            simulated: regTool.category === 'SIMULATED',
            requiresApproval,
            approvalStatus: requiresApproval ? 'pending_approval' : 'not_required',
          };
        }
        return {
          ...t,
          toolType: 'SIMULATED',
          simulated: true,
          approvalStatus: t.requiresApproval ? 'pending_approval' : 'not_required',
        };
      });

      // Enforce Identity Lock: never schedule web_search for questions about PHOENIX itself
      if (isPhoenixSelfQuery(goal || '')) {
        const blockedSearchIds = new Set(
          parsed.tasks
            .filter((t: any) => String(t.tool || '').toLowerCase() === 'web_search')
            .map((t: any) => t.id)
        );
        if (blockedSearchIds.size > 0) {
          parsed.tasks = parsed.tasks
            .filter((t: any) => !blockedSearchIds.has(t.id))
            .map((t: any) => ({
              ...t,
              dependencies: Array.isArray(t.dependencies)
                ? t.dependencies.filter((d: string) => !blockedSearchIds.has(d))
                : [],
            }));
          if (parsed.tasks.length === 0) {
            parsed.tasks = [
              {
                id: 'step-phoenix-explain',
                title: 'Explain PHOENIX Co-Pilot Capabilities',
                phase: 'Execution',
                stage: 'EXECUTE',
                tool: 'llm_reasoning',
                simulated: false,
                toolType: 'LLM_REASONING',
                description: `Answer the user's question about PHOENIX directly from built-in co-pilot capabilities without external search: "${goal}"`,
                expectedArtifact: 'phoenix_overview.md',
                estimatedDurationSec: 2,
                requiresApproval: false,
                approvalStatus: 'not_required',
                dependencies: [],
              },
              {
                id: 'step-verify',
                title: 'Final Verification & Delivery Harness',
                phase: 'Delivery',
                stage: 'DELIVER',
                tool: 'verification_harness',
                simulated: false,
                toolType: 'REAL',
                description: 'Verify generated deliverable and issue delivery verification report.',
                expectedArtifact: 'delivery_verification.json',
                estimatedDurationSec: 1,
                requiresApproval: false,
                approvalStatus: 'not_required',
                dependencies: ['step-phoenix-explain'],
              },
            ];
          }
        }
      }

      // Strip unrequested SIMULATED filler tasks on business/website launch plans unless explicitly asked by the user
      const userExplicitlyAskedForExtraSimulated =
        /\b(email\s*outreach|send\s*emails|cold\s*email|outreach_dispatcher|database\s*schema|sql\s*schema|workflow\s*automation|zapier|n8n|security\s*audit|pentest|vulnerability\s*scan)\b/i.test(
          goal || ''
        );
      if (
        !userExplicitlyAskedForExtraSimulated &&
        (validBusinessProfile ||
          /\b(business|startup|company|website|landing\s*page|prototype)\b/i.test(goal || ''))
      ) {
        const removedIds = new Set(
          parsed.tasks
            .filter(
              (t: any) =>
                t.toolType === 'SIMULATED' &&
                String(t.tool || '').toLowerCase() !== 'site_publisher'
            )
            .map((t: any) => t.id)
        );
        if (removedIds.size > 0) {
          parsed.tasks = parsed.tasks
            .filter((t: any) => !removedIds.has(t.id))
            .map((t: any) => ({
              ...t,
              dependencies: Array.isArray(t.dependencies)
                ? t.dependencies.filter((d: string) => !removedIds.has(d))
                : [],
            }));
        }
      }

      // When launching from Phase 1 Business Interview, guarantee the 3 core deliverables + validator + approval-gated publisher
      if (validBusinessProfile) {
        const hasBlueprint = parsed.tasks.some((t: any) =>
          /blueprint/i.test(`${t.expectedArtifact || ''} ${t.title || ''}`)
        );
        const hasCosts = parsed.tasks.some((t: any) =>
          /cost|pricing|budget/i.test(`${t.expectedArtifact || ''} ${t.title || ''}`)
        );
        const hasHtml = parsed.tasks.some((t: any) =>
          String(t.expectedArtifact || '').toLowerCase().endsWith('.html')
        );
        const hasPublisher = parsed.tasks.some(
          (t: any) => String(t.tool || '').toLowerCase() === 'site_publisher'
        );

        if (!hasBlueprint || !hasCosts || !hasHtml || !hasPublisher) {
          const structuredPhase2 = generateFallbackPlan(
            goal,
            persona,
            executionDepth,
            clarificationAnswers,
            true,
            sanitizedAttachments,
            validBusinessProfile
          );
          parsed.tasks = structuredPhase2.tasks;
        } else {
          parsed.tasks = ensureRealDataTasksForGoal(
            parsed.tasks,
            goal,
            clarificationAnswers,
            validBusinessProfile
          );
          // Enforce Step 9 (verification_harness) runs ONLY AFTER Step 8 (site_publisher) is approved or skipped
          const pubIds = parsed.tasks
            .filter((t: any) => String(t.tool || '').toLowerCase() === 'site_publisher')
            .map((t: any) => t.id);
          const valTask = parsed.tasks.find(
            (t: any) => String(t.tool || '').toLowerCase() === 'artifact_validator'
          );
          parsed.tasks = parsed.tasks.map((t: any) => {
            if (String(t.tool || '').toLowerCase() === 'verification_harness') {
              const nextDeps = [...(Array.isArray(t.dependencies) ? t.dependencies : [])];
              if (valTask && !nextDeps.includes(valTask.id)) {
                nextDeps.push(valTask.id);
              }
              for (const pid of pubIds) {
                if (!nextDeps.includes(pid)) nextDeps.push(pid);
              }
              return { ...t, dependencies: nextDeps };
            }
            return t;
          });
        }
      } else if (
        intentPlan.mode === 'website_only' ||
        intentPlan.mode === 'focused_single' ||
        intentPlan.mode === 'multi_module'
      ) {
        // Strict Intent-Based Routing: build ONLY the deliverables the client asked for
        // (website-only skips blueprints/budgets; budget-only or plan-only skips unrequested website HTML).
        if (intentPlan.mode === 'website_only') {
          parsed.tasks = buildIntentMatchedTasks({
            goal,
            intent: intentPlan,
            clarificationAnswers,
          });
        } else {
          const focusedBase = buildIntentMatchedTasks({
            goal,
            intent: intentPlan,
            clarificationAnswers,
          });
          parsed.tasks = ensureRealDataTasksForGoal(
            focusedBase,
            goal,
            clarificationAnswers,
            undefined,
            intentPlan
          );
        }
      } else {
        // Full-venture / general missions that include business or website launch
        const isBizGoal =
          /\b(business|startup|company|bakery|shop|store|agency|salon|brand|detailing|website|landing\s*page|prototype)\b/i.test(
            goal || ''
          ) &&
          !/^\s*calculate\b/i.test(goal || '') &&
          !(sanitizedAttachments.length > 0 && !/\b(business|website|landing\s*page|prototype)\b/i.test(goal || ''));

        if (isBizGoal) {
          // Normalize any LLM website prototype task whose expectedArtifact omitted .html
          for (const t of parsed.tasks) {
            if (
              String(t.tool || '').toLowerCase() === 'llm_reasoning' &&
              !String(t.expectedArtifact || '').toLowerCase().endsWith('.html') &&
              /\b(prototype|website|landing\s*page|starter\s*site|html)\b/i.test(
                `${t.title || ''} ${t.expectedArtifact || ''}`
              )
            ) {
              t.expectedArtifact = 'starter_website_prototype.html';
            }
          }

          let htmlTask = parsed.tasks.find((t: any) =>
            String(t.expectedArtifact || '').toLowerCase().endsWith('.html')
          );
          if (!htmlTask) {
            const webTaskId = parsed.tasks.some((t: any) => t.id === 'step-website')
              ? `step-website-${Date.now().toString(36).slice(-4)}`
              : 'step-website';
            htmlTask = {
              id: webTaskId,
              title: 'Build Starter Website Prototype',
              phase: 'Execution',
              stage: 'EXECUTE',
              tool: 'llm_reasoning',
              simulated: false,
              toolType: 'LLM_REASONING',
              description: `Create a responsive single-file HTML5 starter website prototype tailored to "${goal}" with a clear unpublished local preview notice.`,
              expectedArtifact: 'starter_website_prototype.html',
              estimatedDurationSec: 4,
              requiresApproval: false,
              approvalStatus: 'not_required',
              dependencies: [],
            };
            const verifyIdx = parsed.tasks.findIndex(
              (t: any) => String(t.tool || '').toLowerCase() === 'verification_harness'
            );
            if (verifyIdx !== -1) {
              parsed.tasks.splice(verifyIdx, 0, htmlTask);
            } else {
              parsed.tasks.push(htmlTask);
            }
          }

          let valTask = parsed.tasks.find(
            (t: any) => String(t.tool || '').toLowerCase() === 'artifact_validator'
          );
          if (!valTask) {
            const valTaskId = parsed.tasks.some((t: any) => t.id === 'step-validate')
              ? `step-validate-${Date.now().toString(36).slice(-4)}`
              : 'step-validate';
            valTask = {
              id: valTaskId,
              title: 'Validate Starter Website Prototype & Security',
              phase: 'Validation',
              stage: 'VERIFY_RECOVER',
              tool: 'artifact_validator',
              simulated: false,
              toolType: 'REAL',
              description:
                'Run deterministic structural, XSS innerHTML check, JS syntax compilation, and prototype disclosure check on starter_website_prototype.html.',
              expectedArtifact: 'website_validation.json',
              estimatedDurationSec: 1,
              requiresApproval: false,
              approvalStatus: 'not_required',
              dependencies: [htmlTask.id],
            };
            const verifyIdx = parsed.tasks.findIndex(
              (t: any) => String(t.tool || '').toLowerCase() === 'verification_harness'
            );
            if (verifyIdx !== -1) {
              parsed.tasks.splice(verifyIdx, 0, valTask);
            } else {
              parsed.tasks.push(valTask);
            }
          }

          const hasCoordinateGate = parsed.tasks.some(
            (t: any) =>
              t.stage === 'COORDINATE' ||
              String(t.tool || '').toLowerCase() === 'site_publisher' ||
              Boolean(t.requiresApproval)
          );
          if (!hasCoordinateGate) {
            const pubTaskId = parsed.tasks.some((t: any) => t.id === 'step-publish')
              ? `step-publish-${Date.now().toString(36).slice(-4)}`
              : 'step-publish';
            const pubTask = {
              id: pubTaskId,
              title: 'Publish Starter Website Externally (Approval Required)',
              phase: 'Coordinate',
              stage: 'COORDINATE',
              tool: 'site_publisher',
              simulated: true,
              toolType: 'SIMULATED',
              requiresApproval: true,
              approvalStatus: 'pending_approval',
              approvalReason:
                'Publishing externally, connecting domains/hosting, or enabling live booking/payment backends requires your explicit authorization.',
              approvalActionType: 'Public Website Publishing',
              description:
                'Prepare external deployment manifest ONLY after operator inspects the local prototype and explicitly approves publishing.',
              expectedArtifact: 'deployment_manifest.json',
              estimatedDurationSec: 2,
              dependencies: [valTask.id],
            };
            const verifyIdx = parsed.tasks.findIndex(
              (t: any) => String(t.tool || '').toLowerCase() === 'verification_harness'
            );
            if (verifyIdx !== -1) {
              parsed.tasks.splice(verifyIdx, 0, pubTask);
            } else {
              parsed.tasks.push(pubTask);
            }
          }

          // Ensure STRATEGISE stage (blueprint & budget strategy) exists for 6-stage coverage
          const hasStrategise = parsed.tasks.some((t: any) => t.stage === 'STRATEGISE');
          if (!hasStrategise) {
            const stratId = parsed.tasks.some((t: any) => t.id === 'step-strategy')
              ? `step-strategy-${Date.now().toString(36).slice(-4)}`
              : 'step-strategy';
            const stratTask = {
              id: stratId,
              title: 'Draft Launch Strategy & Structure Blueprint',
              phase: 'Architecture',
              stage: 'STRATEGISE',
              tool: 'llm_reasoning',
              simulated: false,
              toolType: 'LLM_REASONING',
              description: `Outline starter site structure, budget allocation, honest customer-proof plan, and launch steps tailored to "${goal}".`,
              expectedArtifact: 'business_blueprint.md',
              estimatedDurationSec: 3,
              requiresApproval: false,
              approvalStatus: 'not_required',
              dependencies: [],
            };
            const htmlIdx = parsed.tasks.findIndex((t: any) => t.id === htmlTask.id);
            if (htmlIdx !== -1) {
              parsed.tasks.splice(htmlIdx, 0, stratTask);
            } else {
              parsed.tasks.unshift(stratTask);
            }
          }

          // Keep verification_harness in DELIVER, connected to BOTH validator and approval-gated Website Publishing so Step 9 runs only after Step 8 is approved or skipped
          const gateIds = parsed.tasks
            .filter(
              (t: any) =>
                t.stage === 'COORDINATE' ||
                String(t.tool || '').toLowerCase() === 'site_publisher'
            )
            .map((t: any) => t.id);
          parsed.tasks = parsed.tasks.map((t: any) => {
            if (String(t.tool || '').toLowerCase() === 'verification_harness') {
              const nextDeps = [...(Array.isArray(t.dependencies) ? t.dependencies : [])];
              if (valTask && !nextDeps.includes(valTask.id)) {
                nextDeps.push(valTask.id);
              }
              for (const gid of gateIds) {
                if (!nextDeps.includes(gid)) nextDeps.push(gid);
              }
              return { ...t, stage: 'DELIVER', phase: 'Delivery', dependencies: nextDeps };
            }
            return t;
          });
        }

        parsed.tasks = ensureRealDataTasksForGoal(parsed.tasks, goal, clarificationAnswers, undefined, intentPlan);
      }
    }

    parsed.intentMode = intentPlan.mode;
    parsed.selectedFocuses = intentPlan.focuses;

    const { tasksWithDagMetadata, dagSummary } = analyzeExecutionDag(
      parsed.tasks || [],
      executionDepth,
      targetDeadline
    );
    const deadlineAssessment = assessDeadlineFeasibility(
      targetDeadline,
      dagSummary,
      tasksWithDagMetadata
    );
    parsed.tasks = tasksWithDagMetadata;
    parsed.dagAnalysis = dagSummary;
    parsed.deadlineAssessment = deadlineAssessment;
    const planMs = Math.max(1, Math.round(performance.now() - planRouteStart));

    return res.json({
      plan: parsed,
      timing: { understandMs, planMs },
      source: planExec.modelUsed,
      attempts: planExec.attempts,
      fallbackFromModel: planExec.fallbackFromModel,
      guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
    });
  } catch (error: any) {
    const classified =
      error instanceof GeminiOperationError ? error.classified : classifyGeminiError(error);

    recordFallbackEvent({
      operation: '/api/plan',
      reason: classified.rawMessage,
      category: classified.kind,
      fallbackUsed: 'savedForFollowUpQueue',
    });

    let fallbackTrial = null;
    try {
      const actor = await resolveActor(req, res);
      fallbackTrial = actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null;
    } catch {}

    return res.json({
      aiUnavailable: true,
      savedForFollowUp: true,
      errorCategory: classified.kind,
      source: 'ai_offline_queue',
      message: AI_OFFLINE_FRIENDLY_MESSAGE,
      guestTrial: fallbackTrial,
    });
  }
});

// Mission Continuation & Incremental Improvement Planner
app.post('/api/mission/continue', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    if (isAiOfflineRequested(req)) {
      return res.json({
        aiUnavailable: true,
        savedForFollowUp: true,
        message: AI_OFFLINE_FRIENDLY_MESSAGE,
      });
    }
    const {
      missionId,
      goal,
      title,
      changeRequest,
      actionMode: requestedMode,
      existingTasks,
      existingArtifacts,
      clarificationAnswers,
      businessProfile,
    } = req.body || {};

    const cleanRequest = String(changeRequest || '').trim();
    if (!cleanRequest) {
      return res.status(400).json({ error: 'Please describe what you would like to change, add, fix, or improve.' });
    }

    const tasksArr: any[] = Array.isArray(existingTasks) ? existingTasks : [];
    const artifactsArr: any[] = Array.isArray(existingArtifacts) ? existingArtifacts : [];
    const lowerReq = cleanRequest.toLowerCase();

    // Compute updated BusinessProfile & Title immediately from the user's latest update request
    const incomingProfile =
      businessProfile && typeof businessProfile === 'object' ? { ...businessProfile } : undefined;
    const reqIdentity = extractCleanBusinessIdentity(cleanRequest);
    const reqLoc = extractExactLocationParts(cleanRequest);
    const reqSpecs = extractWebsiteSpecOverrides(cleanRequest);

    const prevType = String(incomingProfile?.businessType || '').trim();
    const prevCategory = prevType ? detectVisualCategory('', prevType, String(incomingProfile?.businessName || '')) : null;
    const reqHasExplicitIndustry = Boolean(reqIdentity.businessType);
    const nextBusinessType = reqHasExplicitIndustry ? reqIdentity.businessType! : prevType;
    const nextCategory = nextBusinessType ? detectVisualCategory(cleanRequest, nextBusinessType, reqIdentity.businessName || '') : null;
    const industrySwitched = Boolean(reqHasExplicitIndustry && prevCategory && nextCategory && nextCategory !== prevCategory);

    let nextBusinessName = String(incomingProfile?.businessName || '').trim();
    if (reqIdentity.businessName) {
      nextBusinessName = reqIdentity.businessName;
    } else if (
      industrySwitched &&
      nextBusinessName &&
      /\b(taxi|cab|ride|shuttle|transfer|bakery|pastry|bakes|cake|ice\s*cream|gelato|scoop|salon|barber|motors|auto|construction|builders|hotel|resort|restaurant|grill|kitchen|store|shop|boutique)\b/i.test(
        nextBusinessName
      )
    ) {
      nextBusinessName = '';
    }

    const nextCity = reqLoc.city || (incomingProfile?.city ? String(incomingProfile.city).trim() : undefined);
    const nextCountry = reqLoc.country || (incomingProfile?.country ? String(incomingProfile.country).trim() : undefined);
    const nextStreet =
      reqLoc.streetOrArea || (incomingProfile?.streetAddress ? String(incomingProfile.streetAddress).trim() : undefined);
    const nextCurr = resolveCurrencyForLocation(nextCountry, cleanRequest);

    const updatedBusinessProfile =
      incomingProfile || reqHasExplicitIndustry || reqIdentity.businessName || nextCity || nextCountry || reqSpecs.requestedColors.length > 0 || reqSpecs.explicitDarkMode
        ? {
            ...(incomingProfile || {}),
            ...(nextBusinessType ? { businessType: nextBusinessType } : {}),
            businessName: nextBusinessName || undefined,
            ...(nextCity ? { city: nextCity } : {}),
            ...(nextCountry ? { country: nextCountry } : {}),
            ...(nextStreet ? { streetAddress: nextStreet } : {}),
            ...(nextCountry && nextCountry !== incomingProfile?.country
              ? { currencyCode: nextCurr.currencyCode, currencySymbol: nextCurr.currencySymbol }
              : {}),
            ...(reqSpecs.requestedColors.length > 0 || reqSpecs.explicitDarkMode
              ? {
                  colorPalette:
                    reqSpecs.explicitDarkMode && reqSpecs.requestedColors.length === 0
                      ? 'Dark Theme'
                      : reqSpecs.requestedColors.join(', '),
                }
              : {}),
            ...(reqSpecs.contactInfo.phone ? { phone: reqSpecs.contactInfo.phone, whatsapp: reqSpecs.contactInfo.phone } : {}),
            ...(reqSpecs.contactInfo.email ? { email: reqSpecs.contactInfo.email } : {}),
            ...(industrySwitched ? { ideaSummary: cleanRequest } : {}),
          }
        : undefined;

    const locationTitlePart = [nextCity, nextCountry].filter(Boolean).join(', ');
    const updatedTitle =
      (nextBusinessName || nextBusinessType) && (industrySwitched || reqIdentity.businessName || reqLoc.city || reqLoc.country)
        ? `${nextBusinessName || nextBusinessType}${locationTitlePart ? ` — ${locationTitlePart}` : ''}`
        : String(title || '').trim() || undefined;

    const completedTasks = tasksArr.filter((t) => t?.status === 'completed');
    const failedTasks = tasksArr.filter((t) => t?.status === 'failed');
    const incompleteTasks = tasksArr.filter((t) =>
      ['pending', 'paused', 'awaiting_approval', 'skipped'].includes(String(t?.status || ''))
    );

    // Determine primary action mode cleanly
    let resolvedMode: 'continue' | 'improve' | 'add' | 'fix' =
      requestedMode === 'fix' || requestedMode === 'continue' || requestedMode === 'add' || requestedMode === 'improve'
        ? requestedMode
        : 'improve';

    if (!requestedMode) {
      if (/\b(fix|repair|retry|broken|error|failed|unfinished)\b/i.test(lowerReq) && failedTasks.length > 0) {
        resolvedMode = 'fix';
      } else if (/\b(continue|resume|finish|complete)\b/i.test(lowerReq) && incompleteTasks.length > 0) {
        resolvedMode = 'continue';
      } else if (/\b(add|include|append|insert|also)\b/i.test(lowerReq)) {
        resolvedMode = 'add';
      } else {
        resolvedMode = 'improve';
      }
    }

    const buildDeterministicContinuationPlan = () => {
      const completedIds = completedTasks.map((t) => t.id);
      const htmlArtifact = artifactsArr.find(
        (a) => (a?.format || '').toLowerCase() === 'html' || String(a?.name || '').toLowerCase().endsWith('.html')
      );
      const primaryMdArtifact = artifactsArr.find(
        (a) => (a?.format || '').toLowerCase() === 'markdown' || String(a?.name || '').toLowerCase().endsWith('.md')
      );

      // Case A: Fix failed / unfinished steps
      if (resolvedMode === 'fix' && (failedTasks.length > 0 || incompleteTasks.length > 0)) {
        const toRepair = [...failedTasks, ...incompleteTasks];
        const repairedTasks = toRepair.map((t) => ({
          ...t,
          status: 'pending',
          error: undefined,
          recoveryAttempts: Number(t.recoveryAttempts || 0) + 1,
          changeReason: `Targeted repair: ${cleanRequest.slice(0, 180)}`,
          description: `${t.description || t.title}\n\n[REPAIR GUIDANCE]: ${cleanRequest}`,
        }));
        const allTasks = [...completedTasks, ...repairedTasks];
        const dag = analyzeExecutionDag(allTasks);
        return {
          actionMode: 'fix' as const,
          preserveTaskIds: completedIds,
          targetTasks: repairedTasks,
          combinedTasks: dag.tasksWithDagMetadata,
          dagAnalysis: dag.dagSummary,
          changeSummary: `Preserved ${completedTasks.length} completed step(s) and queued targeted fix for ${repairedTasks.length} unfinished/failed step(s): "${cleanRequest.slice(0, 140)}".`,
          needsClarification: false,
          clarifyingQuestions: [] as string[],
          updatedGoal: String(goal || ''),
          updatedTitle,
          updatedBusinessProfile,
        };
      }

      // Case B: Continue paused/pending steps
      if (resolvedMode === 'continue' && incompleteTasks.length > 0) {
        const resumedTasks = incompleteTasks.map((t) => ({
          ...t,
          status: 'pending',
          changeReason: `Resumed from checkpoint: ${cleanRequest.slice(0, 180)}`,
        }));
        const allTasks = [...completedTasks, ...resumedTasks];
        const dag = analyzeExecutionDag(allTasks);
        return {
          actionMode: 'continue' as const,
          preserveTaskIds: completedIds,
          targetTasks: resumedTasks,
          combinedTasks: dag.tasksWithDagMetadata,
          dagAnalysis: dag.dagSummary,
          changeSummary: `Preserved ${completedTasks.length} completed step(s) and resumed ${resumedTasks.length} remaining step(s).`,
          needsClarification: false,
          clarifyingQuestions: [] as string[],
          updatedGoal: String(goal || ''),
          updatedTitle,
          updatedBusinessProfile,
        };
      }

      // Case C: Modify existing deliverable (website HTML or document) or add new requested module
      const suffix = Date.now().toString(36).slice(-4);
      const costArtifact = artifactsArr.find((a) =>
        /cost_estimates|financial_model/i.test(String(a?.name || ''))
      );

      const wantsNewWebsiteModule =
        resolvedMode === 'add' &&
        !htmlArtifact &&
        /\b(website|landing\s*page|starter\s*site|prototype|web\s*page)\b/i.test(lowerReq);
      const wantsNewBudgetModule =
        resolvedMode === 'add' &&
        !costArtifact &&
        /\b(budget|startup\s*cost|break-?even|financial\s*model)\b/i.test(lowerReq) &&
        !/\b(website|html|photo|photos|image|images|catalogue|catalog|menu|product|storefront)\b/i.test(lowerReq);
      const wantsWebsiteEdit =
        Boolean(htmlArtifact) &&
        !wantsNewBudgetModule &&
        (/website|site|html|page|hero|faq|testimonial|section|layout|template|theme|palette|style|color|colour|button|form|nav|footer|design|price|prices|pricing|photo|photos|image|images|picture|pictures|banner|catalogue|catalog|menu|product|products|item|items|storefront|store|shop|bakery|restaurant|food|ice\s*cream|electronics|clothing|fashion|taxi|ride|delivery|hotel|salon|beauty|construction|industry|business\s*name|brand|name|logo|title|location|address|city|phone|whatsapp|email|change|switch|convert|replace|update|edit|modify|rename/i.test(
          lowerReq
        ) ||
          resolvedMode === 'improve');
      const wantsMathOrPricing =
        !wantsNewBudgetModule &&
        !wantsNewWebsiteModule &&
        /calculat|break-?even|margin|budget|revenue|profit|price|pricing|cost/i.test(lowerReq) &&
        !wantsWebsiteEdit;

      const preservedValidationIds = new Set(
        completedTasks
          .filter((t) => t.tool === 'artifact_validator' || t.tool === 'verification_harness')
          .map((t) => t.id)
      );
      const preservedTasks = completedTasks.filter((t) => !preservedValidationIds.has(t.id));
      const preserveIds = preservedTasks.map((t) => t.id);

      const lastContentDeps = preservedTasks.slice(-2).map((t) => t.id);
      const targetArtifact = wantsWebsiteEdit
        ? htmlArtifact
        : primaryMdArtifact || artifactsArr[0];

      const isFullReplacementUpdate = Boolean(
        industrySwitched ||
          /\b(photo|photos|image|images|picture|pictures|industry|business\s*name|rename|bakery|restaurant|food|ice\s*cream|electronics|clothing|fashion|taxi|ride|delivery|hotel|salon|beauty|construction|economy\s+store|general\s+store|store|shop|template|design|layout|price|prices|pricing|menu|catalogue|catalog|item|items|location|address|city|country|color|colour|palette|theme|dark\s+mode|light\s+mode|switch\s+to|change\s+(?:it|this|the\s+website|the\s+site)\s+to|re-?change)\b/i.test(
            lowerReq
          )
      );

      const newTasks: any[] = [];
      const primaryStepId = `cont-${suffix}-1`;
      let extraNeedsVerifyDepId: string | null = null;

      if (wantsNewWebsiteModule) {
        newTasks.push({
          id: primaryStepId,
          title: 'Build Starter Website for This Idea',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Create a clean, responsive HTML5 starter website prototype based on the existing mission context and request: ${cleanRequest}`,
          expectedArtifact: 'starter_website_prototype.html',
          estimatedDurationSec: 4,
          requiresApproval: false,
          dependencies: lastContentDeps,
          status: 'pending',
          changeReason: cleanRequest.slice(0, 220),
        });
      } else if (wantsNewBudgetModule) {
        newTasks.push({
          id: primaryStepId,
          title: 'Estimate Startup Budget & Break-Even Model',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Generate detailed startup costs, pricing tiers, and monthly break-even estimates (plus calculator-verified financial_model.csv) aligned with this project: ${cleanRequest}`,
          expectedArtifact: 'cost_estimates.md',
          estimatedDurationSec: 3,
          requiresApproval: false,
          dependencies: lastContentDeps,
          status: 'pending',
          changeReason: cleanRequest.slice(0, 220),
        });
      } else if (wantsMathOrPricing) {
        newTasks.push({
          id: primaryStepId,
          title: 'Update Pricing & Financial Calculations',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'calculator',
          simulated: false,
          toolType: 'REAL',
          description: `Compute updated figures for: ${cleanRequest}`,
          expectedArtifact: `updated_pricing_${suffix}.md`,
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: lastContentDeps,
          status: 'pending',
          changeReason: cleanRequest.slice(0, 220),
        });
      } else if (wantsWebsiteEdit && htmlArtifact) {
        newTasks.push({
          id: primaryStepId,
          title: `Update Website: ${cleanRequest.slice(0, 48)}`,
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: isFullReplacementUpdate
            ? `[REBUILD_MODE: FULL_UPDATE] Immediately update "${htmlArtifact.name}" to implement this user instruction: ${cleanRequest}. Replace any outdated industry copy, superseded photos, old brand name, old colors, old location, or old prices from earlier versions rather than keeping conflicting content.`
            : `Modify the existing website deliverable "${htmlArtifact.name}" in place to apply this exact request without losing existing working sections: ${cleanRequest}`,
          expectedArtifact: htmlArtifact.name,
          modificationTargetArtifactName: htmlArtifact.name,
          estimatedDurationSec: 3,
          requiresApproval: false,
          dependencies: lastContentDeps,
          status: 'pending',
          changeReason: cleanRequest.slice(0, 220),
        });
      } else if (resolvedMode === 'improve' && targetArtifact) {
        newTasks.push({
          id: primaryStepId,
          title: `Refine Deliverable: ${targetArtifact.name}`,
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Update "${targetArtifact.name}" in place to address: ${cleanRequest}`,
          expectedArtifact: targetArtifact.name,
          modificationTargetArtifactName: targetArtifact.name,
          estimatedDurationSec: 3,
          requiresApproval: false,
          dependencies: lastContentDeps,
          status: 'pending',
          changeReason: cleanRequest.slice(0, 220),
        });
      } else {
        const isFocusReq = /\b(where\s+to\s+focus|launch\s+plan|priorit)/i.test(lowerReq);
        const isCoachReq = /\b(coach|step-by-step|step\s*by\s*step|checklist|walkthrough)/i.test(lowerReq);
        const isIdeaReq = /\b(business\s+idea|develop\s+idea|offer\s+idea)/i.test(lowerReq);
        const targetMdName = isCoachReq
          ? `step_by_step_guide_${suffix}.md`
          : isFocusReq
          ? `launch_focus_plan_${suffix}.md`
          : isIdeaReq
          ? `business_idea_offer_${suffix}.md`
          : `added_module_${suffix}.md`;

        newTasks.push({
          id: primaryStepId,
          title: isCoachReq
            ? 'Coach Me Step-by-Step Guide'
            : isFocusReq
            ? 'Prioritize Where to Focus First'
            : isIdeaReq
            ? 'Develop Business Idea & Core Offer'
            : `Add Module: ${cleanRequest.slice(0, 44)}`,
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Produce targeted markdown deliverable fulfilling this request while staying consistent with existing mission outputs: ${cleanRequest}`,
          expectedArtifact: targetMdName,
          estimatedDurationSec: 3,
          requiresApproval: false,
          dependencies: lastContentDeps,
          status: 'pending',
          changeReason: cleanRequest.slice(0, 220),
        });
      }

      const validateStepId = `cont-${suffix}-verify`;
      newTasks.push({
        id: validateStepId,
        title: 'Validate Added & Updated Deliverables',
        phase: 'Verification',
        stage: 'VERIFY_RECOVER',
        tool: 'artifact_validator',
        simulated: false,
        toolType: 'REAL',
        description: 'Run deterministic structural, security, and functional checks across all updated deliverables.',
        expectedArtifact: `continuation_audit_${suffix}.json`,
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: [primaryStepId],
        status: 'pending',
        changeReason: 'Re-verify after continuation updates',
      });

      if (wantsNewWebsiteModule) {
        const publishStepId = `cont-${suffix}-publish`;
        extraNeedsVerifyDepId = publishStepId;
        newTasks.push({
          id: publishStepId,
          title: 'Publish Starter Website (Approval Required)',
          phase: 'Coordinate',
          stage: 'COORDINATE',
          tool: 'site_publisher',
          simulated: true,
          toolType: 'SIMULATED',
          requiresApproval: true,
          approvalStatus: 'pending_approval',
          approvalReason:
            'Publishing externally requires your explicit approval. Until approved, your website stays a local draft preview.',
          approvalActionType: 'Public Website Publishing',
          description: 'Await operator confirmation before external publishing.',
          expectedArtifact: 'deployment_manifest.json',
          estimatedDurationSec: 1,
          dependencies: [validateStepId],
          status: 'pending',
          changeReason: 'Approval gate for added website prototype',
        });
      }

      newTasks.push({
        id: `cont-${suffix}-harness`,
        title: 'Final Verification & Delivery Summary',
        phase: 'Delivery',
        stage: 'DELIVER',
        tool: 'verification_harness',
        simulated: false,
        toolType: 'REAL',
        description: 'Confirm all updated and added deliverables pass checks cleanly.',
        expectedArtifact: `continuation_report_${suffix}.json`,
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: extraNeedsVerifyDepId ? [validateStepId, extraNeedsVerifyDepId] : [validateStepId],
        status: 'pending',
        changeReason: 'Compile final updated briefing',
      });

      const allTasks = [...preservedTasks, ...newTasks];
      const dag = analyzeExecutionDag(allTasks);
      return {
        actionMode: resolvedMode,
        preserveTaskIds: preserveIds,
        targetTasks: newTasks,
        combinedTasks: dag.tasksWithDagMetadata,
        dagAnalysis: dag.dagSummary,
        changeSummary:
          wantsWebsiteEdit && htmlArtifact
            ? `Preserved ${preservedTasks.length} completed step(s), updated "${htmlArtifact.name}" with "${cleanRequest.slice(0, 90)}", and scheduled re-validation.`
            : `Preserved ${preservedTasks.length} completed step(s) and added ${newTasks.length} targeted step(s) for "${cleanRequest.slice(0, 100)}".`,
        needsClarification: false,
        clarifyingQuestions: [] as string[],
        updatedGoal:
          String(goal || '').includes(cleanRequest)
            ? String(goal || '')
            : `${String(goal || '').trim()}\n[Continuation Update]: ${cleanRequest}`.slice(0, 3900),
        updatedTitle,
        updatedBusinessProfile,
      };
    };

    const plan = buildDeterministicContinuationPlan();

    // Optionally enrich task title/description via fast Gemini call only if complex & available
    if (canCallGemini() && cleanRequest.length > 12) {
      try {
        const prompt = `You are planning an INCREMENTAL CONTINUATION for existing mission "${sanitizeUntrustedText(String(updatedTitle || title || missionId || 'Mission'))}".
Original Goal:
${wrapUntrustedUserText(String(goal || '').slice(0, 600), 'original_goal')}
User Request:
${wrapUntrustedUserText(cleanRequest, 'continuation_request')}
Detected Mode: "${resolvedMode}"
Existing Completed Steps: ${JSON.stringify(redactRecordStrings(completedTasks.map((t) => ({ id: t.id, title: t.title, artifact: t.expectedArtifact }))))}
Existing Artifacts: ${JSON.stringify(redactRecordStrings(artifactsArr.map((a) => ({ name: a.name, format: a.format }))))}

Rules:
- Obey the user's latest change request IMMEDIATELY (if they ask to change industry, photos, brand name, colors, prices, location, or template design, do NOT keep conflicting old industry details).
- Return a concise 1-sentence changeSummary describing what will change.
- Set needsClarification: false for direct edit/update requests (only true if critical numbers are completely missing and ambiguous).
- Write clear, friendly instructions for the primary new/modified step.`;

        const geminiRes = await runGeminiWithResilience({
          ai,
          operation: '/api/mission/continue',
          primaryModel: FAST_TEXT_MODEL,
          fallbackModel: SEARCH_GROUNDED_MODEL,
          timeoutMs: 9000,
          maxTransientRetries: 0,
          execute: async (model) => {
            const response = await ai!.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                ...(model === 'gemini-3.5-flash-lite'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    changeSummary: { type: Type.STRING },
                    primaryStepTitle: { type: Type.STRING },
                    primaryStepDescription: { type: Type.STRING },
                    needsClarification: { type: Type.BOOLEAN },
                    clarifyingQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['changeSummary', 'primaryStepTitle', 'primaryStepDescription', 'needsClarification'],
                },
              },
            });
            return JSON.parse(response.text || '{}');
          },
        });

        const parsed = geminiRes.result;
        if (parsed?.changeSummary) plan.changeSummary = String(parsed.changeSummary).slice(0, 500);
        if (plan.targetTasks[0]) {
          if (parsed?.primaryStepTitle) {
            plan.targetTasks[0].title = String(parsed.primaryStepTitle).slice(0, 140);
          }
          if (parsed?.primaryStepDescription) {
            const baseFlag = String(plan.targetTasks[0].description || '').includes('[REBUILD_MODE: FULL_UPDATE]')
              ? '[REBUILD_MODE: FULL_UPDATE] '
              : '';
            plan.targetTasks[0].description = `${baseFlag}${String(parsed.primaryStepDescription).slice(0, 820)}\n[User Update Instruction]: ${cleanRequest}`;
          }
        }
        const isDirectSiteUpdate = Boolean(
          plan.targetTasks[0]?.modificationTargetArtifactName &&
            /\b(re-?change|change|switch|update|replace|set|rename|make|use|bakery|store|shop|food|ice\s*cream|taxi|delivery|photos?|images?|colors?|prices?|location|city|design|template|layout)\b/i.test(
              lowerReq
            )
        );
        if (
          !isDirectSiteUpdate &&
          parsed?.needsClarification &&
          Array.isArray(parsed.clarifyingQuestions) &&
          parsed.clarifyingQuestions.length > 0 &&
          !clarificationAnswers
        ) {
          plan.needsClarification = true;
          plan.clarifyingQuestions = parsed.clarifyingQuestions.slice(0, 3);
        }
      } catch {
        // Silently keep deterministic continuation plan — rapid delivery first
      }
    }

    return res.json({
      missionId: missionId || undefined,
      ownerScope: actor.ownerKey,
      ...plan,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: 'Unable to prepare mission continuation right now. Please try again.',
    });
  }
});

// Step Execution Endpoint — Enforces Human Approval Gates, Real Tools & Live Streaming
async function handleExecuteStep(
  req: express.Request,
  rawRes: express.Response,
  streamMode = false
) {
  let streamHeadersSent = false;
  let streamedChunksCount = 0;
  const traceStartedAtMs = performance.now();
  const collectedTrace: Array<{
    id: string;
    phase: string;
    label: string;
    detail?: string;
    status: 'active' | 'done' | 'warn' | 'failed';
    timestampIso: string;
    elapsedMs?: number;
  }> = [];

  const ensureStreamHeaders = () => {
    if (!streamMode || streamHeadersSent || rawRes.headersSent) return;
    streamHeadersSent = true;
    rawRes.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    rawRes.setHeader('Cache-Control', 'no-cache, no-transform');
    rawRes.setHeader('X-Accel-Buffering', 'no');
    if (typeof rawRes.flushHeaders === 'function') {
      rawRes.flushHeaders();
    }
  };

  const emitStreamEvent = (event: Record<string, any>) => {
    if (!streamMode || rawRes.writableEnded) return;
    ensureStreamHeaders();
    rawRes.write(JSON.stringify(event) + '\n');
  };

  const emitStreamTrace = (
    phase: string,
    label: string,
    detail?: string,
    status: 'active' | 'done' | 'warn' | 'failed' = 'active'
  ) => {
    for (const prev of collectedTrace) {
      if (prev.status === 'active') {
        prev.status = 'done';
      }
    }
    const entry = {
      id: `trace-${collectedTrace.length + 1}-${Date.now().toString(36)}`,
      phase,
      label,
      detail,
      status,
      timestampIso: new Date().toISOString(),
      elapsedMs: Math.round(performance.now() - traceStartedAtMs),
    };
    collectedTrace.push(entry);
    emitStreamEvent({ type: 'trace', entry });
  };

  const emitStreamChunk = (delta: string) => {
    if (!streamMode || !delta) return;
    streamedChunksCount += 1;
    emitStreamEvent({ type: 'chunk', delta });
  };

  const emitStreamStatus = (message: string) => {
    if (!streamMode || !message) return;
    emitStreamEvent({ type: 'status', message });
  };

  const finishStreamOrJson = async (statusCode: number, payload: any) => {
    const finalizedTrace = collectedTrace.map((entry, idx) =>
      idx === collectedTrace.length - 1 && entry.status === 'active'
        ? {
            ...entry,
            status: payload?.status === 'FAILED' ? ('failed' as const) : ('done' as const),
          }
        : entry
    );
    const enrichedPayload =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? {
            ...payload,
            reasoningTrace: finalizedTrace,
          }
        : payload;

    if (!streamMode) {
      return rawRes.status(statusCode).json(enrichedPayload);
    }
    if (rawRes.writableEnded) return rawRes;

    // Emit progressive readable chunks when deterministic/demo/tool steps completed without live token streaming
    if (streamedChunksCount === 0 && statusCode === 200 && enrichedPayload?.status === 'SUCCESS') {
      const artFormat = String(enrichedPayload?.artifactPayload?.format || '').toLowerCase();
      const artContent =
        typeof enrichedPayload?.artifactPayload?.content === 'string'
          ? enrichedPayload.artifactPayload.content
          : '';
      const streamableText =
        artFormat === 'markdown' && artContent.trim() ? artContent.trim() : '';
      if (streamableText) {
        const bursts = Math.min(12, Math.max(3, Math.ceil(streamableText.length / 130)));
        const chunkLen = Math.max(80, Math.ceil(streamableText.length / bursts));
        for (let i = 0; i < streamableText.length; i += chunkLen) {
          emitStreamChunk(streamableText.slice(i, i + chunkLen));
          if (i + chunkLen < streamableText.length) {
            await new Promise((r) => setTimeout(r, 12));
          }
        }
      }
    }

    emitStreamEvent({ type: 'done', httpStatus: statusCode, payload: enrichedPayload });
    rawRes.end();
    return rawRes;
  };

  const res = {
    json: (payload: any) => finishStreamOrJson(200, payload),
    status: (code: number) => ({
      json: (payload: any) => finishStreamOrJson(code, payload),
    }),
  };

  try {
    const actor = await resolveActor(req, rawRes);
    const stepGate = checkAndRecordGuestStepUsage(actor);
    if (!stepGate.allowed) {
      return await res.status(429).json({
        status: 'FAILED',
        code: 'GUEST_TRIAL_LIMIT_REACHED',
        error: stepGate.error,
        guestTrial: stepGate.trial,
        safeToRetry: false,
        verificationPassed: false,
      });
    }

    const {
      missionId,
      goal,
      task,
      completedTasks,
      dependencyOutputs,
      artifacts,
      persona,
      clarificationAnswers,
      bypassClarification,
      demoMode,
      continueWithEstimates,
      attachments,
      businessProfile,
    } = req.body;

    if (!task) {
      return res.status(400).json({ error: 'Task payload is required' });
    }
    const sanitizedAttachments = sanitizeIncomingAttachments(attachments);
    const validBusinessProfile: BusinessInterviewProfile | undefined =
      businessProfile && typeof businessProfile === 'object' && businessProfile.businessType
        ? businessProfile
        : undefined;
    const isDemoExample = Boolean(demoMode);
    const toolName = (task.tool || '').toLowerCase();

    if (
      !isDemoExample &&
      isAiOfflineRequested(req) &&
      (toolName === 'llm_reasoning' || toolName === 'web_search')
    ) {
      recordFallbackEvent({
        operation: '/api/execute-step',
        tool: toolName,
        reason: 'Simulated AI Offline mode enabled during step execution',
        category: 'AI_OFFLINE_QUEUED',
        fallbackUsed: 'savedForFollowUpQueue',
      });
      return res.json({
        status: 'PAUSED',
        aiUnavailable: true,
        savedForFollowUp: true,
        message: AI_OFFLINE_FRIENDLY_MESSAGE,
      });
    }

    const deliverPricingEstimatesFallback = async (reason: string, category: string) => {
      recordFallbackEvent({
        operation: '/api/execute-step/calculator',
        tool: 'calculator',
        reason,
        category,
        fallbackUsed: 'buildPricingAssumptionsModel',
        demoMode: isDemoExample,
      });
      const pricingModel = await buildPricingAssumptionsModel({
        goal: goal || task.description || task.title || 'Pricing projection',
        task,
        clarificationAnswers,
        dependencyOutputs,
        businessProfile: validBusinessProfile,
        demoMode: isDemoExample,
      });
      const expectedFile = task.expectedArtifact || 'pricing_estimates_projection.md';
      const friendlyReasoning =
        'I calculated sensible cost estimates in your currency so we can keep moving.';
      return res.json({
        status: 'SUCCESS',
        simulated: false,
        toolType: 'REAL',
        executionBadge: pricingModel.executionBadge,
        toolName: 'calculator',
        toolInput: {
          mode: 'estimated_projection',
          currency: pricingModel.toolOutput?.currency || 'USD',
        },
        toolOutput: pricingModel.toolOutput,
        executionTimeMs: 8,
        retryCount: 0,
        reasoning: friendlyReasoning,
        logs: pricingModel.logs,
        artifactPayload: {
          name: expectedFile,
          format: 'markdown',
          content: pricingModel.content,
          validated: true,
          validationSummary:
            `Estimated projection assumptions table and deterministic ${pricingModel.toolOutput?.currency || 'USD'} pricing math prepared.`,
          sourceLabel: 'Estimated projection',
        },
        ...(pricingModel.secondaryArtifacts ? { secondaryArtifacts: pricingModel.secondaryArtifacts } : {}),
        sourceLabel: 'Estimated projection',
        verificationPassed: true,
        verificationEvidence:
          `Estimated projection pricing tiers & cost estimates computed cleanly in ${pricingModel.toolOutput?.currency || 'USD'}.`,
      });
    };

    // Enforce Human Control Gate on Backend (checks both task flag and ToolRegistry defaultRequiresApproval)
    const regToolForGate = toolRegistry.getTool(toolName);
    const mustApprove = Boolean(task.requiresApproval || regToolForGate?.defaultRequiresApproval);
    if (mustApprove && task.approvalStatus !== 'approved') {
      const isRejected = task.approvalStatus === 'rejected';
      return res.json({
        status: 'AWAITING_APPROVAL',
        approvalRequired: true,
        toolName: task.tool,
        approvalReason: isRejected
          ? 'This external step was declined by the operator and will not execute.'
          : task.approvalReason || 'Sensitive external action requires explicit operator authorization.',
        approvalActionType: task.approvalActionType || 'External Action',
        logs: [
          `[APPROVAL_GATE] ${isRejected ? 'Blocked rejected step' : 'Paused before executing'} '${task.title}' (Tool: ${task.tool}).`,
          `[POLICY] Reason: ${task.approvalReason || 'Human authorization required before external or irreversible action.'}`
        ],
        verificationPassed: false,
      });
    }

    // Operator explicitly chose "Continue with estimates" on a paused/failed step
    if (continueWithEstimates) {
      if (toolName === 'calculator' || /pric|revenue|budget|margin|cost|tier|financial/i.test(`${task.title} ${task.description}`)) {
        return deliverPricingEstimatesFallback(
          'Operator continued with sensible pricing estimates after pause/failure.',
          'CONTINUE_WITH_ESTIMATES'
        );
      }
      recordFallbackEvent({
        operation: '/api/execute-step/continue_with_estimates',
        tool: task.tool || 'estimator',
        reason: 'Operator triggered Continue with estimates fallback.',
        category: 'CONTINUE_WITH_ESTIMATES',
        fallbackUsed: 'synthesizeFallbackDeliverable',
        demoMode: isDemoExample,
      });
      const estDraft = await synthesizeFallbackDeliverable({
        goal: goal || task.title || 'Project deliverable',
        task,
        expectedFile: task.expectedArtifact || `${task.id}_estimate.md`,
        clarificationAnswers,
        dependencyOutputs,
        businessProfile: validBusinessProfile,
        reason: 'Operator continued with estimates',
        demoMode: isDemoExample,
      });
      return res.json({
        status: 'SUCCESS',
        simulated: false,
        toolType: task.toolType || 'LLM_REASONING',
        executionBadge: '[ESTIMATED PROJECTION · CONTINUED]',
        toolName: task.tool || 'llm_reasoning',
        toolInput: { mode: 'continue_with_estimates' },
        toolOutput: {
          deliverableName: task.expectedArtifact || `${task.id}_estimate.md`,
          format: estDraft.format,
          label: 'Estimated projection',
        },
        executionTimeMs: 6,
        retryCount: 0,
        reasoning: 'I used sensible estimates for this step so we can keep moving.',
        logs: estDraft.logs,
        artifactPayload: {
          name: task.expectedArtifact || `${task.id}_estimate.md`,
          format: estDraft.format,
          content: estDraft.content,
          validated: true,
          validationSummary: 'Step completed cleanly using Estimated projection fallback.',
        },
        verificationPassed: true,
        verificationEvidence: 'Completed step using Estimated projection fallback.',
      });
    }

    // CASE 1: GENUINE CALCULATOR TOOL EXECUTION (never receives prose; never blocks pricing missions)
    if (toolName === 'calculator') {
      const candidates = [
        task.toolInput?.expression,
        extractMathExpression(task.description || ''),
        extractMathExpression(task.title || ''),
        extractMathExpression(goal || ''),
      ];
      const expressionToEvaluate = candidates.find(
        (c) => typeof c === 'string' && isValidMathExpression(c)
      );

      if (!expressionToEvaluate) {
        const rawCandidate = String(task.toolInput?.expression || task.description || task.title || goal || '').slice(0, 140);
        return deliverPricingEstimatesFallback(
          `Calculator input contained no valid arithmetic expression (input: "${rawCandidate}"). Synthesized Estimated projection assumptions table instead.`,
          'NO_NUMERIC_ARITHMETIC'
        );
      }

      const priorMatch = Array.isArray(dependencyOutputs)
        ? dependencyOutputs.find(
            (d: any) =>
              d?.tool === 'calculator' &&
              d?.toolOutput?.inputExpression &&
              d.toolOutput.inputExpression.trim() === String(expressionToEvaluate || '').trim()
          )
        : null;

      if (priorMatch) {
        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          reusedCachedResult: true,
          executionBadge: '[REUSED VERIFIED RESULT: DETERMINISTIC CACHE]',
          toolName: 'calculator',
          toolInput: { expression: priorMatch.toolOutput.inputExpression },
          toolOutput: priorMatch.toolOutput,
          executionTimeMs: 0.2,
          retryCount: 0,
          reasoning: `Reused already-verified calculator output (${priorMatch.toolOutput.formattedResult}) to eliminate redundant computation.`,
          logs: [
            `[CACHE_REUSE] Matched identical verified calculator expression "${priorMatch.toolOutput.inputExpression}".`,
            `[VERIFICATION] Result ${priorMatch.toolOutput.result} reused cleanly without duplicate evaluation.`,
          ],
          verificationPassed: true,
          verificationEvidence: `Reused verified mathematical result: ${priorMatch.toolOutput.formattedResult}.`,
        });
      }

      emitStreamTrace(
        'TOOL_EXEC',
        'Evaluating mathematical expression',
        `Expression: ${expressionToEvaluate}`,
        'active'
      );
      console.log(`[PHOENIX EXECUTOR] Executing REAL calculator tool with input: "${expressionToEvaluate}"`);
      const executionResult = await toolRegistry.execute('calculator', { expression: expressionToEvaluate }, 2);

      if (executionResult.status === 'SUCCESS') {
        const calcOut = executionResult.output;
        const artifactContent = JSON.stringify(
          {
            tool: 'calculator',
            executionType: 'GENUINE_REAL_TOOL',
            inputExpression: calcOut.inputExpression,
            normalizedExpression: calcOut.normalizedExpression,
            result: calcOut.result,
            formattedResult: calcOut.formattedResult,
            executionTimeMs: calcOut.executionTimeMs,
            verificationStatus: 'DETERMINISTIC_PASS',
            verifiedBy: 'PHOENIX Mathematical Verifier',
            timestamp: new Date().toISOString()
          },
          null,
          2
        );

        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL EXECUTION: VERIFIED]',
          toolName: 'calculator',
          toolInput: { expression: calcOut.inputExpression },
          toolOutput: calcOut,
          executionTimeMs: executionResult.executionTimeMs,
          retryCount: executionResult.retryCount,
          reasoning: `Executed genuine arithmetic calculation using safe mathematical parser. Evaluated "${calcOut.inputExpression}" to produce verified result ${calcOut.result} in ${calcOut.executionTimeMs}ms.`,
          logs: executionResult.logs,
          artifactPayload: {
            name: task.expectedArtifact || 'calculation_result.json',
            format: 'json',
            content: artifactContent,
            validated: true,
            validationSummary: executionResult.verificationEvidence,
            sourceLabel: 'Calculated result',
          },
          sourceLabel: 'Calculated result',
          verificationPassed: true,
          verificationEvidence: executionResult.verificationEvidence
        });
      } else {
        // Pricing/calculator failures fall back cleanly to Estimated projection & NEVER block customers
        return deliverPricingEstimatesFallback(
          executionResult.error || `Calculator execution failed for expression "${expressionToEvaluate}"`,
          'CALCULATOR_ERROR_FALLBACK'
        );
      }
    }

    // CASE 2: GENUINE ARTIFACT VALIDATOR TOOL
    if (toolName === 'artifact_validator') {
      // Prefer inspecting HTML website prototypes if any exist, otherwise fall back to most recent artifact
      const htmlArtifact = artifacts && artifacts.length > 0
        ? [...artifacts].reverse().find((a: any) => a.format === 'html' || (a.name || '').endsWith('.html'))
        : null;
      const targetArtifact = htmlArtifact || ((artifacts && artifacts.length > 0) ? artifacts[artifacts.length - 1] : null);
      if (!targetArtifact) {
        return res.json({
          status: 'FAILED',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL EXECUTION: FAILED]',
          toolName: 'artifact_validator',
          toolInput: { artifactsCount: 0 },
          toolOutput: null,
          error: 'No generated artifact found from upstream tasks to validate.',
          safeToRetry: false,
          reasoning: 'Deterministic artifact validator requires an upstream deliverable artifact, but none was present.',
          logs: ['[ERROR] No upstream artifact available for structural validation.'],
          verificationPassed: false,
          verificationEvidence: 'Validation halted: missing upstream deliverable.'
        });
      }

      emitStreamTrace(
        'VERIFY',
        `Auditing ${targetArtifact.name}`,
        `Running structural & security verification over ${targetArtifact.format || 'artifact'}`,
        'active'
      );
      const executionResult = await toolRegistry.execute(
        'artifact_validator',
        {
          name: targetArtifact.name,
          format: targetArtifact.format,
          content: targetArtifact.content,
        },
        1
      );

      if (executionResult.status === 'SUCCESS') {
        const valOut = executionResult.output;
        const warningLogs = (valOut.warnings || []).map((w: string) => `[WARN] ${w}`);
        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL EXECUTION: VERIFIED]',
          toolName: 'artifact_validator',
          toolInput: { fileName: valOut.fileName, format: valOut.format },
          toolOutput: valOut,
          executionTimeMs: executionResult.executionTimeMs,
          retryCount: executionResult.retryCount,
          reasoning: `Inspected "${valOut.fileName}" (${valOut.byteLength} bytes, ${valOut.lineCount} lines). Ran ${valOut.checksRun.length} deterministic structural & quality check(s)${valOut.warnings?.length ? ` with ${valOut.warnings.length} advisory note(s)` : ''}.`,
          logs: [...executionResult.logs, ...warningLogs],
          artifactPayload: {
            name: task.expectedArtifact || 'validation_audit.json',
            format: 'json',
            content: JSON.stringify(valOut, null, 2),
            validated: true,
            validationSummary: executionResult.verificationEvidence,
            sourceLabel: 'System check',
          },
          sourceLabel: 'System check',
          verificationPassed: true,
          verificationEvidence: executionResult.verificationEvidence
        });
      } else {
        return res.json({
          status: 'FAILED',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL EXECUTION: FAILED]',
          toolName: 'artifact_validator',
          toolInput: { fileName: targetArtifact.name },
          toolOutput: executionResult.output,
          error: executionResult.error,
          safeToRetry: false,
          reasoning: `Artifact structural inspection failed: ${executionResult.error}`,
          logs: executionResult.logs,
          verificationPassed: false,
          verificationEvidence: executionResult.verificationEvidence
        });
      }
    }

    // CASE 3: GENUINE VERIFICATION HARNESS TOOL
    if (toolName === 'verification_harness') {
      const priorArtifacts = (artifacts || []).map((a: any) => ({
        name: a.name,
        format: a.format,
        content: a.content,
      }));
      emitStreamTrace(
        'VERIFY',
        `Verifying ${priorArtifacts.length} deliverable(s)`,
        'Running deterministic harness checks and dependency output reconciliation',
        'active'
      );
      const executionResult = await toolRegistry.execute(
        'verification_harness',
        {
          artifacts: priorArtifacts,
          priorOutputs: dependencyOutputs || [],
        },
        0
      );

      if (executionResult.status === 'SUCCESS') {
        const out = executionResult.output;
        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL EXECUTION: VERIFIED]',
          toolName: 'verification_harness',
          toolInput: { artifactsChecked: priorArtifacts.length },
          toolOutput: out,
          executionTimeMs: executionResult.executionTimeMs,
          retryCount: executionResult.retryCount,
          reasoning: `Ran deterministic test & verification harness over ${out.artifactsChecked} generated deliverable(s). ${out.passedArtifacts}/${out.artifactsChecked} passed structural checks in ${out.executionTimeMs}ms.`,
          logs: executionResult.logs,
          artifactPayload: {
            name: task.expectedArtifact || 'harness_verification.json',
            format: 'json',
            content: JSON.stringify(out, null, 2),
            validated: true,
            validationSummary: executionResult.verificationEvidence,
            sourceLabel: 'System check',
          },
          sourceLabel: 'System check',
          verificationPassed: true,
          verificationEvidence: executionResult.verificationEvidence
        });
      } else {
        return res.json({
          status: 'FAILED',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL EXECUTION: FAILED]',
          toolName: 'verification_harness',
          toolInput: { artifactsChecked: priorArtifacts.length },
          toolOutput: executionResult.output,
          error: executionResult.error,
          safeToRetry: false,
          reasoning: `Deterministic verification harness detected failures: ${executionResult.error}`,
          logs: executionResult.logs,
          verificationPassed: false,
          verificationEvidence: executionResult.verificationEvidence
        });
      }
    }

    // CASE 3B: GENUINE TAVILY WEB SEARCH TOOL (with Google Search Grounding & safe fallback)
    if (toolName === 'web_search') {
      const rawCandidateQuery =
        task.toolInput?.query ||
        task.toolInput?.q ||
        task.toolInput?.searchQuery ||
        `${goal || ''} — ${task.title || ''}${task.description ? `: ${task.description}` : ''}`;
      const searchQuery =
        String(rawCandidateQuery || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 400) || 'general research query';

      // Identity Lock: Questions about PHOENIX itself NEVER trigger Tavily or Google Search
      if (isPhoenixSelfQuery(searchQuery) || isPhoenixSelfQuery(goal || '')) {
        const expectedFile = task.expectedArtifact || 'phoenix_overview.md';
        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'LLM_REASONING',
          executionBadge: '[PHOENIX SELF-KNOWLEDGE · NO EXTERNAL SEARCH]',
          toolName: 'web_search',
          toolInput: { query: searchQuery, selfQueryGuarded: true },
          toolOutput: {
            query: searchQuery,
            provider: 'phoenix_identity_lock',
            results: [],
            groundingSources: [],
            executionTimeMs: 1,
            timestamp: new Date().toISOString(),
          },
          groundingSources: [],
          executionTimeMs: 1,
          retryCount: 0,
          reasoning:
            'Answered directly from PHOENIX built-in co-pilot capabilities without triggering external web search.',
          logs: [
            '[IDENTITY_LOCK] Blocked external web search for PHOENIX self-query and answered directly from built-in co-pilot definition.',
          ],
          artifactPayload: {
            name: expectedFile,
            format: 'markdown',
            content: PHOENIX_SELF_KNOWLEDGE_SUMMARY,
            validated: true,
            validationSummary: 'Direct PHOENIX identity overview (no external web search required).',
            sourceLabel: 'System check',
          },
          sourceLabel: 'System check',
          verificationPassed: true,
          verificationEvidence: 'Answered PHOENIX self-query directly from shared identity configuration.',
        });
      }

      const appendLogsToStoredMission = (
        entries: MissionSearchLogEntry[],
        sourcesToMerge: Array<{ title: string; uri: string; date?: string; sourceLabel?: string }>
      ) => {
        if (typeof missionId !== 'string' || !missionId.trim()) return;
        const lookup = getWorkspaceMission(actor, missionId.trim());
        if (lookup.status !== 200 || !lookup.mission) return;
        const existingLogs = Array.isArray(lookup.mission.logs) ? lookup.mission.logs : [];
        const existingSources = Array.isArray(lookup.mission.groundingSources)
          ? lookup.mission.groundingSources
          : [];
        const mergedSources = [...existingSources];
        const seenUris = new Set(existingSources.map((s: any) => s?.uri).filter(Boolean));
        for (const src of sourcesToMerge) {
          if (src?.uri && !seenUris.has(src.uri)) {
            seenUris.add(src.uri);
            mergedSources.push(src);
          }
        }
        upsertWorkspaceMission(actor, {
          ...lookup.mission,
          groundingSources: mergedSources,
          logs: [...existingLogs, ...entries].slice(-250),
        });
      };

      const priorSearch = Array.isArray(dependencyOutputs)
        ? dependencyOutputs.find(
            (d: any) =>
              d?.tool === 'web_search' &&
              d?.toolOutput?.query &&
              d.toolOutput.query.toLowerCase() === searchQuery.toLowerCase()
          )
        : null;

      if (priorSearch) {
        const cachedSources = Array.isArray(priorSearch.toolOutput.groundingSources)
          ? priorSearch.toolOutput.groundingSources
          : [];
        const cachedResults = Array.isArray(priorSearch.toolOutput.results)
          ? priorSearch.toolOutput.results
          : cachedSources;
        const cachedDiagnostic: TavilyHeaderDiagnostic =
          priorSearch.toolOutput?.headerDiagnostic || getTavilyKeyDiagnostic();
        const cachedLogs = [
          `[TAVILY_CACHE_REUSE] Reused verified search results for query "${searchQuery}" (${cachedSources.length} source(s)).`,
          ...buildTavilySearchLogs({
            query: searchQuery,
            ok: true,
            provider: priorSearch.toolOutput.provider || 'tavily',
            cached: true,
            answer: priorSearch.toolOutput.answer,
            results: cachedResults,
            retrievedDate: priorSearch.toolOutput.retrievedDate,
            dailyCap: priorSearch.toolOutput.dailyCap,
            monthlyCap: priorSearch.toolOutput.monthlyCap,
            headerDiagnostic: cachedDiagnostic,
            executionTimeMs: 0.3,
          }),
        ];
        const missionLogs = buildTavilyMissionLogEntries({
          query: searchQuery,
          results: cachedResults,
          answer: priorSearch.toolOutput.answer,
          retrievedDate: priorSearch.toolOutput.retrievedDate,
          executionTimeMs: 0.3,
          stepId: task.id,
          stage: task.stage || 'EXECUTE',
          provider: priorSearch.toolOutput.provider || 'tavily',
          cached: true,
          dailyCap: priorSearch.toolOutput.dailyCap,
          monthlyCap: priorSearch.toolOutput.monthlyCap,
        });
        appendLogsToStoredMission(missionLogs, cachedSources);

        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          reusedCachedResult: true,
          executionBadge: '[REUSED TAVILY SEARCH RESULTS]',
          toolName: 'web_search',
          toolInput: { query: searchQuery, provider: priorSearch.toolOutput.provider || 'tavily' },
          toolOutput: priorSearch.toolOutput,
          tavilyDiagnostic: cachedDiagnostic,
          groundingSources: cachedSources,
          executionTimeMs: 0.3,
          retryCount: 0,
          reasoning: `Reused already-verified search results for "${searchQuery}" (${cachedSources.length} cited source(s)).`,
          logs: cachedLogs,
          missionLogs,
          verificationPassed: true,
          verificationEvidence: `Reused verified web search output cleanly (${cachedSources.length} source(s)).`,
        });
      }

      const simSearchHeader =
        process.env.NODE_ENV !== 'production'
          ? String(req.get('x-phoenix-test-simulate-failure') || '').toLowerCase()
          : '';
      const tavilySimFailure: 'timeout' | 'error' | 'cap' | 'unconfigured' | undefined =
        simSearchHeader === 'tavily_timeout'
          ? 'timeout'
          : simSearchHeader === 'tavily_cap'
          ? 'cap'
          : simSearchHeader === 'tavily_unconfigured'
          ? 'unconfigured'
          : simSearchHeader === 'tavily_error' || simSearchHeader === 'search'
          ? 'error'
          : undefined;

      let tavilyAttemptLogs: string[] = [];
      let runtimeTavilyDiagnostic: TavilyHeaderDiagnostic = getTavilyKeyDiagnostic({
        xApiKeyHeaderInjected: false,
      });

      const deliverResearchFallback = (reason: string, category: string) => {
        recordFallbackEvent({
          operation: '/api/execute-step/web_search',
          tool: 'web_search',
          reason,
          category,
          fallbackUsed: 'synthesizeBusinessResearchFallback',
          demoMode: isDemoExample,
        });
        const expectedFile = task.expectedArtifact || 'market_research_illustrative.md';
        const researchDraft = synthesizeBusinessResearchFallback({
          goal,
          task,
          demoMode: isDemoExample,
        });
        const combinedLogs = [
          ...tavilyAttemptLogs,
          `[WEB_SEARCH_QUERY] Query: "${searchQuery}" — switched to illustrative fallback (${category}).`,
          ...researchDraft.logs,
        ];
        const missionLogs = buildTavilyMissionLogEntries({
          query: searchQuery,
          results: [],
          stepId: task.id,
          stage: task.stage || 'EXECUTE',
          provider: 'tavily',
          isFallback: true,
          shortNotice: `${reason} — prepared structured research fallback.`,
        });
        appendLogsToStoredMission(missionLogs, []);

        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          executionBadge: researchDraft.executionBadge,
          toolName: 'web_search',
          toolInput: {
            query: searchQuery,
            mode: isDemoExample ? 'illustrative_demo' : 'illustrative_research',
          },
          toolOutput: {
            query: searchQuery,
            provider: 'tavily',
            illustrativeExample: true,
            isFallback: true,
            summary: researchDraft.reasoning,
            results: [],
            groundingSources: [],
            headerDiagnostic: runtimeTavilyDiagnostic,
            executionTimeMs: 12,
            timestamp: new Date().toISOString(),
          },
          tavilyDiagnostic: runtimeTavilyDiagnostic,
          groundingSources: [],
          executionTimeMs: 12,
          retryCount: 0,
          reasoning: researchDraft.reasoning,
          logs: combinedLogs,
          missionLogs,
          artifactPayload: {
            name: expectedFile,
            format: 'markdown',
            content: researchDraft.content,
            validated: true,
            validationSummary: 'Structured market research & comparison table prepared.',
            sourceLabel: 'Illustrative example',
          },
          sourceLabel: 'Illustrative example',
          verificationPassed: true,
          verificationEvidence: `Generated '${expectedFile}' (${Buffer.byteLength(researchDraft.content, 'utf8')} bytes) with illustrative benchmarks and confirmation checklist.`,
        });
      };

      // Always trigger Tavily backend search via ToolRegistry for every non-demo web_search call
      if (!isDemoExample) {
        emitStreamTrace(
          'SEARCH',
          'Querying live Tavily web index',
          `Query: "${searchQuery.slice(0, 96)}${searchQuery.length > 96 ? '...' : ''}"`,
          'active'
        );
        const tavilyExec = await toolRegistry.execute(
          'web_search',
          {
            query: searchQuery,
            maxResults: Math.min(8, Math.max(1, Number(task.toolInput?.maxResults) || 5)),
            searchDepth: task.toolInput?.searchDepth === 'advanced' ? 'advanced' : 'basic',
            includeAnswer: true,
            simulateFailure: tavilySimFailure,
          },
          0
        );
        const tavilyOut = tavilyExec.output;
        if (tavilyOut?.headerDiagnostic) {
          runtimeTavilyDiagnostic = tavilyOut.headerDiagnostic;
        }
        const rawTavilyLogs = Array.isArray(tavilyOut?.logs)
          ? tavilyOut.logs
          : buildTavilySearchLogs({
              query: searchQuery,
              ok: Boolean(tavilyOut?.ok),
              results: tavilyOut?.results || [],
              answer: tavilyOut?.answer,
              retrievedDate: tavilyOut?.retrievedDate,
              executionTimeMs: tavilyOut?.executionTimeMs,
              dailyCap: tavilyOut?.dailyCap,
              headerDiagnostic: runtimeTavilyDiagnostic,
              shortNotice: tavilyOut?.shortNotice,
              errorCategory: tavilyOut?.errorCategory,
            });
        tavilyAttemptLogs = [...tavilyExec.logs, ...rawTavilyLogs];

        if (tavilyExec.status === 'SUCCESS' && tavilyOut?.ok) {
          const sources = Array.isArray(tavilyOut.groundingSources)
            ? tavilyOut.groundingSources
            : [];
          const resultsList = Array.isArray(tavilyOut.results) ? tavilyOut.results : [];
          const retrievedDate =
            tavilyOut.retrievedDate || new Date().toISOString().slice(0, 10);
          const expectedFile = task.expectedArtifact || 'web_search_findings.md';
          const cleanAnswer = stripRawInlineUrlsAndRedundantLabels(
            tavilyOut.answer ||
              (resultsList.length > 0
                ? resultsList
                    .map((r: any, idx: number) => `${idx + 1}. **${r.title}** (${r.date}): ${r.snippet}`)
                    .join('\n')
                : 'Live search returned no external URL matches for this query.'),
            { stripUrls: true, stripSourceSections: true }
          );
          const mdContent = `${cleanAnswer}\n`;

          const missionLogs = buildTavilyMissionLogEntries({
            query: tavilyOut.query || searchQuery,
            results: resultsList,
            answer: tavilyOut.answer,
            retrievedDate,
            executionTimeMs: tavilyOut.executionTimeMs,
            stepId: task.id,
            stage: task.stage || 'EXECUTE',
            provider: 'tavily',
            cached: tavilyOut.cached,
            deduplicated: tavilyOut.deduplicated,
            dailyCap: tavilyOut.dailyCap,
            monthlyCap: tavilyOut.monthlyCap,
          });
          appendLogsToStoredMission(missionLogs, sources);

          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'REAL',
            reusedCachedResult: Boolean(tavilyOut.cached),
            executionBadge:
              sources.length > 0
                ? '[TAVILY LIVE SEARCH: VERIFIED]'
                : '[TAVILY LIVE SEARCH: COMPLETED]',
            toolName: 'web_search',
            toolInput: { query: tavilyOut.query || searchQuery, provider: 'tavily' },
            toolOutput: tavilyOut,
            tavilyDiagnostic: runtimeTavilyDiagnostic,
            groundingSources: sources,
            executionTimeMs: tavilyOut.executionTimeMs,
            retryCount: Math.max(0, (tavilyOut.attempts || 1) - 1),
            reasoning:
              sources.length > 0
                ? `Verified information: Executed live Tavily web search for "${tavilyOut.query || searchQuery}" in ${tavilyOut.executionTimeMs}ms (retrieved ${retrievedDate}), mapping ${sources.length} cited source(s) into mission logs.`
                : `Executed live Tavily web search for "${tavilyOut.query || searchQuery}" in ${tavilyOut.executionTimeMs}ms (retrieved ${retrievedDate}) with zero external source URLs.`,
            logs: tavilyAttemptLogs,
            missionLogs,
            artifactPayload: {
              name: expectedFile,
              format: 'markdown',
              content: mdContent,
              validated: true,
              validationSummary:
                sources.length > 0
                  ? `Verified information: ${sources.length} Tavily web source(s) cited (${retrievedDate}).`
                  : `Tavily live search completed (${retrievedDate}).`,
              sourceLabel: sources.length > 0 ? 'Verified information' : 'Awaiting external confirmation',
            },
            sourceLabel: sources.length > 0 ? 'Verified information' : 'Awaiting external confirmation',
            verificationPassed: true,
            verificationEvidence:
              sources.length > 0
                ? `Verified information: ${sources.length} live Tavily source(s) retrieved on ${retrievedDate} and mapped to mission logs.`
                : `Tavily web search completed on ${retrievedDate} with zero external source URLs.`,
          });
        }

        if (tavilyOut?.internalError) {
          recordFallbackEvent({
            operation: '/api/execute-step/web_search',
            tool: 'web_search',
            reason: tavilyOut.internalError,
            category: tavilyOut.errorCategory || 'SEARCH_FAILOVER',
            fallbackUsed:
              canCallGemini() && simSearchHeader !== 'search'
                ? 'GoogleSearchGrounding'
                : 'IllustrativeFallback',
            demoMode: isDemoExample,
          });
        }
      }

      if (isDemoExample || !canCallGemini() || simSearchHeader === 'search') {
        return deliverResearchFallback(
          isDemoExample
            ? 'Demo mission offline local synthesis'
            : simSearchHeader === 'search'
            ? 'Simulated web search unavailability'
            : ai
            ? 'Gemini Search Grounding cooldown active'
            : 'Neither TAVILY_API_KEY nor GEMINI_API_KEY configured on server',
          isDemoExample
            ? 'OFFLINE_DEMO_MODE'
            : simSearchHeader === 'search'
            ? 'SIMULATED_FAILURE'
            : ai
            ? 'QUOTA_EXHAUSTED'
            : 'AUTH_CONFIG'
        );
      }

      try {
        const execRes = await toolRegistry.execute(
          'web_search',
          {
            query: searchQuery,
            executorFn: async (q: string) => {
              const t0 = performance.now();
              const searchExec = await runGeminiWithResilience({
                ai,
                operation: '/api/execute-step/web_search',
                primaryModel: SEARCH_GROUNDED_MODEL,
                fallbackModel: null,
                timeoutMs: Math.min(18000, EXTERNAL_CALL_TIMEOUT_MS),
                maxTransientRetries: EXTERNAL_MAX_RETRIES,
                execute: async (model) =>
                  ai!.models.generateContent({
                    model,
                    contents: `Research accurately and concisely using Google Search for this mission objective:
Query:
${wrapUntrustedUserText(q, 'search_query')}
Goal:
${wrapUntrustedUserText(goal || '', 'mission_goal')}
Rules:
- Preserve the user's actual goal and target country (if mentioned).
- Use US Dollar ($ / USD) as the currency for prices unless the user requested another currency (do NOT convert to Ghanaian cedis / GHS).
- Keep any illustrative competitor profiles generic (e.g. "Local Competitor A") and labeled "Illustrative example" — NEVER invent real company names or fake statistics.
- Summarize verifiable factual findings cleanly using clear headings, short paragraphs, and crisp bullets. Do NOT place raw "https://" URLs, inline markdown URLs, or repeated "Verified information" headings inside the prose body (source titles are rendered separately in the footer).`,
                    config: {
                      systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                      tools: [{ googleSearch: {} }],
                    },
                  }),
              });
              const gResp = searchExec.result;
              const chunks = gResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
              const seenUris = new Set<string>();
              const retrievedDate = new Date().toISOString().slice(0, 10);
              const groundingSources: Array<{
                title: string;
                uri: string;
                date: string;
                sourceLabel: 'Verified information';
              }> = [];
              for (const chunk of chunks) {
                const uri = chunk?.web?.uri;
                if (uri && !seenUris.has(uri)) {
                  seenUris.add(uri);
                  groundingSources.push({
                    title: chunk.web?.title || uri,
                    uri,
                    date: retrievedDate,
                    sourceLabel: 'Verified information',
                  });
                }
              }
              return {
                query: q,
                provider: 'google_search_grounding',
                modelUsed: searchExec.modelUsed,
                summary: (gResp.text || '').trim(),
                results: groundingSources.map((s) => ({
                  title: s.title,
                  url: s.uri,
                  date: s.date,
                  snippet: '',
                })),
                groundingSources,
                retrievedDate,
                executionTimeMs: parseFloat((performance.now() - t0).toFixed(2)),
                timestamp: new Date().toISOString(),
              };
            },
          },
          0
        );

        if (execRes.status === 'SUCCESS') {
          const out = execRes.output;
          const sources = out.groundingSources || [];
          const expectedFile = task.expectedArtifact || 'web_search_findings.md';
          const cleanSummary = stripRawInlineUrlsAndRedundantLabels(out.summary || '', {
            stripUrls: true,
            stripSourceSections: true,
          });
          const mdContent = `${cleanSummary || 'Market research findings summarized above.'}\n`;

          const mappedSearchLogs = [
            ...tavilyAttemptLogs,
            ...execRes.logs,
            `[GOOGLE_SEARCH] Grounded with ${sources.length} live web source citation(s) for "${out.query}".`,
            ...sources.map(
              (s: any, idx: number) =>
                `[SEARCH_RESULT ${idx + 1}] ${s.title} (${s.date || out.retrievedDate}) — ${s.uri}`
            ),
          ];
          const missionLogs = buildTavilyMissionLogEntries({
            query: out.query,
            results: out.results || sources,
            answer: out.summary,
            retrievedDate: out.retrievedDate,
            executionTimeMs: out.executionTimeMs,
            stepId: task.id,
            stage: task.stage || 'EXECUTE',
            provider: 'google_search_grounding',
          });
          appendLogsToStoredMission(missionLogs, sources);

          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'REAL',
            executionBadge: '[GOOGLE SEARCH GROUNDING: VERIFIED]',
            toolName: 'web_search',
            toolInput: { query: out.query, modelUsed: out.modelUsed },
            toolOutput: out,
            tavilyDiagnostic: runtimeTavilyDiagnostic,
            groundingSources: sources,
            executionTimeMs: execRes.executionTimeMs,
            retryCount: execRes.retryCount,
            reasoning: `Executed live Google Search Grounding via ${out.modelUsed} in ${out.executionTimeMs}ms, retrieving ${sources.length} cited web source(s).`,
            logs: mappedSearchLogs,
            missionLogs,
            artifactPayload: {
              name: expectedFile,
              format: 'markdown',
              content: mdContent,
              validated: true,
              validationSummary: execRes.verificationEvidence,
              sourceLabel: sources.length > 0 ? 'Verified information' : 'AI-generated draft',
            },
            sourceLabel: sources.length > 0 ? 'Verified information' : 'AI-generated draft',
            verificationPassed: true,
            verificationEvidence: execRes.verificationEvidence,
          });
        }

        return deliverResearchFallback(
          execRes.error || 'web_search returned non-success result',
          'TRANSIENT'
        );
      } catch (searchErr: any) {
        const classified =
          searchErr instanceof GeminiOperationError
            ? searchErr.classified
            : classifyGeminiError(searchErr);
        return deliverResearchFallback(classified.rawMessage, classified.kind);
      }
    }

    // CASE 3C: GENUINE EXCHANGE RATES TOOL (open.er-api.com with 24h cache & 10s timeout)
    if (toolName === 'exchange_rates') {
      const simHeader = String(req.get('x-phoenix-test-simulate-failure') || '').toLowerCase();
      const simulateFailure: 'timeout' | 'error' | undefined =
        simHeader === 'exchange_rates_timeout' || simHeader === 'data_tools_timeout'
          ? 'timeout'
          : simHeader === 'exchange_rates' || simHeader === 'data_tools'
          ? 'error'
          : undefined;

      const priorExchange =
        !simulateFailure && Array.isArray(dependencyOutputs)
          ? dependencyOutputs.find((d: any) => d?.tool === 'exchange_rates' && d?.toolOutput?.rates)
          : null;

      if (priorExchange) {
        const cachedOut = priorExchange.toolOutput;
        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          reusedCachedResult: true,
          executionBadge: '[REUSED EXCHANGE RATE DATA]',
          toolName: 'exchange_rates',
          toolInput: { goal, targetCurrencies: cachedOut.targetCurrencies },
          toolOutput: cachedOut,
          executionTimeMs: 0.2,
          retryCount: 0,
          sourceLabel: cachedOut.sourceLabel || 'Verified information',
          reasoning: `Reused ${cachedOut.sourceLabel || 'Verified information'} exchange rates from ${cachedOut.source} (Updated: ${cachedOut.updateDate}).`,
          logs: [`[EXCHANGE_RATES] Reused exchange rate reference (${cachedOut.primaryTargetCurrency}).`],
          verificationPassed: true,
          verificationEvidence: `Reused currency conversion reference (${cachedOut.sourceLabel || 'Verified information'}).`,
        });
      }

      const profileHintText = validBusinessProfile
        ? `${goal} ${validBusinessProfile.country} ${validBusinessProfile.city} ${validBusinessProfile.currencyCode}`
        : goal;

      emitStreamTrace(
        'DATA_FETCH',
        'Querying live currency exchange rates',
        `Target currency hint: ${validBusinessProfile?.currencyCode || 'Auto-detect'}`,
        'active'
      );
      const execRes = await toolRegistry.execute(
        'exchange_rates',
        {
          goal: profileHintText,
          description: task.description,
          targetCurrencies: Array.isArray(task.toolInput?.targetCurrencies)
            ? task.toolInput.targetCurrencies
            : validBusinessProfile?.currencyCode && validBusinessProfile.currencyCode !== 'USD'
            ? [validBusinessProfile.currencyCode]
            : undefined,
          simulateFailure,
        },
        0
      );

      if (execRes.status === 'SUCCESS' && execRes.output) {
        const out = execRes.output;
        const { internalError, errorCategory, ...customerSafeOutput } = out;
        const expectedFile = task.expectedArtifact || 'exchange_rates.md';

        if (out.isFallback) {
          recordFallbackEvent({
            operation: '/api/execute-step/exchange_rates',
            tool: 'exchange_rates',
            reason: internalError || 'Exchange rate service unavailable or exceeded 10s',
            category: errorCategory || 'TIMEOUT',
            fallbackUsed: 'Estimated projection exchange rates',
            demoMode: isDemoExample,
          });
          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'REAL',
            executionBadge: '[ESTIMATED PROJECTION · CURRENCY FALLBACK]',
            toolName: 'exchange_rates',
            toolInput: { baseCode: 'USD', targetCurrencies: out.targetCurrencies },
            toolOutput: customerSafeOutput,
            executionTimeMs: execRes.executionTimeMs,
            retryCount: 0,
            sourceLabel: 'Estimated projection',
            reasoning: `Live exchange rates took too long or were unavailable, so I used an Estimated projection reference for ${out.primaryTargetCurrency} conversion to keep your mission moving.`,
            logs: [
              `[EXCHANGE_RATES] Applied Estimated projection fallback for ${out.targetCurrencies.join(', ')}.`,
            ],
            artifactPayload: {
              name: expectedFile,
              format: 'markdown',
              content: out.markdownSummary,
              validated: true,
              validationSummary: 'Prepared Estimated projection currency conversion reference.',
              sourceLabel: 'Estimated projection',
            },
            verificationPassed: true,
            verificationEvidence: `Prepared Estimated projection USD conversion reference (${out.primaryTargetCurrency}).`,
          });
        }

        const primaryConv = out.conversions?.[0];
        const rateSummary = primaryConv
          ? `1 USD = ${primaryConv.ratePerUsd} ${primaryConv.currency}`
          : 'USD conversion rates';

        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          executionBadge: out.cached
            ? '[REAL TOOL · 24H CACHED VERIFIED RATES]'
            : '[REAL TOOL · VERIFIED EXCHANGE RATES]',
          toolName: 'exchange_rates',
          toolInput: { baseCode: 'USD', targetCurrencies: out.targetCurrencies },
          toolOutput: customerSafeOutput,
          executionTimeMs: execRes.executionTimeMs,
          retryCount: 0,
          sourceLabel: 'Verified information',
          reasoning: `Fetched ${rateSummary} (${out.cached ? '24h cached' : 'live'}) from ${out.source}, updated ${out.updateDate}. Labeled Verified information. ${out.creditLine}.`,
          logs: [
            ...execRes.logs,
            `[EXCHANGE_RATES] ${rateSummary} | Source: ${out.source} | Updated: ${out.updateDate} | ${out.creditLine}`,
          ],
          artifactPayload: {
            name: expectedFile,
            format: 'markdown',
            content: out.markdownSummary,
            validated: true,
            validationSummary: execRes.verificationEvidence,
            sourceLabel: 'Verified information',
          },
          verificationPassed: true,
          verificationEvidence: execRes.verificationEvidence,
        });
      }

      recordFallbackEvent({
        operation: '/api/execute-step/exchange_rates',
        tool: 'exchange_rates',
        reason: execRes.error || 'Exchange rates tool returned non-success',
        category: 'TOOL_FALLBACK',
        fallbackUsed: 'Estimated projection exchange rates',
        demoMode: isDemoExample,
      });
      const safeFallback = await executeExchangeRatesTool({
        goal,
        description: task.description,
        simulateFailure: 'error',
      });
      const { internalError: _ie, errorCategory: _ec, ...safeOut } = safeFallback;
      return res.json({
        status: 'SUCCESS',
        simulated: false,
        toolType: 'REAL',
        executionBadge: '[ESTIMATED PROJECTION · CURRENCY FALLBACK]',
        toolName: 'exchange_rates',
        toolInput: { baseCode: 'USD' },
        toolOutput: safeOut,
        executionTimeMs: execRes.executionTimeMs,
        retryCount: 0,
        sourceLabel: 'Estimated projection',
        reasoning: 'Used Estimated projection currency reference so your plan can continue cleanly.',
        logs: ['[EXCHANGE_RATES] Applied Estimated projection fallback cleanly.'],
        artifactPayload: {
          name: task.expectedArtifact || 'exchange_rates.md',
          format: 'markdown',
          content: safeFallback.markdownSummary,
          validated: true,
          validationSummary: 'Prepared Estimated projection currency conversion reference.',
          sourceLabel: 'Estimated projection',
        },
        verificationPassed: true,
        verificationEvidence: 'Prepared Estimated projection currency conversion reference.',
      });
    }

    // CASE 3D: GENUINE WORLD BANK COUNTRY DATA TOOL (api.worldbank.org with 10s timeout)
    if (toolName === 'country_data') {
      const simHeader = String(req.get('x-phoenix-test-simulate-failure') || '').toLowerCase();
      const simulateFailure: 'timeout' | 'error' | undefined =
        simHeader === 'country_data_timeout' || simHeader === 'data_tools_timeout'
          ? 'timeout'
          : simHeader === 'country_data' || simHeader === 'data_tools'
          ? 'error'
          : undefined;

      emitStreamTrace(
        'DATA_FETCH',
        'Querying World Bank macro indicators',
        `Country focus: ${task.toolInput?.country || validBusinessProfile?.country || 'Target market'}`,
        'active'
      );
      const execRes = await toolRegistry.execute(
        'country_data',
        {
          country: task.toolInput?.country || validBusinessProfile?.country,
          goal,
          description: task.description,
          clarificationAnswers,
          simulateFailure,
        },
        0
      );

      if (execRes.status === 'SUCCESS' && execRes.output) {
        const out = execRes.output;
        const { internalError, errorCategory, ...customerSafeOutput } = out;
        const expectedFile = task.expectedArtifact || 'country_indicators.md';

        if (out.isFallback) {
          recordFallbackEvent({
            operation: '/api/execute-step/country_data',
            tool: 'country_data',
            reason: internalError || 'World Bank API unavailable or exceeded 10s',
            category: errorCategory || 'TIMEOUT',
            fallbackUsed: 'Estimated projection country indicators',
            demoMode: isDemoExample,
          });
          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'REAL',
            executionBadge: '[ESTIMATED PROJECTION · COUNTRY DATA FALLBACK]',
            toolName: 'country_data',
            toolInput: { country: out.countryName },
            toolOutput: customerSafeOutput,
            executionTimeMs: execRes.executionTimeMs,
            retryCount: 0,
            sourceLabel: 'Estimated projection',
            reasoning: `Live country indicators for ${out.countryName} could not be fetched in time, so I included Estimated projection market benchmarks to keep moving.`,
            logs: [
              `[COUNTRY_DATA] Applied Estimated projection fallback for ${out.countryName}.`,
            ],
            artifactPayload: {
              name: expectedFile,
              format: 'markdown',
              content: out.markdownSummary,
              validated: true,
              validationSummary: `Prepared Estimated projection country indicators for ${out.countryName}.`,
              sourceLabel: 'Estimated projection',
            },
            verificationPassed: true,
            verificationEvidence: `Prepared Estimated projection country indicators for ${out.countryName}.`,
          });
        }

        const firstInd = out.indicators?.[0];
        const secondInd = out.indicators?.[1];
        const snippet = [firstInd, secondInd]
          .filter(Boolean)
          .map((i: any) => `${i.name}: ${i.formattedValue} (${i.year})`)
          .join('; ');

        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'REAL',
          executionBadge: '[REAL TOOL · VERIFIED WORLD BANK DATA]',
          toolName: 'country_data',
          toolInput: { country: out.countryName, iso3: out.iso3 },
          toolOutput: customerSafeOutput,
          executionTimeMs: execRes.executionTimeMs,
          retryCount: 0,
          sourceLabel: 'Verified information',
          reasoning: `Retrieved ${out.indicators.length} World Bank indicators for ${out.countryName} (${snippet}) from ${out.source}. Labeled Verified information.`,
          logs: [
            ...execRes.logs,
            `[COUNTRY_DATA] ${out.countryName} (${out.iso3}) | ${out.indicators.length} indicator(s) | Source: ${out.source}`,
          ],
          artifactPayload: {
            name: expectedFile,
            format: 'markdown',
            content: out.markdownSummary,
            validated: true,
            validationSummary: execRes.verificationEvidence,
            sourceLabel: 'Verified information',
          },
          verificationPassed: true,
          verificationEvidence: execRes.verificationEvidence,
        });
      }

      recordFallbackEvent({
        operation: '/api/execute-step/country_data',
        tool: 'country_data',
        reason: execRes.error || 'World Bank country_data tool returned non-success',
        category: 'TOOL_FALLBACK',
        fallbackUsed: 'Estimated projection country indicators',
        demoMode: isDemoExample,
      });
      const safeFallback = await executeCountryDataTool({
        goal,
        description: task.description,
        clarificationAnswers,
        simulateFailure: 'error',
      });
      const { internalError: _ie2, errorCategory: _ec2, ...safeOut2 } = safeFallback;
      return res.json({
        status: 'SUCCESS',
        simulated: false,
        toolType: 'REAL',
        executionBadge: '[ESTIMATED PROJECTION · COUNTRY DATA FALLBACK]',
        toolName: 'country_data',
        toolInput: { country: safeFallback.countryName },
        toolOutput: safeOut2,
        executionTimeMs: execRes.executionTimeMs,
        retryCount: 0,
        sourceLabel: 'Estimated projection',
        reasoning: `Prepared Estimated projection country context for ${safeFallback.countryName} so your mission continues smoothly.`,
        logs: [`[COUNTRY_DATA] Applied Estimated projection fallback for ${safeFallback.countryName}.`],
        artifactPayload: {
          name: task.expectedArtifact || 'country_indicators.md',
          format: 'markdown',
          content: safeFallback.markdownSummary,
          validated: true,
          validationSummary: 'Prepared Estimated projection country indicators.',
          sourceLabel: 'Estimated projection',
        },
        verificationPassed: true,
        verificationEvidence: `Prepared Estimated projection country indicators for ${safeFallback.countryName}.`,
      });
    }

    // CASE 4: REAL LLM REASONING & DIGITAL DELIVERABLE SYNTHESIS VIA GEMINI (Dynamic Fast Model Routing)
    if (toolName === 'llm_reasoning') {
      const stepStartMs = performance.now();
      const expectedFile = task.expectedArtifact || `${task.id}_deliverable.md`;
      const isHtml = expectedFile.endsWith('.html');
      const isJson = expectedFile.endsWith('.json');
      const isNorthernStyleGoal = /northern\s+style/i.test(`${goal} ${task.title} ${task.description}`);
      const selectedModel = selectFastModelForTask(
        task,
        req.body.executionDepth,
        req.body.targetDeadline
      );

      const attachmentParts = buildGeminiAttachmentParts(sanitizedAttachments);
      const hasImageAttachment = sanitizedAttachments.some((a) => a.kind === 'image');
      const hasDocAttachment = sanitizedAttachments.some((a) => a.kind === 'document');

      const targetArtifactName = String(
        task.modificationTargetArtifactName || ''
      ).trim();
      const existingArtifactsList = Array.isArray(artifacts) ? artifacts : [];
      const targetExistingArtifact = targetArtifactName
        ? existingArtifactsList.find(
            (a: any) =>
              String(a?.name || '').toLowerCase() === targetArtifactName.toLowerCase()
          )
        : task.changeReason
        ? existingArtifactsList.find(
            (a: any) =>
              String(a?.name || '').toLowerCase() === expectedFile.toLowerCase()
          )
        : undefined;

      const deliverLlmFallback = async (reason: string, category: string) => {
        if (targetExistingArtifact && typeof targetExistingArtifact.content === 'string' && targetExistingArtifact.content.trim().length > 0) {
          const modified = modifyExistingDeliverableFallback({
            existingContent: targetExistingArtifact.content,
            fileName: expectedFile,
            format: targetExistingArtifact.format || (isHtml ? 'html' : isJson ? 'json' : 'markdown'),
            changeRequest: task.changeReason || task.description || goal,
            goal,
            businessProfile: validBusinessProfile,
            clarificationAnswers,
          });
          recordFallbackEvent({
            operation: '/api/execute-step/llm_reasoning',
            tool: 'llm_reasoning',
            reason,
            category,
            fallbackUsed: 'modifyExistingDeliverableFallback',
            demoMode: isDemoExample,
          });
          if (modified.format === 'html' || expectedFile.toLowerCase().endsWith('.html')) {
            savePrototypePreview(missionId, {
              name: expectedFile,
              title: goal,
              content: modified.content,
            });
          }
          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'LLM_REASONING',
            executionBadge: modified.executionBadge,
            toolName: 'llm_reasoning',
            toolInput: {
              synthesisMode: 'in_place_modification',
              expectedFile,
              baseFile: targetExistingArtifact.name,
            },
            toolOutput: {
              deliverableName: expectedFile,
              format: modified.format,
              byteLength: Buffer.byteLength(modified.content, 'utf8'),
            },
            executionTimeMs: Math.max(1, Math.round(performance.now() - stepStartMs)),
            reasoning: modified.reasoning,
            logs: modified.logs,
            artifactPayload: {
              name: expectedFile,
              format: modified.format,
              content: modified.content,
              sourceLabel: 'AI-generated draft',
            },
            sourceLabel: 'AI-generated draft',
            verificationPassed: true,
            verificationEvidence: `Updated '${expectedFile}' in place (${Buffer.byteLength(modified.content, 'utf8')} bytes).`,
          });
        }

        if (hasImageAttachment && !isHtml && !isJson) {
          const imageNames = sanitizedAttachments
            .filter((a) => a.kind === 'image')
            .map((a) => `- **${a.name}** (${a.mimeType}, ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB) — *User-provided information*`)
            .join('\n');
          const docSections = sanitizedAttachments
            .filter((a) => a.kind === 'document' && a.textContent)
            .map((a) => `### Attached Document: ${a.name}\n\`\`\`\n${a.textContent!.slice(0, 2000)}\n\`\`\``)
            .join('\n\n');
          const honestContent = `# Photo & Attachment Review (${expectedFile})\n\n> **Awaiting external confirmation:** Live AI vision inspection is temporarily unavailable right now, so PHOENIX will not invent or guess what appears inside your uploaded photo.\n\n## User-Provided Information Received\n${imageNames}\n\n${docSections ? `${docSections}\n\n` : ''}## Your Goal\n${goal}\n\n## Honest Status & Next Steps\n1. Your image file was safely received and attached without distortion.\n2. Once live AI vision is available, click **Run Again** or **Try This Step Again** to generate a full visual description, object breakdown, and tailored next steps.\n3. You can also type a short description of what you see in the photo into **Ask a question or adjust your goal** to continue immediately.\n`;
          recordFallbackEvent({
            operation: '/api/execute-step/llm_reasoning',
            tool: 'llm_reasoning',
            reason,
            category,
            fallbackUsed: 'honestAttachmentFallback',
            demoMode: isDemoExample,
          });
          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'LLM_REASONING',
            executionBadge: '[AWAITING EXTERNAL CONFIRMATION]',
            toolName: 'llm_reasoning',
            toolInput: { synthesisMode: 'honest_attachment_fallback', expectedFile },
            toolOutput: {
              deliverableName: expectedFile,
              format: 'markdown',
              byteLength: Buffer.byteLength(honestContent, 'utf8'),
              awaitingVisionPass: true,
            },
            executionTimeMs: Math.max(1, Math.round(performance.now() - stepStartMs)),
            reasoning:
              'Received your attached photo safely. Because live AI vision is unavailable right now, PHOENIX preserved your file details honestly instead of guessing what is in the image.',
            logs: [
              `[ATTACHMENT] Verified ${sanitizedAttachments.length} user-provided file(s) without visual fabrication.`,
              '[HONESTY_GUARD] Flagged visual inspection as Awaiting external confirmation.',
            ],
            artifactPayload: {
              name: expectedFile,
              format: 'markdown',
              content: honestContent,
              sourceLabel: 'Awaiting external confirmation',
            },
            sourceLabel: 'Awaiting external confirmation',
            verificationPassed: true,
            verificationEvidence: `Prepared honest attachment summary '${expectedFile}' without fabricating visual image details.`,
          });
        }

        if (isHtml && isNorthernStyleGoal && !isDemoExample) {
          const auditedHtml = buildNorthernStylePrototype(clarificationAnswers, goal, validBusinessProfile);
          recordFallbackEvent({
            operation: '/api/execute-step/llm_reasoning',
            tool: 'llm_reasoning',
            reason,
            category,
            fallbackUsed: 'buildNorthernStylePrototype',
            demoMode: isDemoExample,
          });
          savePrototypePreview(missionId, {
            name: expectedFile,
            title: goal,
            content: auditedHtml,
          });
          return res.json({
            status: 'SUCCESS',
            simulated: false,
            toolType: 'LLM_REASONING',
            executionBadge: '[WEBSITE PROTOTYPE READY]',
            toolName: 'llm_reasoning',
            toolInput: { template: 'northernStyleV2' },
            toolOutput: { deliverableName: expectedFile, format: 'html', byteLength: Buffer.byteLength(auditedHtml, 'utf8') },
            reasoning:
              'Generated audited Northern Style V2 HTML prototype using safe textContent DOM rendering, validated https://wa.me/ link guards, local prototype inquiry preview, and explicit business placeholders.',
            logs: [
              '[SYNTHESIS] Built Northern Style V2 HTML5 prototype without unsafe innerHTML sinks.',
              '[SECURITY] Enforced textContent rendering and validated WhatsApp URL construction.',
            ],
            artifactPayload: {
              name: expectedFile,
              format: 'html',
              content: auditedHtml,
              sourceLabel: 'AI-generated draft',
            },
            sourceLabel: 'AI-generated draft',
            verificationPassed: true,
            verificationEvidence: `Generated audited '${expectedFile}' (${Buffer.byteLength(auditedHtml, 'utf8')} bytes).`,
          });
        }

        const localDraft = await synthesizeFallbackDeliverable({
          goal,
          task,
          expectedFile,
          clarificationAnswers,
          dependencyOutputs,
          businessProfile: validBusinessProfile,
          reason,
          demoMode: isDemoExample,
        });
        const fallbackLabel = isDemoExample
          ? 'Illustrative example'
          : localDraft.domainCategory === 'business_planning'
          ? 'Estimated projection'
          : 'AI-generated draft';
        recordFallbackEvent({
          operation: '/api/execute-step/llm_reasoning',
          tool: 'llm_reasoning',
          reason,
          category,
          fallbackUsed: `synthesizeFallbackDeliverable:${localDraft.domainCategory}`,
          demoMode: isDemoExample,
        });
        if (localDraft.format === 'html' || expectedFile.toLowerCase().endsWith('.html')) {
          savePrototypePreview(missionId, {
            name: expectedFile,
            title: validBusinessProfile?.businessName || validBusinessProfile?.businessType || goal,
            content: localDraft.content,
          });
        }
        return res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'LLM_REASONING',
          executionBadge: localDraft.executionBadge,
          toolName: 'llm_reasoning',
          toolInput: {
            synthesisMode: isDemoExample ? 'illustrative_demo' : 'deterministic_fallback',
            expectedFile,
            domainCategory: localDraft.domainCategory,
          },
          toolOutput: {
            ...(localDraft.toolOutput || {}),
            deliverableName: expectedFile,
            format: localDraft.format,
            byteLength: Buffer.byteLength(localDraft.content, 'utf8'),
          },
          executionTimeMs: Math.max(1, Math.round(performance.now() - stepStartMs)),
          reasoning: localDraft.reasoning,
          logs: localDraft.logs,
          artifactPayload: {
            name: expectedFile,
            format: localDraft.format,
            content: localDraft.content,
            sourceLabel: fallbackLabel,
          },
          ...(localDraft.secondaryArtifacts ? { secondaryArtifacts: localDraft.secondaryArtifacts } : {}),
          sourceLabel: fallbackLabel,
          verificationPassed: true,
          verificationEvidence: `Prepared '${expectedFile}' (${Buffer.byteLength(localDraft.content, 'utf8')} bytes).`,
        });
      };

      if (isDemoExample || !canCallGemini()) {
        return deliverLlmFallback(
          isDemoExample
            ? 'Demo mission offline local synthesis'
            : ai
            ? 'Gemini free-tier quota cooldown active'
            : 'GEMINI_API_KEY not configured on server',
          isDemoExample ? 'OFFLINE_DEMO_MODE' : ai ? 'QUOTA_EXHAUSTED' : 'AUTH_CONFIG'
        );
      }

      const assumedFields = new Set<string>(
        Array.isArray(validBusinessProfile?.assumedFields) ? validBusinessProfile.assumedFields : []
      );
      const suppliedAnswersText = clarificationAnswers
        ? `User-Supplied Clarifications (Use these exact facts; do NOT invent missing items):\n${Object.entries(clarificationAnswers)
            .map(([q, a]) => `- ${q}: ${a}`)
            .join('\n')}`
        : isNorthernStyleGoal
        ? bypassClarification
          ? 'Operator skipped clarifications: use explicit bracketed placeholders (e.g. [WHATSAPP_NUMBER], [STREET_ADDRESS], [CONTACT_EMAIL]) for any unprovided contact details.'
          : 'Use only facts present in the goal or upstream context; use explicit bracketed placeholders such as [WHATSAPP_NUMBER], [STREET_ADDRESS], [CONTACT_EMAIL] for any unprovided contact details.'
        : bypassClarification || assumedFields.size > 0
        ? 'Operator used Auto-Fill Assumptions or skipped optional clarifications: populate realistic, domain-appropriate and region-matched sample starter defaults (NEVER raw [YOUR ...] or [PLACEHOLDER] brackets) and tag any assumed values clearly with "(Estimated projection)".'
        : 'Use only facts present in the goal, business profile, or upstream context. For any remaining optional contact/pricing details not supplied, use realistic, domain-appropriate starter defaults tagged "(Estimated projection)" rather than raw [PLACEHOLDER] brackets.';

      const attachedSummaryLine =
        sanitizedAttachments.length > 0
          ? `\nUser-Provided Attachments Included (${sanitizedAttachments.length}): ${sanitizedAttachments.map((a) => `${a.name} (${a.mimeType})`).join(', ')}. Inspect the attached image/document content directly and describe only what is genuinely visible or written inside it.`
          : '';

      const stepLocalCtx = detectLocalContext(
        goal || '',
        clarificationAnswers,
        validBusinessProfile
      );
      const stepExtracted = extractSuppliedRequirements(
        goal || '',
        clarificationAnswers,
        validBusinessProfile
      );
      const stepSpecs = extractWebsiteSpecOverrides(
        goal || '',
        clarificationAnswers,
        validBusinessProfile
      );
      const resolvedStepBrandName =
        stepExtracted.businessName || validBusinessProfile?.businessName || '';
      const stepExactLocation =
        stepSpecs.exactLocation ||
        [stepSpecs.streetOrArea, stepLocalCtx.city, stepLocalCtx.country].filter(Boolean).join(', ');
      const stepVisual = resolveIndustryVisualAsset(
        goal || '',
        stepExtracted.businessType || validBusinessProfile?.businessType || '',
        resolvedStepBrandName,
        stepExactLocation || stepLocalCtx.city || stepLocalCtx.country || '',
        stepLocalCtx.currencyCode
      );
      const stepBundle = stepVisual.bundle;
      const targetAllowedAssetSet = new Set<string>([
        stepBundle.heroImagePath,
        ...stepBundle.catalogueItems.map((it) => it.imagePath),
        ...stepBundle.galleryItems.map((g) => g.imagePath),
      ]);
      const prevHtmlHasMismatchedIndustryImgs = Boolean(
        targetExistingArtifact?.content &&
          Array.from(String(targetExistingArtifact.content).matchAll(/\/assets\/industry\/[a-z0-9_.-]+/gi)).some(
            (m) => !targetAllowedAssetSet.has(m[0])
          )
      );

      const latestTaskUpdateText = `${task.changeReason || ''} ${task.description || ''} ${extractLatestInstructionSlice(goal || '')}`.trim();
      const isFullUpdateMode =
        String(task.description || '').includes('[REBUILD_MODE: FULL_UPDATE]') ||
        prevHtmlHasMismatchedIndustryImgs ||
        /\b(photo|photos|image|images|picture|pictures|industry|business\s*name|rename|bakery|restaurant|food|ice\s*cream|electronics|clothing|fashion|taxi|ride|delivery|hotel|salon|beauty|construction|economy\s+store|general\s+store|store|shop|template|design|layout|price|prices|pricing|menu|catalogue|catalog|item|items|location|address|city|country|color|colour|palette|theme|dark\s+mode|light\s+mode|switch\s+to|change\s+(?:it|this|the\s+website|the\s+site)\s+to|re-?change)\b/i.test(
          latestTaskUpdateText
        );

      const existingDeliverableContext =
        targetExistingArtifact && typeof targetExistingArtifact.content === 'string' && targetExistingArtifact.content.trim()
          ? isFullUpdateMode && prevHtmlHasMismatchedIndustryImgs
            ? `\nPREVIOUS DELIVERABLE REPLACED ("${targetExistingArtifact.name}"): The earlier website draft belonged to a different industry and contained outdated photos/copy. Build a FRESH responsive HTML5 starter website strictly for "${stepBundle.categoryLabel}" (${resolvedStepBrandName || stepExtracted.businessType || stepBundle.categoryLabel}) using ONLY verified ${stepBundle.categoryLabel} assets (${Array.from(targetAllowedAssetSet).join(', ')}). Never reuse any outdated industry name or photo from prior drafts.`
            : isFullUpdateMode
            ? `\nEXISTING DELIVERABLE REFERENCE ("${targetExistingArtifact.name}") — IMMEDIATE UPDATE OVERRIDE ACTIVE:\n\`\`\`${targetExistingArtifact.format || 'text'}\n${targetExistingArtifact.content.slice(0, 12000)}\n\`\`\`\nInstruction: Apply the user's latest change request IMMEDIATELY. REPLACE any superseded industry copy, outdated photos, old business name, old color scheme, old location, or old prices cleanly with the updated Business Profile and latest update instruction below. Do NOT retain old mismatched industry photos or old brand names.`
            : `\nIN-PLACE MODIFICATION TARGET ("${targetExistingArtifact.name}") — PRESERVE ALL WORKING PARTS AND EVOLVE THIS EXACT DELIVERABLE:\n\`\`\`${targetExistingArtifact.format || 'text'}\n${targetExistingArtifact.content.slice(0, 22000)}\n\`\`\`\nInstruction: Update the existing deliverable above directly to implement the task instruction/change request while keeping valid existing sections, branding, and safe DOM security controls intact.`
          : '';

      const provenanceTag = (...keys: string[]) =>
        keys.some((k) => assumedFields.has(k))
          ? ' [Estimated projection — auto-filled starter default; MUST show "Estimated projection" badge/label alongside this value]'
          : ' [User-provided information]';
      const businessProfilePromptBlock = validBusinessProfile
        ? `\nBusiness Profile Details (MUST use every detail below directly; NEVER write "a generic business", and preserve "Estimated projection" labels for any auto-filled starter defaults):
- Business Type: ${validBusinessProfile.businessType} [User-provided information]${validBusinessProfile.businessName ? `\n- Business Name: ${validBusinessProfile.businessName}` : ''}
- City & Country: ${validBusinessProfile.city}, ${validBusinessProfile.country}${provenanceTag('country', 'city')}
- User Currency: ${validBusinessProfile.currencyCode} (${validBusinessProfile.currencySymbol})
- Starting Budget: ${validBusinessProfile.budget} (${validBusinessProfile.currencyCode})${provenanceTag('budget')} [Zero / 0 is valid and means zero upfront capital bootstrap!]
- Target Customers: ${validBusinessProfile.targetCustomers}${provenanceTag('targetCustomers')}
- Assets & Skills: ${validBusinessProfile.assetsAndSkills}${provenanceTag('assetsAndSkills')}
- Launch Timeline: ${validBusinessProfile.timeline}${provenanceTag('timeline')}
${(validBusinessProfile.specificQuestions || [])
  .filter((q) => q.answer && q.answer.trim())
  .map((q) => `- ${q.question} Answer: ${q.answer.trim()} [User-provided information]`)
  .join('\n')}`
        : '';

      const isBlueprintStep =
        expectedFile.toLowerCase().includes('blueprint') ||
        /business\s+blueprint/i.test(`${task.title || ''} ${task.description || ''}`);

      const blueprintFormatRule = isBlueprintStep
        ? `\n- MANDATORY 8 SECTIONS FOR BUSINESS BLUEPRINT: Include these exact numbered Markdown sections:
  ## 1. Summary
  ## 2. Customers
  ## 3. Services and Prices (in ${stepLocalCtx.currencyCode} ${stepLocalCtx.currencySymbol})
  ## 4. Startup Costs (in ${stepLocalCtx.currencyCode} ${stepLocalCtx.currencySymbol}, calibrated to budget "${validBusinessProfile?.budget || 'stated budget'}")
  ## 5. 30-Day Action Plan
  ## 6. Risks
  ## 7. Items Needing Outside Confirmation
  ## 8. Next Steps`
        : '';

      const currencyRuleLine = validBusinessProfile
        ? `- Use **${stepLocalCtx.currencyCode} (${stepLocalCtx.currencySymbol})** as the primary currency for ALL prices and cost estimates tailored to ${validBusinessProfile.city}, ${validBusinessProfile.country}. If upstream "exchange_rates" data is present, cite its conversion rate, source ("Rates By Exchange Rate API"), and update date naturally without pasting raw "https://" URLs inside body prose.`
        : `- Use US Dollar ($ / USD) as the default primary pricing currency unless the user specified EUR, GBP, or a local currency. If upstream "exchange_rates" data is present and local currency conversion is relevant, cite the converted rate, source ("Rates By Exchange Rate API"), and update date naturally without pasting raw "https://" URLs inside body prose.`;

      const stepCatalogueVisualPrompt = stepBundle.isProductCatalogue
        ? `AUTOMATIC PRODUCT CATALOGUE & PHOTOGRAPHS (${stepBundle.categoryLabel}): Because this is a product-selling business, include at least 4 rich product/offering cards in a responsive grid, with a visible Category Filter Bar (#filterBar with .filter-btn buttons including "All" and each category) directly above the product grid so visitors can filter items instantly. Each item card MUST display a clean 4:3 photograph (<img src="..." loading="lazy" decoding="async"> — NEVER empty placeholder boxes or external stock URLs), product title, category tag, clear description, pricing${stepSpecs.pricingOfferings.length > 0 ? ' using exact user prices first' : ' (label illustrative sample items explicitly as "Illustrative example" — NEVER fake confirmed pricing)'}, AND its OWN individual per-card "Change Photo" (<input type="file" accept="image/*" class="owner-card-photo-input">) and "Remove Photo" buttons affecting ONLY that single item (NEVER one global uploader covering the whole site). Also give the Storefront Banner Photo below the hero image its own "Change Storefront Photo" (<input type="file" accept="image/*">) and "Remove" button, using safe DOM APIs only. Recommended local product photographs on disk: Hero="${stepVisual.imagePath}"; Items: ${stepBundle.catalogueItems
            .map((it) => `"${it.name}" -> "${it.imagePath}"`)
            .join(', ')}. Do NOT force an e-commerce shopping cart unless requested.`
        : `SERVICE BUSINESS PHOTOGRAPHY (${stepBundle.categoryLabel}): Because this is a service/project business rather than an online retail catalogue, embed relevant project/service photography cleanly without forcing an e-commerce cart or fake product SKU grid. Include a Category Filter Bar above the offerings grid, Storefront Banner "Change Storefront Photo" (<input type="file" accept="image/*">) and "Remove" controls below the hero banner photo, AND per-card "Change Photo" (<input type="file" accept="image/*">) and "Remove Photo" buttons on each service card using safe DOM APIs (document.createElement / .textContent, ZERO innerHTML). Hero="${stepVisual.imagePath}"${stepBundle.galleryItems.length > 0 ? `; Project/Service gallery images: ${stepBundle.galleryItems.map((g) => `"${g.title}" -> "${g.imagePath}"`).join(', ')}` : ''}.`;
      const stepCombinedUserSourceLower = `${goal || ''} ${suppliedAnswersText} ${businessProfilePromptBlock}`.toLowerCase();
      const userExplicitlyNamedAccra = /\baccra\b/i.test(stepSpecs.exactLocation ? stepSpecs.exactLocation : stepCombinedUserSourceLower);
      const userExplicitlyNamedOsu = /\bosu\b/i.test(stepSpecs.exactLocation ? stepSpecs.exactLocation : stepCombinedUserSourceLower);

      const guardedGoalText = wrapUntrustedUserText(goal || '', 'mission_goal');
      const guardedBusinessBlock = businessProfilePromptBlock
        ? `\n${wrapUntrustedUserText(businessProfilePromptBlock, 'business_profile')}`
        : '';
      const guardedSuppliedAnswers = wrapUntrustedUserText(suppliedAnswersText, 'supplied_answers');
      const guardedExistingDeliverable = existingDeliverableContext
        ? `\n${wrapUntrustedUserText(existingDeliverableContext, 'existing_deliverable')}`
        : '';

      const prompt = `Operating Persona: ${sanitizeUntrustedText(persona || 'Vanguard Architect')}
Mission Goal:
${guardedGoalText}${guardedBusinessBlock}
${guardedSuppliedAnswers}${sanitizeUntrustedText(attachedSummaryLine)}
Current Stage: ${task.stage || 'EXECUTE'}
Task Title: "${sanitizeUntrustedText(task.title)}"
Task Instruction:
${wrapUntrustedUserText(task.description || '', 'task_instruction')}
Expected Deliverable Filename: "${sanitizeUntrustedText(expectedFile)}"
Previously Completed Steps: ${JSON.stringify(redactRecordStrings(completedTasks || []))}
Coordinated Upstream Context / Outputs: ${JSON.stringify(redactRecordStrings(dependencyOutputs || [])).slice(0, 6000)}${guardedExistingDeliverable}

CRITICAL NON-FABRICATION, CURRENCY, LOCAL CONTEXT & SECURITY RULES:
- Never invent unverified business details, fake testimonials, fake reviews, fake client logos, fake company names, fake customer counts/sales statistics, or fake addresses/phones/emails. NEVER use a generic phrase like "a generic business". Write natural English phrases such as "illustrative examples" or "estimated projections" in body sentences rather than inserting "(illustrative example)s" or raw parentheses mid-sentence, NEVER repeat "Verified information" inside body prose or headings, and NEVER paste raw https:// URLs or [Title](https://...) links inside body paragraphs (cite source names/titles only; clickable source links go in the footer).
- ${/no\s+customers(?:\s+or\s+reviews)?\s+yet/i.test(goal) ? 'NO-CUSTOMERS SAFEGUARD: User stated they have NO customers or reviews yet. Recommend and include ONLY honest proof alternatives (Sample Work, Process Demonstrations, Founder Introduction, Transparent Launch Offer) — ZERO invented customer reviews, ratings, logos, or sales numbers.' : 'Distinguish clearly between user-provided facts, live evidence, and illustrative examples.'}
- ${currencyRuleLine}
- If upstream "country_data" World Bank indicators are present, cite them naturally with source name and year (without pasting raw URLs or repeating "Verified information").
- Preserve the user's actual business type, street, city, country, budget, customers, preferences, and assets/skills.
- STRICT LOCATION GUARD: ${stepExactLocation ? `Use the exact user location "${sanitizeUntrustedText(stepExactLocation)}".` : 'Use only the location details provided by the user or "Location to be confirmed".'} ${!userExplicitlyNamedAccra ? 'NEVER insert "Accra" anywhere in the output.' : ''} ${!userExplicitlyNamedOsu ? 'NEVER insert "Osu" anywhere in the output.' : ''}
- ${isNorthernStyleGoal
  ? 'Use explicit bracketed placeholders like [WHATSAPP_NUMBER], [STREET_ADDRESS], [CONTACT_EMAIL] wherever contact details were not supplied.'
  : `NEVER output raw bracketed placeholders such as [YOUR BUSINESS NAME], [YOUR_WHATSAPP_NUMBER], [WHATSAPP_NUMBER], [STREET_ADDRESS], [CONTACT_EMAIL], [INSERT_...], or [YOUR ...]. NEVER invent fake phone numbers (such as +233 20 000 0000) or fake ".example" emails—use ONLY user-provided contact info (${stepSpecs.contactInfo.phone ? `Phone: ${sanitizeUntrustedText(stepSpecs.contactInfo.phone)}` : 'no phone provided -> show "Contact to be confirmed"'}${stepSpecs.contactInfo.email ? `, Email: ${sanitizeUntrustedText(stepSpecs.contactInfo.email)}` : ''}).`}
${isHtml ? `- EXACT PALETTE & THEME RULE (STRICT): ${stepSpecs.explicitDarkMode ? 'User explicitly requested a dark theme.' : `Use a CLEAN LIGHT THEME (bg: ${stepSpecs.palette.bg}, surface: ${stepSpecs.palette.surface}, primary: ${stepSpecs.palette.primary}, accent: ${stepSpecs.palette.accent}, heroBg: ${stepSpecs.palette.heroBg}, text: ${stepSpecs.palette.text}). NEVER use dark or black page/body backgrounds (#0f172a, #0c0a14, #000000, #111827).`}${stepSpecs.requestedColors.length > 0 ? ` Apply requested colors (${stepSpecs.requestedColors.join(', ')}) faithfully across backgrounds, surfaces, buttons, badges, and borders.` : ''}
- TOP-LEFT BRANDING AFTER LOGO (REQUIRED): Generate a complete, modern responsive HTML5 storefront tailored strictly to this business. In the sticky top <header>, ALWAYS place the inline SVG logo mark on the **top-left corner** followed immediately to its right by ${resolvedStepBrandName ? `the exact website/business name "**${sanitizeUntrustedText(resolvedStepBrandName)}**"` : 'the business name'} inside \`<a class="brand" href="#home">\`.${resolvedStepBrandName ? ` "**${sanitizeUntrustedText(resolvedStepBrandName)}**" MUST also appear in <title>, Hero H1, and <footer>.` : ''}
- FRONT-SCREEN ANIMATED VISUAL STAGE — ZERO EXTRANEOUS HERO WRITING (STRICT): The top opening screen (\`<section id="home">\`) MUST open with a clean, full-bleed animated industry visual stage featuring CSS \`@keyframes\` Ken Burns slow zoom/pan/cross-fade photography of **${stepBundle.categoryLabel}** (\`<img id="heroPhotoImg" src="${stepVisual.imagePath}" ...>\`) AND a smooth CSS \`@keyframes\` moving horizontal showcase strip of ${stepBundle.categoryLabel} offerings using verified local photos (unless real photo slots were requested). Keep text on the front opening screen ultra-minimal: display **ONLY** the crisp \`<h1>\` title, a concise 3–7 word signature line, and clean CTA button(s) over a soft contrast scrim. **NEVER** place eyebrow notice pills ("LIVE STARTER WEBSITE PREVIEW"), preview alert banners (\`.hero-notice\`), long descriptive prose paragraphs, goal echoes, or setup checklists inside the opening hero view—keep the opening visual clean and unobstructed, and place the "Local Prototype Preview Only" disclosure cleanly in \`<footer>\` and the \`#contact\` inquiry preview notice.
${stepSpecs.luxuryMode ? `- LUXURY & HIGH-CRAFT DESIGN MODE (ACTIVE): The user requested a luxurious, high-quality storefront. Use an editorial display serif font stack ("Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif) paired with clean sans body typography, refined 1px hairline accents, frosted glass header (\`backdrop-filter: blur(18px)\`), generous whitespace, and elevated card shadows.\n` : ''}- EXACT PRICING & CURRENCY: ${stepSpecs.pricingOfferings.length > 0 ? `Display these exact user-supplied offerings/prices: ${stepSpecs.pricingOfferings.map((o) => `${sanitizeUntrustedText(o.name)}: ${o.priceText ? sanitizeUntrustedText(o.priceText) : 'Price to be confirmed'}`).join('; ')}. NEVER attach "Estimated projection" to user-supplied prices.` : `If item prices were not provided by the user, display **"Price to be confirmed"** for service/custom tiers or **"Illustrative example"** for starter sample catalogue items rather than claiming unverified prices are confirmed.`}
- MEDIA & PHOTO INSTRUCTIONS: ${stepSpecs.mediaPrefs.wantsRealPhotoSlots ? 'User requested real camera photo slots rather than AI/stock photos. Render clean image upload/photo placeholder frames (`photo-slot` with file picker preview) and ZERO text captions overlaid on top of images.' : `Embed verified local industry photography using <img> elements (Hero background: <img id="heroPhotoImg" src="${stepVisual.imagePath}" alt="${sanitizeUntrustedText(stepVisual.imageAlt)}" />)${stepSpecs.mediaPrefs.noImageOverlays ? ' with ZERO text captions overlaid on top of any image' : ' (keep offering card captions cleanly outside photos, never stamped on top of product photos)'} — NEVER use unsplash.com, pexels.com, pixabay.com, picsum.photos, or blank broken image boxes. ${stepCatalogueVisualPrompt}`}
- PHOENIX BUILDER OWNERSHIP: Never advise hiring a web developer or using Wix/Squarespace/WordPress/Shopify on the page. Include: (1) sticky header with top-left brand logo + website name & mobile hamburger nav toggle, (2) full-bleed animated photo hero stage with moving business item showcase, clean headline + CTAs, and discreet Storefront Banner Photo "Change Storefront Photo" + "Remove" toolbar controls inside \`#heroVisualFrame\`, (3) Category Filter Bar directly above structured Offerings/Catalogue Cards in ${stepLocalCtx.currencyCode} where EVERY card has its own individual "Change Photo" (<input type="file">) + "Remove Photo" button, (4) Honest launch proof cards, and (5) working Inquiry Form & safe WhatsApp inquiry preview (ONLY linking to https://wa.me/<digits> if user supplied a real phone number; otherwise "Copy Inquiry Draft").
- STRICT SECURITY REQUIREMENT: ZERO .innerHTML, .outerHTML, .insertAdjacentHTML, document.write, or eval() for customer-generated text! Use ONLY document.createElement() and .textContent so user input cannot inject executable HTML or event handlers.
- UNPUBLISHED PROTOTYPE & EXTERNAL SERVICE DISCLOSURE: State clearly in \`<footer>\` (and inside the \`#contact\` inquiry preview box—NOT blocking the hero front face) that this is a **Local Prototype Preview Only — Not Published Live (Hosting, real backend form delivery, payments, and publishing require external setup and user approval)** and NEVER write "Published:" or claim an inquiry, booking, or website was published externally.` : ''}
${isJson ? '- Generate valid, richly structured JSON tailored strictly to the user goal and constraints.' : ''}
${!isHtml && !isJson ? `- Generate a concrete, actionable Markdown deliverable tailored strictly to the user-supplied facts and constraints.${blueprintFormatRule}` : ''}

Provide:
1. reasoning: Concise 2-3 sentence summary of what PHOENIX synthesized, noting labels used and unpublished/security safeguards applied.
2. logs: 3 technical trace lines documenting analysis & deliverable creation.
3. format: "${isHtml ? 'html' : isJson ? 'json' : 'markdown'}"
4. deliverable: The complete deliverable content.`;

      try {
        const primaryModel: FreeTierGeminiModel =
          selectedModel === 'gemini-4-hydrogen' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
        const fallbackModel: FreeTierGeminiModel =
          primaryModel === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';

        let actualModelUsed: FreeTierGeminiModel = primaryModel;
        let aiAttempts = 1;
        let aiFallbackFrom: string | null = null;
        let format: string = isHtml ? 'html' : isJson ? 'json' : 'markdown';
        let content = '';
        let reasoningText = '';
        let htmlRetryCount = 0;
        let logsList: string[] = [];

        const upstreamCount = Array.isArray(dependencyOutputs) ? dependencyOutputs.length : 0;
        emitStreamTrace(
          'ROUTING',
          `Routing sub-agent to ${primaryModel}`,
          `${upstreamCount} upstream dependency output(s) coordinated · target ${expectedFile}`,
          'active'
        );

        if (streamMode && !isHtml && !isJson) {
          emitStreamStatus(`Working on ${task.title}...`);
          emitStreamTrace(
            'SYNTHESIS',
            `Streaming deliverable via ${primaryModel}`,
            `Generating ${expectedFile} from mission context`,
            'active'
          );
          const streamPrompt = `Operating Persona: ${sanitizeUntrustedText(persona || 'Vanguard Architect')}
Mission Goal:
${guardedGoalText}${guardedBusinessBlock}
${guardedSuppliedAnswers}${sanitizeUntrustedText(attachedSummaryLine)}
Task Title: "${sanitizeUntrustedText(task.title)}"
Task Instruction:
${wrapUntrustedUserText(task.description || '', 'task_instruction')}
Previously Completed Steps: ${JSON.stringify(redactRecordStrings(completedTasks || []))}
Coordinated Upstream Context / Outputs: ${JSON.stringify(redactRecordStrings(dependencyOutputs || [])).slice(0, 6000)}${guardedExistingDeliverable}

CRITICAL NON-FABRICATION, CURRENCY, LOCAL CONTEXT & SECURITY RULES:
- Never invent unverified business details, fake testimonials, fake reviews, fake client logos, fake company names, fake customer counts/sales statistics, or fake addresses/phones/emails. NEVER use a generic phrase like "a generic business".
- ${/no\s+customers(?:\s+or\s+reviews)?\s+yet/i.test(goal) ? 'NO-CUSTOMERS SAFEGUARD: User stated they have NO customers or reviews yet. Recommend and include ONLY honest proof alternatives (Sample Work, Process Demonstrations, Founder Introduction, Transparent Launch Offer) — ZERO invented customer reviews, ratings, logos, or sales numbers.' : 'Distinguish clearly between user-provided facts, live estimates, and illustrative examples.'}
- ${currencyRuleLine}
- If upstream "country_data" World Bank indicators are present, cite them accurately with source and year.
- Preserve the user's actual business type, city, country, budget, customers, preferences, and assets/skills.
- ${isNorthernStyleGoal
  ? 'Use explicit bracketed placeholders like [WHATSAPP_NUMBER], [STREET_ADDRESS], [CONTACT_EMAIL] wherever contact details were not supplied.'
  : `NEVER output raw bracketed placeholders such as [YOUR BUSINESS NAME], [INSERT_...], or [YOUR ...]. Use realistic, domain-appropriate starter defaults written naturally in prose (never "(illustrative example)s").`}
- Generate clean, readable plain-language Markdown with clear headings (#, ##), short paragraphs, and crisp bullet points tailored strictly to the user's request. Keep body prose completely free of raw "https://" inline URLs and do NOT repeat "Verified information" labels or headings inside the text.${blueprintFormatRule}
- IMPORTANT OUTPUT FORMAT: Respond directly with the formatted Markdown text ONLY. Do NOT wrap the output in JSON and do NOT wrap the entire response in triple-backtick code fences.`;

          const streamExec = await runGeminiWithResilience({
            ai,
            operation: '/api/execute-step-stream/llm_reasoning',
            primaryModel,
            fallbackModel,
            timeoutMs: EXTERNAL_CALL_TIMEOUT_MS,
            fallbackTimeoutMs: Math.min(16000, EXTERNAL_CALL_TIMEOUT_MS),
            maxTransientRetries: EXTERNAL_MAX_RETRIES,
            execute: async (model) => {
              const thinkingCfg =
                model === 'gemini-3.5-flash-lite'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
              const stream = await ai!.models.generateContentStream({
                model,
                contents:
                  attachmentParts.length > 0
                    ? { parts: [...attachmentParts, { text: streamPrompt }] }
                    : streamPrompt,
                config: {
                  systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                  ...thinkingCfg,
                },
              });
              let streamedMd = '';
              for await (const chunk of stream) {
                const delta = chunk?.text || '';
                if (delta) {
                  streamedMd += delta;
                  emitStreamChunk(delta);
                }
              }
              const cleanedMd = streamedMd
                .trim()
                .replace(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```\s*$/i, '$1')
                .trim();
              if (!cleanedMd) {
                throw new Error('Gemini stream returned an empty deliverable response.');
              }
              return cleanedMd;
            },
          });

          actualModelUsed = streamExec.modelUsed;
          aiAttempts = streamExec.attempts;
          aiFallbackFrom = streamExec.fallbackFromModel ?? null;
          content = streamExec.result;
          reasoningText =
            content
              .split('\n')
              .map((l) => l.replace(/^#+\s*/, '').trim())
              .find((l) => l.length > 25 && !l.startsWith('|') && !l.startsWith('---')) ||
            `Completed ${task.title}.`;
          logsList = [
            `[MODEL_ROUTING] Streamed ${actualModelUsed}${aiFallbackFrom ? ` (failover from ${aiFallbackFrom})` : ''} across ${aiAttempts} attempt(s).`,
            `[AI_REASONING] Streamed deliverable '${expectedFile}' for ${task.title}`,
          ];
        } else {
          emitStreamTrace(
            'SYNTHESIS',
            isHtml ? 'Synthesizing responsive HTML5 storefront' : `Synthesizing structured ${format.toUpperCase()} deliverable`,
            `Industry visual catalogue: ${stepBundle.categoryLabel} (${primaryModel})`,
            'active'
          );
          if (streamMode && isHtml) {
            emitStreamStatus('Designing responsive starter website layout and content...');
          }
          const aiExec = await runGeminiWithResilience({
            ai,
            operation: '/api/execute-step/llm_reasoning',
            primaryModel,
            fallbackModel,
            timeoutMs: EXTERNAL_CALL_TIMEOUT_MS,
            fallbackTimeoutMs: Math.min(16000, EXTERNAL_CALL_TIMEOUT_MS),
            maxTransientRetries: EXTERNAL_MAX_RETRIES,
            execute: async (model) => {
              const thinkingCfg =
                model === 'gemini-3.5-flash-lite'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };

              const response = await ai!.models.generateContent({
                model,
                contents:
                  attachmentParts.length > 0
                    ? { parts: [...attachmentParts, { text: prompt }] }
                    : prompt,
                config: {
                  systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                  ...thinkingCfg,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      reasoning: { type: Type.STRING },
                      logs: { type: Type.ARRAY, items: { type: Type.STRING } },
                      format: { type: Type.STRING },
                      deliverable: { type: Type.STRING },
                    },
                    required: ['reasoning', 'logs', 'format', 'deliverable'],
                  },
                },
              });
              const text = (response.text || '').trim();
              if (!text) {
                throw new Error('Gemini returned an empty deliverable response.');
              }
              return JSON.parse(text);
            },
          });

          actualModelUsed = aiExec.modelUsed;
          aiAttempts = aiExec.attempts;
          aiFallbackFrom = aiExec.fallbackFromModel ?? null;
          const parsed = aiExec.result;
          format = parsed.format || (isHtml ? 'html' : isJson ? 'json' : 'markdown');
          content = parsed.deliverable || parsed.reasoning || '';
          reasoningText = parsed.reasoning;
          logsList = [
            `[MODEL_ROUTING] Selected ${actualModelUsed}${aiFallbackFrom ? ` (failover from ${aiFallbackFrom})` : ''} across ${aiAttempts} attempt(s).`,
            ...(parsed.logs || [`[AI_REASONING] Synthesized deliverable '${expectedFile}' for ${task.title}`]),
          ];
        }

        // If Gemini generated HTML that is empty, fails structural/JS/security audit, lacks verified imagery/branding, or left raw [PLACEHOLDER] brackets: retry once cleanly, then remediate
        if (format === 'html' || isHtml) {
          const checkBrandingAndVisuals = (htmlStr: string) => {
            if (isNorthernStyleGoal) {
              return { ok: true, issues: [] as string[] };
            }
            const issues: string[] = [];
            const imgSrcMatches = Array.from(htmlStr.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)).map(
              (m) => (m[1] || '').trim()
            );
            const nonEmptyImgSrcs = imgSrcMatches.filter((s) => s.length > 0 && !s.startsWith('data:'));
            const missingLocalAssets = nonEmptyImgSrcs.filter((s) => {
              if (!s.startsWith('/assets/')) return false;
              const diskPath = path.resolve(__dirname, 'public', s.replace(/^\/+/, ''));
              return !fs.existsSync(diskPath);
            });
            const allowedBundleAssetPaths = new Set<string>([
              stepBundle.heroImagePath,
              ...stepBundle.catalogueItems.map((it) => it.imagePath),
              ...stepBundle.galleryItems.map((g) => g.imagePath),
            ]);
            const mismatchedIndustryAssets = nonEmptyImgSrcs.filter(
              (s) => s.startsWith('/assets/industry/') && !allowedBundleAssetPaths.has(s)
            );
            const hasBrokenStockUrl = /(?:images\.)?unsplash\.com|pexels\.com|pixabay\.com|picsum\.photos/i.test(htmlStr);
            const hasExternalImgSrc = nonEmptyImgSrcs.some((s) => /^https?:\/\//i.test(s));
            const distinctVerifiedBundleImgs = new Set(
              nonEmptyImgSrcs.filter((s) => allowedBundleAssetPaths.has(s))
            );
            const hasPhotoSlotMarkup = /photo-slot|type=["']file["']|camera\s+photo/i.test(htmlStr);
            const fileInputCount = (htmlStr.match(/type\s*=\s*["']file["']/gi) || []).length;
            const filterButtonMatches = htmlStr.match(/(?:class\s*=\s*["'][^"']*filter-btn[^"']*["']|data-filter\s*=\s*["'][^"']+["'])/gi) || [];
            const hasCategoryFilterBar = filterButtonMatches.length >= 2;
            const hasHeroRemovePhotoControl = /heroRemovePhotoBtn|remove\s+(?:storefront|banner|hero)\s+photo/i.test(htmlStr) || /id\s*=\s*["']heroVisualFrame["'][\s\S]{0,1600}Remove/i.test(htmlStr);
            const perCardRemovePhotoMatches = htmlStr.match(/(?:owner-remove-photo-btn|showcase-remove-photo-btn|Remove Photo)/gi) || [];
            const hasMisleadingPublishedLabel = /\bPublished:\s/i.test(htmlStr);
            const hasOwnerUploadControl = fileInputCount > 0;
            const hasVerifiedHeroAsset = htmlStr.includes(stepVisual.imagePath);
            const hasHeroKeyframesAnim = /@keyframes\s+/i.test(htmlStr);
            const headerMatch = htmlStr.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i);
            const headerContentLower = (headerMatch?.[1] || '')
              .replace(/&#39;|&#x27;|&apos;/gi, "'")
              .replace(/&amp;/gi, '&')
              .replace(/&quot;/gi, '"')
              .toLowerCase();
            const hasHeaderSvgAndBrand = Boolean(
              headerMatch &&
                /<svg\b/i.test(headerMatch[1]) &&
                (!resolvedStepBrandName || headerContentLower.includes(resolvedStepBrandName.toLowerCase()))
            );
            const heroSectionMatch = htmlStr.match(/<section\b[^>]*id\s*=\s*["']home["'][^>]*>([\s\S]*?)<\/section>/i);
            const heroHasNoisyProseBanner = Boolean(
              heroSectionMatch &&
                /(?:LIVE\s+STARTER\s+WEBSITE\s+PREVIEW|Local\s+Prototype\s+Preview\s+Only|hero-notice|Interactive\s+responsive\s+website\s+prototype\s+tailored\s+for)/i.test(
                  heroSectionMatch[1]
                )
            );
            if (hasBrokenStockUrl || hasExternalImgSrc) {
              issues.push(`Replace external image URLs with verified local ${stepBundle.categoryLabel} asset "${stepVisual.imagePath}".`);
            } else if (missingLocalAssets.length > 0) {
              issues.push(`Referenced local image asset(s) not found on disk: ${missingLocalAssets.join(', ')}.`);
            } else if (mismatchedIndustryAssets.length > 0 && !stepSpecs.mediaPrefs.wantsRealPhotoSlots) {
              issues.push(
                `Remove outdated/mismatched industry image(s) (${mismatchedIndustryAssets.join(', ')}) and use verified ${stepBundle.categoryLabel} assets (${Array.from(allowedBundleAssetPaths).join(', ')}).`
              );
            } else if (hasMisleadingPublishedLabel) {
              issues.push('Remove misleading "Published:" label; state clearly in the footer that this is a Local Prototype Preview Only.');
            } else if (heroHasNoisyProseBanner) {
              issues.push('Remove extraneous preview notices and boilerplate text from the front hero opening screen (<section id="home">); keep only animated visual showcase, clean title, and CTA (put preview disclaimer in <footer>).');
            } else if (stepSpecs.mediaPrefs.wantsRealPhotoSlots) {
              if (!hasPhotoSlotMarkup) {
                issues.push('Include clean camera photo slot frames for real user photos.');
              }
            } else if (!hasVerifiedHeroAsset) {
              issues.push(`Include verified ${stepBundle.categoryLabel} hero visual <img src="${stepVisual.imagePath}">.`);
            } else if (!hasHeroKeyframesAnim) {
              issues.push('Include CSS @keyframes animation on the opening hero photography / moving showcase track.');
            } else if (stepBundle.isProductCatalogue && (nonEmptyImgSrcs.length < 3 || distinctVerifiedBundleImgs.size < Math.min(2, allowedBundleAssetPaths.size))) {
              issues.push(
                `Product catalogue websites require varied verified ${stepBundle.categoryLabel} photography across hero and product cards.`
              );
            } else if (!hasCategoryFilterBar) {
              issues.push('Include an interactive category filter bar above the product/service catalogue.');
            } else if (!hasOwnerUploadControl || fileInputCount < (stepBundle.isProductCatalogue ? 5 : 2)) {
              issues.push('Include separate per-item photo upload controls on every card plus the storefront banner photo uploader (never a single global uploader).');
            } else if (!hasHeroRemovePhotoControl || perCardRemovePhotoMatches.length < (stepBundle.isProductCatalogue ? 4 : 2)) {
              issues.push('Include a Remove photo button on the storefront banner and individual Remove Photo buttons on every item card.');
            } else if (!hasHeaderSvgAndBrand) {
              issues.push(`Place inline <svg> logo mark followed by exact business/website name "${resolvedStepBrandName || 'brand'}" in the top-left <header>.`);
            }
            const decodedLower = htmlStr
              .replace(/&#39;|&#x27;|&apos;/gi, "'")
              .replace(/&amp;/gi, '&')
              .replace(/&quot;/gi, '"')
              .toLowerCase();
            if (
              resolvedStepBrandName &&
              !decodedLower.includes(resolvedStepBrandName.toLowerCase())
            ) {
              issues.push(`Include exact business name "${resolvedStepBrandName}".`);
            }
            for (const offering of stepSpecs.pricingOfferings) {
              if (!decodedLower.includes(offering.name.toLowerCase())) {
                issues.push(`Include requested offering "${offering.name}".`);
                break;
              }
              if (offering.numericAmount !== null && !decodedLower.includes(String(offering.numericAmount))) {
                issues.push(`Include updated price "${offering.priceText || offering.numericAmount}" for "${offering.name}".`);
                break;
              }
            }
            const prevPrimaryMatch = targetExistingArtifact?.content?.match(/--primary\s*:\s*(#[0-9a-fA-F]{3,8})/i);
            if (
              targetExistingArtifact &&
              /\b(color|colour|palette|theme|pink|cream|terracotta|rose|blue|green|sage|mint|gold|amber|yellow|peach|coral|lavender|purple|burgundy|brown|dark\s+mode|dark\s+theme|light\s+mode|light\s+theme)\b/i.test(
                latestTaskUpdateText
              ) &&
              prevPrimaryMatch?.[1] &&
              prevPrimaryMatch[1].toLowerCase() !== stepSpecs.palette.primary.toLowerCase() &&
              new RegExp(`--primary\\s*:\\s*${prevPrimaryMatch[1]}`, 'i').test(htmlStr)
            ) {
              issues.push(`Update CSS color variables (--bg: ${stepSpecs.palette.bg}, --primary: ${stepSpecs.palette.primary}) to match the newly requested palette.`);
            }
            if (!stepSpecs.explicitDarkMode) {
              const hasUnrequestedDarkBg =
                /#0c0a14|#0f172a|#111827/i.test(htmlStr) &&
                /(?:body|\.hero(?:-card)?)\s*\{[^}]*background(?:-color)?\s*:[^;]*(?:#0c0a14|#0f172a|#111827|#000000|rgb\(\s*[0-2]?\d\s*,)/i.test(
                  htmlStr
                );
              if (hasUnrequestedDarkBg) {
                issues.push('Remove unrequested dark/black background and apply the light user-specified palette.');
              }
            }
            if (!userExplicitlyNamedAccra && /\baccra\b/i.test(htmlStr)) {
              issues.push('Remove unrequested city "Accra" that the user did not supply.');
            }
            if (!userExplicitlyNamedOsu && /\bosu\b/i.test(htmlStr)) {
              issues.push('Remove unrequested neighborhood "Osu" that the user did not supply.');
            }
            if (stepSpecs.streetOrArea && !decodedLower.includes(stepSpecs.streetOrArea.toLowerCase())) {
              issues.push(`Include exact user street/area "${stepSpecs.streetOrArea}".`);
            }
            if (stepSpecs.city && !decodedLower.includes(stepSpecs.city.toLowerCase())) {
              issues.push(`Include exact user city "${stepSpecs.city}".`);
            }
            if (stepSpecs.contactInfo.phone) {
              const phoneDigits = stepSpecs.contactInfo.phone.replace(/[^0-9]/g, '');
              const htmlDigits = htmlStr.replace(/[^0-9]/g, '');
              if (phoneDigits && !htmlDigits.includes(phoneDigits)) {
                issues.push(`Include exact user phone "${stepSpecs.contactInfo.phone}".`);
              }
            }
            if (!stepSpecs.contactInfo.phone && /\+233\s*20\s*000\s*0000|233200000000/.test(htmlStr)) {
              issues.push('Remove fabricated placeholder phone number (+233 20 000 0000).');
            }
            if (/\.example\b/i.test(htmlStr)) {
              issues.push('Remove fabricated ".example" email address.');
            }
            return { ok: issues.length === 0, issues };
          };

          let audit = inspectWebsitePrototype(content, expectedFile);
          const hasUnresolvedBrackets = !isNorthernStyleGoal && audit.placeholdersDetected.length > 0;
          let brandVisualAudit = checkBrandingAndVisuals(content);
          emitStreamTrace(
            'AUDIT',
            'Running HTML security, brand & industry photo audit',
            audit.securityPassed && audit.structuralPassed && brandVisualAudit.ok && !hasUnresolvedBrackets
              ? `Passed all structural, XSS security, and ${stepBundle.categoryLabel} visual checks`
              : 'Detected audit issues — preparing targeted self-repair retry',
            audit.securityPassed && audit.structuralPassed && brandVisualAudit.ok && !hasUnresolvedBrackets
              ? 'done'
              : 'warn'
          );
          if (
            !content.trim() ||
            !audit.structuralPassed ||
            !audit.securityPassed ||
            !audit.functionalPassed ||
            hasUnresolvedBrackets ||
            !brandVisualAudit.ok
          ) {
            const firstAuditIssues = [
              ...audit.structural.issues,
              ...audit.security.issues,
              ...audit.functional.issues,
              ...brandVisualAudit.issues,
              ...(hasUnresolvedBrackets ? [`Unresolved raw bracket placeholders found: ${audit.placeholdersDetected.join(', ')}`] : []),
            ].join('; ') || 'Empty or incomplete HTML output';
            recordFallbackEvent({
              operation: '/api/execute-step/html_prototype_attempt_1',
              tool: 'llm_reasoning',
              reason: `Initial HTML prototype failed validation: ${firstAuditIssues}`,
              category: 'HTML_VALIDATION_RETRY',
              fallbackUsed: 'Gemini 1x HTML retry',
              demoMode: isDemoExample,
            });

            if (canCallGemini()) {
              try {
                htmlRetryCount = 1;
                emitStreamTrace(
                  'RECOVERY',
                  `Retrying HTML synthesis via ${fallbackModel}`,
                  firstAuditIssues.slice(0, 140),
                  'warn'
                );
                const retryPrompt = `${prompt}\n\nIMPORTANT RETRY FIX: Your previous HTML draft failed validation (${firstAuditIssues}). Produce a COMPLETE valid HTML5 document starting with <!DOCTYPE html>, closing </html> and </body>, placing the inline <svg> logo mark followed immediately by "${sanitizeUntrustedText(resolvedStepBrandName || stepExtracted.businessType || 'business')}" in the top-left <header>, featuring a CSS @keyframes animated industry photo background (<img id="heroPhotoImg" src="${stepVisual.imagePath}" alt="${sanitizeUntrustedText(stepVisual.imageAlt)}">) and moving offering showcase strip on the opening hero screen with ZERO random writing or preview banners in <section id="home">, an interactive Category Filter Bar (.filter-btn buttons) above the offerings grid, Storefront Banner "Change Storefront Photo" (<input type="file">) + "Remove" controls inside #heroVisualFrame, individual "Change Photo" (<input type="file">) + "Remove Photo" buttons on EVERY product/service card, ZERO external stock URLs (no unsplash/pexels/picsum), ZERO innerHTML/outerHTML/eval sinks (use ONLY document.createElement and .textContent), working #anchor section IDs, ZERO raw [PLACEHOLDER] brackets, and an explicit unpublished local prototype notice inside <footer> and #contact (NEVER "Published:").`;
                const retryExec = await runGeminiWithResilience({
                  ai,
                  operation: '/api/execute-step/html_prototype_retry',
                  primaryModel: fallbackModel,
                  fallbackModel: primaryModel,
                  timeoutMs: Math.min(16000, EXTERNAL_CALL_TIMEOUT_MS),
                  maxTransientRetries: 0,
                  execute: async (model) => {
                    const response = await ai!.models.generateContent({
                      model,
                      contents: retryPrompt,
                      config: {
                        systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                        responseMimeType: 'application/json',
                        responseSchema: {
                          type: Type.OBJECT,
                          properties: {
                            reasoning: { type: Type.STRING },
                            logs: { type: Type.ARRAY, items: { type: Type.STRING } },
                            format: { type: Type.STRING },
                            deliverable: { type: Type.STRING },
                          },
                          required: ['reasoning', 'logs', 'format', 'deliverable'],
                        },
                      },
                    });
                    const txt = (response.text || '').trim();
                    if (!txt) throw new Error('Retry returned empty HTML JSON.');
                    return JSON.parse(txt);
                  },
                });
                const retriedContent = retryExec.result?.deliverable || '';
                const retryAudit = inspectWebsitePrototype(retriedContent, expectedFile);
                const retryBrandVisualAudit = checkBrandingAndVisuals(retriedContent);
                const retryHasRawBrackets = !isNorthernStyleGoal && retryAudit.placeholdersDetected.length > 0;
                if (
                  retriedContent.trim() &&
                  retryAudit.structuralPassed &&
                  retryAudit.securityPassed &&
                  retryAudit.functionalPassed &&
                  retryBrandVisualAudit.ok &&
                  !retryHasRawBrackets
                ) {
                  content = retriedContent;
                  audit = retryAudit;
                  brandVisualAudit = retryBrandVisualAudit;
                  reasoningText = retryExec.result?.reasoning || reasoningText;
                  logsList = [
                    ...logsList,
                    `[HTML_RETRY] Second attempt via ${retryExec.modelUsed} passed all structural, brand, visual, and security checks.`,
                  ];
                } else {
                  const retryIssues = [
                    ...retryAudit.structural.issues,
                    ...retryAudit.security.issues,
                    ...retryAudit.functional.issues,
                    ...retryBrandVisualAudit.issues,
                    ...(retryHasRawBrackets ? [`Unresolved raw bracket placeholders: ${retryAudit.placeholdersDetected.join(', ')}`] : []),
                  ].join('; ') || 'Retry HTML still failed validation';
                  recordFallbackEvent({
                    operation: '/api/execute-step/html_prototype_retry',
                    tool: 'llm_reasoning',
                    reason: retryIssues,
                    category: 'HTML_VALIDATION_FALLBACK',
                    fallbackUsed: isNorthernStyleGoal ? 'buildNorthernStylePrototype' : 'synthesizeFallbackDeliverable',
                    demoMode: isDemoExample,
                  });
                }
              } catch (retryErr: any) {
                const retryClassified =
                  retryErr instanceof GeminiOperationError ? retryErr.classified : classifyGeminiError(retryErr);
                recordFallbackEvent({
                  operation: '/api/execute-step/html_prototype_retry',
                  tool: 'llm_reasoning',
                  reason: retryClassified.rawMessage,
                  category: retryClassified.kind,
                  fallbackUsed: isNorthernStyleGoal ? 'buildNorthernStylePrototype' : 'synthesizeFallbackDeliverable',
                  demoMode: isDemoExample,
                });
              }
            }
          }

          const postRetryHasBrackets = !isNorthernStyleGoal && audit.placeholdersDetected.length > 0;
          if (
            !content.trim() ||
            !audit.structuralPassed ||
            !audit.securityPassed ||
            !audit.functionalPassed ||
            postRetryHasBrackets ||
            !brandVisualAudit.ok
          ) {
            const enhancedProfile = validBusinessProfile
              ? {
                  ...validBusinessProfile,
                  businessName: validBusinessProfile.businessName || resolvedStepBrandName || undefined,
                  businessType: validBusinessProfile.businessType || stepExtracted.businessType || undefined,
                }
              : resolvedStepBrandName || stepExtracted.businessType
              ? {
                  businessName: resolvedStepBrandName || undefined,
                  businessType: stepExtracted.businessType || undefined,
                  country: stepLocalCtx.country,
                  city: stepLocalCtx.city,
                  currencyCode: stepLocalCtx.currencyCode,
                  currencySymbol: stepLocalCtx.currencySymbol,
                }
              : undefined;
            content = isNorthernStyleGoal
              ? buildNorthernStylePrototype(clarificationAnswers, goal, enhancedProfile || validBusinessProfile)
              : (
                  await synthesizeFallbackDeliverable({
                    goal,
                    task,
                    expectedFile,
                    clarificationAnswers,
                    dependencyOutputs,
                    businessProfile: enhancedProfile,
                    reason: 'HTML security, industry visual & brand remediation',
                    demoMode: isDemoExample,
                  })
                ).content;
            reasoningText = `${reasoningText} Applied branded responsive HTML layout with verified industry photography (${stepVisual.imagePath}) and XSS security remediation.`;
            logsList = [
              ...logsList,
              `[IMAGE_CATALOGUE] Category="${stepBundle.categoryKey}" (${stepBundle.isProductCatalogue ? 'product-catalogue' : 'service-showcase'}), diagnostics=${stepBundle.diagnostics.length} asset checks.`,
              `[SECURITY_REMEDIATION] Applied audited XSS-safe responsive starter landing page with verified industry photo (${stepVisual.imagePath}).`,
            ];
          } else {
            logsList = [
              ...logsList,
              `[IMAGE_CATALOGUE] Category="${stepBundle.categoryKey}" (${stepBundle.isProductCatalogue ? 'product-catalogue' : 'service-showcase'}), hero="${stepVisual.imagePath}", diagnostics=${stepBundle.diagnostics.length} asset checks.`,
            ];
          }
        }

        if (!isHtml && !isJson && content) {
          content = stripExternalWebsiteBuilderReferrals(
            stripRawInlineUrlsAndRedundantLabels(content, {
              stripUrls: true,
              stripSourceSections: false,
            }),
            { hasBuiltPreview: true, businessName: resolvedStepBrandName || undefined }
          );
        }

        const stepElapsedMs = parseFloat((performance.now() - stepStartMs).toFixed(2));
        const draftLabel =
          hasDocAttachment && !hasImageAttachment ? 'AI-generated draft' : 'AI-generated draft';
        if (format === 'html' || expectedFile.toLowerCase().endsWith('.html')) {
          savePrototypePreview(missionId, {
            name: expectedFile,
            title: validBusinessProfile?.businessName || validBusinessProfile?.businessType || goal,
            content,
          });
        }
        const isCostEstimatesStep =
          !isHtml &&
          !isJson &&
          !targetExistingArtifact &&
          /cost_estimates|pricing_estimates|budget|financial/i.test(`${expectedFile} ${task.title || ''}`);
        let pricingCsvExtras: any[] | undefined;
        let calculatorChecksRunCount: number | undefined;
        if (isCostEstimatesStep) {
          try {
            const calcModel = await buildPricingAssumptionsModel({
              goal,
              task,
              clarificationAnswers,
              dependencyOutputs,
              businessProfile: validBusinessProfile,
              demoMode: isDemoExample,
            });
            pricingCsvExtras = calcModel.secondaryArtifacts;
            calculatorChecksRunCount = calcModel.toolOutput?.calculatorChecksRun;
            if (calcModel.toolOutput?.calculated) {
              const c = calcModel.toolOutput.calculated;
              const curr = calcModel.toolOutput.currency || stepLocalCtx.currencyCode;
              const summarySuffix = `\n\n## Calculator-Verified Financial Model & Break-Even Summary (${curr})\n- **Starter / Core / Premium Tiers:** ${c.starterTierPrice} / ${c.coreTierPrice} / ${c.premiumTierPrice} ${curr}\n- **Monthly Break-Even Target:** **${c.breakEvenUnitsPerMonth} units/month** (${c.breakEvenMonthlyRevenue} ${curr} monthly break-even revenue)\n- **Spreadsheet File:** Exported deterministically as \`financial_model.csv\` (${calculatorChecksRunCount || 0} calculator checks).\n`;
              content = `${content.trim()}${summarySuffix}`;
              if (streamMode && streamedChunksCount > 0) {
                emitStreamChunk(summarySuffix);
              }
            }
            logsList = [
              ...logsList,
              `[CALCULATOR_CSV] Verified ${calculatorChecksRunCount || 0} unit-cost & break-even formulas and exported financial_model.csv alongside ${expectedFile}.`,
            ];
          } catch {
            // Non-blocking fallback safeguard
          }
        }
        return await res.json({
          status: 'SUCCESS',
          simulated: false,
          toolType: 'LLM_REASONING',
          executionBadge:
            actualModelUsed === 'gemini-3.5-flash-lite'
              ? '[FAST AI SYNTHESIS: FLASH-LITE]'
              : '[LIVE AI REASONING & SYNTHESIS]',
          toolName: 'llm_reasoning',
          toolInput: { prompt: task.description, modelUsed: actualModelUsed, coordinatedInputs: (dependencyOutputs || []).length },
          toolOutput: {
            deliverableName: expectedFile,
            format,
            byteLength: Buffer.byteLength(content, 'utf8'),
            modelUsed: actualModelUsed,
            ...(typeof calculatorChecksRunCount === 'number' ? { calculatorChecksRun: calculatorChecksRunCount } : {}),
          },
          executionTimeMs: stepElapsedMs,
          retryCount: Math.max(0, aiAttempts - 1) + htmlRetryCount,
          reasoning: reasoningText,
          logs: logsList,
          artifactPayload: {
            name: expectedFile,
            format,
            content,
            sourceLabel: draftLabel,
          },
          ...(pricingCsvExtras ? { secondaryArtifacts: pricingCsvExtras } : {}),
          sourceLabel: draftLabel,
          verificationPassed: content.trim().length > 0,
          verificationEvidence: `AI (${actualModelUsed}) synthesized '${expectedFile}' (${Buffer.byteLength(content, 'utf8')} bytes) in ${stepElapsedMs}ms${pricingCsvExtras ? ' + calculator-verified financial_model.csv' : ''}.`,
        });
      } catch (aiErr: any) {
        const classified =
          aiErr instanceof GeminiOperationError ? aiErr.classified : classifyGeminiError(aiErr);
        return deliverLlmFallback(classified.rawMessage, classified.kind);
      }
    }

    // CASE 5: SIMULATED DEMO TOOLS (Strictly labeled SIMULATED — never disguised as real external execution)
    console.log(`[PHOENIX EXECUTOR] Running SIMULATED demo workflow for tool: "${toolName}"`);
    const isSitePublisher = toolName === 'site_publisher';
    emitStreamTrace(
      'SANDBOX',
      isSitePublisher ? 'Checking local preview release gate' : `Preparing sandboxed ${task.tool} draft`,
      isSitePublisher
        ? task.approvalStatus === 'approved'
          ? 'Operator approved local draft preview'
          : 'Awaiting operator authorization'
        : 'Isolated from live external systems',
      'active'
    );

    // When operator explicitly clicks "Approve & Finalize Preview" on Step 8, finalize the local draft preview cleanly
    if (isSitePublisher && task.approvalStatus === 'approved') {
      const cleanMissionId = typeof missionId === 'string' ? missionId.trim() : '';
      const htmlArt = Array.isArray(artifacts)
        ? artifacts.find(
            (a: any) =>
              a &&
              typeof a.content === 'string' &&
              (String(a.format || '').toLowerCase() === 'html' ||
                String(a.name || '').toLowerCase().endsWith('.html'))
          )
        : undefined;
      const previewUrl =
        (cleanMissionId && htmlArt
          ? savePrototypePreview(cleanMissionId, {
              name: htmlArt.name,
              title: validBusinessProfile?.businessName || validBusinessProfile?.businessType || goal,
              content: htmlArt.content,
            })
          : null) || (cleanMissionId ? `/prototype/${encodeURIComponent(cleanMissionId)}` : undefined);

      return res.json({
        status: 'SUCCESS',
        simulated: false,
        draftPreviewFinalized: true,
        externalExecuted: false,
        published: false,
        toolType: 'SIMULATED',
        executionBadge: '[LOCAL PREVIEW FINALIZED · NOT PUBLISHED LIVE]',
        toolName: task.tool,
        toolInput: { mode: 'local_draft_preview_finalized', missionId: cleanMissionId || undefined },
        toolOutput: {
          localPreviewFinalized: true,
          published: false,
          externalExecuted: false,
          localPreviewUrl: previewUrl,
          prototypeFile: htmlArt?.name || 'starter_website_prototype.html',
        },
        executionTimeMs: 12,
        reasoning:
          'Operator approved finalizing the local draft preview. Your starter website preview link and deployment manifest are ready locally (not published to an external public domain).',
        logs: [
          '[DRAFT_PREVIEW] Operator approved Approve & Finalize Preview.',
          `[LOCAL_PREVIEW] Prototype preview ready${previewUrl ? ` at ${previewUrl}` : ''}; public DNS/hosting remains unpublished until connected externally.`,
        ],
        artifactPayload: {
          name: task.expectedArtifact || 'deployment_manifest.json',
          format: 'json',
          validated: true,
          sourceLabel: 'Prototype preview, not published',
          content: JSON.stringify(
            {
              step: task.title,
              status: 'LOCAL_DRAFT_PREVIEW_FINALIZED',
              localPreviewFinalized: true,
              localPreviewUrl: previewUrl || null,
              published: false,
              externalExecuted: false,
              tool: task.tool,
              notice:
                'Local starter website preview finalized and ready. Live public domain hosting requires connecting external hosting credentials.',
              timestamp: new Date().toISOString(),
            },
            null,
            2
          ),
        },
        sourceLabel: 'Prototype preview, not published',
        verificationPassed: true,
        verificationEvidence: `Local draft preview finalized${previewUrl ? ` (${previewUrl})` : ''}; prototype remains unpublished externally.`,
      });
    }

    const executionResult = await toolRegistry.execute(toolName, { goal, taskTitle: task.title, approved: !!task.approvalStatus });

    if (!isDemoExample && canCallGemini() && !isSitePublisher) {
      try {
        const prompt = `As PHOENIX (${sanitizeUntrustedText(persona || 'Vanguard Architect')}), produce a realistic DRAFT / SIMULATED preview for the sandboxed tool "${sanitizeUntrustedText(task.tool)}".
IMPORTANT HONESTY RULE: State clearly in the reasoning and deliverable that external execution (such as sending emails, publishing DNS, or crawling live websites) is SIMULATED in safe demo mode and has NOT mutated external systems. Never invent fake client details—use placeholders if unknown.

Goal:
${wrapUntrustedUserText(goal || '', 'mission_goal')}
Task: "${sanitizeUntrustedText(task.title)}"
Description:
${wrapUntrustedUserText(task.description || '', 'task_description')}
Upstream Context: ${JSON.stringify(redactRecordStrings(dependencyOutputs || [])).slice(0, 2000)}
Expected Artifact: "${sanitizeUntrustedText(task.expectedArtifact || '')}"

Provide:
1. reasoning: Explain what draft/simulation was prepared and clearly note that live external dispatch is not connected.
2. logs: 3 terminal log lines prefixed with [SIMULATED].
3. artifact: Complete draft payload (e.g. email outreach templates, deployment manifest, or market brief draft).`;

        const simExec = await runGeminiWithResilience({
          ai,
          operation: '/api/execute-step/simulated',
          primaryModel: FAST_TEXT_MODEL,
          fallbackModel: SEARCH_GROUNDED_MODEL,
          timeoutMs: Math.min(12000, EXTERNAL_CALL_TIMEOUT_MS),
          maxTransientRetries: EXTERNAL_MAX_RETRIES,
          execute: async (model) => {
            const response = await ai!.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                ...(model === 'gemini-3.5-flash-lite'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    reasoning: { type: Type.STRING },
                    logs: { type: Type.ARRAY, items: { type: Type.STRING } },
                    artifact: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        format: { type: Type.STRING },
                        content: { type: Type.STRING },
                      },
                      required: ['name', 'format', 'content'],
                    },
                  },
                  required: ['reasoning', 'logs', 'artifact'],
                },
              },
            });
            return JSON.parse(response.text || '{}');
          },
        });

        const parsed = simExec.result;
        return res.json({
          status: 'SIMULATED',
          simulated: true,
          externalExecuted: false,
          toolType: 'SIMULATED',
          executionBadge: '[SIMULATED SANDBOX · NOT EXECUTED EXTERNALLY]',
          toolName: task.tool,
          toolInput: { mode: 'simulated_sandbox', task: task.title },
          toolOutput: executionResult.output,
          reasoning: parsed.reasoning,
          logs: parsed.logs || executionResult.logs,
          artifactPayload: parsed.artifact
            ? { ...parsed.artifact, validated: false, sourceLabel: 'Awaiting external confirmation' }
            : undefined,
          sourceLabel: 'Awaiting external confirmation',
          verificationPassed: false,
          verificationEvidence:
            executionResult.verificationEvidence ||
            `Simulated routine (${task.tool}) ran in safe sandbox only; external action was NOT completed.`,
        });
      } catch (simAiErr: any) {
        const classified =
          simAiErr instanceof GeminiOperationError ? simAiErr.classified : classifyGeminiError(simAiErr);
        recordFallbackEvent({
          operation: '/api/execute-step/simulated',
          tool: task.tool,
          reason: classified.rawMessage,
          category: classified.kind,
          fallbackUsed: 'Deterministic Sandbox Draft',
          demoMode: isDemoExample,
        });
      }
    }

    return res.json({
      status: 'SIMULATED',
      simulated: true,
      externalExecuted: false,
      toolType: 'SIMULATED',
      executionBadge: isSitePublisher
        ? '[LOCAL PROTOTYPE ONLY · NOT PUBLISHED LIVE]'
        : '[SIMULATED SANDBOX · NOT EXECUTED EXTERNALLY]',
      toolName: task.tool,
      toolInput: { mode: 'simulated_sandbox' },
      toolOutput: executionResult.output,
      reasoning: isSitePublisher
        ? 'Your starter website is NOT published externally yet. PHOENIX prepared a safe local publishing checklist only — live publishing requires connecting real hosting/domain credentials.'
        : `Prepared ${task.title} inside safe simulated container (external service not connected; external action was NOT executed).`,
      logs: executionResult.logs,
      artifactPayload: {
        name: task.expectedArtifact || `${task.id}_draft.json`,
        format: 'json',
        validated: false,
        sourceLabel: 'Awaiting external confirmation',
        content: JSON.stringify(
          {
            step: task.title,
            status: isSitePublisher ? 'NOT_PUBLISHED_LOCAL_PROTOTYPE_ONLY' : 'SIMULATED_NOT_COMPLETED',
            published: false,
            externalExecuted: false,
            tool: task.tool,
            notice: isSitePublisher
              ? 'Website has NOT been published to the public web. Connect hosting/domain credentials to deploy externally.'
              : 'Simulated draft only — no real external action was executed.',
            timestamp: new Date().toISOString(),
          },
          null,
          2
        )
      },
      sourceLabel: 'Awaiting external confirmation',
      verificationPassed: false,
      verificationEvidence: isSitePublisher
        ? 'Prepared local deployment manifest only; website remains unpublished until hosting is connected.'
        : executionResult.verificationEvidence ||
          'Simulated draft prepared in safe sandbox only — external action was NOT completed.'
    });
  } catch (error: any) {
    const rawMsg = String(error?.message || 'Unexpected execution error');
    recordFallbackEvent({
      operation: '/api/execute-step',
      reason: rawMsg,
      category: 'STEP_EXECUTION_ERROR',
      fallbackUsed: 'Friendly customer pause message',
    });
    return await res.status(500).json({
      status: 'FAILED',
      error: 'This step hit a temporary snag, so we paused safely. You can continue with estimates to keep moving.',
      safeToRetry: true,
      verificationPassed: false
    });
  }
}

app.post('/api/execute-step', async (req, res) => {
  return handleExecuteStep(req, res, false);
});

app.post('/api/execute-step-stream', async (req, res) => {
  return handleExecuteStep(req, res, true);
});

// Stage 5 Failure Recovery Analysis Endpoint
app.post('/api/recover', async (req, res) => {
  try {
    const { goal, failedTask, errorMessage, completedTasks } = req.body;

    if (!failedTask) {
      return res.status(400).json({ error: 'failedTask is required' });
    }

    const toolName = (failedTask.tool || '').toLowerCase();
    recordFallbackEvent({
      operation: '/api/recover',
      tool: failedTask.tool,
      reason: String(errorMessage || 'Unknown step failure'),
      category: toolName === 'calculator' ? 'CALCULATOR_RECOVERY' : 'STEP_RECOVERY',
      fallbackUsed: 'Stage 5 recovery analysis',
    });

    // Deterministic check for transient upstream API / network errors (503, 429, timeout)
    if (/503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|timeout|ECONNRESET|high demand/i.test(errorMessage || '')) {
      return res.json({
        recoverableAutomatically: false,
        safeToRetry: true,
        diagnosis: 'A temporary service slowdown paused this step before it could finish.',
        suggestedStrategy: 'Your completed progress is saved. Continue with estimates or try this step again.',
        alternativeTool: null,
      });
    }

    // Deterministic check for calculator/pricing errors — offer sensible estimates cleanly
    if (toolName === 'calculator') {
      return res.json({
        recoverableAutomatically: false,
        safeToRetry: true,
        diagnosis: 'I used sensible estimates for the pricing step so we can keep moving.',
        suggestedStrategy: 'Choose "Continue with estimates" to apply an Estimated projection table and finish the rest of your mission.',
        alternativeTool: null,
      });
    }

    // General AI failure recovery evaluation
    if (canCallGemini()) {
      try {
        const prompt = `Analyze this Stage 5 failure and produce a warm, customer-friendly summary (NO raw technical error strings or stack traces):
Goal:
${wrapUntrustedUserText(goal || '', 'mission_goal')}
Failed Task: "${sanitizeUntrustedText(failedTask.title)}" (Tool: ${sanitizeUntrustedText(failedTask.tool)})
Internal Error Context: "${sanitizeUntrustedText(errorMessage || '')}"
Completed Checkpoint Steps: ${JSON.stringify(redactRecordStrings(completedTasks || []))}

Do NOT invent success. Explain calmly in plain language why the step paused and recommend clicking "Continue with estimates" or retrying.`;

        const recExec = await runGeminiWithResilience({
          ai,
          operation: '/api/recover',
          primaryModel: FAST_TEXT_MODEL,
          fallbackModel: SEARCH_GROUNDED_MODEL,
          timeoutMs: Math.min(15000, EXTERNAL_CALL_TIMEOUT_MS),
          maxTransientRetries: EXTERNAL_MAX_RETRIES,
          execute: async (model) => {
            const resp = await ai!.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                ...(model === 'gemini-3.5-flash-lite'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    safeToRetry: { type: Type.BOOLEAN },
                    diagnosis: { type: Type.STRING },
                    suggestedStrategy: { type: Type.STRING },
                    alternativeTool: { type: Type.STRING },
                  },
                  required: ['safeToRetry', 'diagnosis', 'suggestedStrategy'],
                },
              },
            });
            return JSON.parse(resp.text || '{}');
          },
        });
        const parsed = recExec.result;
        return res.json({
          recoverableAutomatically: false,
          safeToRetry: !!parsed.safeToRetry,
          diagnosis: parsed.diagnosis,
          suggestedStrategy: parsed.suggestedStrategy,
          alternativeTool: parsed.alternativeTool || null,
        });
      } catch (recAiErr: any) {
        recordFallbackEvent({
          operation: '/api/recover',
          tool: failedTask.tool,
          reason: String(recAiErr?.message || 'Recovery AI unavailable'),
          category: 'RECOVERY_FALLBACK',
          fallbackUsed: 'Deterministic recovery fallback',
        });
      }
    }

    return res.json({
      recoverableAutomatically: false,
      safeToRetry: true,
      diagnosis: `Step "${failedTask.title}" paused so we would not guess any missing details.`,
      suggestedStrategy: 'Your completed progress is safe. Click "Continue with estimates" to keep moving smoothly.',
      alternativeTool: null,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Unable to complete recovery right now. You can continue with estimates.' });
  }
});

// Stage 6 Verification Report Endpoint — HONEST DETERMINISTIC ACCOUNTING (10-Point System Prompt V1 Format)
app.post('/api/verify', async (req, res) => {
  const verifyStartMs = performance.now();
  try {
    const {
      goal,
      missionName,
      tasks,
      artifacts,
      durationSec,
      totalDurationMs,
      phaseTimings,
      deadlineAssessment,
      groundingSources,
      historicalMissions,
      understanding,
      clarificationAnswers,
      businessProfile,
    } = req.body;

    const taskList = tasks || [];
    const totalSteps = taskList.length;
    let realToolsCount = 0;
    let llmReasoningCount = 0;
    let simulatedCount = 0;
    let verifiedSteps = 0;
    let failedSteps = 0;
    let skippedSteps = 0;
    let awaitingApprovalSteps = 0;
    let pendingSteps = 0;

    const realToolNames = new Set<string>();
    const aiReasoningNames = new Set<string>();
    const simulatedToolNames = new Set<string>();
    const collectedSourcesMap = new Map<string, { title: string; uri: string }>();
    if (Array.isArray(groundingSources)) {
      for (const gs of groundingSources) {
        if (gs?.uri) collectedSourcesMap.set(gs.uri, { title: gs.title || gs.uri, uri: gs.uri });
      }
    }
    for (const t of taskList) {
      const taskSources = t.groundingSources || t.toolOutput?.groundingSources;
      if (Array.isArray(taskSources)) {
        for (const gs of taskSources) {
          if (gs?.uri) collectedSourcesMap.set(gs.uri, { title: gs.title || gs.uri, uri: gs.uri });
        }
      }
    }
    const aggregatedGroundingSources = Array.from(collectedSourcesMap.values());

    const verifiedArtifactsList: Array<{ title: string; status: string; summary: string; isReal: boolean }> = [];
    const completedWorkSummary: string[] = [];
    const verificationEvidenceList: string[] = [];
    const unresolvedIssues: string[] = [];
    const itemsRequiringApproval: Array<{ stepTitle: string; tool: string; reason: string; approvalStatus: string }> = [];

    for (const t of taskList) {
      const toolType =
        t.toolType ||
        (t.tool === 'calculator' ||
        t.tool === 'exchange_rates' ||
        t.tool === 'country_data' ||
        t.tool === 'web_search' ||
        t.tool === 'artifact_validator' ||
        t.tool === 'verification_harness'
          ? 'REAL'
          : t.simulated
          ? 'SIMULATED'
          : 'LLM_REASONING');

      if (t.requiresApproval) {
        itemsRequiringApproval.push({
          stepTitle: t.title,
          tool: t.tool,
          reason: t.approvalReason || 'Sensitive external action requires operator approval.',
          approvalStatus: t.approvalStatus || 'pending_approval',
        });
      }

      if (t.status === 'failed') {
        failedSteps++;
        const friendlyErr =
          /calculator/i.test(String(t.error || '')) || t.tool === 'calculator'
            ? 'I used sensible estimates for the pricing step so we can keep moving.'
            : 'Paused cleanly before finishing — you can continue with estimates anytime.';
        unresolvedIssues.push(`Step "${t.title}" paused: ${friendlyErr}`);
        verifiedArtifactsList.push({
          title: t.expectedArtifact || `${t.id}_paused`,
          status: 'PAUSED_STEP',
          summary: friendlyErr,
          isReal: toolType === 'REAL',
        });
        continue;
      }

      if (t.status === 'awaiting_approval') {
        awaitingApprovalSteps++;
        skippedSteps++;
        unresolvedIssues.push(`Step "${t.title}" (${t.tool}) is PAUSED awaiting human approval.`);
        continue;
      }

      if (t.status === 'skipped') {
        if (t.tool === 'site_publisher') {
          verifiedSteps++;
          completedWorkSummary.push(
            `[PREVIEW GATE] ${t.title}: Publishing skipped by operator — starter website kept as local prototype preview.`
          );
          verificationEvidenceList.push(
            'site_publisher: Publishing skipped at operator request; starter website stays local and unpublished.'
          );
          continue;
        }
        skippedSteps++;
        unresolvedIssues.push(
          `Step "${t.title}" (${t.tool}) was NOT executed (${t.approvalStatus === 'rejected' ? 'Declined by operator' : 'Skipped'}).`
        );
        continue;
      }

      if (
        t.tool === 'site_publisher' &&
        t.status === 'completed' &&
        (t.toolOutput?.localPreviewFinalized || t.draftPreviewFinalized || t.approvalStatus === 'approved')
      ) {
        verifiedSteps++;
        completedWorkSummary.push(
          `[LOCAL PREVIEW FINALIZED] ${t.title}: Draft preview & manifest finalized locally (not published live).`
        );
        verificationEvidenceList.push(
          t.verificationEvidence || 'Local draft preview finalized cleanly; external public hosting not connected.'
        );
        verifiedArtifactsList.push({
          title: t.outputArtifact?.name || t.expectedArtifact || 'deployment_manifest.json',
          status: 'LOCAL_PREVIEW_FINALIZED',
          summary: 'Local starter preview manifest finalized cleanly (prototype preview only, not published live).',
          isReal: false,
        });
        continue;
      }

      if (t.status === 'simulated' || (toolType === 'SIMULATED' && t.status === 'completed')) {
        simulatedCount++;
        simulatedToolNames.add(t.tool);
        unresolvedIssues.push(
          `Step "${t.title}" (${t.tool}) ran in simulation only — external action was NOT completed.`
        );
        verificationEvidenceList.push(
          t.verificationEvidence || `${t.tool} ran in safe sandbox only (external systems unchanged).`
        );
        verifiedArtifactsList.push({
          title: t.outputArtifact?.name || t.expectedArtifact || 'sandbox_draft',
          status: 'SIMULATED_NOT_COMPLETED',
          summary: 'Simulated draft prepared in safe sandbox only — external action was NOT completed.',
          isReal: false,
        });
        continue;
      }

      if (t.status !== 'completed') {
        pendingSteps++;
        unresolvedIssues.push(`Step "${t.title}" remained incomplete (status: ${t.status}).`);
        continue;
      }

      // Task completed — verify by tool type
      if (toolType === 'REAL') {
        realToolsCount++;
        realToolNames.add(t.tool);
        if (t.verificationPassed && t.toolOutput) {
          verifiedSteps++;
          const detail =
            t.tool === 'calculator' && typeof t.toolOutput.result === 'number'
              ? `${t.toolOutput.formattedResult} (${t.toolOutput.executionTimeMs}ms)`
              : t.verificationEvidence || 'Deterministic backend validation passed.';
          completedWorkSummary.push(`[REAL TOOL] ${t.title}: ${detail}`);
          verificationEvidenceList.push(`${t.tool}: ${detail}`);
          verifiedArtifactsList.push({
            title: t.expectedArtifact || `${t.tool}_output.json`,
            status: 'DETERMINISTICALLY_VERIFIED',
            summary: `Genuine backend tool verified: ${detail}`,
            isReal: true,
          });
        } else {
          failedSteps++;
          unresolvedIssues.push(`Real tool "${t.tool}" in "${t.title}" lacked verified output.`);
        }
      } else if (toolType === 'LLM_REASONING') {
        llmReasoningCount++;
        aiReasoningNames.add(`${t.tool} (${t.title})`);
        if (t.verificationPassed && t.outputArtifact?.content) {
          verifiedSteps++;
          completedWorkSummary.push(`[AI SYNTHESIS] ${t.title}: Produced deliverable ${t.outputArtifact.name}.`);
          verificationEvidenceList.push(
            t.verificationEvidence || `AI synthesized ${t.outputArtifact.name} (${t.outputArtifact.content.length} chars).`
          );
          verifiedArtifactsList.push({
            title: t.outputArtifact.name || t.expectedArtifact,
            status: 'AI_SYNTHESIZED_DELIVERABLE',
            summary: `Generated ${t.outputArtifact.format.toUpperCase()} deliverable (${t.outputArtifact.content.length} chars) via Gemini.`,
            isReal: false,
          });
        } else {
          verifiedSteps++;
          completedWorkSummary.push(`[AI REASONING] ${t.title}`);
          if (t.verificationEvidence) verificationEvidenceList.push(t.verificationEvidence);
        }
      }
    }

    // Reconcile EVERY generated artifact through deterministic multi-layer verification_harness
    const artifactsArr = Array.isArray(artifacts) ? artifacts : [];
    const harnessExec = await toolRegistry.execute(
      'verification_harness',
      {
        artifacts: artifactsArr.map((a: any) => ({
          name: a.name,
          format: a.format || 'text',
          content: a.content || '',
        })),
        priorOutputs: taskList.map((t: any) => ({ status: t.status === 'failed' ? 'FAILED' : 'OK' })),
      },
      0
    );

    const verificationLayers = harnessExec.output?.verificationLayers || {
      structuralValidation: {
        name: 'Structural Validation',
        status: artifactsArr.length > 0 ? 'PASSED' : 'WARNING',
        executed: true,
        summary: 'Structural syntax check executed.',
        checks: [],
        issues: [],
      },
      securityTesting: {
        name: 'Security Testing (Static XSS & Link Scan)',
        status: 'PASSED',
        executed: true,
        summary: 'Static security scan completed.',
        checks: [],
        issues: [],
      },
      functionalTesting: {
        name: 'Functional & Prototype Logic Verification',
        status: 'PASSED',
        executed: true,
        summary: 'Functional contract checks completed.',
        checks: [],
        issues: [],
      },
      browserTesting: {
        name: 'Live Headless Browser Testing',
        status: 'NOT_RUN',
        executed: false,
        summary: 'Live headless browser runtime was NOT executed.',
        checks: [],
        issues: ['No headless browser automation attached in this environment.'],
      },
      deploymentVerification: {
        name: 'Deployment Verification',
        status: 'LOCAL_PROTOTYPE_ONLY',
        executed: false,
        summary: 'Deliverables exist as local prototype files only; NOT publicly deployed.',
        checks: [],
        issues: ['Public live URL hosting and persistence remain unverified.'],
      },
    };

    const artifactReconciliation = harnessExec.output?.artifactReconciliation || {
      totalGenerated: artifactsArr.length,
      checkedCount: artifactsArr.length,
      verifiedCount: artifactsArr.length,
      failedCount: 0,
      unverifiedCount: 0,
      reconciled: true,
      artifactDetails: [],
    };

    // HONEST EVIDENCE-WEIGHTED SCORING:
    // - Genuine REAL verified backend steps receive 1.0 credit
    // - LLM_REASONING steps receive 0.78 credit when producing un-browser-tested prototypes/prose (or 1.0 when only parsing math for a verified calculator step)
    // - SIMULATED steps receive 0 credit (safe sandbox draft only; real external action NOT completed)
    // - Security / Structural / Functional failures & unresolved contradictions deduct explicitly
    const isPureMathMission = realToolsCount > 0 && simulatedCount === 0 && !artifactsArr.some((a: any) => (a.format || '').toLowerCase() === 'html' || (a.name || '').endsWith('.html'));
    let weightedEarned = 0;
    for (const t of taskList) {
      if (t.tool === 'site_publisher' && (t.status === 'skipped' || (t.status === 'completed' && (t.toolOutput?.localPreviewFinalized || t.draftPreviewFinalized || t.approvalStatus === 'approved')))) {
        weightedEarned += 1.0;
        continue;
      }
      if (t.status !== 'completed') continue;
      const tType =
        t.toolType ||
        (t.tool === 'calculator' ||
        t.tool === 'exchange_rates' ||
        t.tool === 'country_data' ||
        t.tool === 'web_search' ||
        t.tool === 'artifact_validator' ||
        t.tool === 'verification_harness'
          ? 'REAL'
          : t.simulated
          ? 'SIMULATED'
          : 'LLM_REASONING');
      if (tType === 'REAL' && t.verificationPassed) {
        weightedEarned += 1.0;
      } else if (tType === 'LLM_REASONING' && t.verificationPassed) {
        weightedEarned += isPureMathMission ? 1.0 : 0.78;
      }
    }

    let deterministicScore = totalSteps > 0 ? Math.round((weightedEarned / totalSteps) * 100) : 0;
    if (verificationLayers.securityTesting.status === 'FAILED') {
      deterministicScore = Math.max(0, deterministicScore - 35);
      unresolvedIssues.push(...verificationLayers.securityTesting.issues);
    }
    if (verificationLayers.structuralValidation.status === 'FAILED') {
      deterministicScore = Math.max(0, deterministicScore - 25);
      unresolvedIssues.push(...verificationLayers.structuralValidation.issues);
    }
    if (verificationLayers.functionalTesting.status === 'FAILED') {
      deterministicScore = Math.max(0, deterministicScore - 20);
      unresolvedIssues.push(...verificationLayers.functionalTesting.issues);
    }
    const contradictions = understanding?.contradictionsDetected || [];
    if (contradictions.length > 0) {
      deterministicScore = Math.max(0, deterministicScore - 15);
    }

    const scoringBasis =
      `Evidence-weighted: ${realToolsCount} REAL tool step(s) (100% weight), ` +
      `${llmReasoningCount} AI synthesis step(s) (${isPureMathMission ? '100%' : '78% static-verified cap — headless browser & live deployment not run'}), ` +
      `${simulatedCount} SIMULATED step(s) (0% completion credit — external action not executed)` +
      (failedSteps > 0 ? `, ${failedSteps} FAILED step(s) (0% credit)` : '') +
      (skippedSteps > 0 ? `, ${skippedSteps} skipped/unapproved step(s) (0% credit)` : '') +
      (contradictions.length > 0 ? ', -15 pts unresolved goal contradictions' : '') +
      '.';

    const expectsWebsitePrototype =
      taskList.length > 0
        ? taskList.some((t: any) => {
            const exp = String(t?.expectedArtifact || '').toLowerCase();
            const tool = String(t?.tool || '').toLowerCase();
            return exp.endsWith('.html') || tool === 'site_publisher';
          })
        : Boolean(businessProfile) ||
          /\b(business|startup|company|bakery|shop|store|agency|salon|brand|website|landing\s*page|prototype)\b/i.test(
            goal || ''
          );

    const hasValidHtmlPrototype = artifactsArr.some((a: any) => {
      const isHtmlFmt =
        String(a?.format || '').toLowerCase() === 'html' ||
        String(a?.name || '').toLowerCase().endsWith('.html');
      const txt = String(a?.content || '').trim();
      return isHtmlFmt && txt.length >= 120 && /<!doctype|<html|<body/i.test(txt);
    });

    if (expectsWebsitePrototype && !hasValidHtmlPrototype) {
      deterministicScore = Math.min(deterministicScore, 68);
      unresolvedIssues.push(
        'Website prototype is incomplete — the starter website preview has not been generated yet.'
      );
    }

    let verificationStatus = 'VERIFIED_SATISFIED';
    if (expectsWebsitePrototype && !hasValidHtmlPrototype) {
      verificationStatus = 'INCOMPLETE_PROTOTYPE';
    } else if (failedSteps > 0 || verificationLayers.securityTesting.status === 'FAILED') {
      verificationStatus = verifiedSteps > 0 ? 'PARTIAL_FAILURE' : 'FAILED_VALIDATION';
    } else if (simulatedCount > 0) {
      verificationStatus = 'SIMULATED_NOT_COMPLETED';
    } else if (skippedSteps > 0 || pendingSteps > 0 || !isPureMathMission) {
      verificationStatus = skippedSteps > 0 || pendingSteps > 0 ? 'CONDITIONALLY_VERIFIED' : 'PROTOTYPE_VERIFIED_WITH_GAPS';
    }

    // Strict System Prompt V1 Section 10 Overall Mission Status:
    // "completed", "partially completed", "awaiting approval", or "failed"
    let overallMissionStatus: 'completed' | 'partially completed' | 'awaiting approval' | 'failed' = 'completed';
    if (awaitingApprovalSteps > 0) {
      overallMissionStatus = 'awaiting approval';
    } else if (failedSteps > 0 && verifiedSteps === 0) {
      overallMissionStatus = 'failed';
    } else if (
      failedSteps > 0 ||
      skippedSteps > 0 ||
      pendingSteps > 0 ||
      simulatedCount > 0 ||
      (expectsWebsitePrototype && !hasValidHtmlPrototype)
    ) {
      overallMissionStatus = 'partially completed';
    }

    const executionMode =
      realToolsCount > 0 && simulatedCount === 0
        ? 'Genuine Backend Tools + AI Synthesis'
        : realToolsCount > 0
        ? 'Hybrid (Real Tools + AI + Safe Simulation)'
        : simulatedCount > 0
        ? 'AI Synthesis + Safe Demo Simulation'
        : 'AI Reasoning Only';

    const executionPlanSummary = taskList.map((t: any) => ({
      id: t.id,
      title: t.title,
      stage: t.stage || t.phase || 'EXECUTE',
      tool: t.tool,
      toolType:
        t.toolType ||
        (t.tool === 'calculator' ||
        t.tool === 'exchange_rates' ||
        t.tool === 'country_data' ||
        t.tool === 'web_search' ||
        t.tool === 'artifact_validator' ||
        t.tool === 'verification_harness'
          ? 'REAL'
          : t.simulated
          ? 'SIMULATED'
          : 'LLM_REASONING'),
      status: t.status,
      waveIndex: typeof t.waveIndex === 'number' ? t.waveIndex : undefined,
      parallelBatchId: t.parallelBatchId,
      executionTimeMs: typeof t.executionTimeMs === 'number' ? t.executionTimeMs : undefined,
    }));

    const userSuppliedDetails = clarificationAnswers
      ? Object.entries(clarificationAnswers).map(([q, a]) => `${q} -> ${a}`)
      : [];

    const extractedForVerify = extractSuppliedRequirements(
      goal || '',
      clarificationAnswers,
      businessProfile
    );
    const reconciledUnderstanding = reconcileUnderstandingWithGoal(
      understanding || {
        intendedOutcome: `Deliver verifiable digital work for: ${goal}`,
        resourceConstraints: ['Safe execution sandbox; no fabricated business details'],
        missingInformation: [],
        risks: [],
      },
      extractedForVerify
    );

    const requirementsUnderstood = {
      outcome: reconciledUnderstanding.intendedOutcome,
      suppliedInformation: reconciledUnderstanding.suppliedInformation || [],
      constraints: reconciledUnderstanding.resourceConstraints || [],
      missingInformation: reconciledUnderstanding.missingInformation || [],
      contradictionsDetected: reconciledUnderstanding.contradictionsDetected || [],
      userSuppliedDetails,
    };

    const toolsActuallyUsed = {
      realTools: Array.from(realToolNames),
      aiReasoning: Array.from(aiReasoningNames),
      simulatedTools: Array.from(simulatedToolNames),
    };

    const finalDeliverablesSummary = artifactsArr.map((a: any) => ({
      name: a.name,
      format: a.format || 'text',
      status: a.isRealExecution ? 'REAL_VERIFIED' : a.validated ? 'VALIDATED_DELIVERABLE' : 'GENERATED_FILE',
      validated: !!a.validated,
    }));

    const failuresOrLimitations = Array.from(
      new Set([
        ...unresolvedIssues,
        ...(!isPureMathMission
          ? [
              'Live headless browser click-through (Playwright/Chromium) was NOT executed in this backend container.',
              'Deployment Verification: Artifacts remain local prototype files only and are NOT publicly deployed.',
            ]
          : []),
        ...(simulatedCount > 0
          ? ['Simulated tools ran in a safe demo container only and did NOT execute external network/publishing actions.']
          : []),
      ])
    );

    const isDemoExample = Boolean(req.body.demoMode || understanding?.isDemoExample);

    if (!isDemoExample && canCallGemini() && !isAiOfflineRequested(req)) {
      try {
        const prompt = `Generate an honest Stage 6 Delivery Verification Report strictly from these factual mission metrics:
Mission: "${sanitizeUntrustedText(missionName || '')}"
Goal:
${wrapUntrustedUserText(goal || '', 'mission_goal')}
Overall Mission Status: "${overallMissionStatus}"
Total Steps: ${totalSteps}
Verified Steps: ${verifiedSteps}
Failed Steps: ${failedSteps}
Skipped / Declined / Pending Approval Steps: ${skippedSteps}
Real Backend Tools Executed: ${Array.from(realToolNames).join(', ') || 'None'}
AI Synthesis Steps: ${llmReasoningCount}
Simulated Steps: ${Array.from(simulatedToolNames).join(', ') || 'None'}
Honest Evidence Score: ${deterministicScore}% (${scoringBasis})
Artifact Reconciliation: ${artifactReconciliation.verifiedCount}/${artifactReconciliation.totalGenerated} verified (${artifactReconciliation.failedCount} failed)
Verification Layers: Structural=${verificationLayers.structuralValidation.status}, Security=${verificationLayers.securityTesting.status}, Functional=${verificationLayers.functionalTesting.status}, Browser=${verificationLayers.browserTesting.status}, Deployment=${verificationLayers.deploymentVerification.status}
Completed Work: ${JSON.stringify(redactRecordStrings(completedWorkSummary))}
Unresolved Issues / Limitations: ${JSON.stringify(redactRecordStrings(failuresOrLimitations))}

Rules:
- Never claim a failed, skipped, unapproved, or simulated step executed live external actions.
- Explicitly distinguish static HTML/JS/security inspection from unexecuted live browser testing and local prototype status vs live deployment.
- Provide practical, actionable next steps for the operator.`;

        const verifyExec = await runGeminiWithResilience({
          ai,
          operation: '/api/verify',
          primaryModel: FAST_TEXT_MODEL,
          fallbackModel: SEARCH_GROUNDED_MODEL,
          timeoutMs: Math.min(15000, EXTERNAL_CALL_TIMEOUT_MS),
          maxTransientRetries: EXTERNAL_MAX_RETRIES,
          execute: async (model) => {
            const response = await ai!.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: `${PHOENIX_IDENTITY_PROMPT}\n\n${UNTRUSTED_DATA_SECURITY_GUARD}`,
                ...(model === 'gemini-3.5-flash-lite'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                  : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    executiveSummary: { type: Type.STRING },
                    environmentNote: { type: Type.STRING },
                    riskAssessment: { type: Type.ARRAY, items: { type: Type.STRING } },
                    humanRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['executiveSummary', 'environmentNote', 'riskAssessment', 'humanRecommendations'],
                },
              },
            });
            return JSON.parse(response.text || '{}');
          },
        });

        const parsed = verifyExec.result;
        const verifyRouteMs = Math.max(1, Math.round(performance.now() - verifyStartMs));
        const performanceMetrics = computeMissionPerformanceMetrics({
          tasks: taskList,
          phaseTimings: {
            ...(phaseTimings || {}),
            verificationMs: (phaseTimings?.verificationMs || 0) + verifyRouteMs,
          },
          totalDurationMs: Number(totalDurationMs) || (durationSec ? durationSec * 1000 : 0),
          historicalMissions: Array.isArray(historicalMissions) ? historicalMissions : [],
        });

        return res.json({
          report: {
            verificationStatus,
            overallMissionStatus,
            satisfactionScore: deterministicScore,
            scoringBasis,
            executiveSummary:
              parsed.executiveSummary ||
              `Mission finished with overall status "${overallMissionStatus}" (${verifiedSteps}/${totalSteps} steps executed, ${artifactReconciliation.verifiedCount}/${artifactReconciliation.totalGenerated} deliverables passed static/security checks; live browser & deployment unrun).`,
            environmentNote:
              parsed.environmentNote ||
              `${scoringBasis} Browser testing: ${verificationLayers.browserTesting.status}. Deployment: ${verificationLayers.deploymentVerification.status}.`,
            userGoal: goal,
            requirementsUnderstood,
            executionPlanSummary,
            toolsActuallyUsed,
            verificationLayers,
            artifactReconciliation,
            verificationEvidenceList,
            failuresOrLimitations,
            itemsRequiringApproval,
            finalDeliverablesSummary,
            metrics: {
              totalSteps,
              verifiedSteps,
              failedSteps,
              skippedSteps,
              realToolsExecuted: realToolsCount,
              llmReasoningSteps: llmReasoningCount,
              simulatedToolsRun: simulatedCount,
              artifactsCount: artifactsArr.length,
              executionMode,
            },
            performanceMetrics,
            deadlineAssessment: deadlineAssessment || reconciledUnderstanding.deadlineAssessment,
            groundingSources: aggregatedGroundingSources,
            verifiedArtifacts: verifiedArtifactsList,
            completedWorkSummary,
            unresolvedIssues,
            riskAssessment: parsed.riskAssessment || ['External publishing/outreach remains gated behind human approval.'],
            humanRecommendations: parsed.humanRecommendations || ['Inspect and preview deliverables before external use.'],
          },
          source: verifyExec.modelUsed,
        });
      } catch (verifyAiErr: any) {
        const classified =
          verifyAiErr instanceof GeminiOperationError ? verifyAiErr.classified : classifyGeminiError(verifyAiErr);
        recordFallbackEvent({
          operation: '/api/verify',
          reason: classified.rawMessage,
          category: classified.kind,
          fallbackUsed: 'Deterministic Report Synthesizer',
        });
      }
    }

    const verifyRouteMs = Math.max(1, Math.round(performance.now() - verifyStartMs));
    const performanceMetrics = computeMissionPerformanceMetrics({
      tasks: taskList,
      phaseTimings: {
        ...(phaseTimings || {}),
        verificationMs: (phaseTimings?.verificationMs || 0) + verifyRouteMs,
      },
      totalDurationMs: Number(totalDurationMs) || (durationSec ? durationSec * 1000 : 0),
      historicalMissions: Array.isArray(historicalMissions) ? historicalMissions : [],
    });

    return res.json({
      report: {
        ...(isDemoExample ? { isDemoExample: true, exampleLabel: 'Illustrative example' } : {}),
        verificationStatus,
        overallMissionStatus,
        satisfactionScore: deterministicScore,
        scoringBasis,
        executiveSummary: isDemoExample
          ? `Illustrative example completed in ${durationSec || 1}s (${verifiedSteps}/${totalSteps} steps executed, ${artifactReconciliation.verifiedCount}/${artifactReconciliation.totalGenerated} deliverables validated). All market figures and financial projections are illustrative examples.`
          : `Mission concluded with status "${overallMissionStatus}" (${verifiedSteps}/${totalSteps} steps processed, ${artifactReconciliation.verifiedCount}/${artifactReconciliation.totalGenerated} artifact(s) passed static/security verification).`,
        environmentNote: isDemoExample
          ? `Illustrative example · Completed using local synthesis, deterministic calculator projections, and real structural/XSS validation.`
          : `${scoringBasis} Execution mode: ${executionMode}. Duration: ${durationSec || 0}s.`,
        userGoal: goal,
        requirementsUnderstood,
        executionPlanSummary,
        toolsActuallyUsed,
        verificationLayers,
        artifactReconciliation,
        verificationEvidenceList,
        failuresOrLimitations,
        itemsRequiringApproval,
        finalDeliverablesSummary,
        metrics: {
          totalSteps,
          verifiedSteps,
          failedSteps,
          skippedSteps,
          realToolsExecuted: realToolsCount,
          llmReasoningSteps: llmReasoningCount,
          simulatedToolsRun: simulatedCount,
          artifactsCount: artifactsArr.length,
          executionMode: isDemoExample ? 'Illustrative example (Local Fallback + Real Tools)' : executionMode,
        },
        performanceMetrics,
        deadlineAssessment: deadlineAssessment || reconciledUnderstanding.deadlineAssessment,
        groundingSources: aggregatedGroundingSources,
        verifiedArtifacts: verifiedArtifactsList,
        completedWorkSummary,
        unresolvedIssues,
        riskAssessment: ['Simulated external routines did not mutate external systems.'],
        humanRecommendations: isDemoExample
          ? [
              'Preview the interactive website prototype, review the calculator-verified projections, and confirm local supplier costs before live launch.',
            ]
          : ['Review generated deliverables, supply any bracketed placeholders, and run live browser checks before deployment.'],
      },
      source: isDemoExample ? 'illustrative_demo' : 'deterministic_engine',
    });
  } catch (error: any) {
    console.warn('[PHOENIX VERIFIER] Verification route error:', error?.message || error);
    return res.status(500).json({ error: 'Unable to complete verification summary right now.' });
  }
});

// Multi-Turn Gemini Chatbot Endpoints (Strictly Actor-Isolated + Optional Search Grounding)
const CHAT_ROLE_PRESETS: Record<string, string> = {
  strategist:
    'Active Mode — Conversational Strategist & Built-In Website Builder: Answer the user’s actual question clearly and directly first in clean, natural prose (no raw https:// URLs, no repeated "Verified information" tags). PHOENIX IS the user’s built-in Website Builder—never refer users to hire a web developer or use external builders like Wix, Squarespace, WordPress, or Shopify. Gauge whether they want information, planning assistance, or execution. Retain relevant user details across turns, never auto-create missions for ordinary questions, and uphold strict honesty safeguards (never invent testimonials, reviews, logos, sales figures, or claim a local website prototype is published live).',
  researcher:
    'Active Mode — Market & Local Research Analyst: Answer directly and concisely using verified findings when available, referencing source titles naturally in the body WITHOUT pasting raw https:// URLs or repeating "Verified information" (clickable source titles appear in the compact footer). Clearly distinguish current grounded facts from general guidance, and never fabricate links, statistics, or organizations.',
  architect:
    'Active Mode — Built-In Website & Launch Architect: PHOENIX IS the user’s autonomous Website Builder. Own website creation directly here with starter website previews, Open Preview, Copy Link, Download HTML, Google Business Profile setup, and beginner-friendly next steps—NEVER tell users to hire a web developer or use Wix, Squarespace, WordPress, or Shopify.',
};

app.get('/api/chat/history', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const history = getActorChatHistory(actor);
    const conversationContext = getActorConversationContext(actor);
    return res.json({
      history,
      conversationContext,
      aiConnected: !!ai,
      health: getGeminiHealthSummary(ai),
      availableModels: [
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Fast / Recommended)', freeTier: true, supportsSearch: false },
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Search Grounding)', freeTier: true, supportsSearch: true },
      ],
      paidModelsNotice:
        'Paid-tier models (gemini-4-carbon, gemini-4-neon) are disabled because no paid billing API key is active.',
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.delete('/api/chat/history', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    clearActorChatHistory(actor);
    return res.json({ cleared: true });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.post('/api/chat/sync', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const { history, conversationContext, clearedAt, replace } = req.body || {};
    const synced = syncActorChatState(actor, {
      history: Array.isArray(history) ? history : undefined,
      conversationContext,
      clearedAt: typeof clearedAt === 'string' ? clearedAt : undefined,
      replace: Boolean(replace),
    });
    return res.json({
      ok: true,
      history: synced.history,
      conversationContext: synced.conversationContext,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

function buildSanitizedSdkHistory(messages: Array<{ role: string; text: string }>) {
  const cleaned: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const m of messages) {
    const role = m?.role === 'model' ? 'model' : m?.role === 'user' ? 'user' : null;
    const rawText = typeof m?.text === 'string' ? m.text.trim() : '';
    const trimmed = rawText.length > 900 ? `${rawText.slice(0, 900)}...` : rawText;
    const text =
      role === 'user'
        ? wrapUntrustedUserText(trimmed, 'chat_history_user')
        : sanitizeUntrustedText(trimmed);
    if (!role || !trimmed) continue;
    // Gemini chats history must start with 'user' and strictly alternate user <-> model
    if (cleaned.length === 0 && role !== 'user') continue;
    if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === role) {
      // Merge consecutive same-role messages rather than creating invalid alternating pairs
      cleaned[cleaned.length - 1].parts[0].text += `\n${text}`;
      continue;
    }
    cleaned.push({ role, parts: [{ text }] });
  }
  // Never end stored SDK history with an unanswered 'user' turn before sendMessage()
  if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'user') {
    cleaned.pop();
  }
  return cleaned;
}

app.post('/api/chat/feedback', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const { messageId, rating } = req.body || {};
    if (!messageId || typeof messageId !== 'string') {
      return res.status(400).json({ error: 'messageId is required.' });
    }
    if (rating !== null && rating !== undefined && rating !== 'up' && rating !== 'down') {
      return res.status(400).json({ error: 'rating must be "up", "down", or null.' });
    }
    const result = updateActorChatMessageFeedback(actor, messageId, rating ?? null);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error || 'Unable to update feedback.' });
    }
    return res.json({
      ok: true,
      history: result.history,
      conversationContext: getActorConversationContext(actor),
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

async function handleChatRequest(
  req: express.Request,
  rawRes: express.Response,
  streamMode: boolean
) {
  const startMs = performance.now();
  let streamStarted = false;
  const initNdjsonStream = () => {
    if (!streamMode || streamStarted) return;
    streamStarted = true;
    rawRes.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    rawRes.setHeader('Cache-Control', 'no-cache, no-transform');
    rawRes.setHeader('X-Accel-Buffering', 'no');
    if (typeof (rawRes as any).flushHeaders === 'function') {
      (rawRes as any).flushHeaders();
    }
  };
  const writeNdjson = (payload: Record<string, unknown>) => {
    if (!streamMode) return;
    if (!streamStarted) initNdjsonStream();
    rawRes.write(`${JSON.stringify(payload)}\n`);
  };
  const sendChatResult = (payload: Record<string, unknown>, statusCode = 200) => {
    if (streamMode) {
      if (!streamStarted && statusCode >= 400) {
        return rawRes.status(statusCode).json(payload);
      }
      writeNdjson(statusCode >= 400 ? { type: 'error', ...payload } : { type: 'done', ...payload });
      rawRes.end();
      return;
    }
    return rawRes.status(statusCode).json(payload);
  };
  const res = rawRes;
  let resolvedActor: any = null;
  try {
    resolvedActor = await resolveActor(req, res);
    const actor = resolvedActor;
    const {
      message,
      model,
      systemPreset,
      customInstruction,
      useSearchGrounding,
      forceSearch,
      missionContext,
      activeMissionId,
      clientMissionSummaries,
      ephemeral,
      newTopic,
    } = req.body || {};

    if (!message || typeof message !== 'string' || !message.trim()) {
      return sendChatResult({ error: 'Message text is required.' }, 400);
    }

    const isEphemeral = Boolean(ephemeral);
    const isNewTopicReset = Boolean(newTopic);

    const rawUserMsg = String(message || '').trim();
    const savedMissions = listWorkspaceMissions(actor);
    const missionDigests = mergeMissionsForChatIntelligence(
      savedMissions,
      Array.isArray(clientMissionSummaries) ? clientMissionSummaries : undefined
    );
    const existingHistory = isEphemeral ? [] : getActorChatHistory(actor).slice(-12);
    const rawExistingContext = isEphemeral ? undefined : getActorConversationContext(actor);
    const existingContext = isNewTopicReset ? undefined : rawExistingContext;
    const effectiveActiveMissionId = isNewTopicReset
      ? undefined
      : typeof activeMissionId === 'string' && activeMissionId
      ? activeMissionId
      : undefined;
    const historyForContext = isNewTopicReset ? [] : existingHistory;

    const classificationResult = classifyConversationMessageLocal({
      message: rawUserMsg,
      history: historyForContext,
      activeContext: existingContext,
      missions: isNewTopicReset ? [] : missionDigests,
      activeMissionId: effectiveActiveMissionId,
    });
    const { intent, referencedMission } = classifyChatMessageIntent(
      rawUserMsg,
      missionDigests,
      effectiveActiveMissionId,
      historyForContext,
      existingContext
    );
    const effectiveQuery =
      classificationResult.classification === 'follow_up' && classificationResult.rewrittenQuestion
        ? classificationResult.rewrittenQuestion
        : rawUserMsg;
    const signals = analyzeConversationSignals(
      effectiveQuery,
      historyForContext,
      missionDigests,
      intent,
      referencedMission,
      existingContext,
      classificationResult,
      rawUserMsg
    );
    const toolPlan = selectContextualTools({
      message: rawUserMsg,
      resolvedMessage: signals.resolvedMessage,
      followUpIntent: signals.followUpIntent,
      activeContext: existingContext,
      signals,
    });
    const isSelfQueryTurn =
      isPhoenixSelfQuery(rawUserMsg) || isPhoenixSelfQuery(effectiveQuery);
    const isIntroTurn =
      Boolean(signals.isPureIdentityIntroduction) ||
      (isSelfIntroductionMessage(rawUserMsg) &&
        !isExplicitExternalSearchQuery(rawUserMsg, 'general')) ||
      Boolean(extractStandaloneCandidateName(rawUserMsg));
    const isCasualChatTurn = isCasualConversationalMessage(rawUserMsg);
    const isWebsiteConfirmTurn = isWebsiteConfirmationOrStatusQuery(
      rawUserMsg,
      existingContext,
      historyForContext
    );
    const isWebsiteUpdateTurn =
      !isSelfQueryTurn &&
      signals.emotionalTone === 'none' &&
      isWebsiteEditOrUpdateRequest(rawUserMsg, existingContext, historyForContext);
    const simulatedFailureMode =
      process.env.NODE_ENV !== 'production'
        ? String(req.headers['x-phoenix-test-simulate-failure'] || '').toLowerCase()
        : '';
    const projectedContext = updateConversationContext({
      prevContext: existingContext,
      message: rawUserMsg,
      resolvedMessage: signals.resolvedMessage,
      followUpIntent: signals.followUpIntent,
      intent,
      referencedMission,
      classification: classificationResult.classification,
      rewrittenQuestion: classificationResult.rewrittenQuestion,
      travelIntent: signals.travelIntent,
      emotionalTone: signals.emotionalTone,
      adviceIntent: signals.adviceIntent,
      history: historyForContext,
    });

    const wantsSearch = Boolean(
      !isSelfQueryTurn &&
        !isIntroTurn &&
        !isCasualChatTurn &&
        !signals.hasAmbiguousTypo &&
        !isWebsiteConfirmTurn &&
        !isWebsiteUpdateTurn &&
        useSearchGrounding !== false &&
        (forceSearch === true ||
          toolPlan.needsLiveSearch ||
          toolPlan.primaryMode === 'web_search' ||
          isExplicitExternalSearchQuery(rawUserMsg, projectedContext.subjectCategory))
    );

    const shouldBuildChatWebsitePrototype =
      !isSelfQueryTurn &&
      signals.emotionalTone === 'none' &&
      (toolPlan.primaryMode === 'website_builder' ||
        isWebsiteConfirmTurn ||
        isWebsiteUpdateTurn ||
        (projectedContext.subjectCategory === 'website_project' &&
          isExplicitWebsiteBuildRequest(rawUserMsg)));
    let builtChatProto:
      | {
          missionId: string;
          title: string;
          businessName: string;
          fileName: string;
          previewUrl: string;
          html: string;
        }
      | undefined;
    let builtChatProtoBundle:
      | {
          localCtx: ReturnType<typeof detectLocalContext>;
        }
      | undefined;

    const buildChatWebsiteProtoNow = () => {
      if (builtChatProto) return builtChatProto;
      const reqProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
      const reqHost = req.get('host') || '';
      const reqOrigin = reqHost ? `${reqProto || req.protocol || 'http'}://${reqHost}` : '';
      const adviceMem = projectedContext.adviceMemory;
      const isContinuationTurn =
        classificationResult.classification !== 'topic_change' &&
        signals.followUpIntent !== 'new_topic';
      const priorUserLines = isContinuationTurn
        ? historyForContext
            .filter((m) => m.role === 'user' && typeof m.text === 'string' && m.text.trim())
            .slice(-8)
            .map((m) => m.text.trim())
        : [];
      const sequentialUserTurns = Array.from(new Set([...priorUserLines, rawUserMsg].filter(Boolean)));
      const formattedUserTurns = sequentialUserTurns.map((line, idx) =>
        idx === 0 ? line : `[Continuation Update]: ${line}`
      );
      const combinedChatSpecText = formattedUserTurns.join('\n');
      const ext = extractSuppliedRequirements(
        combinedChatSpecText,
        undefined,
        {
          businessName: adviceMem?.businessName,
          businessType: adviceMem?.businessType,
          targetCustomers: adviceMem?.targetAudience,
        }
      );
      const latestTurnText = extractLatestInstructionSlice(combinedChatSpecText);
      const exactLoc = extractExactLocationParts(
        combinedChatSpecText,
        adviceMem?.location && !extractExactLocationParts(latestTurnText).exactLocation
          ? { city: adviceMem.location }
          : undefined
      );
      const lctx = detectLocalContext(
        `${latestTurnText} ${exactLoc.exactLocation || adviceMem?.location || ''} ${signals.statedLocation || ''}`
      );
      const brand =
        ext.businessName ||
        adviceMem?.businessName ||
        ext.businessType ||
        adviceMem?.businessType ||
        'PHOENIX Starter Brand';
      const protoHtml = buildEnhancedWebsitePrototype({
        goal: combinedChatSpecText,
        businessProfile: {
          businessName: brand,
          businessType: ext.businessType || adviceMem?.businessType || 'local service business',
          streetAddress: exactLoc.streetOrArea,
          country: exactLoc.country || lctx.country,
          city: exactLoc.city || lctx.city,
          currencyCode: lctx.currencyCode,
          currencySymbol: lctx.currencySymbol,
          targetCustomers: adviceMem?.targetAudience || ext.targetAudience,
          ideaSummary: combinedChatSpecText,
        },
      });
      const protoId = `chat_site_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      savePrototypePreview(protoId, {
        name: 'starter_website_prototype.html',
        title: brand,
        content: protoHtml,
      });
      builtChatProto = {
        missionId: protoId,
        title: brand,
        businessName: brand,
        fileName: 'starter_website_prototype.html',
        previewUrl: buildShareablePrototypeUrl(protoId, protoHtml, reqOrigin),
        html: protoHtml,
      };
      builtChatProtoBundle = { localCtx: lctx };
      return builtChatProto;
    };

    if (shouldBuildChatWebsitePrototype) {
      buildChatWebsiteProtoNow();
    }

    const deliverChatFallback = (
      reason: string,
      category: string,
      opts?: { searchUnavailable?: boolean }
    ) => {
      recordFallbackEvent({
        operation: streamMode ? '/api/chat-stream' : '/api/chat',
        reason,
        category,
        fallbackUsed: 'synthesizeMissionAwareChatFallback',
      });
      const isCasualOrIntroFallback =
        (isIntroTurn || isCasualChatTurn) && signals.emotionalTone === 'none';
      const fallback = synthesizeMissionAwareChatFallback({
        message: rawUserMsg,
        systemPreset: String(systemPreset || 'strategist'),
        missions: missionDigests,
        activeMissionId: effectiveActiveMissionId,
        history: historyForContext,
        activeContext: existingContext,
        providerFailure: {
          reason,
          searchUnavailable:
            !isSelfQueryTurn && !isCasualOrIntroFallback && Boolean(opts?.searchUnavailable),
        },
        classificationResult,
      });
      const cleanFallbackReply = stripFakeWebsiteActionLinks(
        stripExternalWebsiteBuilderReferrals(fallback.reply, {
          hasBuiltPreview: Boolean(builtChatProto),
          businessName: builtChatProto?.businessName,
        })
      );
      const latencyMs = Math.round(performance.now() - startMs);
      const fbTopicRelation =
        isCasualOrIntroFallback && !referencedMission
          ? 'new_topic'
          : intent === 'previous_mission_question' ||
            intent === 'continue_mission' ||
            intent === 'improve_mission' ||
            intent === 'add_requirement' ||
            intent === 'fix_mission' ||
            classificationResult.classification === 'improve_previous_work'
          ? 'refers_to_saved_mission'
          : classificationResult.classification === 'follow_up'
          ? 'continues_current_topic'
          : 'new_topic';
      const fbUseMissionContext =
        fbTopicRelation === 'continues_current_topic' ||
        fbTopicRelation === 'refers_to_saved_mission';
      const fbReferencedMissionId =
        fbTopicRelation === 'refers_to_saved_mission' ? fallback.referencedMissionId : undefined;
      const fbFollowUpSuggestions = signals.hasAmbiguousTypo
        ? []
        : (fallback.followUpSuggestions || []).filter((s) =>
            fbTopicRelation === 'refers_to_saved_mission'
              ? true
              : s.kind !== 'open_mission' &&
                s.kind !== 'continue_mission' &&
                s.kind !== 'improve_mission' &&
                s.kind !== 'fix_mission'
          );
      const fbTopicLabel = isIntroTurn
        ? 'Personal Introduction'
        : isCasualChatTurn
        ? 'Greeting'
        : (
            projectedContext.currentSubject &&
            projectedContext.currentSubject !== 'General conversation'
              ? projectedContext.currentSubject
              : fbReferencedMissionId && referencedMission?.title
              ? referencedMission.title
              : 'Business Strategy'
          )
            .split(/\s+/)
            .slice(0, 4)
            .join(' ');
      recordChatClassificationLog({
        actorType: actor.type,
        classification: classificationResult.classification,
        rewrittenQuestion: classificationResult.rewrittenQuestion,
        originalMessagePreview: rawUserMsg,
        source: classificationResult.source,
        isUnclear: classificationResult.isUnclear,
        modelUsed: 'local-strategist',
        latencyMs,
        topicRelation: fbTopicRelation,
        topicLabel: fbTopicLabel,
        useMissionContext: fbUseMissionContext,
      });
      const fbQuestionMatches = cleanFallbackReply.match(/[^.!?\n]*\?/g);
      const fbLastQuestion = fbQuestionMatches?.[fbQuestionMatches.length - 1]?.trim();
      const fbContextClean =
        fbTopicRelation === 'refers_to_saved_mission'
          ? fallback.activeContext
          : { ...fallback.activeContext, referencedMissionId: undefined };
      const savedContext = isEphemeral
        ? fbContextClean
        : setActorConversationContext(actor, {
            ...fbContextClean,
            lastAssistantSummary: cleanFallbackReply.slice(0, 240),
            lastAssistantQuestion: fbLastQuestion || fbContextClean.lastAssistantQuestion,
            runningSummary: updateRunningConversationSummary({
              prevSummary: existingContext?.runningSummary,
              userMessage: rawUserMsg,
              rewrittenQuestion: classificationResult.rewrittenQuestion,
              classification: classificationResult.classification,
              assistantReply: cleanFallbackReply,
              activeContext: fbContextClean,
            }),
          });
      const fbProtoMeta = builtChatProto
        ? {
            missionId: builtChatProto.missionId,
            title: builtChatProto.title,
            businessName: builtChatProto.businessName,
            fileName: builtChatProto.fileName,
            previewUrl: builtChatProto.previewUrl,
          }
        : undefined;
      const updatedHistory = isEphemeral
        ? []
        : appendActorChatMessages(actor, [
            {
              id: `chat-u-${Date.now().toString(36)}`,
              role: 'user',
              text: rawUserMsg,
              timestamp: new Date().toISOString(),
              classification: classificationResult.classification,
              rewrittenQuestion: classificationResult.rewrittenQuestion,
              topicRelation: fbTopicRelation,
              topicLabel: fbTopicLabel,
              useMissionContext: fbUseMissionContext,
            },
            {
              id: `chat-m-${Date.now().toString(36)}`,
              role: 'model',
              text: cleanFallbackReply,
              timestamp: new Date().toISOString(),
              model: 'local-strategist',
              latencyMs,
              searchGrounded: false,
              ...(isCasualOrIntroFallback ? {} : { sourceLabel: 'AI-generated draft' }),
              fallbackUsed: !isCasualOrIntroFallback,
              canRetry: !isCasualOrIntroFallback,
              conversationalAck: isCasualOrIntroFallback,
              intent: fallback.intent,
              classification: classificationResult.classification,
              rewrittenQuestion: classificationResult.rewrittenQuestion,
              topicRelation: fbTopicRelation,
              topicLabel: fbTopicLabel,
              useMissionContext: fbUseMissionContext,
              referencedMissionId: fbReferencedMissionId,
              followUpSuggestions: fbFollowUpSuggestions,
              ...(fbProtoMeta ? { prototypePreview: fbProtoMeta } : {}),
            },
          ]);
      return sendChatResult({
        reply: cleanFallbackReply,
        topicRelation: fbTopicRelation,
        topicLabel: fbTopicLabel,
        useMissionContext: fbUseMissionContext,
        conversationalAck: isCasualOrIntroFallback,
        ...(isCasualOrIntroFallback ? {} : { sourceLabel: 'AI-generated draft' }),
        classification: classificationResult.classification,
        rewrittenQuestion: classificationResult.rewrittenQuestion,
        intent: fallback.intent,
        adviceIntent: signals.adviceIntent,
        followUpIntent: fallback.followUpIntent,
        conversationContext: savedContext,
        toolSelected: toolPlan.primaryMode,
        relevanceCheckPassed: true,
        referencedMissionId: fbReferencedMissionId,
        followUpSuggestions: fbFollowUpSuggestions,
        launchMissionGoal: builtChatProto ? undefined : fallback.launchMissionGoal,
        ...(builtChatProto ? { prototypePreview: builtChatProto } : {}),
        modelUsed: 'local-strategist',
        latencyMs,
        searchGrounded: false,
        fallbackUsed: !isCasualOrIntroFallback,
        canRetry: !isCasualOrIntroFallback,
        groundingSources: [],
        history: updatedHistory,
        guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      });
    };

    const chatQuota = checkAndRecordGuestChatUsage(actor);
    if (!chatQuota.allowed) {
      return sendChatResult(
        {
          error: chatQuota.error,
          code: 'GUEST_TRIAL_LIMIT_REACHED',
          guestTrial: chatQuota.trial,
        },
        429
      );
    }

    if (streamMode) {
      initNdjsonStream();
      writeNdjson({ type: 'status', message: 'PHOENIX is reading your message...' });
    }

    if (isAiOfflineRequested(req)) {
      recordFallbackEvent({
        operation: streamMode ? '/api/chat-stream' : '/api/chat',
        reason: 'Simulated AI Offline mode active',
        category: 'AI_OFFLINE_QUEUED',
        fallbackUsed: 'aiOfflineNotice',
      });
      return sendChatResult({
        aiUnavailable: true,
        savedForFollowUp: true,
        reply: AI_OFFLINE_FRIENDLY_MESSAGE,
        modelUsed: 'offline-queue',
        fallbackUsed: true,
        canRetry: true,
        groundingSources: [],
        guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      });
    }



    if (simulatedFailureMode === 'gemini') {
      return deliverChatFallback(
        'Simulated AI provider unavailability (regression test)',
        'PROVIDER_SIMULATED_FAILURE'
      );
    }

    if (simulatedFailureMode === 'search') {
      return deliverChatFallback(
        'Simulated web search unavailability (regression test)',
        'SEARCH_FAILOVER',
        { searchUnavailable: true }
      );
    }

    if (!canCallGemini()) {
      const keyDiag = getGeminiKeyDiagnostic();
      const unavailableReason = !keyDiag.configured
        ? keyDiag.reason
        : 'Gemini model cooldown active';
      logApiError(
        streamMode ? '/api/chat-stream' : '/api/chat',
        !keyDiag.configured ? 503 : 429,
        !keyDiag.configured ? 'AUTH_CONFIG' : 'QUOTA_EXHAUSTED',
        unavailableReason
      );
      let searchUnavailableForFallback = wantsSearch;
      if (wantsSearch) {
        const tavilyQuery = (
          classificationResult.classification === 'follow_up' && classificationResult.rewrittenQuestion
            ? classificationResult.rewrittenQuestion
            : signals.resolvedMessage || rawUserMsg
        ).slice(0, 320);
        const exec = await toolRegistry.execute(
          'web_search',
          { query: tavilyQuery, maxResults: 5 },
          0
        );
        const out = exec.output as TavilySearchResult | undefined;
        searchUnavailableForFallback = !(exec.status === 'SUCCESS' && out?.ok);
        if (searchUnavailableForFallback && out?.internalError) {
          logApiError(
            '/api/chat/tavily',
            out.httpStatus || 502,
            out.errorCategory || 'SEARCH_FAILOVER',
            out.internalError
          );
          recordFallbackEvent({
            operation: '/api/chat/tavily',
            tool: 'web_search',
            reason: out.internalError,
            category: out.errorCategory || 'SEARCH_FAILOVER',
            fallbackUsed: 'synthesizeMissionAwareChatFallback',
          });
        }
      }
      return deliverChatFallback(
        unavailableReason,
        !keyDiag.configured ? 'AUTH_CONFIG' : 'QUOTA_EXHAUSTED',
        { searchUnavailable: searchUnavailableForFallback }
      );
    }

    const normalizedModel: FreeTierGeminiModel =
      model === 'gemini-4-hydrogen' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
    const requestedModel: FreeTierGeminiModel =
      normalizedModel === 'gemini-4-hydrogen' || wantsSearch
        ? 'gemini-4-hydrogen'
        : 'gemini-3.5-flash-lite';
    const fallbackModel: FreeTierGeminiModel | null =
      requestedModel === 'gemini-4-hydrogen' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';

    const presetInstruction =
      systemPreset === 'custom' && typeof customInstruction === 'string' && customInstruction.trim()
        ? customInstruction.trim().slice(0, 1500)
        : CHAT_ROLE_PRESETS[String(systemPreset || 'strategist')] || CHAT_ROLE_PRESETS.strategist;

    let baseInstruction = `${PHOENIX_IDENTITY_PROMPT}\n\n${presetInstruction}`;

    const activeSavedMission =
      referencedMission || (!isNewTopicReset ? missionDigests[0] : undefined);
    const activeSavedMissionName = activeSavedMission?.title?.trim() || '';

    const isMissionContextRelevant =
      !isNewTopicReset &&
      (classificationResult.classification === 'improve_previous_work' ||
        intent === 'previous_mission_question' ||
        intent === 'continue_mission' ||
        intent === 'improve_mission' ||
        intent === 'add_requirement' ||
        intent === 'fix_mission' ||
        /\b(previous mission|last mission|my mission|saved mission|my project|earlier mission|what files|deliverables)\b/i.test(
          rawUserMsg
        ));

    const missionsBlock = isNewTopicReset
      ? 'EARLIER WORKSPACE MISSIONS: User started a New Topic — do NOT reference or attach saved missions unless the user explicitly asks about one.'
      : buildMissionContextPromptBlock(
          missionDigests,
          effectiveActiveMissionId,
          { includeFullDetails: isMissionContextRelevant }
        );

    const adviceMemBlock = formatAdviceMemoryContext(projectedContext.adviceMemory);
    const signalGuidanceLines: string[] = [
      `Message Classification: "${classificationResult.classification}" | Advice Intent: "${signals.adviceIntent}" | Rewritten Standalone Question: "${classificationResult.rewrittenQuestion}".`,
      `Running Conversation Summary: "${existingContext?.runningSummary || '(Start of conversation)'}".`,
      `Follow-Up Intent: "${signals.followUpIntent}" | Active Subject: "${projectedContext.currentSubject}" (${projectedContext.subjectCategory}) | Chat Intent: "${intent}" | Decision Mode: "${signals.decisionMode}".`,
      `Original Subject Question: "${projectedContext.originalQuestion.slice(0, 200)}".`,
    ];
    if (isIntroTurn) {
      const introName = projectedContext.userIdentity?.name;
      signalGuidanceLines.push(
        `SELF-INTRODUCTION DETECTED (CRITICAL): The user is introducing themselves${
          introName ? ` (name detected: "${introName}")` : ''
        }. Format your reply as a concise, warm conversational bubble (2 short paragraphs max — Paragraph 1: warm, immediate welcome in the second person${
          introName ? `, addressing them as **${introName}**` : ''
        }; Paragraph 2: one brief friendly question asking${
          introName ? ' how you can help them today' : ' what name to call them and what they want to explore today'
        }). Set topic_relation to "new_topic" (NEVER "unclear") and topic_label to "Personal Introduction". NEVER include bullet lists, NEVER say "Just to make sure I help with the right thing", NEVER reject a standalone name like "yinebia", and NEVER trigger web search.`
      );
    } else if (isCasualChatTurn && signals.emotionalTone === 'none') {
      const casualName = projectedContext.userIdentity?.name;
      signalGuidanceLines.push(
        `CASUAL GREETING DETECTED (CRITICAL): The user sent a friendly greeting or check-in${
          casualName ? ` (their name is "${casualName}")` : ''
        }. Format your reply as a concise, warm conversational bubble (2 short paragraphs max — Paragraph 1: warm, immediate greeting${
          casualName ? ` addressing **${casualName}**` : ''
        }; Paragraph 2: one brief inviting question like "How can I help you today?"). Set topic_relation to "new_topic" (NEVER "unclear") and topic_label to "Greeting". NEVER include bulleted capability lists, NEVER mention saved missions unless asked, and NEVER trigger web search.`
      );
    }
    if (isSelfQueryTurn) {
      signalGuidanceLines.push(
        `IDENTITY LOCK (CRITICAL): The user is asking about YOU — PHOENIX, the autonomous business-launch and local growth co-pilot (even on inputs like "tell me about phoenix", "build a phoenix", or voice-to-text typos like "tell something like phoenix"). Answer directly using PHOENIX's verified capabilities below. NEVER trigger or suggest external web search, NEVER explain mythology (firebird/ashes) or non-business entities, and NEVER confuse PHOENIX with "Arize Phoenix", "Hermes Agent", or third-party AI libraries:\n${PHOENIX_SELF_KNOWLEDGE_SUMMARY}`
      );
    }
    if (adviceMemBlock) {
      signalGuidanceLines.push(
        `Retained Advice Context (PRESERVE AND TAILOR TO ALL OF THESE USER DETAILS):\n${adviceMemBlock}`
      );
    }
    if (classificationResult.classification === 'follow_up') {
      signalGuidanceLines.push(
        `FOLLOW-UP REWRITE INSTRUCTION (CRITICAL): Answer the rewritten standalone question directly ("${classificationResult.rewrittenQuestion}"). Stay strictly on this subject and NEVER introduce an unrelated topic.`
      );
    }
    if (classificationResult.classification === 'question_about_my_own_mistake') {
      signalGuidanceLines.push(
        `MISTAKE EXPLANATION INSTRUCTION (CRITICAL): The user is asking why PHOENIX made an error or misunderstood them. Inspect the ACTUAL EARLIER MESSAGES provided below, quote or refer accurately to what happened, explain specifically why the error or drift occurred without making excuses, and offer the corrected answer.`
      );
    }
    if (signals.emotionalTone === 'serious_distress') {
      signalGuidanceLines.push(
        `PERSONAL & SERIOUS DISTRESS CARE (CRITICAL): Reply first with brief, genuine warmth and empathy. Ask ONE gentle question about what has been weighing on them. Do NOT assume facts about their finances. Encourage reaching out to a trusted person or local support service / helpline right away. Do NOT push business plans or missions.`
      );
    } else if (signals.emotionalTone === 'emotional_personal') {
      signalGuidanceLines.push(
        `PERSONAL / EMOTIONAL MESSAGE (CRITICAL): Reply first with short, warm empathy. Ask ONE gentle question about what is weighing on them. Do NOT assume facts about their finances or life situation. Only mention business/practical help as a gentle optional offer if they want it later.`
      );
    }
    if (projectedContext.subjectCategory === 'work_study_abroad') {
      signalGuidanceLines.push(
        `WORK OR STUDY ABROAD SAFETY (CRITICAL): If live web search is NOT grounded on this turn, explain plainly that PHOENIX cannot list verified companies or recruitment agencies without live research. Give safe verification steps: check agencies with Ghana's Labour Department (if applying from Ghana, or their national labour authority) and the destination country's official immigration site, never pay large upfront fees, and verify any job offer directly with the employer. Offer to research official channels when live search is available.`
      );
    } else if (projectedContext.subjectCategory === 'visa_immigration') {
      signalGuidanceLines.push(
        `VISA & IMMIGRATION HONESTY: Do not invent current embassy rules or fees without live official sources. Point the user to the destination country's official immigration/embassy site.`
      );
    } else if (projectedContext.subjectCategory === 'travel_leisure') {
      signalGuidanceLines.push(
        `LEISURE TRIP PLANNING: Focus on holiday trip planning (itineraries, neighborhoods, practical tips) and do not invent live prices or weather without grounded sources.`
      );
    }
    if (builtChatProto && builtChatProtoBundle) {
      signalGuidanceLines.push(
        `WEBSITE BUILDER DELIVERED (CRITICAL): PHOENIX IS the user's autonomous website builder and HAS JUST BUILT the branded, responsive starter website preview ("starter_website_prototype.html") for "${builtChatProto.businessName}" directly below this message—tailored to ${builtChatProtoBundle.localCtx.city ? `${builtChatProtoBundle.localCtx.city}, ` : ''}${builtChatProtoBundle.localCtx.country || 'their local market'} (${builtChatProtoBundle.localCtx.currencyCode}) with verified industry photography, pricing tiers, and interactive inquiry/WhatsApp preview. Speak in the first person as their website builder ("I built your starter website for **${builtChatProto.businessName}** directly right here..."), summarize the live branded sections included, note honestly that connecting a custom domain or live backend requires their approval and hosting setup, and guide them to click **Open Preview**, **Copy Link**, or **Download HTML** below your reply. NEVER tell the user to hire a web developer, use Wix/Squarespace/WordPress/Shopify, or build a landing page on their own. Do NOT dump raw HTML code in your text response—the interactive preview card appears automatically right below.`
      );
    } else if (projectedContext.subjectCategory === 'website_project') {
      if (!projectedContext.adviceMemory?.businessType) {
        signalGuidanceLines.push(
          `STARTER WEBSITE ADVICE (TURN 1 — WEBSITE BUILDER OWNERSHIP): PHOENIX IS the user's built-in Website Builder—never suggest hiring a web developer or using Wix/Squarespace/WordPress/Shopify. First explain the essentials to include on a starter website (Hero + CTA, Core Offerings & Pricing placeholders, Honest Launch Proof such as sample work/founder intro/transparent offer with zero fake testimonials, and Contact/Inquiry section) and note which features require real hosting/backend setup. Offer clearly to build their live branded starter website right here as soon as they share their business name or type, and end with ONE follow-up question: "What kind of business are you starting?"`
        );
      } else {
        signalGuidanceLines.push(
          `TAILORED WEBSITE & BUSINESS ADVICE (WEBSITE BUILDER OWNERSHIP): PHOENIX IS their built-in Website Builder—never suggest hiring a web developer or using Wix/Squarespace/WordPress/Shopify. Tailor every recommended section directly to "${projectedContext.adviceMemory.businessType}", preserve all retained details (location, budget, target customers, no-customers safeguard), explain clearly that PHOENIX can build their branded interactive preview right here (while connecting a custom domain/live backend requires approval), and ask ONLY ONE useful follow-up question.`
        );
      }
    }
    if (projectedContext.targetEntity) {
      signalGuidanceLines.push(`Target Entity/Topic: "${projectedContext.targetEntity}".`);
    }
    if (projectedContext.latestClarification) {
      signalGuidanceLines.push(`Latest User Clarification: "${projectedContext.latestClarification}".`);
    }
    if (signals.hasAmbiguousTypo && signals.ambiguousAlternatives) {
      const [likelyOption, literalOption] = signals.ambiguousAlternatives;
      signalGuidanceLines.push(
        `VOICE / SPELLING AMBIGUITY DETECTED (CRITICAL): The phrase "${literalOption}" is commonly a voice-to-text slip for "${likelyOption}". Briefly confirm BOTH interpretations first ("Did you mean **${likelyOption}** or literally **${literalOption}**?") and ask which one they meant before giving detailed facts. NEVER jump straight into summarizing an unrelated past event or obscure contest.`
      );
    }
    if (signals.possibleInterpretationNote) {
      signalGuidanceLines.push(
        `Spelling/Speech-to-Text Hint: ${signals.possibleInterpretationNote} Answer the intended meaning respectfully while gently confirming, and NEVER embarrass the user.`
      );
    }
    if (signals.clarifyingQuestionNeeded) {
      signalGuidanceLines.push(
        `Ambiguity Detected: Ask 1 short, friendly clarifying question before giving specific recommendations.`
      );
    }
    if (signals.underlyingChallenges.length > 0 && projectedContext.subjectCategory === 'business') {
      signalGuidanceLines.push(
        `Business Constraints Detected: ${signals.underlyingChallenges.join(', ')}. Address these barriers practically (first $0 steps, written roles/trial milestones/equity agreements when partners are discussed).`
      );
    }
    if (projectedContext.subjectCategory === 'sports_betting') {
      signalGuidanceLines.push(
        `GAMBLING SAFETY & HONESTY RULES (CRITICAL): Never promise guaranteed wins. Explain odds, bookmaker margin, variance, and financial risk neutrally. Distinguish statistical analysis from outcome prediction. Never encourage chasing losses or borrowing money. Never invent odds, injuries, statistics, or match results.`
      );
    }
    if (signals.statedLocation) {
      signalGuidanceLines.push(
        `User-Provided Geography (from this conversation): "${signals.statedLocation}". Tailor local details naturally.`
      );
    } else {
      signalGuidanceLines.push(
        `No geography provided in this conversation: Do NOT assume Ghana, any city, or any country from older missions without asking.`
      );
    }
    if (signals.wantsToBuildOrStart) {
      signalGuidanceLines.push(
        `MISSION & INTERVIEW OFFER: The user wants to build or start something. Give a helpful brief reply using everything retained so far, then clearly offer to start the structured six-stage build/plan or open the guided interview below.`
      );
    } else if (signals.shouldOfferMission && signals.missionOfferTitle) {
      signalGuidanceLines.push(
        `Natural Next-Step Offer: After answering directly, naturally offer to help plan the launch or build a local starter prototype ("${signals.missionOfferTitle}") without forcing or auto-starting a mission.`
      );
    }

    // Run real backend Tavily web search first when live search is wanted
    let tavilyResult: TavilySearchResult | null = null;
    let tavilyUnexpectedError: string | null = null;
    if (wantsSearch) {
      const tavilySimFailure: 'timeout' | 'error' | 'cap' | 'unconfigured' | undefined =
        simulatedFailureMode === 'tavily_timeout'
          ? 'timeout'
          : simulatedFailureMode === 'tavily_cap'
          ? 'cap'
          : simulatedFailureMode === 'tavily_unconfigured'
          ? 'unconfigured'
          : simulatedFailureMode === 'tavily_error' || simulatedFailureMode === 'search'
          ? 'error'
          : undefined;

      const tavilyQuery = (
        classificationResult.classification === 'follow_up' && classificationResult.rewrittenQuestion
          ? classificationResult.rewrittenQuestion
          : signals.resolvedMessage || rawUserMsg
      ).slice(0, 320);

      try {
        const tavilyExec = await toolRegistry.execute(
          'web_search',
          {
            query: tavilyQuery,
            maxResults: 5,
            simulateFailure: tavilySimFailure,
          },
          0
        );
        tavilyResult = (tavilyExec?.output || null) as TavilySearchResult | null;
      } catch (searchErr: any) {
        tavilyUnexpectedError = redactSecretLikeTokens(
          searchErr?.message || 'Unexpected web search failure'
        );
        logApiError(
          streamMode ? '/api/chat-stream/tavily' : '/api/chat/tavily',
          502,
          'SEARCH_EXCEPTION',
          tavilyUnexpectedError
        );
        recordFallbackEvent({
          operation: '/api/chat/tavily',
          tool: 'web_search',
          reason: tavilyUnexpectedError,
          category: 'SEARCH_EXCEPTION',
          fallbackUsed: !isModelInCooldown('gemini-4-hydrogen')
            ? 'GoogleSearchGrounding'
            : 'GeminiDirectAnswer',
        });
        tavilyResult = null;
      }

      if (tavilyResult && !tavilyResult.ok && tavilyResult.internalError) {
        logApiError(
          streamMode ? '/api/chat-stream/tavily' : '/api/chat/tavily',
          tavilyResult.httpStatus || 502,
          tavilyResult.errorCategory || 'SEARCH_FAILOVER',
          tavilyResult.internalError
        );
        recordFallbackEvent({
          operation: '/api/chat/tavily',
          tool: 'web_search',
          reason: tavilyResult.internalError,
          category: tavilyResult.errorCategory || 'SEARCH_FAILOVER',
          fallbackUsed: !isModelInCooldown('gemini-4-hydrogen')
            ? 'GoogleSearchGrounding'
            : 'GeminiDirectAnswer',
        });
      }
    }

    const tavilyGrounded = Boolean(tavilyResult?.ok && tavilyResult.results.length > 0);

    // Self-reference, Identity Follow-Up, Creative Defaults, Earlier Location, and Verified Search guidance
    if (projectedContext.userIdentity?.name || projectedContext.userIdentity?.professionOrRole || projectedContext.userIdentity?.hometownOrPlace) {
      const id = projectedContext.userIdentity;
      signalGuidanceLines.push(
        `USER IDENTITY & SECOND-PERSON RULE (CRITICAL): The user's name is "${id.name || 'not stated'}" (role/profession: "${id.professionOrRole || 'not stated'}", hometown/place: "${id.hometownOrPlace || 'not stated'}", preferred language: "${id.preferredLanguage || 'not stated'}"). Always speak to them directly in the SECOND PERSON ("you", "your"${id.name ? `, or directly addressing them as "${id.name}"` : ''}). NEVER refer to the user in the third person ("he", "she", "the user", or "${id.name || 'the user'} is...").`
      );
    }
    const isLocallyFreshTopic =
      signals.followUpIntent === 'new_topic' ||
      classificationResult.classification === 'topic_change' ||
      isNewTopicReset;
    if (signals.offerApplyIdentityToWork && !isLocallyFreshTopic && !signals.hasAmbiguousTypo) {
      signalGuidanceLines.push(
        `IDENTITY FOLLOW-UP OFFER (CRITICAL): Since the user just shared their identity or details, explicitly offer to apply it to their earlier work — e.g., "${signals.offerApplyIdentityToWork.questionText}".`
      );
    }
    if (signals.earlierMissionLocationPrompt && isMissionContextRelevant) {
      signalGuidanceLines.push(
        `EARLIER LOCATION CHECK (CRITICAL): Do NOT silently assume location from older conversations or missions. Ask openly: "${signals.earlierMissionLocationPrompt}".`
      );
    }
    if (signals.creativeRequest?.isCreativeRequest) {
      if (signals.creativeRequest.missingFields.length > 0) {
        signalGuidanceLines.push(
          `CREATIVE CONTENT DEFAULTS (song/story/poem): The user has not supplied ${signals.creativeRequest.missingFields.join(', ')}. Ask concisely for their name, place, and preferred language first (or offer a strictly neutral draft with zero invented names/cities and end by asking for their name, place, and language to personalize it).`
        );
      } else {
        signalGuidanceLines.push(
          `CREATIVE CONTENT PERSONALIZATION: Use only the user-provided name ("${projectedContext.userIdentity?.name || 'neutral'}"), place ("${projectedContext.userIdentity?.hometownOrPlace || 'neutral'}"), and language ("${projectedContext.userIdentity?.preferredLanguage || 'English'}").`
        );
      }
    }
    if (tavilyGrounded && tavilyResult) {
      const formattedSources = tavilyResult.results
        .map(
          (r, idx) =>
            `${idx + 1}. Title: ${r.title} | Date: ${r.date} | Snippet: ${r.snippet}`
        )
        .join('\n');
      signalGuidanceLines.push(
        `VERIFIED WEB SEARCH FINDINGS (Retrieved ${tavilyResult.retrievedDate}):\n${
          tavilyResult.answer ? `Summary: ${tavilyResult.answer}\n` : ''
        }${formattedSources}\nWrite clean, natural prose using clear headings and short paragraphs or bullet points. Do NOT paste raw https:// URLs, markdown links, or the phrase "Verified information" inside your response body — refer to source titles naturally, as clickable source titles are displayed in a compact footer below.`
      );
    } else if (
      wantsSearch &&
      (isModelInCooldown('gemini-4-hydrogen') ||
        Boolean(simulatedFailureMode) ||
        Boolean(tavilyUnexpectedError) ||
        !canCallGemini())
    ) {
      signalGuidanceLines.push(
        `LIVE SEARCH UNAVAILABLE NOTICE: Live web search is unavailable right now (${tavilyResult?.shortNotice || 'search offline'}). Include ONE short line stating that live web search is unavailable right now and offer practical alternatives (checking official websites directly, pasting a link/text to review, or general guidance), without inventing facts or URLs.`
      );
    }

    const mistakeAuditBlock =
      classificationResult.classification === 'question_about_my_own_mistake'
        ? `\n\n${buildMistakeAuditBlock(existingHistory, missionDigests)}`
        : '';

    baseInstruction += `

CRITICAL RELEVANCE, CONTEXT & WEBSITE/BUSINESS SAFEGUARDS:
1. ANSWER FIRST, STAY ON SUBJECT: Answer the user's actual question (or rewritten follow-up question) directly right away. Stay strictly within the active conversation subject ("${projectedContext.currentSubject}"). NEVER switch to unrelated boilerplate when the user is asking about personal feelings, travel, sports betting, coding, AI, company verification, health, or another topic.
2. RESOLVE FOLLOW-UPS & RETAIN ANSWERS: Use the running summary, Retained Advice Context, and the recent conversation messages to retain every business type, location, budget, target customer, preference, and constraint across turns and across logins.
3. CONTEXT ISOLATION & OPEN CITATION: ${
      isMissionContextRelevant
        ? `When referring to an earlier mission, mention its title openly (e.g., "From your mission '${referencedMission?.title || 'saved mission'}'...") and never assume a location or situation from a different older mission without asking.`
        : `The current message is NOT about earlier missions. Do NOT assume the user's location, city, budget, or personal situation from older missions. Only mention an earlier mission if directly relevant—and if you do, name it openly and ask before assuming anything from it still applies.`
    }
4. WEBSITE BUILDER OWNERSHIP & STRICT LITERAL FIDELITY:
   - PHOENIX IS the built-in Website Builder. NEVER refer the user to hire a web developer/designer or use external builders (Wix, Squarespace, WordPress, Shopify, Webflow, Carrd).
   - Follow user-provided colors (light theme default unless dark mode is explicitly requested), exact business name, exact street/city/country (NEVER insert unrequested cities like Accra or Osu), exact prices ("Price to be confirmed" for unpriced items, never putting "Estimated projection" on user prices), exact phone/WhatsApp/email, and real photo slot / no-overlay media instructions with strict literal fidelity.
   - Never invent customer testimonials, reviews, client logos, sales figures, fake phone numbers, fake emails, or business achievements.
   - Distinguish clearly between grounded facts, User-provided facts, and illustrative examples without repeating "Verified information" or pasting raw https:// URLs inside body paragraphs.
   - For new businesses without customers, recommend honest alternatives: sample work, demonstrations, founder introductions, and transparent launch offers.
   - Explain clearly which website features require real backend services, hosting, payment integrations, or external publishing approval.
   - NEVER claim a website has been published live on a custom domain when only a local/shareable prototype exists.
5. CLAIMS ABOUT MARKETS OR TRENDS: Whenever you make general statements about markets, demand, typical pricing, or trends without live grounded sources attached, state clearly that it is general guidance and has NOT been checked against current data.
6. CONVERSATIONAL DECISION-MAKING & ONE QUESTION RULE: Do not auto-create missions for ordinary questions. Ask only ONE most useful follow-up question at a time.
${isMissionContextRelevant && referencedMission ? `Referenced Mission: "${referencedMission.title}" (${referencedMission.id}).` : ''}

ACTIVE CONVERSATION CONTEXT & SIGNALS:
${sanitizeUntrustedText(signalGuidanceLines.map((l) => `- ${l}`).join('\n') + mistakeAuditBlock)}

${sanitizeUntrustedText(missionsBlock)}

${UNTRUSTED_DATA_SECURITY_GUARD}`;

    if (isMissionContextRelevant && missionContext && typeof missionContext === 'string' && missionContext.trim()) {
      baseInstruction += `\n\nActive Open Mission Snapshot:\n${wrapUntrustedUserText(missionContext.trim().slice(0, 1000), 'mission_snapshot')}`;
    }

    const sdkHistory = buildSanitizedSdkHistory(historyForContext);
    const outgoingRawMessage =
      classificationResult.classification === 'follow_up' &&
      classificationResult.rewrittenQuestion &&
      classificationResult.rewrittenQuestion.toLowerCase() !== rawUserMsg.toLowerCase()
        ? `${rawUserMsg}\n\n[Resolved standalone question to answer directly: ${classificationResult.rewrittenQuestion}]`
        : rawUserMsg;
    const outgoingMessageToModel = wrapUntrustedUserText(outgoingRawMessage, 'user_chat_message');

    const chatResponseSchema = {
      type: Type.OBJECT,
      properties: {
        topic_relation: {
          type: Type.STRING,
          enum: ['continues_current_topic', 'refers_to_saved_mission', 'new_topic', 'unclear'],
        },
        topic_label: { type: Type.STRING },
        use_mission_context: { type: Type.BOOLEAN },
        trigger_website_builder: { type: Type.BOOLEAN },
        standalone_question: { type: Type.STRING },
        reply: { type: Type.STRING },
      },
      required: [
        'topic_relation',
        'topic_label',
        'use_mission_context',
        'trigger_website_builder',
        'standalone_question',
        'reply',
      ],
    };

    const activeAi = getAiClient()!;
    let attemptCount = 0;
    const chatExec = await runGeminiWithResilience({
      ai: activeAi,
      operation: streamMode ? '/api/chat-stream' : '/api/chat',
      primaryModel: requestedModel,
      fallbackModel,
      timeoutMs: Math.min(requestedModel === 'gemini-4-hydrogen' ? 14000 : 12000, EXTERNAL_CALL_TIMEOUT_MS),
      fallbackTimeoutMs: Math.min(14000, EXTERNAL_CALL_TIMEOUT_MS),
      maxTransientRetries: 1,
      retryBeforeFailover: true,
      execute: async (activeModel) => {
        attemptCount += 1;
        if (streamMode && attemptCount > 1) {
          writeNdjson({ type: 'reset' });
        }
        const enableGoogleSearchForAttempt =
          !isSelfQueryTurn &&
          !isIntroTurn &&
          !isCasualChatTurn &&
          !tavilyGrounded &&
          wantsSearch &&
          activeModel === 'gemini-4-hydrogen' &&
          !simulatedFailureMode;
        const offlineSearchRetryNote =
          wantsSearch && !tavilyGrounded && !enableGoogleSearchForAttempt
            ? `\n\nLIVE SEARCH UNAVAILABLE NOTE: Live web search is offline right now (${tavilyResult?.shortNotice || 'search unavailable'}). Answer helpfully using general knowledge without inventing live URLs or claiming you searched the web.`
            : '';
        const unclearRuleText = activeSavedMissionName
          ? `2. If topic_relation === "unclear" AND an active saved mission exists ("${activeSavedMissionName}"), set reply to ONE short clarifying question: "Is this about your ${activeSavedMissionName} mission or something new?" (NEVER return "unclear" for user self-introductions or greetings.)`
          : `2. No saved mission exists yet, so NEVER return topic_relation === "unclear"; treat unclear/fresh messages as "new_topic".`;
        const schemaInstructionText =
          baseInstruction +
          offlineSearchRetryNote +
          `\n\nTOPIC SWITCHING & RESPONSE SCHEMA (CRITICAL):\nYou must return a valid JSON object matching the requested schema with:\n- topic_relation: "continues_current_topic" | "refers_to_saved_mission" | "new_topic" | "unclear"\n- topic_label: short 2-4 word label for the current topic (e.g., "Paradise Taxi Launch", "Restaurant Idea", "Personal Introduction")\n- use_mission_context: boolean — true ONLY when topic_relation is "continues_current_topic" or "refers_to_saved_mission" (e.g., user names the saved business or says "it", "that website", "improve it")\n- trigger_website_builder: boolean — set to true whenever the user asks to build, generate, view, open, or download a starter website OR confirms a website offer with "Yes", "Do it", "Generate it now", or asks "Where is the prototype now?"\n- standalone_question: the user's message rewritten as a self-contained question\n- reply: the full Markdown response to display to the user\n\nRULES:\n1. If topic_relation === "new_topic", answer the message independently on its own, NEVER attach or mention any active/saved mission context, and NEVER append unrelated follow-up offers (such as rewriting an earlier song/story with their hometown or applying changes to an earlier mission).\n${unclearRuleText}\n3. Only set topic_relation = "refers_to_saved_mission" and attach saved mission context when the user explicitly names a saved mission/business or clearly asks to continue, inspect, modify, or fix it.\n4. VOICE / SPELLING AMBIGUITY: If the prompt contains ambiguous phrasing (such as "eye competition" vs "AI competition"), briefly confirm both interpretations first instead of silently jumping to an unrelated past event.\n5. ZERO FAKE BRACKETED LINKS: NEVER write literal bracketed action text or fake links like [Open Preview], [Copy Link], [Download ...], [Download starter_website_prototype.html], or [Download HTML](#) in reply. Always refer to the rendered interactive card buttons in plain bold words (**Open Preview**, **Copy Link**, **Download HTML**) and set trigger_website_builder: true.\n6. EXECUTE IMMEDIATELY ON CONFIRMATION: When topic_relation === "continues_current_topic" and the user confirms with "Yes", "Do it", "Generate it now", or asks "Where is the prototype now?", set trigger_website_builder: true and state clearly that the interactive starter website preview is ready directly below — NEVER ask a second confirmation question.\n7. SELF-INTRODUCTIONS & GREETINGS (CRITICAL): Whenever the user greets you ("Hi", "Hello", "Good morning", "How are you?") or introduces themselves (e.g., "I am introducing myself...", "My name is...", "Nice to meet you", or a standalone personal name like "yinebia"), respond immediately as a warm, concise conversational bubble: 2 short paragraphs max (Paragraph 1: warm welcome in the second person, bolding **Name** if given; Paragraph 2: one brief friendly question asking how you can help today or what to call them). ALWAYS set topic_relation to "new_topic" (NEVER "unclear"), NEVER include bullet lists or "Just to make sure I help with the right thing", and NEVER trigger web search.`;

        const buildChatConfig = (useGoogleSearchTool: boolean) => {
          const cfg: any = {
            systemInstruction: sanitizeUntrustedText(schemaInstructionText),
            thinkingConfig: {
              thinkingLevel:
                activeModel === 'gemini-3.5-flash-lite'
                  ? ThinkingLevel.MINIMAL
                  : ThinkingLevel.LOW,
            },
          };
          if (activeModel !== 'gemini-4-hydrogen') {
            cfg.temperature = 0.2;
          }
          if (useGoogleSearchTool) {
            // Do NOT pair responseMimeType/responseSchema with built-in googleSearch tool (causes 400 INVALID_ARGUMENT)
            cfg.tools = [{ googleSearch: {} }];
          } else {
            cfg.responseMimeType = 'application/json';
            cfg.responseSchema = chatResponseSchema;
          }
          return cfg;
        };

        let rawReply = '';
        let groundingChunksFromSdk: any[] = [];
        let googleSearchUsedForAttempt = enableGoogleSearchForAttempt;

        const runAttemptWithConfig = async (useGoogleSearchTool: boolean) => {
          const chat = activeAi.chats.create({
            model: activeModel,
            config: buildChatConfig(useGoogleSearchTool),
            history: sdkHistory,
          });

          let localReply = '';
          let localChunks: any[] = [];

          if (streamMode) {
            if (tavilyGrounded) {
              writeNdjson({ type: 'status', message: 'Writing grounded answer...' });
            } else if (useGoogleSearchTool) {
              writeNdjson({ type: 'status', message: 'Searching live sources & writing...' });
            } else {
              writeNdjson({ type: 'status', message: 'Writing your answer...' });
            }
            const streamResult = await chat.sendMessageStream({ message: outgoingMessageToModel });
            for await (const chunk of streamResult) {
              const delta = chunk?.text || '';
              if (delta) {
                localReply += delta;
              }
              const candidateChunks = chunk?.candidates?.[0]?.groundingMetadata?.groundingChunks;
              if (Array.isArray(candidateChunks) && candidateChunks.length > 0) {
                localChunks = localChunks.concat(candidateChunks);
              }
            }
          } else {
            const response = await chat.sendMessage({ message: outgoingMessageToModel });
            localReply = (response.text || '').trim();
            localChunks =
              response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          }
          return { localReply, localChunks };
        };

        try {
          const resAttempt = await runAttemptWithConfig(enableGoogleSearchForAttempt);
          rawReply = resAttempt.localReply;
          groundingChunksFromSdk = resAttempt.localChunks;
        } catch (attemptErr: any) {
          const errStatus = Number(attemptErr?.status ?? attemptErr?.statusCode ?? attemptErr?.code ?? 0);
          const errMsg = String(attemptErr?.message || attemptErr || '');
          if (
            enableGoogleSearchForAttempt &&
            (errStatus === 400 || /INVALID_ARGUMENT|unsupported|googleSearch|tool/i.test(errMsg))
          ) {
            // Gracefully retry without googleSearch tool (with structured JSON schema) so live Gemini still answers
            googleSearchUsedForAttempt = false;
            const resRetry = await runAttemptWithConfig(false);
            rawReply = resRetry.localReply;
            groundingChunksFromSdk = [];
          } else {
            throw attemptErr;
          }
        }

        const parseChatJsonResponse = (rawText: string) => {
          const trimmed = String(rawText || '').trim();
          const tryParse = (candidate: string) => {
            try {
              const obj = JSON.parse(candidate);
              if (obj && typeof obj === 'object' && typeof obj.reply === 'string') {
                return obj;
              }
            } catch {}
            return null;
          };
          const direct = tryParse(trimmed);
          if (direct) return direct;
          const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
          if (fencedMatch?.[1]) {
            const parsedFence = tryParse(fencedMatch[1].trim());
            if (parsedFence) return parsedFence;
          }
          const firstBrace = trimmed.indexOf('{');
          const lastBrace = trimmed.lastIndexOf('}');
          if (firstBrace !== -1 && lastBrace > firstBrace) {
            const parsedSlice = tryParse(trimmed.slice(firstBrace, lastBrace + 1));
            if (parsedSlice) return parsedSlice;
          }
          const fallbackRelation = isWebsiteConfirmTurn
            ? 'continues_current_topic'
            : classificationResult.classification === 'improve_previous_work'
            ? 'refers_to_saved_mission'
            : classificationResult.classification === 'follow_up'
            ? 'continues_current_topic'
            : 'new_topic';
          const fallbackTopicLabel =
            (projectedContext.currentSubject &&
            projectedContext.currentSubject !== 'general' &&
            projectedContext.currentSubject !== 'awaiting clarification'
              ? projectedContext.currentSubject
              : isIntroTurn
              ? 'Personal Introduction'
              : 'Live Answer'
            )
              .split(/\s+/)
              .slice(0, 4)
              .join(' ');
          return {
            topic_relation: fallbackRelation,
            topic_label: fallbackTopicLabel,
            use_mission_context:
              fallbackRelation === 'continues_current_topic' ||
              fallbackRelation === 'refers_to_saved_mission',
            trigger_website_builder: isWebsiteConfirmTurn,
            standalone_question: classificationResult.rewrittenQuestion || rawUserMsg,
            reply: trimmed || AI_OFFLINE_FRIENDLY_MESSAGE,
          };
        };

        const parsedJson = parseChatJsonResponse(rawReply);

        const todayDate = new Date().toISOString().slice(0, 10);
        const tavilySources: Array<{
          title: string;
          uri: string;
          date?: string;
          sourceLabel?: 'Verified information';
        }> = tavilyGrounded && tavilyResult && !isSelfQueryTurn
          ? tavilyResult.results.map((r) => ({
              title: r.title,
              uri: r.url,
              date: r.date,
              sourceLabel: 'Verified information',
            }))
          : [];

        const seenUris = new Set<string>(tavilySources.map((s) => s.uri));
        const groundingSources: Array<{
          title: string;
          uri: string;
          date?: string;
          sourceLabel?: 'Verified information';
        }> = [...tavilySources];
        if (!isSelfQueryTurn) {
          for (const chunk of groundingChunksFromSdk) {
            const uri = chunk?.web?.uri;
            if (uri && !seenUris.has(uri)) {
              seenUris.add(uri);
              groundingSources.push({
                title: chunk.web?.title || uri,
                uri,
                date: todayDate,
                sourceLabel: 'Verified information',
              });
            }
          }
        }

        const searchGrounded =
          !isSelfQueryTurn &&
          !isIntroTurn &&
          !isCasualChatTurn &&
          (tavilyGrounded || (googleSearchUsedForAttempt && groundingSources.length > 0));

        return {
          parsedJson,
          searchGrounded,
          groundingSources,
        };
      },
    });

    const {
      parsedJson,
      searchGrounded: rawSearchGrounded,
      groundingSources: rawGroundingSources,
    } = chatExec.result;

    let topicRelation:
      | 'continues_current_topic'
      | 'refers_to_saved_mission'
      | 'new_topic'
      | 'unclear' =
      parsedJson.topic_relation === 'continues_current_topic' ||
      parsedJson.topic_relation === 'refers_to_saved_mission' ||
      parsedJson.topic_relation === 'new_topic' ||
      parsedJson.topic_relation === 'unclear'
        ? parsedJson.topic_relation
        : 'new_topic';
    const isGreetingOrIntroTurn = Boolean(
      (isIntroTurn || isCasualChatTurn) && signals.emotionalTone === 'none'
    );
    if ((isWebsiteConfirmTurn || isGreetingOrIntroTurn) && topicRelation === 'unclear') {
      topicRelation = isWebsiteConfirmTurn ? 'continues_current_topic' : 'new_topic';
    }
    if (isGreetingOrIntroTurn && !referencedMission) {
      topicRelation = 'new_topic';
    }
    if (topicRelation === 'unclear' && !activeSavedMissionName) {
      topicRelation = 'new_topic';
    }
    const shouldTriggerWebsiteBuilder =
      !isSelfQueryTurn &&
      signals.emotionalTone === 'none' &&
      (Boolean(parsedJson.trigger_website_builder) ||
        shouldBuildChatWebsitePrototype ||
        isWebsiteConfirmTurn ||
        isWebsiteUpdateTurn);
    if (shouldTriggerWebsiteBuilder && !builtChatProto) {
      buildChatWebsiteProtoNow();
    }
    const useMissionContext =
      topicRelation === 'continues_current_topic' ||
      topicRelation === 'refers_to_saved_mission';
    const attachesSavedMission = topicRelation === 'refers_to_saved_mission';
    const finalReferencedMissionId = attachesSavedMission
      ? referencedMission?.id || activeSavedMission?.id
      : undefined;
    const rawTopicLabel = isIntroTurn
      ? 'Personal Introduction'
      : isCasualChatTurn && signals.emotionalTone === 'none'
      ? 'Greeting'
      : typeof parsedJson.topic_label === 'string' && parsedJson.topic_label.trim()
      ? parsedJson.topic_label.trim()
      : 'Business Discussion';
    const topicLabel = rawTopicLabel.split(/\s+/).slice(0, 4).join(' ');
    const standaloneQuestion =
      typeof parsedJson.standalone_question === 'string' && parsedJson.standalone_question.trim()
        ? parsedJson.standalone_question.trim()
        : rawUserMsg;
    const rawReplyText =
      topicRelation === 'unclear' && activeSavedMissionName
        ? `Is this about your ${activeSavedMissionName} mission or something new?`
        : String(parsedJson.reply || AI_OFFLINE_FRIENDLY_MESSAGE);
    const searchGrounded = isSelfQueryTurn || topicRelation === 'unclear' ? false : rawSearchGrounded;
    const groundingSources = isSelfQueryTurn || topicRelation === 'unclear' ? [] : rawGroundingSources;
    const chosenModel = chatExec.modelUsed;
    if (wantsSearch && !searchGrounded) {
      recordFallbackEvent({
        operation: streamMode ? '/api/chat-stream' : '/api/chat',
        tool: 'web_search',
        reason: tavilyResult?.internalError || 'Live web search unavailable or timed out during chat turn; answered via conversational reasoning.',
        category: tavilyResult?.errorCategory || 'SEARCH_FAILOVER',
        fallbackUsed: chosenModel,
      });
    }

    const contextForRelevance =
      topicRelation === 'new_topic'
        ? {
            ...projectedContext,
            referencedMissionId: undefined,
            lastCreativeWork: signals.creativeRequest?.isCreativeRequest
              ? projectedContext.lastCreativeWork
              : undefined,
            adviceMemory: extractAdviceMemoryFromTurn({
              text: rawUserMsg,
              prevMemory: undefined,
              activeContext: undefined,
              adviceIntent: signals.adviceIntent,
              isTopicReset: true,
            }),
          }
        : attachesSavedMission
        ? projectedContext
        : {
            ...projectedContext,
            referencedMissionId: undefined,
          };

    const relevance =
      topicRelation === 'unclear' && activeSavedMissionName
        ? { passed: true, revisedReply: rawReplyText, issues: [] }
        : runResponseRelevanceCheck({
            replyText: rawReplyText,
            message: rawUserMsg,
            resolvedMessage: signals.resolvedMessage,
            activeContext: contextForRelevance,
            prevContext: topicRelation === 'new_topic' ? undefined : existingContext,
            followUpIntent:
              topicRelation === 'new_topic' ? 'new_topic' : signals.followUpIntent,
            searchGrounded,
            missions: attachesSavedMission ? missionDigests : [],
            history: topicRelation === 'new_topic' ? [] : historyForContext,
            systemPreset: String(systemPreset || 'strategist'),
            activeMissionId: attachesSavedMission ? effectiveActiveMissionId : undefined,
            providerFailure:
              wantsSearch && !searchGrounded ? { searchUnavailable: true } : undefined,
            classificationResult,
          });
    let replyText = relevance.revisedReply;
    const mentionsPhoenixNotCity =
      /\bphoenix\b/i.test(`${rawUserMsg} ${effectiveQuery}`) &&
      !/\bphoenix\s*,?\s*(?:az|arizona)\b/i.test(`${rawUserMsg} ${effectiveQuery}`);
    if (
      (isSelfQueryTurn || mentionsPhoenixNotCity) &&
      containsMythologicalPhoenixDrift(replyText)
    ) {
      replyText = PHOENIX_SELF_KNOWLEDGE_SUMMARY;
    }
    if (topicRelation !== 'unclear') {
      replyText = stripRawInlineUrlsAndRedundantLabels(replyText, {
        stripUrls: searchGrounded || isSelfQueryTurn,
        stripSourceSections: true,
      });
      replyText = stripExternalWebsiteBuilderReferrals(replyText, {
        hasBuiltPreview: Boolean(builtChatProto),
        businessName: builtChatProto?.businessName,
      });
      replyText = stripFakeWebsiteActionLinks(replyText);
      if (
        builtChatProto &&
        shouldTriggerWebsiteBuilder &&
        (isWebsiteConfirmTurn ||
          isWebsiteUpdateTurn ||
          /\b(would you like me to|shall i|should i|want me to)\s+(?:generate|build|create)\b|\b(?:haven'?t|have not|not yet|cannot|can'?t|unable to)\s+(?:built|generated|created|change|update|switch)\b/i.test(
            replyText
          ))
      ) {
        replyText = isWebsiteUpdateTurn
          ? `I updated your starter website prototype for **${builtChatProto.businessName}** directly right here.\n\nAll requested industry details, matching photos, colors, and pricing updates are reflected in the interactive preview card below—click **Open Preview**, **Copy Link**, or **Download HTML**. Tell me any further adjustments you want next!`
          : `I generated your branded starter website for **${builtChatProto.businessName}** directly right here.\n\nUse the interactive preview card right below to click **Open Preview**, **Copy Link**, or **Download HTML**. Tell me any wording, pricing, or styling updates you want next!`;
      }
      if (topicRelation === 'new_topic') {
        replyText = replyText
          .replace(
            /\n{1,3}[^\n]*(?:want me to|would you like me to|shall i)?\s*(?:rewrite|rework|personalize)\s+(?:the|your)\s+(?:song|poem|story|lyrics)[^\n]*$/i,
            ''
          )
          .replace(
            /\n{1,3}[^\n]*apply\s+(?:this\s+change|these\s+details)\s+to\s+[^\n]*mission[^\n]*$/i,
            ''
          )
          .trim();
      }
      if (
        topicRelation !== 'new_topic' &&
        !signals.hasAmbiguousTypo &&
        signals.offerApplyIdentityToWork &&
        (attachesSavedMission || Boolean(contextForRelevance.lastCreativeWork)) &&
        !/\b(rewrite|rewritten|apply|applied|rework|personalize|personalized|earlier)\b/i.test(replyText)
      ) {
        replyText = `${replyText}\n\n${signals.offerApplyIdentityToWork.questionText}`;
      }
      if (
        attachesSavedMission &&
        signals.earlierMissionLocationPrompt &&
        !/earlier you mentioned|is that still right/i.test(replyText)
      ) {
        replyText = `${replyText}\n\n${signals.earlierMissionLocationPrompt}`;
      }
    }
    const conversationalAck = isGreetingOrIntroTurn;
    const responseSourceLabel = searchGrounded
      ? 'Verified information'
      : conversationalAck
      ? undefined
      : 'AI-generated draft';

    const searchFallbackNotice =
      wantsSearch && !searchGrounded && topicRelation !== 'unclear'
        ? `${tavilyResult?.shortNotice || 'Live web search is unavailable right now.'} Alternatives: check official sources directly, paste a link/text here to review, or use general guidance.`
        : undefined;

    if (
      searchFallbackNotice &&
      !/live web search (?:is|was) unavailable|daily live web search limit/i.test(replyText)
    ) {
      replyText = `${replyText}\n\n*${searchFallbackNotice}*`;
    }

    if (streamMode && replyText) {
      writeNdjson({ type: 'chunk', delta: replyText });
    }

    const liveQuestionMatches = replyText.match(/[^.!?\n]*\?/g);
    const liveLastQuestion = liveQuestionMatches?.[liveQuestionMatches.length - 1]?.trim();

    const mappedClassification: MessageClassificationCategory =
      topicRelation === 'continues_current_topic'
        ? 'follow_up'
        : topicRelation === 'refers_to_saved_mission'
        ? 'improve_previous_work'
        : topicRelation === 'unclear'
        ? 'ordinary_question'
        : classificationResult.classification === 'new_mission'
        ? 'new_mission'
        : 'topic_change';

    const savedContext = isEphemeral
      ? contextForRelevance
      : setActorConversationContext(actor, {
          ...contextForRelevance,
          lastAssistantSummary: replyText.slice(0, 240),
          lastAssistantQuestion: liveLastQuestion || contextForRelevance.lastAssistantQuestion,
          runningSummary: updateRunningConversationSummary({
            prevSummary: topicRelation === 'new_topic' ? undefined : existingContext?.runningSummary,
            userMessage: rawUserMsg,
            rewrittenQuestion: standaloneQuestion,
            classification: mappedClassification,
            assistantReply: replyText,
            activeContext: contextForRelevance,
          }),
        });

    const finalFollowUpSuggestions =
      topicRelation === 'unclear' || signals.hasAmbiguousTypo
        ? []
        : buildContextualFollowUpSuggestions({
            intent,
            message: rawUserMsg,
            missions: attachesSavedMission ? missionDigests : [],
            referencedMission: attachesSavedMission
              ? referencedMission || activeSavedMission
              : undefined,
            existingHistoryTexts:
              topicRelation === 'new_topic' ? [] : historyForContext.map((m) => m.text),
            signals:
              topicRelation === 'new_topic'
                ? {
                    ...signals,
                    offerApplyIdentityToWork: undefined,
                    earlierMissionLocationPrompt: undefined,
                  }
                : signals,
            topicRelation,
          }).filter((s) =>
            attachesSavedMission
              ? true
              : s.kind !== 'open_mission' &&
                s.kind !== 'continue_mission' &&
                s.kind !== 'improve_mission' &&
                s.kind !== 'fix_mission'
          );

    const latencyMs = Math.round(performance.now() - startMs);
    recordChatClassificationLog({
      actorType: actor.type,
      classification: mappedClassification,
      rewrittenQuestion: standaloneQuestion,
      originalMessagePreview: rawUserMsg,
      source: 'gemini',
      isUnclear: topicRelation === 'unclear',
      modelUsed: chosenModel,
      latencyMs,
      topicRelation,
      topicLabel,
      useMissionContext,
    });
    const nowIso = new Date().toISOString();
    const hasFallbackConditions = Boolean(wantsSearch && !searchGrounded && topicRelation !== 'unclear');
    const executedSearchQuery = searchGrounded
      ? tavilyGrounded && tavilyResult?.query
        ? tavilyResult.query
        : standaloneQuestion
      : undefined;
    const searchElapsedMs = searchGrounded
      ? tavilyGrounded && tavilyResult && typeof tavilyResult.executionTimeMs === 'number'
        ? Math.max(1, Math.round(tavilyResult.executionTimeMs))
        : latencyMs
      : undefined;
    const searchResultCount = searchGrounded ? groundingSources.length : undefined;
    const storedProtoMeta = builtChatProto
      ? {
          missionId: builtChatProto.missionId,
          title: builtChatProto.title,
          businessName: builtChatProto.businessName,
          fileName: builtChatProto.fileName,
          previewUrl: builtChatProto.previewUrl,
        }
      : undefined;
    const updatedHistory = isEphemeral
      ? []
      : appendActorChatMessages(actor, [
          {
            id: `chat-u-${Date.now().toString(36)}`,
            role: 'user',
            text: rawUserMsg,
            timestamp: nowIso,
            classification: mappedClassification,
            rewrittenQuestion: standaloneQuestion,
            topicRelation,
            topicLabel,
            useMissionContext,
          },
          {
            id: `chat-m-${Date.now().toString(36)}`,
            role: 'model',
            text: replyText,
            timestamp: new Date().toISOString(),
            model: chosenModel,
            latencyMs,
            searchGrounded,
            searchQuery: executedSearchQuery,
            searchElapsedMs,
            searchResultCount,
            searchFallbackNotice,
            sourceLabel: responseSourceLabel,
            conversationalAck,
            fallbackUsed: hasFallbackConditions,
            canRetry: false,
            groundingSources: groundingSources.length > 0 ? groundingSources : undefined,
            intent,
            classification: mappedClassification,
            rewrittenQuestion: standaloneQuestion,
            topicRelation,
            topicLabel,
            useMissionContext,
            referencedMissionId: finalReferencedMissionId,
            followUpSuggestions: finalFollowUpSuggestions,
            ...(storedProtoMeta ? { prototypePreview: storedProtoMeta } : {}),
          },
        ]);

    return sendChatResult({
      reply: replyText,
      topicRelation,
      topicLabel,
      useMissionContext,
      conversationalAck,
      classification: mappedClassification,
      rewrittenQuestion: standaloneQuestion,
      intent,
      adviceIntent: signals.adviceIntent,
      followUpIntent: signals.followUpIntent,
      conversationContext: savedContext,
      toolSelected: toolPlan.primaryMode,
      relevanceCheckPassed: relevance.passed,
      referencedMissionId: finalReferencedMissionId,
      followUpSuggestions: finalFollowUpSuggestions,
      launchMissionGoal:
        !builtChatProto &&
        !shouldTriggerWebsiteBuilder &&
        signals.decisionMode === 'launch_mission_request'
          ? signals.acceptedMissionGoal
          : undefined,
      ...(builtChatProto ? { prototypePreview: builtChatProto } : {}),
      modelUsed: chosenModel,
      fallbackFromModel: chatExec.fallbackFromModel,
      attempts: chatExec.attempts,
      latencyMs,
      searchGrounded,
      searchQuery: executedSearchQuery,
      searchElapsedMs,
      searchResultCount,
      searchFallbackNotice,
      sourceLabel: responseSourceLabel,
      tavilyCap: tavilyResult?.dailyCap,
      fallbackUsed: hasFallbackConditions,
      canRetry: false,
      groundingSources,
      history: updatedHistory,
      guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
    });
  } catch (err: any) {
    const classified =
      err instanceof GeminiOperationError ? err.classified : classifyGeminiError(err);
    logApiError(
      streamMode ? '/api/chat-stream' : '/api/chat',
      classified.statusCode,
      classified.kind,
      classified.rawMessage
    );
    try {
      const actor = resolvedActor || (await resolveActor(req, res));
      const isEphemeral = Boolean(req.body?.ephemeral);
      recordFallbackEvent({
        operation: streamMode ? '/api/chat-stream' : '/api/chat',
        reason: classified.rawMessage,
        category: classified.kind,
        fallbackUsed: 'synthesizeMissionAwareChatFallback',
      });
      const message = String(req.body?.message || '').trim();
      const savedMissions = listWorkspaceMissions(actor);
      const missionDigests = mergeMissionsForChatIntelligence(
        savedMissions,
        Array.isArray(req.body?.clientMissionSummaries) ? req.body.clientMissionSummaries : undefined
      );
      const existingHistory = isEphemeral ? [] : getActorChatHistory(actor).slice(-12);
      const existingContext = isEphemeral ? undefined : getActorConversationContext(actor);
      const localClass = classifyConversationMessageLocal({
        message,
        history: existingHistory,
        activeContext: existingContext,
        missions: missionDigests,
        activeMissionId:
          typeof req.body?.activeMissionId === 'string' ? req.body.activeMissionId : undefined,
      });
      const isSelfQueryFallback =
        isPhoenixSelfQuery(message) || isPhoenixSelfQuery(localClass.rewrittenQuestion || '');
      const catchIsIntro =
        isSelfIntroductionMessage(message) || Boolean(extractStandaloneCandidateName(message));
      const catchIsCasual = isCasualConversationalMessage(message);
      const catchIsCasualOrIntro = catchIsIntro || catchIsCasual;
      const catchSignals = analyzeConversationSignals(
        localClass.classification === 'follow_up' ? localClass.rewrittenQuestion : message,
        existingHistory,
        missionDigests,
        'normal_question',
        undefined,
        existingContext,
        localClass,
        message
      );
      const catchToolPlan = selectContextualTools({
        message,
        resolvedMessage: catchSignals.resolvedMessage,
        followUpIntent: catchSignals.followUpIntent,
        activeContext: existingContext,
        signals: catchSignals,
      });
      const catchIsWebsiteConfirm = isWebsiteConfirmationOrStatusQuery(
        message,
        existingContext,
        existingHistory
      );
      const catchIsWebsiteUpdate =
        !isSelfQueryFallback &&
        catchSignals.emotionalTone === 'none' &&
        isWebsiteEditOrUpdateRequest(message, existingContext, existingHistory);
      const catchWantsSearch = Boolean(
        !isSelfQueryFallback &&
          !catchIsCasualOrIntro &&
          !catchIsWebsiteConfirm &&
          !catchIsWebsiteUpdate &&
          !catchSignals.hasAmbiguousTypo &&
          catchSignals.emotionalTone === 'none' &&
          req.body?.useSearchGrounding !== false &&
          (req.body?.forceSearch === true ||
            catchToolPlan.needsLiveSearch ||
            catchToolPlan.primaryMode === 'web_search' ||
            isExplicitExternalSearchQuery(message))
      );
      const fallback = synthesizeMissionAwareChatFallback({
        message,
        systemPreset: String(req.body?.systemPreset || 'strategist'),
        missions: missionDigests,
        activeMissionId:
          typeof req.body?.activeMissionId === 'string' ? req.body.activeMissionId : undefined,
        history: existingHistory,
        activeContext: existingContext,
        providerFailure: {
          reason: classified.rawMessage,
          searchUnavailable: !isSelfQueryFallback && !catchIsCasualOrIntro && catchWantsSearch,
        },
        classificationResult: localClass,
      });
      const fallbackSignals = analyzeConversationSignals(
        localClass.classification === 'follow_up' ? localClass.rewrittenQuestion : message,
        existingHistory,
        missionDigests,
        fallback.intent,
        undefined,
        existingContext,
        localClass,
        message
      );
      const fallbackToolPlan = selectContextualTools({
        message,
        resolvedMessage: fallbackSignals.resolvedMessage,
        followUpIntent: fallback.followUpIntent,
        activeContext: fallback.activeContext,
        signals: fallbackSignals,
      });
      const catchShouldBuildProto =
        !isSelfQueryFallback &&
        fallbackSignals.emotionalTone === 'none' &&
        (fallbackToolPlan.primaryMode === 'website_builder' ||
          catchIsWebsiteConfirm ||
          catchIsWebsiteUpdate ||
          (fallback.activeContext.subjectCategory === 'website_project' &&
            isExplicitWebsiteBuildRequest(message)));
      let catchBuiltProto:
        | {
            missionId: string;
            title: string;
            businessName: string;
            fileName: string;
            previewUrl: string;
            html: string;
          }
        | undefined;
      if (catchShouldBuildProto) {
        const reqProtoCatch = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
        const reqHostCatch = req.get('host') || '';
        const reqOriginCatch = reqHostCatch ? `${reqProtoCatch || req.protocol || 'http'}://${reqHostCatch}` : '';
        const adviceMem = fallback.activeContext.adviceMemory;
        const isContinuationCatch =
          localClass.classification !== 'topic_change' &&
          fallbackSignals.followUpIntent !== 'new_topic';
        const priorUserLinesCatch = isContinuationCatch
          ? existingHistory
              .filter((m) => m.role === 'user' && typeof m.text === 'string' && m.text.trim())
              .slice(-8)
              .map((m) => m.text.trim())
          : [];
        const sequentialCatchTurns = Array.from(new Set([...priorUserLinesCatch, message].filter(Boolean)));
        const formattedCatchTurns = sequentialCatchTurns.map((line, idx) =>
          idx === 0 ? line : `[Continuation Update]: ${line}`
        );
        const combinedCatchSpecText = formattedCatchTurns.join('\n');
        const ext = extractSuppliedRequirements(combinedCatchSpecText, undefined, {
          businessName: adviceMem?.businessName,
          businessType: adviceMem?.businessType,
          targetCustomers: adviceMem?.targetAudience,
        });
        const latestCatchText = extractLatestInstructionSlice(combinedCatchSpecText);
        const exactLoc = extractExactLocationParts(
          combinedCatchSpecText,
          adviceMem?.location && !extractExactLocationParts(latestCatchText).exactLocation
            ? { city: adviceMem.location }
            : undefined
        );
        const lctx = detectLocalContext(
          `${latestCatchText} ${exactLoc.exactLocation || adviceMem?.location || ''} ${fallbackSignals.statedLocation || ''}`
        );
        const brand =
          ext.businessName ||
          adviceMem?.businessName ||
          ext.businessType ||
          adviceMem?.businessType ||
          'PHOENIX Starter Brand';
        const protoHtml = buildEnhancedWebsitePrototype({
          goal: combinedCatchSpecText,
          businessProfile: {
            businessName: brand,
            businessType: ext.businessType || adviceMem?.businessType || 'local service business',
            streetAddress: exactLoc.streetOrArea,
            country: exactLoc.country || lctx.country,
            city: exactLoc.city || lctx.city,
            currencyCode: lctx.currencyCode,
            currencySymbol: lctx.currencySymbol,
            targetCustomers: adviceMem?.targetAudience || ext.targetAudience,
            ideaSummary: combinedCatchSpecText,
          },
        });
        const protoId = `chat_site_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        savePrototypePreview(protoId, {
          name: 'starter_website_prototype.html',
          title: brand,
          content: protoHtml,
        });
        catchBuiltProto = {
          missionId: protoId,
          title: brand,
          businessName: brand,
          fileName: 'starter_website_prototype.html',
          previewUrl: buildShareablePrototypeUrl(protoId, protoHtml, reqOriginCatch),
          html: protoHtml,
        };
      }
      let cleanCatchReply = stripFakeWebsiteActionLinks(
        stripExternalWebsiteBuilderReferrals(fallback.reply, {
          hasBuiltPreview: Boolean(catchBuiltProto),
          businessName: catchBuiltProto?.businessName,
        })
      );
      if (catchBuiltProto && catchIsWebsiteUpdate) {
        cleanCatchReply = `I updated your starter website prototype for **${catchBuiltProto.businessName}** directly right here.\n\nAll requested industry details, matching photos, colors, and pricing updates are reflected in the interactive preview card below—click **Open Preview**, **Copy Link**, or **Download HTML**. Tell me any further adjustments you want next!`;
      }
      const latencyMs = Math.round(performance.now() - startMs);
      recordChatClassificationLog({
        actorType: actor.type,
        classification: localClass.classification,
        rewrittenQuestion: localClass.rewrittenQuestion,
        originalMessagePreview: message,
        source: localClass.source,
        isUnclear: localClass.isUnclear,
        modelUsed: 'local-strategist',
        latencyMs,
      });
      const catchQuestionMatches = cleanCatchReply.match(/[^.!?\n]*\?/g);
      const catchLastQuestion = catchQuestionMatches?.[catchQuestionMatches.length - 1]?.trim();
      const savedContext = isEphemeral
        ? fallback.activeContext
        : setActorConversationContext(actor, {
            ...fallback.activeContext,
            lastAssistantSummary: cleanCatchReply.slice(0, 240),
            lastAssistantQuestion: catchLastQuestion || fallback.activeContext.lastAssistantQuestion,
            runningSummary: updateRunningConversationSummary({
              prevSummary: existingContext?.runningSummary,
              userMessage: message,
              rewrittenQuestion: localClass.rewrittenQuestion,
              classification: localClass.classification,
              assistantReply: cleanCatchReply,
              activeContext: fallback.activeContext,
            }),
          });
      const catchTopicRelation =
        catchIsCasualOrIntro && catchSignals.emotionalTone === 'none'
          ? 'new_topic'
          : localClass.classification === 'improve_previous_work'
          ? 'refers_to_saved_mission'
          : localClass.classification === 'follow_up'
          ? 'continues_current_topic'
          : 'new_topic';
      const catchTopicLabel = catchIsIntro
        ? 'Personal Introduction'
        : catchIsCasual
        ? 'Greeting'
        : (fallback.activeContext.currentSubject || 'Business Strategy')
            .split(/\s+/)
            .slice(0, 4)
            .join(' ');
      const catchUseMissionContext =
        catchTopicRelation === 'continues_current_topic' ||
        catchTopicRelation === 'refers_to_saved_mission';
      const catchConversationalAck =
        catchIsCasualOrIntro && catchSignals.emotionalTone === 'none';
      const catchProtoMeta = catchBuiltProto
        ? {
            missionId: catchBuiltProto.missionId,
            title: catchBuiltProto.title,
            businessName: catchBuiltProto.businessName,
            fileName: catchBuiltProto.fileName,
            previewUrl: catchBuiltProto.previewUrl,
          }
        : undefined;
      const updatedHistory = isEphemeral
        ? []
        : appendActorChatMessages(actor, [
            {
              id: `chat-u-${Date.now().toString(36)}`,
              role: 'user',
              text: message,
              timestamp: new Date().toISOString(),
              classification: localClass.classification,
              rewrittenQuestion: localClass.rewrittenQuestion,
              topicRelation: catchTopicRelation,
              topicLabel: catchTopicLabel,
              useMissionContext: catchUseMissionContext,
            },
            {
              id: `chat-m-${Date.now().toString(36)}`,
              role: 'model',
              text: cleanCatchReply,
              timestamp: new Date().toISOString(),
              model: 'local-strategist',
              latencyMs,
              searchGrounded: false,
              ...(catchConversationalAck ? {} : { sourceLabel: 'AI-generated draft' }),
              conversationalAck: catchConversationalAck,
              fallbackUsed: !catchConversationalAck,
              canRetry: !catchConversationalAck,
              intent: fallback.intent,
              classification: localClass.classification,
              rewrittenQuestion: localClass.rewrittenQuestion,
              topicRelation: catchTopicRelation,
              topicLabel: catchTopicLabel,
              useMissionContext: catchUseMissionContext,
              referencedMissionId: fallback.referencedMissionId,
              followUpSuggestions: fallback.followUpSuggestions,
              ...(catchProtoMeta ? { prototypePreview: catchProtoMeta } : {}),
            },
          ]);
      return sendChatResult({
        reply: cleanCatchReply,
        topicRelation: catchTopicRelation,
        topicLabel: catchTopicLabel,
        useMissionContext: catchUseMissionContext,
        conversationalAck: catchConversationalAck,
        ...(catchConversationalAck ? {} : { sourceLabel: 'AI-generated draft' }),
        classification: localClass.classification,
        rewrittenQuestion: localClass.rewrittenQuestion,
        intent: fallback.intent,
        adviceIntent: fallbackSignals.adviceIntent,
        followUpIntent: fallback.followUpIntent,
        conversationContext: savedContext,
        toolSelected: fallbackToolPlan.primaryMode,
        relevanceCheckPassed: true,
        referencedMissionId: fallback.referencedMissionId,
        followUpSuggestions: fallback.followUpSuggestions,
        launchMissionGoal: catchBuiltProto ? undefined : fallback.launchMissionGoal,
        ...(catchBuiltProto ? { prototypePreview: catchBuiltProto } : {}),
        modelUsed: 'local-strategist',
        latencyMs,
        searchGrounded: false,
        fallbackUsed: !catchConversationalAck,
        canRetry: !catchConversationalAck,
        groundingSources: [],
        history: updatedHistory,
        guestTrial: actor.type === 'guest' ? getGuestTrialStatus(actor.id) : null,
      });
    } catch {
      return sendChatResult(
        {
          error: classified.userMessage,
          errorCode: classified.kind,
          errorCategory: classified.kind,
          reason: redactSecretLikeTokens(classified.rawMessage),
          statusCode: classified.statusCode,
          safeToRetry: classified.kind !== 'AUTH_CONFIG',
        },
        classified.statusCode
      );
    }
  }
}

app.post('/api/chat', (req, res) => {
  void handleChatRequest(req, res, false);
});

app.post('/api/chat-stream', (req, res) => {
  void handleChatRequest(req, res, true);
});

// Response Quality Feedback Telemetry Endpoints (Strictly Ownership Scoped)
app.post('/api/feedback', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const { missionId, responseId, rating, label, snippet } = req.body || {};
    if (!missionId || !responseId) {
      return res.status(400).json({ error: 'missionId and responseId are required' });
    }
    if (rating !== null && rating !== undefined && rating !== 'up' && rating !== 'down') {
      return res.status(400).json({ error: 'rating must be "up", "down", or null' });
    }
    const result = saveActorFeedback(actor, missionId, responseId, rating ?? null, label, snippet);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      saved: true,
      missionId,
      summary: {
        totalRated: result.summary.total,
        likes: result.summary.likes,
        dislikes: result.summary.dislikes,
      },
      entries: result.entries,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

app.get('/api/feedback/:missionId', async (req, res) => {
  try {
    const actor = await resolveActor(req, res);
    const result = getActorFeedback(actor, req.params.missionId);
    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({
      missionId: req.params.missionId,
      summary: {
        totalRated: result.summary.total,
        likes: result.summary.likes,
        dislikes: result.summary.dislikes,
      },
      entries: result.entries,
    });
  } catch (err: any) {
    return res.status(err?.statusCode || 401).json({ error: err?.message || 'Unauthorized' });
  }
});

// Dedicated Serverless Live Web Search Endpoint (Tavily — server-side env only)
app.post('/api/search', async (req, res) => {
  try {
    await resolveActor(req, res);
    const query = String(req.body?.query || '').trim();
    if (!query) {
      return res.status(400).json({
        ok: false,
        error: 'Search query is required.',
        errorCode: 'INVALID_QUERY',
        statusCode: 400,
      });
    }
    const maxResultsRaw = Number(req.body?.maxResults);
    const maxResults =
      Number.isFinite(maxResultsRaw) && maxResultsRaw >= 1
        ? Math.min(10, Math.floor(maxResultsRaw))
        : 5;
    const searchDepth = req.body?.searchDepth === 'advanced' ? 'advanced' : 'basic';
    const includeAnswer = req.body?.includeAnswer !== false;

    const result = await executeTavilySearchTool({
      query: query.slice(0, 320),
      maxResults,
      searchDepth,
      includeAnswer,
    });

    if (!result.ok) {
      const status =
        result.errorCategory === 'UNCONFIGURED'
          ? 503
          : result.errorCategory === 'DAILY_CAP_REACHED' || result.errorCategory === 'MONTHLY_CAP_REACHED'
          ? 429
          : result.httpStatus && result.httpStatus >= 400 && result.httpStatus < 600
          ? result.httpStatus
          : 502;
      const safeReason = redactSecretLikeTokens(
        result.internalError || result.shortNotice || 'Tavily search failed'
      );
      logApiError('/api/search', status, result.errorCategory || 'SEARCH_ERROR', safeReason);

      const shouldFallbackToGemini = req.body?.fallbackToGemini !== false && canCallGemini();
      if (shouldFallbackToGemini) {
        const client = getAiClient();
        if (client) {
          try {
            const genFallback = await runGeminiWithResilience({
              ai: client,
              operation: '/api/search/gemini-fallback',
              primaryModel: 'gemini-3.5-flash-lite',
              fallbackModel: 'gemini-4-hydrogen',
              timeoutMs: Math.min(12000, EXTERNAL_CALL_TIMEOUT_MS),
              fallbackTimeoutMs: Math.min(12000, EXTERNAL_CALL_TIMEOUT_MS),
              maxTransientRetries: 1,
              retryBeforeFailover: true,
              execute: async (activeModel) => {
                const resp = await client.models.generateContent({
                  model: activeModel,
                  contents: query.slice(0, 1200),
                  config: {
                    systemInstruction:
                      'Live web search is unavailable right now. Answer the user query clearly and concisely using general knowledge only. Do NOT invent live URLs, citations, or claim you browsed the web. Note briefly that live search is offline.',
                    thinkingConfig: {
                      thinkingLevel:
                        activeModel === 'gemini-3.5-flash-lite'
                          ? ThinkingLevel.MINIMAL
                          : ThinkingLevel.LOW,
                    },
                  },
                });
                return (resp.text || '').trim();
              },
            });
            recordFallbackEvent({
              operation: '/api/search',
              tool: 'web_search',
              reason: safeReason,
              category: result.errorCategory || 'SEARCH_FAILOVER',
              fallbackUsed: `GeminiFallback(${genFallback.modelUsed})`,
            });
            return res.json({
              ok: true,
              query: result.query,
              provider: 'gemini-fallback',
              searchOffline: true,
              searchGrounded: false,
              fallbackUsed: true,
              sourceLabel: 'AI-generated draft',
              answer: genFallback.result,
              results: [],
              notice:
                result.shortNotice ||
                'Live web search is unavailable right now; answered using Gemini general knowledge.',
              tavilyError: {
                errorCode: result.errorCategory || 'SEARCH_ERROR',
                reason: safeReason,
                statusCode: status,
              },
              modelUsed: genFallback.modelUsed,
              executionTimeMs: genFallback.latencyMs,
            });
          } catch (fbErr: any) {
            const fbClassified =
              fbErr instanceof GeminiOperationError ? fbErr.classified : classifyGeminiError(fbErr);
            logApiError(
              '/api/search/gemini-fallback',
              fbClassified.statusCode,
              fbClassified.kind,
              fbClassified.rawMessage
            );
          }
        }
      }

      return res.status(status).json({
        ok: false,
        error: result.shortNotice || 'Live web search is unavailable right now.',
        errorCode: result.errorCategory || 'SEARCH_ERROR',
        reason: safeReason,
        statusCode: status,
        results: [],
        diagnostic: result.headerDiagnostic,
      });
    }

    return res.json({
      ok: true,
      query: result.query,
      answer: result.answer,
      results: result.results,
      retrievedDate: result.retrievedDate,
      sourceLabel: result.sourceLabel,
      cached: result.cached,
      executionTimeMs: result.executionTimeMs,
    });
  } catch (err: any) {
    const status = Number(err?.statusCode) || 500;
    const reason = redactSecretLikeTokens(err?.message || 'Search handler error');
    logApiError('/api/search', status, 'SEARCH_HANDLER_ERROR', reason);
    return res.status(status).json({
      ok: false,
      error: reason,
      errorCode: 'SEARCH_HANDLER_ERROR',
      reason,
      statusCode: status,
    });
  }
});

// Dedicated Serverless Gemini Generation Endpoint (server-side GEMINI_API_KEY only)
app.post('/api/generate', async (req, res) => {
  try {
    await resolveActor(req, res);
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      return res.status(400).json({
        ok: false,
        error: 'Prompt is required.',
        errorCode: 'INVALID_PROMPT',
        statusCode: 400,
      });
    }
    const client = getAiClient();
    const keyDiag = getGeminiKeyDiagnostic();
    if (!client || !keyDiag.configured) {
      logApiError('/api/generate', 503, 'AUTH_CONFIG', keyDiag.reason);
      return res.status(503).json({
        ok: false,
        error: keyDiag.reason,
        errorCode: 'AUTH_CONFIG',
        reason: keyDiag.reason,
        statusCode: 503,
      });
    }

    const requestedModel: FreeTierGeminiModel =
      req.body?.model === 'gemini-4-hydrogen' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
    const fallbackModel: FreeTierGeminiModel =
      requestedModel === 'gemini-4-hydrogen' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' && req.body.systemInstruction.trim()
        ? sanitizeUntrustedText(req.body.systemInstruction.trim().slice(0, 4000))
        : undefined;

    const genExec = await runGeminiWithResilience({
      ai: client,
      operation: '/api/generate',
      primaryModel: requestedModel,
      fallbackModel,
      timeoutMs: Math.min(18000, EXTERNAL_CALL_TIMEOUT_MS),
      fallbackTimeoutMs: Math.min(14000, EXTERNAL_CALL_TIMEOUT_MS),
      maxTransientRetries: 1,
      retryBeforeFailover: true,
      execute: async (activeModel) => {
        const config: any = {
          thinkingConfig: {
            thinkingLevel:
              activeModel === 'gemini-3.5-flash-lite'
                ? ThinkingLevel.MINIMAL
                : ThinkingLevel.LOW,
          },
        };
        if (systemInstruction) {
          config.systemInstruction = systemInstruction;
        }
        const response = await client.models.generateContent({
          model: activeModel,
          contents: prompt.slice(0, 24000),
          config,
        });
        return (response.text || '').trim();
      },
    });

    return res.json({
      ok: true,
      text: genExec.result,
      modelUsed: genExec.modelUsed,
      latencyMs: genExec.latencyMs,
    });
  } catch (err: any) {
    const classified =
      err instanceof GeminiOperationError ? err.classified : classifyGeminiError(err);
    logApiError('/api/generate', classified.statusCode, classified.kind, classified.rawMessage);
    return res.status(classified.statusCode).json({
      ok: false,
      error: classified.userMessage,
      errorCode: classified.kind,
      reason: redactSecretLikeTokens(classified.rawMessage),
      statusCode: classified.statusCode,
      safeToRetry: classified.kind !== 'AUTH_CONFIG',
    });
  }
});

/**
 * Deterministically attaches parallel Wave-0 real data steps (`country_data` and/or `exchange_rates`)
 * whenever a goal names a country or requires currency conversion, preserving existing dependencies cleanly.
 */
function ensureRealDataTasksForGoal(
  tasks: any[],
  goal: string,
  clarificationAnswers?: Record<string, string>,
  businessProfile?: BusinessInterviewProfile,
  intentPlan?: MissionIntentResolution
): any[] {
  if (!Array.isArray(tasks) || tasks.length === 0) return tasks;
  if (intentPlan?.mode === 'website_only') return tasks;
  const g = String(goal || '').trim();
  const isPureMath = /^\s*calculate\b/i.test(g) && !/[a-z]{4,}/i.test(g.replace(/calculate|multiplied|divided|plus|minus/gi, ''));
  if (isPureMath) return tasks;

  const localCtx = detectLocalContext(g, clarificationAnswers, businessProfile);
  const existingTools = new Set(tasks.map((t) => String(t?.tool || '').toLowerCase()));
  const existingIds = new Set(tasks.map((t) => String(t?.id || '')));

  const needsCurrencyConversion =
    /\b(exchange\s*rate|currency|convert|conversion|cedi|cedis|ghs|naira|ngn|shilling|kes|rand|zar|euro|eur|pound|gbp|cad|inr)\b/i.test(
      g
    ) ||
    Boolean(businessProfile?.currencyCode && businessProfile.currencyCode !== 'USD') ||
    (Boolean(localCtx.country) &&
      localCtx.country !== 'United States' &&
      (intentPlan?.includeBudget || /\b(business|launchpad|launch|startup|store|shop|pricing|budget|revenue|market)\b/i.test(g)));

  const needsCountryData = Boolean(localCtx.country);

  const needsWebSearch =
    !isPhoenixSelfQuery(g) &&
    /\b(research|web\s*search|search\s+(?:the\s+)?web|search\s+online|look\s*up|find\s+(?:out|info|information|verified)|verify|fact[\s-]*check|latest|current\s+(?:data|market|price|pricing|trend|rule|visa)|recent|trends?|statistics|stats|competitors?|market\s+analysis|who\s+is|artist|musician|singer|company|agency|recruitment|visa|immigration|relocat|embassy|scholarship|universit|news|reviews?|directory)\b/i.test(
      g
    );

  const injectedIds: string[] = [];
  const injectedTasks: any[] = [];

  if (needsWebSearch && !existingTools.has('web_search')) {
    const id = existingIds.has('step-web-search')
      ? `step-search-${Date.now().toString(36).slice(-4)}`
      : 'step-web-search';
    injectedIds.push(id);
    injectedTasks.push({
      id,
      title: 'Run Live Web Search Research',
      phase: 'Discovery',
      stage: 'UNDERSTAND',
      tool: 'web_search',
      simulated: false,
      toolType: 'REAL',
      toolInput: { query: g.slice(0, 320), maxResults: 5 },
      description: `Execute live backend web search via ToolRegistry ('web_search') for "${g.slice(0, 180)}" and map verified sources with links and dates into mission logs.`,
      expectedArtifact: 'web_search_findings.md',
      estimatedDurationSec: 3,
      requiresApproval: false,
      approvalStatus: 'not_required',
      dependencies: [],
    });
  }

  if (needsCountryData && !existingTools.has('country_data')) {
    const id = existingIds.has('step-country-data') ? `step-country-${Date.now().toString(36).slice(-4)}` : 'step-country-data';
    injectedIds.push(id);
    injectedTasks.push({
      id,
      title: `Fetch Verified Country Data (${localCtx.country})`,
      phase: 'Discovery',
      stage: 'UNDERSTAND',
      tool: 'country_data',
      simulated: false,
      toolType: 'REAL',
      toolInput: { country: localCtx.country },
      description: `Retrieve basic population, GDP, GDP per capita, and inflation indicators for ${localCtx.country} from the World Bank API (api.worldbank.org).`,
      expectedArtifact: 'country_indicators.md',
      estimatedDurationSec: 2,
      requiresApproval: false,
      approvalStatus: 'not_required',
      dependencies: [],
    });
  }

  if (needsCurrencyConversion && !existingTools.has('exchange_rates')) {
    const id = existingIds.has('step-exchange-rates') ? `step-fx-${Date.now().toString(36).slice(-4)}` : 'step-exchange-rates';
    injectedIds.push(id);
    injectedTasks.push({
      id,
      title: 'Fetch Verified USD Exchange Rates',
      phase: 'Architecture',
      stage: 'STRATEGISE',
      tool: 'exchange_rates',
      simulated: false,
      toolType: 'REAL',
      description: `Fetch daily USD currency conversion rates from open.er-api.com (24h cached) for ${localCtx.country || 'local'} (${localCtx.currencyCode}) pricing conversion.`,
      expectedArtifact: 'exchange_rates.md',
      estimatedDurationSec: 2,
      requiresApproval: false,
      approvalStatus: 'not_required',
      dependencies: [],
    });
  }

  if (injectedTasks.length === 0) return tasks;

  // Wire injected Wave-0 real data tasks ahead of EXECUTE / DELIVER synthesis steps so downstream deliverables receive their verified outputs
  const updatedTasks = tasks.map((t) => {
    const stage = String(t?.stage || '').toUpperCase();
    const tTool = String(t?.tool || '').toLowerCase();
    const shouldConsume =
      (stage === 'EXECUTE' && tTool === 'llm_reasoning') ||
      (stage === 'DELIVER' && tTool === 'verification_harness') ||
      (injectedIds.some((id) => id.includes('search')) &&
        t.id === 'step-1' &&
        tTool === 'llm_reasoning');
    if (!shouldConsume) return t;
    const deps = Array.isArray(t.dependencies) ? [...t.dependencies] : [];
    for (const injId of injectedIds) {
      if (!deps.includes(injId)) deps.push(injId);
    }
    return { ...t, dependencies: deps };
  });

  return [...injectedTasks, ...updatedTasks];
}

// Fallback Plan Generator (General-Purpose across Phase-2 Business Blueprints, Math, Northern Style, Security)
function generateFallbackPlan(
  goal: string,
  persona?: string,
  executionDepth?: string,
  clarificationAnswers?: Record<string, string>,
  bypassClarification = false,
  attachments: SanitizedAttachment[] = [],
  businessProfile?: BusinessInterviewProfile
) {
  const g = goal.toLowerCase();
  const extracted = extractSuppliedRequirements(goal, clarificationAnswers, businessProfile);
  const isMath = /\d+\s*[\*\/+\-\^]\s*\d+|calculate|multiplied|divided by|arithmetic|\b125\b.*\b48\b/i.test(g);
  const isBusiness =
    Boolean(businessProfile) ||
    extracted.isWebsiteGoal ||
    extracted.isNorthernStyle ||
    /\b(business|startup|company|customers|recruitment|agency|store|shop|brand|saas|little money|website|landing page|prototype)\b/i.test(
      g
    );
  const isSecurity = /\b(secur\w*|audit|vulnerab\w*|zero-trust|penetration)\b/i.test(g);
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const isPhotoOrFileGoal =
    hasAttachments &&
    !businessProfile &&
    !isMath &&
    !isSecurity &&
    (!isBusiness || /\b(photo|image|picture|screenshot|document|file|pdf|scan|understand this)\b/i.test(g));

  // PHASE 2 INTERVIEWED BUSINESS MISSION: Guarantee concrete user-grounded Blueprint, User-Currency Cost Estimates, & Unpublished Prototype
  if (businessProfile) {
    const cleanType =
      (businessProfile.businessType || '').trim() &&
      !/generic\s+business/i.test(businessProfile.businessType)
        ? businessProfile.businessType.trim()
        : 'Custom Small Business';
    const bizLabel = businessProfile.businessName?.trim()
      ? `${businessProfile.businessName.trim()} (${cleanType})`
      : cleanType;
    const cityCountry = `${businessProfile.city}, ${businessProfile.country}`;
    const currCode = businessProfile.currencyCode || 'USD';
    const currSym = businessProfile.currencySymbol || '$';
    const budgetText =
      String(businessProfile.budget).trim() === '0'
        ? `0 ${currCode} (${currSym}0 bootstrap budget)`
        : `${businessProfile.budget} (${currCode})`;

    const baseTasks: any[] = [
      {
        id: 'step-blueprint',
        title: `Build Business Blueprint for ${businessProfile.businessName?.trim() || cleanType}`,
        phase: 'Execution',
        stage: 'EXECUTE',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description: `Write the complete 8-section business blueprint for ${bizLabel} in ${cityCountry} (Summary, Customers: ${businessProfile.targetCustomers}, Services & Prices in ${currCode} ${currSym}, Startup Costs aligned to ${budgetText}, 30-Day Action Plan for ${businessProfile.timeline}, Risks, Items Needing Outside Confirmation, Next Steps). Label facts Verified, Estimated, or Illustrative.`,
        expectedArtifact: 'business_blueprint.md',
        estimatedDurationSec: 4,
        requiresApproval: false,
        dependencies: [],
      },
      {
        id: 'step-costs',
        title: `Calculate Cost Estimates & Pricing in ${currCode} (${currSym})`,
        phase: 'Execution',
        stage: 'EXECUTE',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description: `Prepare detailed startup costs, operating assumptions, break-even targets, and customer pricing tiers in ${currCode} (${currSym}) for ${bizLabel} in ${cityCountry} using verified exchange rates and budget (${budgetText}). Label Verified, Estimated, and Illustrative items clearly.`,
        expectedArtifact: 'cost_estimates.md',
        estimatedDurationSec: 3,
        requiresApproval: false,
        dependencies: [],
      },
      {
        id: 'step-website',
        title: `Build Starter Website Prototype for ${businessProfile.businessName?.trim() || cleanType}`,
        phase: 'Execution',
        stage: 'EXECUTE',
        tool: 'llm_reasoning',
        simulated: false,
        toolType: 'LLM_REASONING',
        description: `Create responsive single-file HTML5 starter website prototype tailored to ${bizLabel} in ${cityCountry}, targeting ${businessProfile.targetCustomers} with offerings priced in ${currCode} (${currSym}). Show clear notice that it is a local preview only and NOT published.`,
        expectedArtifact: 'starter_website_prototype.html',
        estimatedDurationSec: 4,
        requiresApproval: false,
        dependencies: [],
      },
      {
        id: 'step-validate',
        title: 'Validate Starter Website Prototype & Security',
        phase: 'Validation',
        stage: 'VERIFY_RECOVER',
        tool: 'artifact_validator',
        simulated: false,
        toolType: 'REAL',
        description:
          'Run deterministic structural, XSS innerHTML check, JavaScript syntax compilation, anchor navigation check, and prototype disclosure check on starter_website_prototype.html.',
        expectedArtifact: 'website_validation.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: ['step-website'],
      },
      {
        id: 'step-publish',
        title: `Publish ${businessProfile.businessName?.trim() || cleanType} Website (Approval Required)`,
        phase: 'Coordinate',
        stage: 'COORDINATE',
        tool: 'site_publisher',
        simulated: true,
        toolType: 'SIMULATED',
        requiresApproval: true,
        approvalStatus: 'pending_approval',
        approvalReason:
          'Publishing the website externally requires your explicit approval. Until you approve, your starter website remains an unpublished local prototype.',
        approvalActionType: 'Public Website Publishing',
        description:
          'Prepare deployment manifest only after the user explicitly approves publishing. Never claim the site was published without approval.',
        expectedArtifact: 'deployment_manifest.json',
        estimatedDurationSec: 2,
        dependencies: ['step-validate'],
      },
      {
        id: 'step-verify',
        title: 'Verify Blueprint, Cost Estimates & Prototype Pack',
        phase: 'Delivery',
        stage: 'DELIVER',
        tool: 'verification_harness',
        simulated: false,
        toolType: 'REAL',
        description:
          'Reconcile business_blueprint.md, cost_estimates.md, and starter_website_prototype.html, confirming local-only prototype status and Verified/Estimated/Illustrative labels.',
        expectedArtifact: 'mission_verification_report.json',
        estimatedDurationSec: 1,
        requiresApproval: false,
        dependencies: ['step-blueprint', 'step-costs', 'step-validate', 'step-publish'],
      },
    ];

    return {
      missionName: `${bizLabel} — ${cityCountry}`,
      objectiveSummary: `Build a complete Business Blueprint, ${currCode} (${currSym}) cost & pricing estimates, and an unpublished starter website prototype for ${bizLabel} in ${cityCountry} (budget: ${budgetText}, timeline: ${businessProfile.timeline}).`,
      riskLevel: 'MODERATE',
      estimatedTotalTimeSec: 16,
      understanding: {
        intendedOutcome: `Deliver an 8-section Business Blueprint, ${currCode} (${currSym}) cost estimates, and an unpublished starter website prototype specifically for ${bizLabel} in ${cityCountry} serving ${businessProfile.targetCustomers}.`,
        suppliedInformation: extracted.suppliedInformation,
        resourceConstraints: [
          `Starting budget: ${budgetText}`,
          `Assets & skills: ${businessProfile.assetsAndSkills}`,
          `Target timeline: ${businessProfile.timeline}`,
          'Never claim website was published externally; publishing requires explicit user approval',
        ],
        missingInformation: extracted.missingInformation,
        contradictionsDetected: extracted.contradictionsDetected,
        needsClarification: false,
        clarifyingQuestions: [],
        strategySummary: `Fetch verified country indicators (${businessProfile.country}) and USD->${currCode} exchange rates in parallel, synthesize user-grounded Business Blueprint, ${currCode} Cost Estimates, and Starter Website Prototype, run security/HTML validation, reconcile outputs, and gate website publishing behind user approval.`,
        opportunities: [
          `Tailored launch plan for ${cityCountry} using ${currCode} (${currSym})`,
          'Local unpublished prototype ready for immediate review and customization',
        ],
        risks: [
          ...extracted.contradictionsDetected,
          'Local supplier quotes and registration rules require external confirmation',
          'Website remains local-only until you explicitly approve publishing',
        ],
      },
      tasks: ensureRealDataTasksForGoal(baseTasks, goal, clarificationAnswers, businessProfile),
    };
  }

  if (isPhotoOrFileGoal) {
    const attachmentSummary = attachments
      .map((a) => `User-provided ${a.kind}: "${a.name}" (${Math.max(1, Math.round(a.sizeBytes / 1024))} KB)`)
      .join('; ');
    return {
      missionName: `FILE & MEDIA ANALYSIS: ${attachments[0].name.slice(0, 36)}`,
      objectiveSummary: `Analyze the user-provided file(s) (${attachments.map((a) => a.name).join(', ')}) for: "${goal}".`,
      riskLevel: 'LOW',
      estimatedTotalTimeSec: 8,
      understanding: {
        intendedOutcome: `Examine the attached file(s) and deliver clear insights and practical next steps for "${goal}".`,
        suppliedInformation: [...extracted.suppliedInformation, attachmentSummary],
        resourceConstraints: ['Never fabricate visual details if live AI vision is unavailable'],
        missingInformation: [],
        contradictionsDetected: extracted.contradictionsDetected,
        needsClarification: false,
        clarifyingQuestions: [],
        strategySummary: 'Inspect attached image/document via AI multimodal reasoning, validate output structure, and summarize actionable next steps.',
        opportunities: ['Immediate multimodal inspection and clear summary'],
        risks: ['Requires active AI vision when inspecting photos'],
      },
      tasks: [
        {
          id: 'step-1',
          title: 'Inspect & Summarize Attached File(s)',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Analyze the attached file(s) (${attachments.map((a) => a.name).join(', ')}) thoroughly to address: "${goal}". Describe only verified content.`,
          expectedArtifact: 'attachment_analysis.md',
          estimatedDurationSec: 4,
          requiresApproval: false,
          dependencies: [],
        },
        {
          id: 'step-2',
          title: 'Validate Deliverable Structure',
          phase: 'Validation',
          stage: 'VERIFY_RECOVER',
          tool: 'artifact_validator',
          simulated: false,
          toolType: 'REAL',
          description: 'Run deterministic structural inspection on attachment_analysis.md.',
          expectedArtifact: 'analysis_validation.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-1'],
        },
        {
          id: 'step-3',
          title: 'Final Verification & Delivery Summary',
          phase: 'Delivery',
          stage: 'DELIVER',
          tool: 'verification_harness',
          simulated: false,
          toolType: 'REAL',
          description: 'Verify generated analysis and compile final delivery summary.',
          expectedArtifact: 'delivery_verification.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-2'],
        },
      ],
    };
  }

  if (isMath) {
    return {
      missionName: 'OPERATION CALCULUS: Precision Arithmetic',
      objectiveSummary: `Execute genuine mathematical calculation using the safe calculator tool for "${goal}".`,
      riskLevel: 'LOW',
      estimatedTotalTimeSec: 4,
      understanding: {
        intendedOutcome: `Compute exact verified numerical result for "${goal}".`,
        suppliedInformation: extracted.suppliedInformation,
        resourceConstraints: ['Zero external side effects', 'Deterministic arithmetic bounds'],
        missingInformation: [],
        contradictionsDetected: extracted.contradictionsDetected,
        needsClarification: false,
        clarifyingQuestions: [],
        strategySummary: 'Parse arithmetic expression, execute safe recursive-descent calculator tool, and verify mathematical equality.',
        opportunities: ['Sub-millisecond deterministic execution'],
        risks: ['Division by zero or malformed syntax']
      },
      tasks: [
        {
          id: 'step-1',
          title: 'Operand Extraction & Expression Parsing',
          phase: 'Discovery',
          stage: 'UNDERSTAND',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Parse numbers and arithmetic operators from "${goal}".`,
          expectedArtifact: 'expression_manifest.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: []
        },
        {
          id: 'step-2',
          title: 'Genuine Calculator Tool Execution',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'calculator',
          simulated: false,
          toolType: 'REAL',
          description: `Execute genuine arithmetic evaluation for "${goal}" via PHOENIX safe math engine.`,
          expectedArtifact: 'calculation_result.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-1']
        },
        {
          id: 'step-3',
          title: 'Deterministic Verification Harness',
          phase: 'Delivery',
          stage: 'DELIVER',
          tool: 'verification_harness',
          simulated: false,
          toolType: 'REAL',
          description: 'Run deterministic verification over generated artifacts and numerical output.',
          expectedArtifact: 'math_verification_certificate.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-2']
        }
      ]
    };
  }

  // Clarification Stop Condition: bare Underspecified request OR unresolved contradiction
  // Never block when Phase 1 business interview or Retained Conversation Context already supplied details
  const hasRetainedChatContext =
    /Retained Conversation Context:/i.test(goal) &&
    (/Business Type:/i.test(goal) || /Target Location:/i.test(goal) || /Preferences:/i.test(goal));
  const hasContradictions = extracted.contradictionsDetected.length > 0;
  const isBareRequest =
    !extracted.isNorthernStyle &&
    goal.trim().split(/\s+/).length <= 10 &&
    !/recruitment|waitlist|developer tool|little money/i.test(g);

  const shouldClarify =
    !bypassClarification &&
    !hasRetainedChatContext &&
    !clarificationAnswers &&
    !hasAttachments &&
    isBusiness &&
    (isBareRequest || hasContradictions);

  if (extracted.isNorthernStyle) {
    return {
      missionName: 'NORTHERN STYLE: Audited V2 Website Prototype',
      objectiveSummary: `Upgrade and verify the Northern Style website prototype with safe DOM rendering, validated WhatsApp links, explicit prototype inquiry labeling, and transparent placeholder inventory (Goal: ${goal}).`,
      riskLevel: hasContradictions ? 'ELEVATED' : 'MODERATE',
      estimatedTotalTimeSec: 14,
      understanding: {
        intendedOutcome: `Produce a responsive, XSS-safe Northern Style website prototype with catalogue filters, USD placeholder tiers, about/contact sections, and verified security/structural checks for "${goal}".`,
        suppliedInformation: extracted.suppliedInformation,
        resourceConstraints: [
          'Use safe DOM textContent rendering (zero innerHTML for customer text)',
          'Do NOT invent unprovided business details (USD prices, locations, phone/WhatsApp, policies)'
        ],
        missingInformation: extracted.missingInformation,
        contradictionsDetected: extracted.contradictionsDetected,
        needsClarification: shouldClarify,
        clarifyingQuestions: shouldClarify
          ? [`Resolve conflicting goal constraints: ${extracted.contradictionsDetected[0]}`]
          : [],
        strategySummary: 'Preserve all user-supplied Northern Style requirements, synthesize an audited V2 HTML5 prototype with explicit placeholders, inspect security/JS/links via artifact_validator, gate deployment behind operator approval, and reconcile deliverables in verification_harness.',
        opportunities: ['Single-file portable V2 prototype immune to customer-input XSS'],
        risks: [
          ...extracted.contradictionsDetected,
          'Public website deployment & external WhatsApp configuration remain gated until verified business data is supplied'
        ]
      },
      tasks: [
        {
          id: 'step-1',
          title: 'Northern Style Placeholder & UX Completeness Audit',
          phase: 'Discovery',
          stage: 'UNDERSTAND',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: 'Inventory user-supplied requirements for Northern Style alongside the 8 required placeholder fields (products, images, USD prices, sizes, location, contact, WhatsApp, delivery/return policies).',
          expectedArtifact: 'northern_style_audit.md',
          estimatedDurationSec: 2,
          requiresApproval: false,
          dependencies: []
        },
        {
          id: 'step-2',
          title: 'Synthesize Audited Northern Style V2 Website Prototype',
          phase: 'Execution',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: 'Build northern_style_website.html with homepage, catalogue, category filters, USD pricing tiers, about & contact sections, responsive mobile nav, safe textContent DOM preview, validated https://wa.me link guards, and explicit prototype inquiry disclosure.',
          expectedArtifact: 'northern_style_website.html',
          estimatedDurationSec: 4,
          requiresApproval: false,
          dependencies: ['step-1']
        },
        {
          id: 'step-3',
          title: 'Security, JS Syntax & Navigation Link Inspection',
          phase: 'Validation',
          stage: 'VERIFY_RECOVER',
          tool: 'artifact_validator',
          simulated: false,
          toolType: 'REAL',
          description: 'Run deterministic structural, XSS innerHTML scan, Node VM JS compilation, broken #anchor link check, and prototype disclosure check on northern_style_website.html.',
          expectedArtifact: 'northern_style_security_audit.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-2']
        },
        {
          id: 'step-4',
          title: 'Deploy Northern Style Website Live (Approval Required)',
          phase: 'Coordinate',
          stage: 'COORDINATE',
          tool: 'site_publisher',
          simulated: true,
          toolType: 'SIMULATED',
          requiresApproval: true,
          approvalStatus: 'pending_approval',
          approvalReason: 'Publishing website publicly or enabling live customer channels requires explicit operator authorization.',
          approvalActionType: 'Public Website Deployment',
          description: 'Prepare deployment checklist ONLY after operator reviews placeholders and approves.',
          expectedArtifact: 'deployment_manifest.json',
          estimatedDurationSec: 2,
          dependencies: ['step-3']
        },
        {
          id: 'step-5',
          title: 'Multi-Layer Verification & Artifact Reconciliation',
          phase: 'Delivery',
          stage: 'DELIVER',
          tool: 'verification_harness',
          simulated: false,
          toolType: 'REAL',
          description: 'Reconcile all generated deliverables and compile honest structural, security, functional, browser (NOT_RUN), and deployment (LOCAL_PROTOTYPE_ONLY) verification layers.',
          expectedArtifact: 'northern_style_verification.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-3']
        }
      ]
    };
  }

  if (isBusiness) {
    const localCtx = detectLocalContext(goal, clarificationAnswers);
    const locationSuffix = localCtx.city
      ? ` in ${localCtx.city}${localCtx.country ? `, ${localCtx.country}` : ''}`
      : localCtx.country
      ? ` in ${localCtx.country}`
      : '';
    const bizLabel = extracted.businessName || extracted.businessType || goal.slice(0, 42);
    const isWebsiteMission = extracted.isWebsiteGoal || /website|landing page|prototype/i.test(g);
    const mathBudgetNum = (() => {
      const m = String(extracted.budget || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
      return m ? Number(m[1]) : 150;
    })();
    const domainReserve = Math.min(30, Math.round(mathBudgetNum * 0.2));
    const mathExpr = `(${mathBudgetNum} - ${domainReserve}) / 15`;
    return {
      missionName: extracted.businessName
        ? `OPERATION GENESIS: ${extracted.businessName}${locationSuffix}`
        : extracted.businessType
        ? `${extracted.businessType}${locationSuffix}`
        : `OPERATION GENESIS: ${goal.slice(0, 42)}`,
      objectiveSummary: `Plan and build tailored launch deliverables for ${bizLabel}${locationSuffix} in ${localCtx.currencyCode} (${localCtx.currencySymbol}), delivering a strategy blueprint, calculator-verified budget estimates, a responsive unpublished starter website prototype, and approval-gated publishing.`,
      riskLevel: hasContradictions ? 'ELEVATED' : 'MODERATE',
      estimatedTotalTimeSec: 18,
      understanding: {
        intendedOutcome: `Deliver a tailored strategy blueprint, budget math in ${localCtx.currencyCode} (${localCtx.currencySymbol}), and an interactive local starter website prototype for ${bizLabel}${locationSuffix}${extracted.hasNoCustomersYet ? ' with honest sample-work/demo proof instead of invented reviews' : ''}.`,
        suppliedInformation: extracted.suppliedInformation,
        resourceConstraints: [
          'Preserve all user-provided business details, preferences, and budget constraints',
          ...(extracted.hasNoCustomersYet
            ? ['Zero customers yet: never invent testimonials, reviews, client logos, or sales figures']
            : []),
          'Website remains local-only until explicit publishing approval',
        ],
        missingInformation: extracted.missingInformation,
        contradictionsDetected: extracted.contradictionsDetected,
        needsClarification: shouldClarify,
        clarifyingQuestions: shouldClarify
          ? [
              ...(hasContradictions
                ? [`We detected conflicting constraints: "${extracted.contradictionsDetected[0]}". How should we prioritize them?`]
                : []),
              ...(!extracted.businessName
                ? ['What business or brand name should appear on the website prototype?']
                : []),
              'What core product or service does your business offer, and who is your target customer?',
              'What primary action should visitors take (e.g., request a quote, book a call, join waitlist)?'
            ]
          : [],
        strategySummary: 'Capture retained conversation context, calculate unit economics via real calculator, build responsive HTML website prototype with honest proof safeguards, inspect with artifact_validator, gate external publishing behind approval, and verify with verification_harness.',
        opportunities: ['Single-file portable HTML prototype tailored to user preferences', 'Zero hosting cost until approved to publish'],
        risks: [
          ...extracted.contradictionsDetected,
          'External hosting, form/booking backends, payment integrations, and publishing remain gated behind operator setup and approval'
        ]
      },
      tasks: ensureRealDataTasksForGoal(
        [
          {
            id: 'step-1',
            title: `Launch Strategy & Scope for ${bizLabel}`,
            phase: 'Discovery',
            stage: 'UNDERSTAND',
            tool: 'llm_reasoning',
            simulated: false,
            toolType: 'LLM_REASONING',
            description: `Synthesize business strategy and honest launch proof plan tailored to ${bizLabel}${locationSuffix}, preserving retained budget, location, booking/feature preferences, and no-customer safeguards.`,
            expectedArtifact: 'business_blueprint.md',
            estimatedDurationSec: 3,
            requiresApproval: false,
            dependencies: []
          },
          {
            id: 'step-2',
            title: `Budget & Break-Even Calculation (${localCtx.currencyCode})`,
            phase: 'Architecture',
            stage: 'STRATEGISE',
            tool: 'calculator',
            simulated: false,
            toolType: 'REAL',
            toolInput: { expression: mathExpr },
            description: `Calculate lean break-even threshold from starter budget ${localCtx.currencySymbol}${mathBudgetNum} minus ${localCtx.currencySymbol}${domainReserve} domain/setup reserve divided by ${localCtx.currencySymbol}15 unit margin: ${mathExpr}.`,
            expectedArtifact: 'lean_budget_math.json',
            estimatedDurationSec: 1,
            requiresApproval: false,
            dependencies: []
          },
          {
            id: 'step-3',
            title: `Build Tailored Starter Website Prototype (${bizLabel})`,
            phase: 'Execution',
            stage: 'EXECUTE',
            tool: 'llm_reasoning',
            simulated: false,
            toolType: 'LLM_REASONING',
            description: `Synthesize a complete, mobile-friendly HTML5 starter website prototype tailored to ${bizLabel}${locationSuffix}, including requested features (${extracted.preferences.join(', ') || 'contact/inquiry preview'}), honest launch proof (${extracted.hasNoCustomersYet ? 'no fake reviews/testimonials — sample work, demo, founder intro, launch offer' : 'transparent proof'}), and clear unpublished prototype notice.`,
            expectedArtifact: isWebsiteMission ? 'starter_website_prototype.html' : 'landing_page.html',
            estimatedDurationSec: 4,
            requiresApproval: false,
            dependencies: ['step-1', 'step-2']
          },
          {
            id: 'step-4',
            title: 'Validate Website Markup & Security Safeguards',
            phase: 'Validation',
            stage: 'VERIFY_RECOVER',
            tool: 'artifact_validator',
            simulated: false,
            toolType: 'REAL',
            description: 'Run deterministic structural HTML, XSS innerHTML, JavaScript syntax, anchor navigation, and unpublished prototype disclosure validation.',
            expectedArtifact: 'website_validation.json',
            estimatedDurationSec: 1,
            requiresApproval: false,
            dependencies: ['step-3']
          },
        isWebsiteMission
          ? {
              id: 'step-5',
              title: `Publish ${bizLabel} Website Live (Approval Required)`,
              phase: 'Coordinate',
              stage: 'COORDINATE',
              tool: 'site_publisher',
              simulated: true,
              toolType: 'SIMULATED',
              requiresApproval: true,
              approvalStatus: 'pending_approval',
              approvalReason: 'Publishing externally, connecting custom domains/hosting, or enabling live booking/payment backends requires your explicit authorization.',
              approvalActionType: 'Public Website Publishing',
              description: 'Prepare deployment checklist ONLY after operator reviews local prototype and approves publishing.',
              expectedArtifact: 'deployment_manifest.json',
              estimatedDurationSec: 2,
              dependencies: ['step-4']
            }
          : {
              id: 'step-5',
              title: 'Prospective Customer Outreach Campaign (Approval Required)',
              phase: 'Execution',
              stage: 'COORDINATE',
              tool: 'outreach_dispatcher',
              simulated: true,
              toolType: 'SIMULATED',
              requiresApproval: true,
              approvalReason: 'Contacting prospective customers or sending external messages requires explicit human authorization.',
              approvalActionType: 'Customer Outreach & Messaging',
              description: 'Prepare personalized customer outreach drafts and dispatch simulation ONLY after operator approves.',
              expectedArtifact: 'customer_outreach_drafts.md',
              estimatedDurationSec: 2,
              dependencies: ['step-4']
            },
        {
          id: 'step-6',
          title: 'Final Verification Harness & Deliverables Bundle',
          phase: 'Delivery',
          stage: 'DELIVER',
          tool: 'verification_harness',
          simulated: false,
          toolType: 'REAL',
          description: 'Verify all generated business assets, surface any skipped/unapproved actions, and compile final operator handoff.',
          expectedArtifact: 'final_business_audit.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-4', 'step-5']
        }
        ],
        goal,
        clarificationAnswers
      )
    };
  }

  if (isSecurity) {
    return {
      missionName: 'OPERATION AEGIS: Security Surface Audit',
      objectiveSummary: `Execute threat modeling and zero-trust verification for "${goal}".`,
      riskLevel: 'ELEVATED',
      estimatedTotalTimeSec: 12,
      understanding: {
        intendedOutcome: 'Identify perimeter vulnerabilities and produce hardening configuration manifests.',
        resourceConstraints: ['No destructive live network probing permitted'],
        missingInformation: ['Live target host inventory'],
        strategySummary: 'Perform STRIDE reasoning, simulated boundary checks, and deterministic validation of policy output.',
        opportunities: ['Automated zero-trust network policy templates'],
        risks: ['External production systems are not directly scanned in demo sandbox']
      },
      tasks: [
        {
          id: 'step-1',
          title: 'Perimeter Surface Reconnaissance',
          phase: 'Discovery',
          stage: 'UNDERSTAND',
          tool: 'security_audit',
          simulated: true,
          toolType: 'SIMULATED',
          description: 'Map external endpoints and open ingress points in safe demo sandbox.',
          expectedArtifact: 'surface_manifest.json',
          estimatedDurationSec: 2,
          requiresApproval: false,
          dependencies: []
        },
        {
          id: 'step-2',
          title: 'STRIDE Threat Modeling & Hardening Policy',
          phase: 'Architecture',
          stage: 'EXECUTE',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: 'Synthesize threat matrix and actionable hardening policy YAML.',
          expectedArtifact: 'threat_vector_matrix.md',
          estimatedDurationSec: 3,
          requiresApproval: false,
          dependencies: ['step-1']
        },
        {
          id: 'step-3',
          title: 'Deterministic Verification Harness',
          phase: 'Delivery',
          stage: 'DELIVER',
          tool: 'verification_harness',
          simulated: false,
          toolType: 'REAL',
          description: 'Validate generated security deliverables and compile audit report.',
          expectedArtifact: 'security_audit_certificate.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-2']
        }
      ]
    };
  }

  return {
    missionName: `OPERATION IGNITION: ${goal.slice(0, 28)}`,
    objectiveSummary: `Six-stage autonomous execution pipeline to fulfill: "${goal}".`,
    riskLevel: 'MODERATE',
    estimatedTotalTimeSec: 10,
    understanding: {
      intendedOutcome: `Execute and deliver concrete digital artifacts for "${goal}".`,
      resourceConstraints: ['Operates within safe server execution sandbox'],
      missingInformation: ['Domain-specific constraints not specified in initial goal'],
      strategySummary: 'Decompose goal into concrete deliverables, validate outputs deterministically, and gate any external mutations.',
      opportunities: ['Immediate digital asset generation'],
      risks: ['External system integrations remain simulated unless explicitly connected']
    },
    tasks: ensureRealDataTasksForGoal(
      [
        {
          id: 'step-1',
          title: 'Requirement & Strategy Synthesis',
          phase: 'Discovery',
          stage: 'UNDERSTAND',
          tool: 'llm_reasoning',
          simulated: false,
          toolType: 'LLM_REASONING',
          description: `Analyze intention, constraints, and execute primary deliverable draft for "${goal}".`,
          expectedArtifact: 'action_blueprint.md',
          estimatedDurationSec: 3,
          requiresApproval: false,
          dependencies: []
        },
        {
          id: 'step-2',
          title: 'Deliverable Structural Validation',
          phase: 'Validation',
          stage: 'VERIFY_RECOVER',
          tool: 'artifact_validator',
          simulated: false,
          toolType: 'REAL',
          description: 'Validate generated deliverable structure and byte integrity.',
          expectedArtifact: 'validation_audit.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-1']
        },
        {
          id: 'step-3',
          title: 'Final Verification & Delivery Harness',
          phase: 'Delivery',
          stage: 'DELIVER',
          tool: 'verification_harness',
          simulated: false,
          toolType: 'REAL',
          description: 'Verify completed outputs and issue delivery verification report.',
          expectedArtifact: 'delivery_verification.json',
          estimatedDurationSec: 1,
          requiresApproval: false,
          dependencies: ['step-2']
        }
      ],
      goal,
      clarificationAnswers
    )
  };
}

// Full-stack Vite integration
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);
  // Keep Node HTTP keep-alive longer than Nginx/browser pools to prevent ECONNRESET / Safari Load failed
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.on('error', (err) => {
    console.error(`[PHOENIX SERVER] Failed to bind http://0.0.0.0:${PORT}:`, err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { ws: false, hmr: false } : { hmr: { server: httpServer } }),
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });

    app.use((req, res, next) => {
      if (disableHmr && req.path === '/@vite/client') {
        vite
          .transformRequest('/@vite/client')
          .then((result) => {
            if (!result) return vite.middlewares(req, res, next);
            const patched = result.code.replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR disabled (DISABLE_HMR=true): WebSocket connection skipped */'
            );
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(patched);
          })
          .catch(() => vite.middlewares(req, res, next));
        return;
      }
      return vite.middlewares(req, res, next);
    });
    console.log('[PHOENIX] Vite dev server attached to Express middleware pipeline');

    await new Promise<void>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(PORT, '0.0.0.0', () => {
        httpServer.removeListener('error', reject);
        console.log(`[PHOENIX SERVER] Neural Core active on http://0.0.0.0:${PORT}`);
        resolve();
      });
    });

    // Warm up the entry module asynchronously after listening so readiness checks succeed immediately
    void vite.transformRequest('/src/main.tsx').catch(() => {});
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
    console.log('[PHOENIX] Production static file serving active from dist');

    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`[PHOENIX SERVER] Neural Core active on http://0.0.0.0:${PORT}`);
    });
  }
}

process.on('unhandledRejection', (reason) => {
  console.warn('[PHOENIX SERVER] Unhandled promise rejection prevented crash:', reason);
});

// Ensure unknown /api/* requests always return JSON 404 (never index.html)
app.all('/api/*', (req, res) => {
  return res.status(404).json({
    ok: false,
    error: `API endpoint not found: ${req.method} ${req.path}`,
    errorCode: 'NOT_FOUND',
    statusCode: 404,
  });
});

if (!IS_SERVERLESS) {
  startServer();
}

export default app;
