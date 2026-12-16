import type { LucideIcon } from 'lucide-react';
import { askText, notify } from './dialogs';
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  Camera,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  Monitor,
  Moon,
  Scale,
  Settings,
  Sun,
  Wallet,
  PenSquare,
} from 'lucide-react';
import { api, CurrentUser, logout, me, messageFor } from './api';
import { MODULES, type ModuleConfig } from './modules';
import { Login } from './pages/Login';
import { GlobalSearch } from './pages/GlobalSearch';

const ContentBuilder = lazy(() => import('./pages/ContentBuilder').then((m) => ({ default: m.ContentBuilder })));
const ModuleScreen = lazy(() => import('./pages/ModuleScreen').then((m) => ({ default: m.ModuleScreen })));
const PagesList = lazy(() => import('./pages/PagesList').then((m) => ({ default: m.PagesList })));
const MediaScreen = lazy(() => import('./pages/MediaScreen').then((m) => ({ default: m.MediaScreen })));
const TrialBalance = lazy(() => import('./pages/TrialBalance').then((m) => ({ default: m.TrialBalance })));
const Studio = lazy(() => import('./pages/Studio').then((m) => ({ default: m.Studio })));
const SiteSettings = lazy(() => import('./pages/SiteSettings').then((m) => ({ default: m.SiteSettings })));
const CommandCentre = lazy(() => import('./pages/CommandCentre').then((m) => ({ default: m.CommandCentre })));
const AnalyticsScreen = lazy(() => import('./pages/AnalyticsScreen').then((m) => ({ default: m.AnalyticsScreen })));
const AccountingReports = lazy(() => import('./pages/AccountingReports').then((m) => ({ default: m.AccountingReports })));
const VolunteersScreen = lazy(() => import('./pages/VolunteersScreen').then((m) => ({ default: m.VolunteersScreen })));

type NavIcon = LucideIcon;
type ThemePreference = 'system' | 'light' | 'dark';

function readThemePreference(): ThemePreference {
  try {
    const preference = window.localStorage.getItem('aas-theme');
    return preference === 'dark' || preference === 'light' ? preference : 'system';
  } catch {
    return 'system';
  }
}

