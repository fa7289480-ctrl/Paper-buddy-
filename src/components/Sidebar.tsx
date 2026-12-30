import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Files,
  BookOpen,
  Database,
  LayoutTemplate,
  Wrench,
  Sparkles,
  FileText,
  Image as ImageIcon,
  Settings,
  HelpCircle,
  LogOut,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  FilePlus2,
  X,
  LibraryBig,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import type { AppView, SafeUser } from '../types.ts';

interface SidebarProps {
  user: SafeUser;
  activeView: AppView;
  isOpen: boolean;
  mobileOpen: boolean;
  onToggleDesktop: () => void;
  onCloseMobile: () => void;
  onCreatePaper: () => void;
  onNavigate: (view: AppView) => void;
  onLogout: () => void;
}

interface NavItem {
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchViews?: AppView[];
  roles?: Array<SafeUser['role']>;
}

const WORKSPACE_ITEMS: NavItem[] = [
  { id: 'chat', label: 'AI Assistant', icon: Sparkles },
  {
    id: 'my_papers',
    label: 'My Papers',
    icon: Files,
    matchViews: ['my_papers', 'paper_editor', 'answer_key', 'quality_checker'],
  },
  { id: 'library', label: 'Book Library', icon: BookOpen },
  { id: 'knowledge_base', label: 'Knowledge Base', icon: LibraryBig },
  { id: 'question_bank', label: 'Question Bank', icon: Database },
  { id: 'templates', label: 'Paper Templates', icon: LayoutTemplate },
  {
    id: 'tools',
    label: 'Paper Tools',
    icon: Wrench,
    matchViews: ['tools', 'explore'],
  },
];

