import {
  Activity,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Languages,
  Layers,
  Music,
  Package,
  PauseCircle,
  Puzzle,
  Settings,
  Sliders,
  User,
  X,
} from 'lucide-react';
import type { DownloadJob, PlatformId } from '../types';
import { PLATFORM_LIST, getPlatformMeta } from '../lib/format';
import { PlatformIcon } from './PlatformIcon';

export type ActiveView = 'downloads' | 'dub' | 'integration' | 'converter' | 'settings' | 'profile';
export type QueueFilter = 'all' | 'video' | 'audio' | 'image' | 'file' | 'active' | 'completed' | 'paused';

interface SidebarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  queueFilter: QueueFilter;
  onSelectFilter: (filter: QueueFilter) => void;
  platformFilter: PlatformId | 'all';
  onSelectPlatform: (platform: PlatformId | 'all') => void;
  jobs: DownloadJob[];
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onSelectView,
  queueFilter,
  onSelectFilter,
  platformFilter,
  onSelectPlatform,
  jobs,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const counts = {
    all: jobs.length,
    video: jobs.filter((j) => j.category === 'video').length,
    audio: jobs.filter((j) => j.category === 'audio').length,
    image: jobs.filter((j) => j.category === 'image').length,
    file: jobs.filter((j) => j.category === 'file').length,
    active: jobs.filter((j) => j.status === 'downloading' || j.status === 'probing' || j.status === 'merging').length,
    completed: jobs.filter((j) => j.status === 'completed').length,
    paused: jobs.filter((j) => j.status === 'paused' || j.status === 'queued' || j.status === 'error').length,
  };

  const navItems: Array<{ id: QueueFilter; label: string; icon: typeof Layers; count: number }> = [
    { id: 'all', label: 'All Downloads', icon: Layers, count: counts.all },
    { id: 'video', label: 'Video', icon: Film, count: counts.video },
    { id: 'audio', label: 'Audio', icon: Music, count: counts.audio },
    { id: 'image', label: 'Images', icon: ImageIcon, count: counts.image },
    { id: 'file', label: 'Files & Apps', icon: Package, count: counts.file },
    { id: 'active', label: 'Active', icon: Activity, count: counts.active },
    { id: 'completed', label: 'Completed', icon: CheckCircle2, count: counts.completed },
    { id: 'paused', label: 'Paused & Queue', icon: PauseCircle, count: counts.paused },
  ];

  const handleCategoryClick = (id: QueueFilter) => {
    onSelectView('downloads');
    onSelectFilter(id);
    onCloseMobile();
  };

  const handlePlatformClick = (platform: PlatformId | 'all') => {
    onSelectView('downloads');
    onSelectPlatform(platform === platformFilter ? 'all' : platform);
    onCloseMobile();
  };

  const content = (
    <aside className="flex h-full w-[252px] flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0E131D] select-none">
      {/* Brand header */}
      <div className="flex h-16 shrink-0 items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => {
            onSelectView('downloads');
            onSelectFilter('all');
            onSelectPlatform('all');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 font-display text-xs font-bold tracking-tight text-white">
            SJ
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Salman Jatt
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation scroll area */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div>
          <p className="px-2.5 mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            Categories
          </p>
          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === 'downloads' && queueFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleCategoryClick(item.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0 opacity-80" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800/80 pt-4">
          <div className="flex items-center justify-between px-2.5 mb-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Connected Sites
            </p>
            {platformFilter !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectPlatform('all')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {PLATFORM_LIST.map((p) => {
              const meta = getPlatformMeta(p.id);
              const isSelected = activeView === 'downloads' && platformFilter === p.id;
              const pCount = jobs.filter((j) => j.platform === p.id).length;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePlatformClick(p.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={`shrink-0 ${meta.colorClass}`}>
                      <PlatformIcon platform={p.id} className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">{p.name}</span>
                  </span>
                  {pCount > 0 && (
                    <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                      {pCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom utilities */}
      <div className="shrink-0 border-t border-slate-200 dark:border-slate-800/80 p-3 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onSelectView('dub');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'dub'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <Languages className="h-4 w-4 shrink-0 opacity-80" />
          <span>Listen in Language</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('integration');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'integration'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <Puzzle className="h-4 w-4 shrink-0 opacity-80" />
          <span>Browser &amp; Mobile</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('converter');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'converter'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <Sliders className="h-4 w-4 shrink-0 opacity-80" />
          <span>Media Converter</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('settings');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'settings'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0 opacity-80" />
          <span>Settings</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectView('profile');
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeView === 'profile'
              ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
          }`}
        >
          <User className="h-4 w-4 shrink-0 opacity-80" />
          <span>Creator Profile</span>
        </button>
        <p className="px-2.5 pt-2 text-[11px] text-slate-400 dark:text-slate-500 truncate">
          By Salman Jatt
        </p>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block shrink-0 h-screen sticky top-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
