import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  CheckCheck,
  Compass,
  Cpu,
  Database,
  FileWarning,
  Footprints,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Shield,
  Siren,
  Sun,
  Video,
  X,
} from 'lucide-react';
import { useRoadguard } from '../../context/RoadguardContext.tsx';
import type { NavSection } from '../../types.ts';
import { cn, RiskLabel } from '../ui/Primitives.tsx';

export const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  group: 'Operations' | 'Intelligence' | 'Response' | 'Platform';
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'command-centre', label: 'Command Centre', group: 'Operations', icon: LayoutDashboard },
  { id: 'live-traffic', label: 'Live Traffic', group: 'Operations', icon: Video },
  { id: 'geospatial-map', label: 'Geospatial Risk Map', group: 'Operations', icon: Map },
  { id: 'behaviour', label: 'Behaviour Intelligence', group: 'Intelligence', icon: Activity },
  { id: 'collision', label: 'Collision Prediction', group: 'Intelligence', icon: AlertTriangle },
  { id: 'road-risk', label: 'Road Risk Engine', group: 'Intelligence', icon: Compass },
  { id: 'pedestrians', label: 'Pedestrian Safety', group: 'Intelligence', icon: Footprints },
  { id: 'digital-twin', label: 'Digital Twin', group: 'Response', icon: Cpu },
  { id: 'emergency', label: 'Emergency Response', group: 'Response', icon: Siren },
  { id: 'incidents', label: 'Incident Management', group: 'Response', icon: FileWarning },
  { id: 'analytics', label: 'Analytics & Reports', group: 'Platform', icon: BarChart3 },
  { id: 'agents', label: 'AI Agent Observatory', group: 'Platform', icon: Bot },
  { id: 'data-management', label: 'Data Management', group: 'Platform', icon: Database },
  { id: 'settings', label: 'Admin & Settings', group: 'Platform', icon: Settings },
];

interface PaletteEntry {
  key: string;
  group: 'Modules' | 'Corridors' | 'Incidents';
  label: string;
  meta?: string;
  target: NavSection;
  icon?: React.ComponentType<{ className?: string }>;
}

