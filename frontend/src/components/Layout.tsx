import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useT, type TKey } from '@/i18n';
import type { Lang, TransLang } from '@/lib/types';
import { useAuth } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { useTimer } from '@/hooks/studyTimer';
import { clock } from '@/lib/format';
import { SpeechNotice, VoiceSettings } from './AudioButton';
import { ZoomControls } from './Zoom';
import { PORTABLE } from '@/lib/portable';
import { useAudioFixes } from '@/lib/audioFixes';
import { useWordFixes } from '@/lib/wordFixes';
import { Icon, IconText } from '@/components/Icon';

const UI_LANGS: Lang[] = ['ja', 'en', 'ru', 'uz'];
const TR_LANGS: TransLang[] = ['en', 'ru', 'uz'];
const NAV: [string, TKey][] = [
  ['/levels', 'nav.levels'], ['/study/grammar', 'nav.grammar'], ['/study/reading', 'nav.reading'],
  ['/study/listening', 'nav.listening'], ['/tests', 'nav.tests'], ['/library', 'nav.library'], ['/review', 'nav.review'],
  ['/stats', 'nav.stats'],
];

export function LangControls({ vertical = false }: { vertical?: boolean }) {
  const t = useT();
  const { uiLang, transLang, set } = useSettings();
  const updatePrefs = useAuth((s) => s.updatePrefs);
  const ui = (
    <select className="select inline small" title={t('settings.uiLang')} aria-label={t('settings.uiLang')} value={uiLang}
      onChange={(e) => { set({ uiLang: e.target.value as Lang }); updatePrefs({ ui_lang: e.target.value as Lang }).catch(() => {}); }}>
      {UI_LANGS.map((l) => <option key={l} value={l}>{t(`lang.${l}`)}</option>)}
    </select>
  );
  const tr = (
    <select className="select inline small" title={t('settings.transHint')} aria-label={t('settings.transLang')} value={transLang}
      onChange={(e) => { set({ transLang: e.target.value as TransLang }); updatePrefs({ trans_lang: e.target.value as TransLang }).catch(() => {}); }}>
      {TR_LANGS.map((l) => <option key={l} value={l}>文A {t(`lang.${l}`)}</option>)}
    </select>
  );
  if (!vertical) return <div className="row" style={{ gap: 6 }}>{ui}{tr}</div>;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="stack small" style={{ gap: 4 }}>{t('settings.uiScale')}<UiScale /></div>
      <VoiceSettings />
      <label className="stack small" style={{ gap: 4 }}>{t('settings.uiLang')}{ui}</label>
      <label className="stack small" style={{ gap: 4 }}>{t('settings.transLang')}{tr}
        <span className="muted" style={{ fontSize: 12 }}>{t('settings.transHint')}</span></label>
    </div>
  );
}

/** Size of the page content (text, cards, tables) — 100 % by default, like the zoom of a picture. */
function UiScale() {
  const uiScale = useSettings((s) => s.uiScale);
  const set = useSettings((s) => s.set);
  return <ZoomControls zoom={uiScale} setZoom={(z) => set({ uiScale: Math.min(1.5, Math.max(0.75, z)) })} min={0.75} max={1.5} />;
}

/** Button with a small dropdown panel; closes on outside click, Escape or navigation. */
function Dropdown({ label, title, children, align = 'right' }: { label: ReactNode; title: string; children: ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="dropdown" ref={ref}>
      <button className="btn ghost sm" title={title} aria-label={title} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{label}</button>
      {open && <div className={`dropdown-panel ${align}`} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>{children}</div>}
    </div>
  );
}

/** ⏱ in the top bar: study time of this visit, its state, Start/Pause and the mode. Blinks when the manual mode waits for Start. */
function TimerClock() {
  const t = useT();
  const timer = useTimer();
  const { timerMode, set } = useSettings();
  const signedIn = !!useAuth((s) => s.user);
  if (!signedIn && !PORTABLE) return null; // guests are counted only in the portable copy
  const manual = timerMode === 'manual';
  const waiting = manual && !timer.running && timer.state !== 'off';
  const text = { counting: 'tc.counting', idle: 'tc.idle', stopped: 'tc.stopped', off: 'tc.off' }[timer.state] as TKey;
  return (
    <Dropdown title={`${t('tc.title')}: ${t(text)}`}
      label={<span className={`timer-chip ${timer.state} ${waiting ? 'waiting' : ''}`}><Icon n="timer" />{timer.totalSeconds > 0 && <span className="timer-time"> {clock(timer.totalSeconds)}</span>}</span>}>
      <div className="stack" style={{ gap: 8, minWidth: 250, maxWidth: 300 }}>
        <div className="dropdown-head"><b>{t('tc.title')}</b><span className="small muted"><IconText text={t(text)} /></span></div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small muted">{t('tc.session')}</span><b style={{ fontSize: 18 }}>{clock(timer.totalSeconds)}</b>
        </div>
        {manual && (
          <button className={`btn ${timer.running ? '' : 'primary'}`} onClick={() => timer.setRunning(!timer.running)}>
            <IconText text={timer.running ? t('tc.pause') : t('tc.start')} />
          </button>
        )}
        <div className="small muted">{t('tc.mode')}</div>
        {(['auto', 'manual'] as const).map((m) => (
          <label key={m} className="row small" style={{ gap: 6, alignItems: 'flex-start', flexWrap: 'nowrap', cursor: 'pointer' }}>
            <input type="radio" name="timer-mode" checked={timerMode === m} onChange={() => { set({ timerMode: m }); timer.setRunning(false); }} />
            <span><IconText text={t(m === 'auto' ? 'tc.auto' : 'tc.manual')} /></span>
          </label>
        ))}
        <div className="small muted">{t('tc.hint')}</div>
      </div>
    </Dropdown>
  );
}

