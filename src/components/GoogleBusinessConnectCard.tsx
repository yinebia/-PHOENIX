import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Copy,
  Check,
  ShieldCheck,
  AlertTriangle,
  ExternalLink,
  CheckSquare,
  Square,
  X,
  ArrowRight,
  Edit3,
  CheckCircle2,
  Search,
} from 'lucide-react';
import { GoogleBusinessProfilePack } from '../types/agent';
import { apiFetch, parseApiJson } from '../services/workspaceService';

interface GoogleBusinessConnectCardProps {
  isOpen: boolean;
  onClose: () => void;
  idToken?: string | null;
  initialValues?: {
    businessName?: string;
    businessType?: string;
    addressOrServiceArea?: string;
    phone?: string;
    websiteUrl?: string;
  };
}

function CopyableFieldRow({
  label,
  value,
  badgeText,
  multiline = false,
}: {
  label: string;
  value: string;
  badgeText?: string;
  multiline?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      if (!navigator?.clipboard?.writeText) return;
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="p-3.5 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-neutral-900">{label}</span>
          {badgeText && (
            <span className="text-[11px] font-mono text-[#8B6608] tabular-nums">{badgeText}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
            copied
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-800'
          }`}
          aria-label={`Copy ${label}`}
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-neutral-500" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <p
        className={`text-xs sm:text-sm text-neutral-800 leading-relaxed select-all ${
          multiline ? '' : 'break-words'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export const GoogleBusinessConnectCard: React.FC<GoogleBusinessConnectCardProps> = ({
  isOpen,
  onClose,
  idToken,
  initialValues,
}) => {
  const [businessName, setBusinessName] = useState(initialValues?.businessName || '');
  const [businessType, setBusinessType] = useState(initialValues?.businessType || '');
  const [addressOrServiceArea, setAddressOrServiceArea] = useState(
    initialValues?.addressOrServiceArea || ''
  );
  const [phone, setPhone] = useState(initialValues?.phone || '');
  const [websiteUrl, setWebsiteUrl] = useState(initialValues?.websiteUrl || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pack, setPack] = useState<GoogleBusinessProfilePack | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});
  const [approvalConfirmed, setApprovalConfirmed] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (initialValues?.businessName && !businessName) setBusinessName(initialValues.businessName);
    if (initialValues?.businessType && !businessType) setBusinessType(initialValues.businessType);
    if (initialValues?.addressOrServiceArea && !addressOrServiceArea) {
      setAddressOrServiceArea(initialValues.addressOrServiceArea);
    }
    if (initialValues?.websiteUrl && !websiteUrl) setWebsiteUrl(initialValues.websiteUrl);
  }, [isOpen, initialValues]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (
      !businessName.trim() ||
      !businessType.trim() ||
      !addressOrServiceArea.trim() ||
      !phone.trim()
    ) {
      setErrorMsg(
        'Please complete Business Name, Business Type, City/Address (or Service Area), and Phone Number.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await apiFetch(
        '/api/google-business/prepare',
        {
          method: 'POST',
          body: JSON.stringify({
            businessName: businessName.trim(),
            businessType: businessType.trim(),
            addressOrServiceArea: addressOrServiceArea.trim(),
            phone: phone.trim(),
            websiteUrl: websiteUrl.trim(),
          }),
        },
        idToken
      );
      const data = await parseApiJson(res);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not prepare your Google Business pack right now.');
        setIsSubmitting(false);
        return;
      }
      if (data?.pack) {
        setPack(data.pack);
        setCheckedItems({});
        setApprovalConfirmed(false);
      }
    } catch {
      setErrorMsg('Network hiccup while preparing your profile pack. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleCheckItem = (idx: number) => {
    setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const completedChecklistCount = pack
    ? pack.verificationChecklist.filter((_, i) => Boolean(checkedItems[i])).length
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-business-connect-title"
    >
      <div
        className="w-full max-w-2xl bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="px-5 sm:px-6 py-4 bg-neutral-50 border-b border-neutral-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-neutral-950 text-[#DFBE4C] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="google-business-connect-title"
                className="font-editorial font-bold text-lg text-neutral-950 truncate"
              >
                Connect to Google Maps
              </h2>
              <p className="text-xs text-neutral-600">
                {pack
                  ? 'Copy-ready profile pack, duplicate safety check & verification guide'
                  : 'Fill in 5 quick details to prepare your Google Business Profile'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-950 hover:bg-neutral-200/60 cursor-pointer shrink-0"
            aria-label="Close Connect to Google Maps"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {!pack ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="gbp-business-name"
                    className="block text-xs font-semibold text-neutral-900"
                  >
                    1. Business Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="gbp-business-name"
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g., Golden Crumb Bakery"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="gbp-business-type"
                    className="block text-xs font-semibold text-neutral-900"
                  >
                    2. Business Type / Category <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="gbp-business-type"
                    type="text"
                    required
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    placeholder="e.g., Bakery & Custom Cakes"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="gbp-address-area"
                  className="block text-xs font-semibold text-neutral-900"
                >
                  3. City &amp; Street Address (or Service Area){' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  id="gbp-address-area"
                  type="text"
                  required
                  value={addressOrServiceArea}
                  onChange={(e) => setAddressOrServiceArea(e.target.value)}
                  placeholder="e.g., 14 Oxford Street, Osu, Accra OR Mobile Service across East Legon"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="gbp-phone"
                    className="block text-xs font-semibold text-neutral-900"
                  >
                    4. Phone Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="gbp-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g., +233 20 555 0148"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="gbp-website-url"
                    className="block text-xs font-semibold text-neutral-900"
                  >
                    5. Website URL <span className="text-neutral-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="gbp-website-url"
                    type="text"
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://yourbusiness.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B] focus:ring-2 focus:ring-[#C89B2B]/15"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2 text-rose-700 text-xs bg-rose-50 px-3.5 py-2.5 rounded-xl border border-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200">
                <p className="text-xs text-neutral-500">
                  Connects safely inside your own Google account — no API quota errors.
                </p>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-semibold text-neutral-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="min-h-[44px] px-5 py-2 rounded-xl font-semibold text-sm text-neutral-950 bg-gradient-to-b from-[#DFBE4C] to-[#C08F1C] hover:from-[#E5C965] hover:to-[#C89B2B] border border-[#B48418]/45 border-b-[3px] border-b-[#8B6608] active:border-b active:translate-y-[2px] transition-all flex items-center gap-2 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-4 h-4 border-2 border-neutral-900/25 border-t-neutral-950 rounded-full animate-spin" />
                        <span>Preparing Pack...</span>
                      </>
                    ) : (
                      <>
                        <span>Prepare &amp; Connect to Google</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {pack.offlineFallbackNote && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                  {pack.offlineFallbackNote}
                </div>
              )}

              {/* Ready-to-Copy Google Business Profile Fields */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                    Your Copy-Ready Google Profile Fields
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPack(null)}
                    className="text-xs font-medium text-neutral-600 hover:text-neutral-950 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit 5 Details</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <CopyableFieldRow label="Business Name" value={pack.businessName} />
                  <CopyableFieldRow label="Primary Category" value={pack.primaryCategory} />
                </div>

                <CopyableFieldRow
                  label="Secondary Categories"
                  value={pack.secondaryCategories.join(', ')}
                />

                <CopyableFieldRow
                  label="Local SEO Business Description"
                  badgeText={`${pack.description750.length} / 750 chars`}
                  value={pack.description750}
                  multiline
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <CopyableFieldRow
                    label="Address / Service Area Format"
                    value={pack.formattedAddress}
                    multiline
                  />
                  <CopyableFieldRow label="Suggested Hours" value={pack.suggestedHours} multiline />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <CopyableFieldRow label="Phone Number" value={pack.phone} />
                  {pack.websiteUrl && (
                    <CopyableFieldRow label="Website URL" value={pack.websiteUrl} />
                  )}
                </div>
              </div>

              {/* Duplicate-Listing Safety Check */}
              <div className="rounded-2xl border border-amber-200 bg-amber-50/75 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-semibold text-neutral-950 flex items-center gap-1.5">
                    <Search className="w-4 h-4 text-[#8B6608]" />
                    <span>Duplicate-Listing Safety Check</span>
                  </h3>
                  <a
                    href={pack.mapsSearchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-white hover:bg-neutral-50 border border-amber-300 text-xs font-semibold text-neutral-900 inline-flex items-center gap-1.5"
                  >
                    <span>Check Google Maps First</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[#8B6608]" />
                  </a>
                </div>
                <p className="text-xs text-neutral-700 leading-relaxed">
                  {pack.duplicateCheckSummary}
                </p>
                <ul className="space-y-1 text-xs text-neutral-800">
                  {pack.duplicateCheckSteps.map((step, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-[#8B6608] font-bold">•</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Step-by-Step Verification Checklist */}
              <div className="rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-semibold text-neutral-950 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    <span>Step-by-Step Owner Verification Checklist</span>
                  </h3>
                  <span className="text-xs font-mono text-neutral-600 tabular-nums">
                    {completedChecklistCount}/{pack.verificationChecklist.length} ready
                  </span>
                </div>
                <div className="space-y-2">
                  {pack.verificationChecklist.map((item, idx) => {
                    const checked = Boolean(checkedItems[idx]);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => toggleCheckItem(idx)}
                        className={`w-full text-left p-2.5 rounded-xl border flex items-start gap-2.5 transition-colors cursor-pointer ${
                          checked
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                            : 'bg-white border-neutral-200 hover:border-neutral-300 text-neutral-800'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                        )}
                        <span className="text-xs leading-relaxed">{item}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Explicit Human Approval Gate */}
              <div className="rounded-2xl border border-[#C89B2B]/60 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      approvalConfirmed ? 'text-emerald-600' : 'text-[#B48418]'
                    }`}
                  />
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-neutral-950">
                      Human Approval Gate: Ready to Connect on Google
                    </h3>
                    <p className="text-xs text-neutral-600 leading-relaxed">
                      Confirm you verified your Business Name, Category, Address/Service Area, and Phone above, and checked that no duplicate profile already exists on Google Maps.
                    </p>
                  </div>
                </div>

                {!approvalConfirmed ? (
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setApprovalConfirmed(true)}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#DFBE4C]" />
                      <span>Approve Profile Details &amp; Continue</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100">
                    <span className="text-xs font-medium text-emerald-800">
                      Approved — click below to open Google Business Profile and paste your fields.
                    </span>
                    <a
                      href={pack.createProfileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="open-google-business-create-link"
                      className="min-h-[44px] px-5 py-2.5 rounded-xl font-semibold text-sm text-neutral-950 bg-gradient-to-b from-[#DFBE4C] to-[#C08F1C] hover:from-[#E5C965] hover:to-[#C89B2B] border border-[#B48418]/45 border-b-[3px] border-b-[#8B6608] active:border-b active:translate-y-[2px] transition-all inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <span>Open Google Business Profile</span>
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
