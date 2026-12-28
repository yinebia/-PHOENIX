import React from 'react';

export const AI_DISCLAIMER_TEXT =
  'PHOENIX is AI and can make mistakes. Double-check important business, legal, and financial details.';

export const AiDisclaimerFooter: React.FC<{ className?: string }> = ({ className = '' }) => (
  <p
    data-testid="ai-disclaimer-footer"
    className={`text-[11px] leading-snug text-neutral-400 text-center select-none ${className}`.trim()}
  >
    {AI_DISCLAIMER_TEXT}
  </p>
);
