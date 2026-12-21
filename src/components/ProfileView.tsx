import { useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Globe,
  Mail,
  MessageSquare,
  MonitorSmartphone,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';

const CONTACT_STORAGE_KEY = 'ai_downloader.creator_contact.v1';

interface CreatorContact {
  email: string;
  phone: string;
  website: string;
}

function loadContact(): CreatorContact {
  try {
    const raw = localStorage.getItem(CONTACT_STORAGE_KEY);
    if (!raw) return { email: '', phone: '', website: '' };
    const parsed = JSON.parse(raw);
    return {
      email: typeof parsed?.email === 'string' ? parsed.email : '',
      phone: typeof parsed?.phone === 'string' ? parsed.phone : '',
      website: typeof parsed?.website === 'string' ? parsed.website : '',
    };
  } catch {
    return { email: '', phone: '', website: '' };
  }
}

function isSafeWebsiteUrl(value: string): boolean {
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://${value}`);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeWebsiteHref(value: string): string {
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function ProfileView() {
  const [contact, setContact] = useState<CreatorContact>(() => loadContact());
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CreatorContact>(contact);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const hasAnyContact = Boolean(contact.email.trim() || contact.phone.trim() || contact.website.trim());

  const handleSave = () => {
    const cleaned: CreatorContact = {
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      website: draft.website.trim(),
    };
    setContact(cleaned);
    setEditing(false);
    try {
      localStorage.setItem(CONTACT_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage quota issues
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard blocked in some frames
    }
  };

  return (
    <div className="space-y-6 animate-subtle-rise max-w-4xl">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Creator Profile
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Meet the designer and publisher behind Ai-Downloader.
        </p>
      </div>

      {/* Main Profile Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 p-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E131D]">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white font-display text-2xl font-bold tracking-tight">
            SJ
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Salman Jatt
              </h3>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Creator &amp; Publisher
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Web Designer · App Developer · Published Creator of Ai-Downloader
            </p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-3 text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
            <p>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                Ai-Downloader
              </strong>{' '}
              was designed, launched, and published by{' '}
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                Salman Jatt
              </strong>
              . Every detail — from high-speed downloading and browser integration to multi-language audio translation — was built to give users a fast, reliable, and easy-to-use experience on both PC and mobile.
            </p>
            <p>
              If you would like a polished, high-quality website or web application like this designed and built for you, feel free to contact{' '}
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                Salman Jatt
              </strong>
              . You will be completely satisfied with his work — he is committed to delivering great results, clean design, and dependable performance.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]">
            <div className="p-4 flex items-start gap-3">
              <Sparkles className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Modern Design
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Clean, VIP-grade interfaces crafted for real users.
                </p>
              </div>
            </div>
            <div className="p-4 flex items-start gap-3">
              <MonitorSmartphone className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  PC &amp; Mobile Ready
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Fast performance across desktop, tablet, and phone.
                </p>
              </div>
            </div>
            <div className="p-4 flex items-start gap-3">
              <ShieldCheck className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Quality You Trust
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Built with care so every client is satisfied with the result.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Contact Card */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600/12 text-blue-600 dark:text-blue-400">
              <User className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Contact Salman Jatt
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Want a custom website or app built? Reach out using the contact details below.
              </p>
            </div>
          </div>
          {!editing ? (
            <button
              type="button"
              onClick={() => {
                setDraft(contact);
                setEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{hasAnyContact ? 'Edit Info' : 'Add Contact Info'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Cancel editing contact info"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {editing ? (
          <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  placeholder="your@email.com"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  WhatsApp / Phone
                </label>
                <input
                  type="text"
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  placeholder="+92 300 0000000"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Website / Social Link
                </label>
                <input
                  type="text"
                  value={draft.website}
                  onChange={(e) => setDraft({ ...draft, website: e.target.value })}
                  placeholder="https://example.com"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
              >
                Save Contact Info
              </button>
            </div>
          </div>
        ) : hasAnyContact ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            {contact.email.trim() && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3.5 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Mail className="h-4 w-4 shrink-0 text-blue-500" />
                  <a
                    href={`mailto:${encodeURIComponent(contact.email.trim())}`}
                    className="text-xs font-medium text-slate-800 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 truncate"
                  >
                    {contact.email.trim()}
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('email', contact.email.trim())}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                  title="Copy email"
                >
                  {copiedKey === 'email' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}

            {contact.phone.trim() && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3.5 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageSquare className="h-4 w-4 shrink-0 text-emerald-500" />
                  <span className="font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                    {contact.phone.trim()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('phone', contact.phone.trim())}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                  title="Copy number"
                >
                  {copiedKey === 'phone' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}

            {contact.website.trim() && isSafeWebsiteUrl(contact.website.trim()) && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] px-3.5 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Globe className="h-4 w-4 shrink-0 text-blue-500" />
                  <a
                    href={normalizeWebsiteHref(contact.website.trim())}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline truncate"
                  >
                    {contact.website.trim()}
                  </a>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17] px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
            No public email, WhatsApp number, or website link has been added yet. Click{' '}
            <strong className="font-medium text-slate-700 dark:text-slate-200">
              Add Contact Info
            </strong>{' '}
            to display your preferred contact details for clients on this device.
          </div>
        )}
      </section>
    </div>
  );
}