export function AppShell({
  active,
  onNavigate,
  children,
}: {
  active: NavSection;
  onNavigate: (next: NavSection) => void;
  children: React.ReactNode;
}) {
  const {
    profile,
    role,
    theme,
    toggleTheme,
    region,
    setRegion,
    signOut,
    notifications,
    markNotificationRead,
    roadSegments,
    incidents,
  } = useRoadguard();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  // Close notifications on outside click
  useEffect(() => {
    if (!notifOpen) return;
    const onClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [notifOpen]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteIndex(0);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
        setNotifOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const regions = useMemo(() => {
    const set = new Set<string>(['All Regions']);
    roadSegments.forEach((s) => set.add(s.region));
    return Array.from(set);
  }, [roadSegments]);

  const paletteEntries = useMemo<PaletteEntry[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: PaletteEntry[] = [];
    const navMatches = NAV_ITEMS.filter(
      (n) => !q || n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q)
    ).slice(0, q ? 8 : 7);
    navMatches.forEach((n) =>
      list.push({ key: `nav-${n.id}`, group: 'Modules', label: n.label, meta: n.group, target: n.id, icon: n.icon })
    );

    if (q) {
      roadSegments
        .filter((s) => s.name.toLowerCase().includes(q) || s.corridor.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((s) =>
          list.push({
            key: `seg-${s.id}`,
            group: 'Corridors',
            label: s.name,
            meta: `${s.riskScore}/100 · ${s.riskLevel}`,
            target: 'road-risk',
          })
        );
      incidents
        .filter((i) => i.title.toLowerCase().includes(q) || i.locationLabel.toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((i) =>
          list.push({
            key: `inc-${i.id}`,
            group: 'Incidents',
            label: i.title,
            meta: `${i.severity} · ${i.status.replace(/_/g, ' ')}`,
            target: 'incidents',
          })
        );
    }
    return list;
  }, [searchQuery, roadSegments, incidents]);

  useEffect(() => {
    setPaletteIndex(0);
  }, [searchQuery, paletteOpen]);

  const handlePaletteSelect = (entry: PaletteEntry) => {
    onNavigate(entry.target);
    setPaletteOpen(false);
    setSearchQuery('');
  };

  const handlePaletteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (paletteEntries.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPaletteIndex((i) => (i + 1) % paletteEntries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPaletteIndex((i) => (i - 1 + paletteEntries.length) % paletteEntries.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = paletteEntries[paletteIndex];
      if (pick) handlePaletteSelect(pick);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => markNotificationRead(n.id)));
  };

  const activeItem = NAV_ITEMS.find((n) => n.id === active) || NAV_ITEMS[0];
  const groups: Array<'Operations' | 'Intelligence' | 'Response' | 'Platform'> = [
    'Operations',
    'Intelligence',
    'Response',
    'Platform',
  ];

  const initials = (profile?.displayName || 'OP')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const renderNav = (onPick?: () => void) => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200/90 dark:border-[#1E2D44] shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('command-centre');
            onPick?.();
          }}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer text-left"
        >
          <div className="w-7 h-7 rounded-md bg-[#39A9FF]/15 border border-[#39A9FF]/35 flex items-center justify-center text-[#0284c7] dark:text-[#39A9FF] shrink-0">
            <Shield className="w-4 h-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <span className="font-display text-sm font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
              ROADGUARD AI
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="hidden lg:inline-flex p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E2D44] transition-colors cursor-pointer"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden inline-flex p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E2D44] cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5" aria-label="Primary navigation">
        {groups.map((grp, gIdx) => (
          <div
            key={grp}
            className={cn(
              'space-y-1',
              collapsed && gIdx > 0 && 'pt-3 border-t border-slate-200/70 dark:border-[#1E2D44]'
            )}
          >
            {!collapsed && (
              <p className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {grp}
              </p>
            )}
            {NAV_ITEMS.filter((i) => i.group === grp).map((item) => {
              const Icon = item.icon;
              const isActive = item.id === active;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    onNavigate(item.id);
                    onPick?.();
                  }}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer',
                    collapsed && 'justify-center px-0',
                    isActive
                      ? 'bg-[#39A9FF]/12 text-[#0284c7] dark:text-[#39A9FF] font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#182538]'
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200/90 dark:border-[#1E2D44] shrink-0">
        {!collapsed ? (
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#182538] border border-slate-200 dark:border-[#1E2D44] flex items-center justify-center text-[11px] font-semibold font-mono text-slate-700 dark:text-slate-200 shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {profile?.displayName || 'Operator'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate capitalize">
                  {role.replace(/_/g, ' ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="p-1.5 rounded-md text-slate-500 hover:text-[#FF5268] hover:bg-slate-100 dark:hover:bg-[#1E2D44] transition-colors cursor-pointer shrink-0"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full flex justify-center p-2 rounded-md text-slate-500 hover:text-[#FF5268] hover:bg-slate-100 dark:hover:bg-[#1E2D44] transition-colors cursor-pointer"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F3F6FA] dark:bg-[#080D18] text-slate-900 dark:text-slate-100">
      {/* Skip-to-content accessibility link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#39A9FF] focus:text-[#080D18] focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 bg-white dark:bg-[#101827] border-r border-slate-200/90 dark:border-[#1E2D44] sticky top-0 h-screen transition-[width] duration-150',
          collapsed ? 'w-[68px]' : 'w-60'
        )}
      >
        {renderNav()}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex rg-fade-in" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[84vw] bg-white dark:bg-[#101827] h-full border-r border-slate-200 dark:border-[#1E2D44] z-10 shadow-2xl">
            {renderNav(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sticky top-0 z-30 px-4 lg:px-6 flex items-center justify-between gap-4 bg-white/95 dark:bg-[#101827]/95 backdrop-blur border-b border-slate-200/90 dark:border-[#1E2D44]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E2D44] cursor-pointer"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 dark:text-slate-500 whitespace-nowrap">
                {activeItem.group}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeItem.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command search"
              className="flex items-center gap-2 px-2.5 md:px-3 py-1.5 min-h-[34px] text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44] rounded-lg hover:border-[#39A9FF]/50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Search</span>
              <kbd className="hidden md:inline ml-2 text-[10px] font-mono text-slate-400 px-1 py-0.5 rounded bg-slate-200/70 dark:bg-[#1E2D44]/70">
                ⌘K
              </kbd>
            </button>

            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              aria-label="Operational region filter"
              className="hidden sm:block px-2.5 py-1.5 min-h-[34px] text-xs bg-slate-100 dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44] rounded-lg text-slate-700 dark:text-slate-200 outline-none focus:border-[#39A9FF]"
            >
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E2D44] transition-colors cursor-pointer"
                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                aria-expanded={notifOpen}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5268] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="rg-scale-in absolute right-0 mt-2 w-80 max-w-[92vw] bg-white dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44] rounded-xl shadow-2xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1E2D44] flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Notifications {unreadCount > 0 && <span className="font-mono text-slate-400">({unreadCount})</span>}
                    </span>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkAllRead()}
                          className="inline-flex items-center gap-1 text-[11px] text-[#0284c7] dark:text-[#39A9FF] hover:underline cursor-pointer"
                        >
                          <CheckCheck className="w-3 h-3" />
                          Mark read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2D44]">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">No notifications recorded yet.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className={cn(
                            'w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#182538] transition-colors cursor-pointer',
                            !n.read && 'bg-[#39A9FF]/5'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={cn('text-xs truncate', !n.read ? 'font-semibold text-slate-900 dark:text-slate-100' : 'font-medium text-slate-600 dark:text-slate-300')}>
                              {n.title}
                            </span>
                            <RiskLabel level={n.severity === 'info' ? 'moderate' : n.severity} />
                          </div>
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E2D44] transition-colors cursor-pointer"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 p-4 sm:p-5 lg:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Keyboard-Accessible Command Palette */}
      {paletteOpen && (
        <div
          className="rg-fade-in fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start justify-center pt-[10vh] px-4"
          onClick={() => setPaletteOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <div
            className="rg-scale-in w-full max-w-lg bg-white dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44] rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#1E2D44]">
              <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handlePaletteKeyDown}
                placeholder="Jump to module, corridor, or incident..."
                className="w-full bg-transparent text-sm outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="text-[11px] font-mono text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#1E2D44] cursor-pointer"
              >
                Esc
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {paletteEntries.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-slate-500">
                  No modules, corridors, or incidents match &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                paletteEntries.map((entry, idx) => {
                  const Icon = entry.icon;
                  const showHeader = idx === 0 || paletteEntries[idx - 1].group !== entry.group;
                  const isSelected = idx === paletteIndex;
                  return (
                    <React.Fragment key={entry.key}>
                      {showHeader && (
                        <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                          {entry.group}
                        </p>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setPaletteIndex(idx)}
                        onClick={() => handlePaletteSelect(entry)}
                        className={cn(
                          'w-full flex items-center justify-between gap-3 px-3 py-2 text-xs rounded-lg text-left transition-colors cursor-pointer',
                          isSelected
                            ? 'bg-[#39A9FF]/12 text-[#0284c7] dark:text-[#39A9FF]'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E2D44]'
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                          <span className="font-medium truncate">{entry.label}</span>
                        </div>
                        {entry.meta && (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0 font-mono">
                            {entry.meta}
                          </span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
            <div className="px-4 py-2 border-t border-slate-200 dark:border-[#1E2D44] flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span>↑↓ Navigate · ↵ Open</span>
              <span>Esc Close</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
