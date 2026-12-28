/**
 * Customer-facing message sanitizer: ensures technical tool errors
 * (like "Calculator error: ...") never appear on customer screens.
 * Full technical diagnostics remain strictly inside the Admin Support Dashboard.
 */

const TECHNICAL_ERROR_PATTERN =
  /calculator\s*(?:syntax\s*)?error|could not extract valid arithmetic|unexpected token|division by zero|modulo by zero|tool execution failed|no tokens to evaluate|unsupported character|typeerror|syntaxerror|referenceerror|econnreset|etimedout|enotfound|status\s*[45]\d\d|http\s*[45]\d\d|request failed\s*\(\d+\)|unexpected response from server|temporary warmup page|load failed|failed to fetch|networkerror|fetch failed|fallback_error|resource_exhausted|quota|rate[- ]?limit|api[- ]?key|gemini|google genai|permission_denied|unauthenticated|error\s*:\s*\{|\b(401|403|429|500|502|503|504)\b|stack\s*trace|at\s+\w+\s*\(/i;

export function isTechnicalErrorText(rawError?: string): boolean {
  const raw = String(rawError || '').trim();
  if (!raw) return false;
  return TECHNICAL_ERROR_PATTERN.test(raw);
}

export function toFriendlyCustomerError(rawError?: string, tool?: string): string {
  const raw = String(rawError || '').trim();
  const isCalc =
    (tool || '').toLowerCase() === 'calculator' ||
    /calculator|arithmetic|expression|pricing|margin|token|syntax/i.test(raw);

  if (!raw || TECHNICAL_ERROR_PATTERN.test(raw)) {
    return isCalc
      ? 'I used sensible estimates for the pricing step so we can keep moving.'
      : 'That step could not finish automatically right now, so your completed progress is saved. Choose "Continue with estimates" or try again.';
  }

  // Also scrub inline technical prefixes if any remain
  if (/^step\s+".*"\s*\(calculator\)\s*failed:/i.test(raw)) {
    return 'I used sensible estimates for the pricing step so we can keep moving.';
  }

  return raw;
}

export function toFriendlyRecoveryNote(rawNote?: string, tool?: string): string {
  const raw = String(rawNote || '').trim();
  if (!raw) {
    return 'Your completed work is saved. Choose "Continue with estimates" to keep moving.';
  }
  if (TECHNICAL_ERROR_PATTERN.test(raw)) {
    return (tool || '').toLowerCase() === 'calculator'
      ? 'Choose "Continue with estimates" to use an Estimated projection pricing table and finish the rest of your mission.'
      : 'Your completed progress is safe. Click "Continue with estimates" to keep moving smoothly.';
  }
  return raw;
}

export function toFriendlyChatError(rawError?: string): string {
  const raw = String(rawError || '').trim();
  if (!raw || TECHNICAL_ERROR_PATTERN.test(raw)) {
    return 'PHOENIX could not complete that reply right now. Your message is still in the box so you can retry safely.';
  }
  return raw;
}