function applyThemePreference(preference: ThemePreference) {
  if (preference === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', preference);
}

function themeActionLabel(preference: ThemePreference): string {
  if (preference === 'system') return 'Theme: system. Switch to dark mode.';
  if (preference === 'dark') return 'Theme: dark. Switch to light mode.';
  return 'Theme: light. Switch to system mode.';
}

const NAV_ICONS: Record<string, NavIcon> = {
  dashboard: LayoutDashboard,
  pages: FileText,
  studio: LayoutTemplate,
  builder: PenSquare,
  site: Settings,
  media: Camera,
  trial: Scale,
  accountingReports: Wallet,
  analytics: BarChart3,
};

type Section =
  | { kind: 'dashboard' }
  | { kind: 'builder' }
  | { kind: 'pages' }
  | { kind: 'media' }
  | { kind: 'trial' }
  | { kind: 'analytics' }
  | { kind: 'accountingReports' }
  | { kind: 'studio' }
  | { kind: 'site' }
  | { kind: 'module'; module: ModuleConfig };

const ROLE_FOR_SECTION: Record<string, string[]> = {
  dashboard: ['admin', 'editor', 'finance', 'viewer'],
  pages: ['admin', 'editor', 'viewer'],
  media: ['admin', 'editor'],
  trial: ['admin', 'finance'],
  analytics: ['admin', 'editor', 'viewer'],
  accountingReports: ['admin', 'finance'],
  studio: ['admin', 'editor'],
  site: ['admin', 'editor'],
};

function sectionFromHash(hash: string): string {
  return hash.replace(/^#\/?/, '') || 'dashboard';
}

export function App() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [hash, setHash] = useState(() => sectionFromHash(window.location.hash));
  const [themePreference, setThemePreference] = useState<ThemePreference>(readThemePreference);

  useEffect(() => {
    me().then((u) => {
      setUser(u);
      setChecked(true);
    });
  }, []);

  useEffect(() => {
    const onHash = () => setHash(sectionFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const syncTheme = () => {
      const preference = readThemePreference();
      setThemePreference(preference);
      applyThemePreference(preference);
    };
    syncTheme();
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);

  const nav = useMemo(() => {
    if (!user) return [] as { id: string; label: string; Icon?: NavIcon }[];
    const allowed = (roles: string[]) => roles.some((r) => user.roles.includes(r));
    const items: { id: string; label: string; Icon?: NavIcon }[] = [];
    if (allowed(ROLE_FOR_SECTION.dashboard ?? [])) items.push({ id: 'dashboard', label: 'Command centre', Icon: NAV_ICONS.dashboard });
    if (allowed(ROLE_FOR_SECTION.pages ?? [])) items.push({ id: 'pages', label: 'Website pages', Icon: NAV_ICONS.pages });
    if (allowed(ROLE_FOR_SECTION.studio ?? [])) items.push({ id: 'studio', label: 'Website studio', Icon: NAV_ICONS.studio });
    if (allowed(['admin', 'editor'])) items.push({ id: 'builder', label: 'Content builder', Icon: NAV_ICONS.builder });
    if (allowed(ROLE_FOR_SECTION.site ?? [])) items.push({ id: 'site', label: 'Site settings', Icon: NAV_ICONS.site });
    if (allowed(ROLE_FOR_SECTION.media ?? [])) items.push({ id: 'media', label: 'Photos', Icon: NAV_ICONS.media });
    for (const m of MODULES) if (allowed(m.roles)) items.push({ id: m.id, label: m.title });
    if (allowed(ROLE_FOR_SECTION.trial ?? [])) {
      items.push({ id: 'trial', label: 'Trial balance', Icon: NAV_ICONS.trial });
      items.push({ id: 'accountingReports', label: 'Financial reports', Icon: NAV_ICONS.accountingReports });
    }
    if (allowed(ROLE_FOR_SECTION.analytics ?? [])) items.push({ id: 'analytics', label: 'Analytics', Icon: NAV_ICONS.analytics });
    return items;
  }, [user]);

  if (!checked) return <main className="center">Loading…</main>;
  if (!user) return <Login onSignedIn={setUser} />;

  const current = resolve(hash);
  const canApprove = user.roles.includes('admin');
  const canWrite = canApprove || user.roles.includes('editor');
  const nextTheme: ThemePreference = themePreference === 'system' ? 'dark' : themePreference === 'dark' ? 'light' : 'system';

  return (
    <div className="shell">
      <header className="topbar">
        <strong>AAS Admin</strong>
        <GlobalSearch />
        <div>
          <span className="muted">{user.name}</span>{' '}
          <button type="button" className="ghost small theme-control" onClick={cycleTheme} aria-label={themeActionLabel(themePreference)} title={themeActionLabel(themePreference)} data-theme-mode={themePreference}>
            {themePreference === 'dark' ? <Sun size={16} aria-hidden /> : themePreference === 'light' ? <Moon size={16} aria-hidden /> : <Monitor size={16} aria-hidden />}
            <span className="sr-only">Theme: {themePreference}</span>
          </button>{' '}
          <button type="button" className="ghost" onClick={changePassword}>Change password</button>{' '}
          <button type="button" className="ghost" onClick={async () => { await logout(); setUser(null); }}>Sign out</button>
        </div>
      </header>
      <nav className="sidebar" aria-label="Modules">
        {nav.map((item) => {
          const Icon = item.Icon;
          return (
            <SidebarLink
              key={item.id}
              href={`#/${item.id}`}
              current={item.id === current.id}
              Icon={Icon}
              label={item.label}
            />
          );
        })}
      </nav>
      <PageTransition sectionId={current.id}>
        <Suspense fallback={<main className="center" role="status">Loading module…</main>}>
          {current.kind === 'dashboard' && <CommandCentre />}
          {current.kind === 'pages' && <PagesList canApprove={canApprove} canWrite={canWrite} />}
          {current.kind === 'media' && <MediaScreen />}
          {current.kind === 'trial' && <TrialBalance />}
          {current.kind === 'analytics' && <AnalyticsScreen />}
          {current.kind === 'accountingReports' && <AccountingReports />}
          {current.kind === 'studio' && <Studio />}
          {current.kind === 'builder' && <ContentBuilder canWrite={canWrite} canApprove={canApprove} />}
          {current.kind === 'site' && <SiteSettings />}
          {current.kind === 'module' && current.module.id === 'volunteers' && <VolunteersScreen />}
          {current.kind === 'module' && current.module.id !== 'volunteers' && <ModuleScreen key={current.module.id} module={current.module} userRoles={user.roles} />}
        </Suspense>
      </PageTransition>
    </div>
  );

  async function changePassword() {
    const current = await askText({ kind: 'text', title: 'Change password', label: 'Current password', inputType: 'password', autoComplete: 'current-password', required: true, submitLabel: 'Next' });
    if (!current) return;
    const next = await askText({ kind: 'text', title: 'Choose a new password', description: 'At least 14 characters.', label: 'New password', inputType: 'password', autoComplete: 'new-password', required: true, submitLabel: 'Change password' });
    if (!next) return;
    try {
      await api.post('/api/users/me/password', { currentPassword: current, newPassword: next });
      await notify('Password changed', 'Your other sessions have been signed out.');
    } catch (err) {
      await notify('Could not change the password', messageFor(err));
    }
  }

  function cycleTheme() {
    setThemePreference(nextTheme);
    applyThemePreference(nextTheme);
    try {
      window.localStorage.setItem('aas-theme', nextTheme);
    } catch {
      void notify('Theme preference not saved', 'The selected theme is active for this page, but browser storage is unavailable.');
    }
  }

  function resolve(h: string): Section & { id: string } {
    if (h === 'dashboard') return { kind: 'dashboard', id: 'dashboard' };
    if (h === 'pages' && (ROLE_FOR_SECTION.pages ?? []).some((r) => user!.roles.includes(r))) return { kind: 'pages', id: 'pages' };
    if (h === 'media' && (ROLE_FOR_SECTION.media ?? []).some((r) => user!.roles.includes(r))) return { kind: 'media', id: 'media' };
    if (h === 'trial' && (ROLE_FOR_SECTION.trial ?? []).some((r) => user!.roles.includes(r))) return { kind: 'trial', id: 'trial' };
    if (h === 'analytics' && (ROLE_FOR_SECTION.analytics ?? []).some((r) => user!.roles.includes(r))) return { kind: 'analytics', id: 'analytics' };
    if (h === 'accountingReports' && (ROLE_FOR_SECTION.accountingReports ?? []).some((r) => user!.roles.includes(r))) return { kind: 'accountingReports', id: 'accountingReports' };
    if (h === 'studio' && (ROLE_FOR_SECTION.studio ?? []).some((r) => user!.roles.includes(r))) return { kind: 'studio', id: 'studio' };
    if (h === 'builder' && ['admin', 'editor'].some((r) => user!.roles.includes(r))) return { kind: 'builder', id: 'builder' };
    if (h === 'site' && (ROLE_FOR_SECTION.site ?? []).some((r) => user!.roles.includes(r))) return { kind: 'site', id: 'site' };
    const module = MODULES.find((m) => m.id === h && m.roles.some((r) => user!.roles.includes(r)));
    if (module) return { kind: 'module', module, id: module.id };
    return { kind: 'dashboard', id: 'dashboard' };
  }
}

/** Short fade and slide when the admin switches sections. Users who prefer reduced motion get an instant change. */
function PageTransition({ sectionId, children }: { sectionId: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.main
      key={sectionId}
      className="content"
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.2, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.main>
  );
}

/** Sidebar link with a small hover and press response. Reduced-motion users get no movement. */
function SidebarLink({ href, current, Icon, label }: { href: string; current: boolean; Icon?: NavIcon | null; label: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.a
      href={href}
      aria-current={current ? 'page' : undefined}
      style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
      whileHover={reduce ? undefined : { x: 2 }}
      whileTap={reduce ? undefined : { scale: 0.98 }}
      transition={{ duration: 0.12 }}
    >
      {Icon ? <Icon size={16} aria-hidden /> : null}
      <span>{label}</span>
    </motion.a>
  );
}