const AI_RESOURCE_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'files', label: 'Document Analysis', icon: FileText },
  { id: 'images', label: 'Image Studio', icon: ImageIcon },
];

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  activeView,
  isOpen,
  mobileOpen,
  onToggleDesktop,
  onCloseMobile,
  onCreatePaper,
  onNavigate,
  onLogout,
}) => {
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const pwa = usePWAInstall();

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const canAccess = (item: NavItem) => {
    if (!item.roles || item.roles.length === 0) return true;
    return item.roles.includes(user.role);
  };

  const isItemActive = (item: NavItem) => {
    if (item.matchViews) return item.matchViews.includes(activeView);
    return activeView === item.id;
  };

  const handleNav = (view: AppView) => {
    onNavigate(view);
    onCloseMobile();
  };

  const renderNavButton = (item: NavItem, collapsed: boolean) => {
    const active = isItemActive(item);
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNav(item.id)}
        aria-current={active ? 'page' : undefined}
        aria-label={collapsed ? item.label : undefined}
        title={collapsed ? item.label : undefined}
        className={`group relative flex w-full items-center rounded-lg text-[13.5px] transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40 ${
          collapsed
            ? 'h-10 justify-center px-0'
            : 'min-h-[40px] gap-3 px-3 py-2 text-left whitespace-nowrap'
        } ${
          active
            ? 'bg-white text-black font-medium'
            : 'text-white hover:bg-white/10 hover:text-white'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-0 top-1/2 -translate-y-1/2 rounded-r-full bg-black transition-all duration-150 ${
            active ? 'h-5 w-[3px] opacity-100' : 'h-0 w-[3px] opacity-0'
          }`}
        />
        <Icon
          className={`h-[17px] w-[17px] shrink-0 transition-colors duration-150 ${
            active ? 'text-black' : 'text-white group-hover:text-white'
          }`}
        />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </button>
    );
  };

  const renderFooterNavButton = (
    view: AppView,
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    collapsed: boolean,
  ) => {
    const active = activeView === view;
    return (
      <button
        type="button"
        onClick={() => handleNav(view)}
        aria-current={active ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
        title={collapsed ? label : undefined}
        className={`group relative flex w-full items-center rounded-lg text-[13.5px] transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40 ${
          collapsed
            ? 'h-10 justify-center px-0'
            : 'min-h-[40px] gap-3 px-3 py-2 text-left whitespace-nowrap'
        } ${
          active
            ? 'bg-white text-black font-medium'
            : 'text-white hover:bg-white/10 hover:text-white'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-0 top-1/2 -translate-y-1/2 rounded-r-full bg-black transition-all duration-150 ${
            active ? 'h-5 w-[3px] opacity-100' : 'h-0 w-[3px] opacity-0'
          }`}
        />
        <Icon
          className={`h-[17px] w-[17px] shrink-0 transition-colors duration-150 ${
            active ? 'text-black' : 'text-white group-hover:text-white'
          }`}
        />
        {!collapsed && <span className="truncate">{label}</span>}
      </button>
    );
  };

  const renderSidebarInner = (collapsed: boolean, isMobileDrawer: boolean) => (
    <aside
      aria-label="Main navigation"
      className={`flex h-full flex-col bg-black text-white border-r border-white/15 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-[width] duration-200 ease-out ${
        isMobileDrawer ? 'w-[272px] max-w-[85vw]' : collapsed ? 'w-[68px]' : 'w-64'
      }`}
    >
      {/* BRAND */}
      <div
        className={`flex h-14 shrink-0 items-center border-b border-white/15 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        {!collapsed && (
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
            aria-label="Paper Buddy Dashboard"
          >
            <BrandLogo variant="wordmark" tone="dark" size={28} />
          </button>
        )}

        {isMobileDrawer ? (
          <button
            type="button"
            onClick={onCloseMobile}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
            aria-label="Close navigation menu"
            title="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        ) : collapsed ? (
          <button
            type="button"
            onClick={onToggleDesktop}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleDesktop}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <PanelLeftClose className="h-[17px] w-[17px]" />
          </button>
        )}
      </div>

      {/* Collapsed brand mark */}
      {collapsed && (
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
            aria-label="Paper Buddy Dashboard"
            title="Paper Buddy"
          >
            <BrandLogo variant="mark" tone="dark" size={30} />
          </button>
        </div>
      )}

      {/* PRIMARY ACTION */}
      <div className={`shrink-0 ${collapsed ? 'px-3 pt-3 pb-2' : 'px-3 pt-4 pb-3'}`}>
        <button
          type="button"
          onClick={() => {
            onCreatePaper();
            onCloseMobile();
          }}
          aria-current={activeView === 'paper_generator' ? 'page' : undefined}
          aria-label={collapsed ? 'Create New Paper' : undefined}
          title={collapsed ? 'Create New Paper' : undefined}
          className={`flex w-full items-center justify-center rounded-lg bg-white text-black font-medium hover:bg-white/90 active:bg-white/80 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40 ${
            collapsed
              ? 'h-10 px-0'
              : 'min-h-[40px] gap-2 px-3.5 py-2 text-[13.5px] whitespace-nowrap'
          }`}
        >
          <FilePlus2 className="h-[17px] w-[17px] shrink-0" />
          {!collapsed && <span>Create New Paper</span>}
        </button>
      </div>

      {/* SCROLLABLE NAVIGATION */}
      <div className={`flex-1 overflow-y-auto overflow-x-hidden ${collapsed ? 'px-2.5 py-2 space-y-4' : 'px-3 py-2 space-y-6'}`}>
        {/* WORKSPACE */}
        <nav aria-label="Workspace">
          {!collapsed && (
            <p className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white/70">
              Workspace
            </p>
          )}
          <div className="space-y-0.5">
            {WORKSPACE_ITEMS.filter(canAccess).map((item) => renderNavButton(item, collapsed))}
          </div>
        </nav>

        {collapsed && <div className="mx-2 border-t border-white/15" aria-hidden="true" />}

        {/* AI & RESOURCES */}
        <nav aria-label="AI and Resources">
          {!collapsed && (
            <p className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white/70">
              AI &amp; Resources
            </p>
          )}
          <div className="space-y-0.5">
            {AI_RESOURCE_ITEMS.filter(canAccess).map((item) => renderNavButton(item, collapsed))}
          </div>
        </nav>
      </div>

      {/* BOTTOM NAVIGATION */}
      <div className={`shrink-0 border-t border-white/15 ${collapsed ? 'px-2.5 py-3 space-y-1' : 'px-3 py-3 space-y-0.5'}`}>
        {!pwa.isInstalled && (pwa.isInstallable || pwa.isIOS) && (
          <button
            type="button"
            onClick={() => {
              if (pwa.isInstallable) void pwa.install();
              else setShowIOSGuide(true);
            }}
            aria-label={collapsed ? 'Install App' : undefined}
            title={collapsed ? 'Install App' : undefined}
            className={`flex w-full items-center rounded-lg text-[13.5px] font-medium text-white hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40 ${
              collapsed ? 'h-10 justify-center px-0' : 'min-h-[38px] gap-3 px-3 py-2 whitespace-nowrap'
            }`}
          >
            <Download className="h-[17px] w-[17px] shrink-0" />
            {!collapsed && <span>Install App</span>}
          </button>
        )}

        {renderFooterNavButton('settings', 'Settings', Settings, collapsed)}
        {renderFooterNavButton('help', 'Help & Support', HelpCircle, collapsed)}

        {/* User profile & logout */}
        <div
          className={`mt-2 pt-2.5 border-t border-white/15 ${
            collapsed ? 'flex flex-col items-center gap-2' : 'flex items-center gap-2.5 px-1.5'
          }`}
        >
          <button
            type="button"
            onClick={() => handleNav('settings')}
            title={`${user.name} (${user.email})`}
            aria-label={`Account settings for ${user.name}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black border border-white/15 text-xs font-semibold text-white hover:border-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
          >
            {user.name.slice(0, 1).toUpperCase()}
          </button>

          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium leading-tight text-white">{user.name}</p>
              <p className="truncate text-[11px] leading-tight text-white mt-0.5">{user.email}</p>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onLogout();
            }}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/40"
          >
            <LogOut className="h-[16px] w-[16px]" />
          </button>
        </div>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-white/15 bg-black p-6 text-white shadow-2xl">
            <h3 id="ios-install-title" className="font-display text-lg font-semibold text-white">
              Install Paper Buddy on iOS
            </h3>
            <p className="mt-2 text-sm text-white leading-relaxed">
              1. Tap the <strong className="text-white">Share</strong> button in Safari&apos;s toolbar.<br />
              2. Scroll down and select <strong className="text-white">Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[40px] rounded-lg bg-white py-2.5 text-sm font-semibold text-black hover:bg-white/90 transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <>
      {/* Desktop & tablet collapsible sidebar */}
      <div className="no-print hidden md:block shrink-0 h-screen overflow-hidden">
        {renderSidebarInner(!isOpen, false)}
      </div>

      {/* Mobile slide-in drawer */}
      {mobileOpen && (
        <div className="no-print md:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">
            {renderSidebarInner(false, true)}
          </div>
        </div>
      )}
    </>
  );
};
