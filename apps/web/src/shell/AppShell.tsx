import { useNamesHidden, toggleNames } from './discretion';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { NavLink, useLocation } from 'react-router';
import { hasRisk, useWaitingReplies } from '../features/portal/inbox';
import { adoptKey } from '../local/legacy-keys';
import { fmtCount, t } from '../text/ro';
import { Icon } from '../ui/Icons';
import { pulse } from '../ui/haptics';
import { HOME_PATH, NAV_ITEMS } from './nav';
import { useMediaQuery } from './useMediaQuery';

const SIDEBAR_STORAGE_KEY = 'terafolio.sidebar';
adoptKey('localStorage', 'dc.sidebar', SIDEBAR_STORAGE_KEY);

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function subscribeKeyboard(update: () => void) {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  // Sample after WebKit has applied the viewport change and any focus transfer.
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  viewport.addEventListener('resize', schedule);
  window.addEventListener('resize', schedule);
  document.addEventListener('focusin', schedule);
  document.addEventListener('focusout', schedule);
  return () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', schedule);
    window.removeEventListener('resize', schedule);
    document.removeEventListener('focusin', schedule);
    document.removeEventListener('focusout', schedule);
  };
}

function keyboardCoversPage() {
  const viewport = window.visualViewport;
  const field = document.activeElement;
  if (!viewport || !(field instanceof HTMLElement)) return false;
  if (!field.matches('textarea, input') && !field.isContentEditable) return false;
  // Compensate for pinch zoom and ignore small changes from browser toolbars.
  const layoutHeight = Math.max(document.documentElement.clientHeight, window.innerHeight);
  return layoutHeight - viewport.height * viewport.scale > 120;
}

/** A dot on the first screen's link while replies wait there and another screen is open. */
function WaitingDot({ id }: { id: string }) {
  const waiting = useWaitingReplies();
  const { pathname } = useLocation();
  if (!waiting.length || pathname === HOME_PATH) return null;
  return (
    <span className="tf-nav-dot" data-risk={waiting.some(hasRisk) || undefined}>
      <span id={id} hidden>
        {fmtCount(waiting.length, 'răspuns de la pacienți', 'răspunsuri de la pacienți')}
      </span>
    </span>
  );
}
const DOT_ID = 'tf-nav-waiting';

function MobileNavigation() {
  const typing = useSyncExternalStore(subscribeKeyboard, keyboardCoversPage, () => false);
  if (typing) return null;
  return (
    <nav
      data-testid="mobile-bottom-nav"
      aria-label={t.nav.mobileNavLabel}
      className="tf-bottom-nav"
      data-glide="dock"
    >
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.id}
          to={item.to}
          className="tf-bottom-link"
          aria-describedby={item.to === HOME_PATH ? DOT_ID : undefined}
          onClick={() => pulse()}
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
          {item.to === HOME_PATH && <WaitingDot id={DOT_ID} />}
        </NavLink>
      ))}
    </nav>
  );
}

export interface AppShellProps {
  children: ReactNode;
  sidebarExtra?: ReactNode;
  headerExtra?: ReactNode;
  banner?: ReactNode;
  onLockNow?: () => void;
  focusMode?: boolean;
}

