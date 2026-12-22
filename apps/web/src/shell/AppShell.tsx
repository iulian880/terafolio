import { useNamesHidden, toggleNames } from './discretion';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { NavLink, useLocation } from 'react-router';
import { hasRisk, useWaitingReplies } from '../features/portal/inbox';
import { fmtCount, t } from '../text/ro';
import { Icon } from '../ui/Icons';
import { pulse } from '../ui/haptics';
import { HOME_PATH, NAV_ITEMS } from './nav';
import { useMediaQuery } from './useMediaQuery';

const SIDEBAR_STORAGE_KEY = 'dc.sidebar';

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
    <span className="dc-nav-dot" data-risk={waiting.some(hasRisk) || undefined}>
      <span id={id} hidden>
        {fmtCount(waiting.length, 'răspuns de la pacienți', 'răspunsuri de la pacienți')}
      </span>
    </span>
  );
}
const DOT_ID = 'dc-nav-waiting';

function MobileNavigation() {
  const typing = useSyncExternalStore(subscribeKeyboard, keyboardCoversPage, () => false);
  if (typing) return null;
  return (
    <nav
      data-testid="mobile-bottom-nav"
      aria-label={t.nav.mobileNavLabel}
      className="dc-bottom-nav"
      data-glide="dock"
    >
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.id}
          to={item.to}
          className="dc-bottom-link"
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
      className={isDesktop ? 'dc-rail-lock dc-names' : 'dc-rail-icon-btn dc-names'}
      data-hidden={hidden}
      aria-label={namesText}
      title={namesText}
      onClick={() => {
        toggleNames();
        pulse();
      }}
    >
      <Icon name={hidden ? 'eyeOff' : 'eye'} className="dc-icon-sm" />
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
      ? 'dc-shell dc-shell-focus'
      : 'dc-shell dc-shell-mobile dc-shell-focus'
    : isDesktop
      ? 'dc-shell'
      : 'dc-shell dc-shell-mobile';

  const mainClass = focusMode
    ? 'dc-main dc-main-focus'
    : isDesktop
      ? 'dc-main'
      : 'dc-main dc-main-mobile';

  return (
    <div className={shellClass}>
      <a href="#main-content" className="dc-skip-link">
        {t.app.skipToContent}
      </a>

      {!focusMode && isDesktop ? (
        <aside data-testid="desktop-sidebar" data-collapsed={String(collapsed)} className="dc-rail">
          <div className="dc-rail-top">
            <div className="dc-rail-brand">
              <div className="dc-brand-id">
                <img
                  className="dc-brand-mark"
                  src="/icons/icon.svg"
                  width="32"
                  height="32"
                  alt=""
                />
                {!collapsed ? (
                  <div className="dc-brand-text">
                    <span className="dc-brand-name">{t.app.name}</span>
                    <span className="dc-brand-sub">{t.app.subtitle}</span>
                  </div>
                ) : null}
              </div>

              <AriaButton
                type="button"
                className="dc-rail-icon-btn"
                aria-expanded={!collapsed}
                aria-label={collapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
                onPress={toggleSidebar}
              >
                <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} className="dc-icon-sm" />
              </AriaButton>
            </div>

            <nav aria-label={t.nav.mainNavLabel} className="dc-rail-nav" data-glide="rail">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.id}
                  to={item.to}
                  className="dc-rail-link"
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
            <div className="dc-rail-footer">
              {namesButton}
              <AriaButton
                type="button"
                className="dc-rail-lock"
                aria-label={collapsed ? t.nav.lockNow : undefined}
                onPress={onLockNow}
              >
                <Icon name="lock" className="dc-icon-sm" />
                {!collapsed ? <span>{t.nav.lockNow}</span> : null}
              </AriaButton>
            </div>
          ) : null}
        </aside>
      ) : null}

      <div className="dc-shell-content">
        {!focusMode ? (
          isDesktop ? (
            headerExtra ? (
              <header className="dc-desktop-topbar">{headerExtra}</header>
            ) : null
          ) : (
            <header className="dc-mobile-header">
              <div className="dc-brand-id">
                <img
                  className="dc-brand-mark"
                  src="/icons/icon.svg"
                  width="32"
                  height="32"
                  alt=""
                />
                <span className="dc-brand-name">{t.app.name}</span>
              </div>

              <div className="dc-mobile-header-actions">
                {headerExtra}
                {onLockNow && namesButton}
                {onLockNow ? (
                  <AriaButton
                    type="button"
                    className="dc-rail-icon-btn"
                    aria-label={t.nav.lockNow}
                    onPress={onLockNow}
                  >
                    <Icon name="lock" className="dc-icon-sm" />
                  </AriaButton>
                ) : null}
              </div>
            </header>
          )
        ) : null}

        {banner ? <div className="dc-shell-banner">{banner}</div> : null}
        <main id="main-content" className={mainClass}>
          {children}
        </main>
      </div>

      {!focusMode && !isDesktop ? <MobileNavigation /> : null}
    </div>
  );
}
