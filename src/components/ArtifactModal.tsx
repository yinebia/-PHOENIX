import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Download, FileCode, Eye, Code2, ExternalLink } from 'lucide-react';
import { Artifact } from '../types/agent';
import { SourceLabel, inferArtifactSourceLabel } from './SourceLabel';
import { normalizePrototypeAssetsForOrigin } from '../../shared/prototypeShare';

interface ArtifactModalProps {
  artifact: Artifact | null;
  prototypeUrl?: string;
  onClose: () => void;
}

export const ArtifactModal: React.FC<ArtifactModalProps> = ({
  artifact,
  prototypeUrl,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [blobPreviewUrl, setBlobPreviewUrl] = useState<string | null>(null);
  const isHtml =
    !!artifact &&
    (artifact.format.toLowerCase() === 'html' || artifact.name.toLowerCase().endsWith('.html'));
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');

  useEffect(() => {
    setViewMode(isHtml ? 'preview' : 'code');
  }, [artifact?.id, isHtml]);

  useEffect(() => {
    if (!artifact || !isHtml || prototypeUrl) {
      setBlobPreviewUrl(null);
      return;
    }
    const blob = new Blob([artifact.content], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    setBlobPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [artifact, isHtml, prototypeUrl]);

  if (!artifact) return null;

  const effectivePrototypeUrl = isHtml ? prototypeUrl || blobPreviewUrl || undefined : undefined;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyLink = async () => {
    if (!effectivePrototypeUrl) return;
    try {
      await navigator.clipboard.writeText(effectivePrototypeUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleDownload = () => {
    const mimeType = isHtml ? 'text/html' : 'text/plain';
    const blob = new Blob([artifact.content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = artifact.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/45 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className={`w-full ${
          isHtml && viewMode === 'preview' ? 'max-w-5xl' : 'max-w-3xl'
        } bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh]`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 bg-white border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <FileCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-mono text-sm font-bold text-neutral-950 truncate">
                  {artifact.name}
                </h3>
                <SourceLabel
                  kind={inferArtifactSourceLabel(artifact)}
                  surface="light"
                  compact
                />
              </div>
              <div className="text-[11px] font-mono text-neutral-500">
                Format: {artifact.format.toUpperCase()} • Updated {artifact.timestamp}
                {artifact.validated ? ' • Inspected & Validated' : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isHtml && (
              <div className="flex items-center bg-neutral-100 border border-neutral-200 rounded-lg p-0.5 mr-1">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    viewMode === 'preview'
                      ? 'bg-white text-neutral-950 shadow-xs border border-neutral-200'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5 text-[#B48418]" />
                  <span>Live Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('code')}
                  className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    viewMode === 'code'
                      ? 'bg-white text-neutral-950 shadow-xs border border-neutral-200'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5 text-[#B48418]" />
                  <span>Source Code</span>
                </button>
              </div>
            )}

            {effectivePrototypeUrl && (
              <>
                <a
                  href={effectivePrototypeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Open Prototype Link</span>
                </a>
                {prototypeUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-neutral-300 hover:bg-neutral-50 text-neutral-800 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-neutral-500" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1.5 rounded-lg bg-white border border-neutral-300 hover:bg-neutral-50 text-neutral-800 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-neutral-500" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="p-1.5 rounded-lg bg-white border border-neutral-300 hover:bg-neutral-50 text-neutral-800 text-xs transition-colors cursor-pointer"
              title="Download file"
              aria-label="Download file"
            >
              <Download className="w-4 h-4 text-[#B48418]" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer"
              aria-label="Close artifact preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Viewer */}
        {isHtml && viewMode === 'preview' ? (
          <div className="flex-1 bg-white min-h-[420px] flex flex-col">
            <iframe
              title={`Prototype preview: ${artifact.name}`}
              srcDoc={normalizePrototypeAssetsForOrigin(
                artifact.content,
                typeof window !== 'undefined' ? window.location.origin : ''
              )}
              sandbox="allow-scripts"
              className="w-full flex-1 min-h-[460px] border-0"
            />
          </div>
        ) : (
          <div className="p-5 overflow-y-auto flex-1 bg-neutral-50 font-mono text-xs text-neutral-900">
            <pre className="whitespace-pre-wrap font-mono leading-relaxed select-text">
              {artifact.content}
            </pre>
          </div>
        )}

        {/* Footer */}
        <div className="p-3 bg-neutral-50 border-t border-neutral-200 text-[11px] font-mono text-neutral-500 flex items-center justify-between">
          <span>
            {isHtml && viewMode === 'preview'
              ? 'Prototype preview, not published — Sandboxed frame'
              : 'PHOENIX Deliverable Vault'}
          </span>
          <span className="tabular-nums">{artifact.content.length} characters</span>
        </div>
      </div>
    </div>
  );
};