export function AppShell({
  children,
  sidebarExtra,
  headerExtra,
  banner,
  onLockNow,
  focusMode = false,
}: AppShellProps) {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [collapsed, setCollapsed] = useState<boolean>(readSidebarCollapsed);

  const hidden = useNamesHidden();
  const namesText = hidden ? 'Arată numele pacienților' : 'Ascunde numele pacienților';
  const namesButton = (
    <button
      type="button"
      className={isDesktop ? 'tf-rail-lock tf-names' : 'tf-rail-icon-btn tf-names'}
      data-hidden={hidden}
      aria-label={namesText}
      title={namesText}
      onClick={() => {
        toggleNames();
        pulse();
      }}
    >
      <Icon name={hidden ? 'eyeOff' : 'eye'} className="tf-icon-sm" />
      {isDesktop && !collapsed && <span>{hidden ? 'Arată numele' : 'Ascunde numele'}</span>}
    </button>
  );
  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev;
      writeSidebarCollapsed(next);
      return next;
    });
  };

  const shellClass = focusMode
    ? isDesktop
      ? 'tf-shell tf-shell-focus'
      : 'tf-shell tf-shell-mobile tf-shell-focus'
    : isDesktop
      ? 'tf-shell'
      : 'tf-shell tf-shell-mobile';

  const mainClass = focusMode
    ? 'tf-main tf-main-focus'
    : isDesktop
      ? 'tf-main'
      : 'tf-main tf-main-mobile';

  return (
    <div className={shellClass}>
      <a href="#main-content" className="tf-skip-link">
        {t.app.skipToContent}
      </a>

      {!focusMode && isDesktop ? (
        <aside data-testid="desktop-sidebar" data-collapsed={String(collapsed)} className="tf-rail">
          <div className="tf-rail-top">
            <div className="tf-rail-brand">
              <div className="tf-brand-id">
                <img
                  className="tf-brand-mark"
                  src="/icons/icon.svg"
                  width="32"
                  height="32"
                  alt=""
                />
                {!collapsed ? (
                  <div className="tf-brand-text">
                    <span className="tf-brand-name">{t.app.name}</span>
                    <span className="tf-brand-sub">{t.app.subtitle}</span>
                  </div>
                ) : null}
              </div>

              <AriaButton
                type="button"
                className="tf-rail-icon-btn"
                aria-expanded={!collapsed}
                aria-label={collapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
                onPress={toggleSidebar}
              >
                <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} className="tf-icon-sm" />
              </AriaButton>
            </div>

            <nav aria-label={t.nav.mainNavLabel} className="tf-rail-nav" data-glide="rail">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.id}
                  to={item.to}
                  className="tf-rail-link"
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  aria-describedby={item.to === HOME_PATH ? DOT_ID : undefined}
                >
                  <Icon name={item.icon} />
                  {!collapsed ? <span>{item.label}</span> : null}
                  {item.to === HOME_PATH && <WaitingDot id={DOT_ID} />}
                </NavLink>
              ))}
            </nav>

            {sidebarExtra ? <div>{sidebarExtra}</div> : null}
          </div>

          {onLockNow ? (
            <div className="tf-rail-footer">
              {namesButton}
              <AriaButton
                type="button"
                className="tf-rail-lock"
                aria-label={collapsed ? t.nav.lockNow : undefined}
                onPress={onLockNow}
              >
                <Icon name="lock" className="tf-icon-sm" />
                {!collapsed ? <span>{t.nav.lockNow}</span> : null}
              </AriaButton>
            </div>
          ) : null}
        </aside>
      ) : null}

      <div className="tf-shell-content">
        {!focusMode ? (
          isDesktop ? (
            headerExtra ? (
              <header className="tf-desktop-topbar">{headerExtra}</header>
            ) : null
          ) : (
            <header className="tf-mobile-header">
              <div className="tf-brand-id">
                <img
                  className="tf-brand-mark"
                  src="/icons/icon.svg"
                  width="32"
                  height="32"
                  alt=""
                />
                <span className="tf-brand-name">{t.app.name}</span>
              </div>

              <div className="tf-mobile-header-actions">
                {headerExtra}
                {onLockNow && namesButton}
                {onLockNow ? (
                  <AriaButton
                    type="button"
                    className="tf-rail-icon-btn"
                    aria-label={t.nav.lockNow}
                    onPress={onLockNow}
                  >
                    <Icon name="lock" className="tf-icon-sm" />
                  </AriaButton>
                ) : null}
              </div>
            </header>
          )
        ) : null}

        {banner ? <div className="tf-shell-banner">{banner}</div> : null}
        <main id="main-content" className={mainClass}>
          {children}
        </main>
      </div>

      {!focusMode && !isDesktop ? <MobileNavigation /> : null}
    </div>
  );
}