export function Layout() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const { theme, uiLang, transLang, uiScale, set } = useSettings();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const loc = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const brandRef = useRef<HTMLAnchorElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [loc.pathname]);
  // close the mobile menu on a click outside the header or on Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!headerRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  // Collapse the menu into ☰ only when the links really do not fit (label widths differ per language).
  useLayoutEffect(() => {
    const check = () => {
      const inner = innerRef.current, nav = measureRef.current, right = rightRef.current, brand = brandRef.current;
      if (!inner || !nav || !right || !brand) return;
      const cs = getComputedStyle(inner);
      const free = inner.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const gap = parseFloat(cs.columnGap) || 16;
      setCompact(brand.offsetWidth + nav.scrollWidth + right.offsetWidth + gap * 3 + 8 > free);
    };
    check();
    const ro = new ResizeObserver(check);
    [innerRef, rightRef, measureRef].forEach((r) => r.current && ro.observe(r.current));
    window.addEventListener('resize', check);
    document.fonts?.ready.then(check).catch(() => {});
    return () => { ro.disconnect(); window.removeEventListener('resize', check); };
  }, [uiLang, user?.name]);
  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    if (theme === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);
  useEffect(() => { document.documentElement.lang = uiLang; }, [uiLang]);
  useEffect(() => { void useAudioFixes.getState().load(); void useWordFixes.getState().load(!!user); }, [user?.id]); // corrections: for everyone + one's own
  useEffect(() => { document.documentElement.style.setProperty('--ui-zoom', String(uiScale || 1)); }, [uiScale]);

  const links = NAV.map(([to, key]) => <NavLink key={to} to={to}>{t(key)}</NavLink>);
  return (
    <div className="shell">
      <header className={`topbar ${compact ? 'compact' : ''}`} ref={headerRef}>
        <div className="topbar-inner" ref={innerRef}>
          <button className="btn ghost icon menu-btn" onClick={() => setOpen((o) => !o)} aria-label="menu" aria-expanded={open}>
            {open ? <Icon n="close" /> : <Icon n="menu" />}
          </button>
          <Link to="/" className="brand" ref={brandRef}><span className="brand-mark">日</span><span className="brand-name">{t('app.name')}</span></Link>
          <nav className={`nav ${open ? 'open' : ''}`}>{links}</nav>
          {/* invisible copy of the links, used only to measure how wide the full menu is */}
          <div className="nav nav-measure" ref={measureRef} aria-hidden>{NAV.map(([to, key]) => <a key={to}>{t(key)}</a>)}</div>
          <div className="spacer" />
          <div className="top-actions" ref={rightRef}>
            <TimerClock />
            <NavLink to="/search" className="btn ghost icon" title={t('nav.search')} aria-label={t('nav.search')}><Icon n="search" /></NavLink>
            <button className="btn ghost icon" title={t('settings.theme')} aria-label={t('settings.theme')}
              onClick={() => set({ theme: isDark ? 'light' : 'dark' })}>{isDark ? <Icon n="sun" /> : <Icon n="moon" />}</button>
            <Dropdown title={`${t('settings.uiLang')} / ${t('settings.transLang')}`}
              label={<span className="lang-badge"><Icon n="globe" /> {uiLang.toUpperCase()}<span className="muted"> · 文A {transLang.toUpperCase()}</span></span>}>
              <LangControls vertical />
            </Dropdown>
            {user ? (
              <Dropdown title={t('nav.profile')} label={<span className="user-badge"><Icon n="user" /> <span className="user-name">{user.name}</span> ▾</span>}>
                <div className="stack" style={{ gap: 2 }}>
                  <div className="dropdown-head"><b>{user.name}</b><span className="small muted">{user.email} · {t(`role.${user.role}` as TKey)}</span></div>
                  <Link className="dropdown-item" to="/profile"><Icon n="user" /> {t('nav.profile')}</Link>
                  <Link className="dropdown-item" to="/stats"><Icon n="timer" /> {t('nav.stats')}</Link>
                  <Link className="dropdown-item" to="/import"><Icon n="download" /> {t('imp.import')}</Link>
                  <Link className="dropdown-item" to="/recordings"><Icon n="mic" /> {t('rec.title')}</Link>
                  <Link className="dropdown-item" to="/fixes"><Icon n="wrench" /> {t('af.page')}</Link>
                  {(user.role === 'teacher' || user.role === 'admin') && <Link className="dropdown-item" to="/teacher"><Icon n="teacher" /> {t('nav.teacher')}</Link>}
                  {user.role === 'admin' && <Link className="dropdown-item" to="/admin"><Icon n="wrench" /> {t('nav.admin')}</Link>}
                  <button className="dropdown-item" onClick={logout}>↩ {t('nav.logout')}</button>
                </div>
              </Dropdown>
            ) : (
              <Link to="/login" className="btn primary sm">{t('nav.login')}</Link>
            )}
          </div>
        </div>
      </header>
      <main className="page"><Outlet /></main>
      <SpeechNotice />
      <footer className="footer">
        <div className="footer-inner">
          <span>© Nihongo</span>
          <Link to="/guide">{t('nav.guide')}</Link>
          <Link to="/method">{t('lib.method')}</Link>
          <Link to="/sources">{t('nav.sources')}</Link>
          <Link to="/profile">{t('nav.profile')}</Link>
        </div>
      </footer>
    </div>
  );
}
