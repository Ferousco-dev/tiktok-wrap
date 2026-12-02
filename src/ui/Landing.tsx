import { HugeiconsIcon } from '@hugeicons/react';
import { Alert02Icon, ArrowRight01Icon, Loading03Icon, TiktokIcon, Upload04Icon } from '@hugeicons/core-free-icons';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { appConfig } from '../config/env';
import { useScrollback } from '../app/useScrollback';
import { beginLogin, clearProfile, exchangeCode, loadProfile, readCallback, saveProfile, type TikTokProfile } from '../app/tiktok-auth';
import type { Chapter } from '../engine/story/build';

interface FanCard {
  n: string;
  big: ReactNode;
  small: string;
}

const EXAMPLE: FanCard[] = [
  { n: '01', big: <>Your <em>2026</em></>, small: '18,492 videos in your watch history' },
  { n: '03', big: '11 PM', small: 'was your hour. Mondays were the worst.' },
  { n: '04', big: <>The Midnight <em>Explorer</em></>, small: 'Your personality, with the receipts' },
  { n: '08', big: '"jollof"', small: 'You searched it 22 times' },
  { n: '15', big: <>Your year, <em>rewound.</em></>, small: 'Save it. Post it. Run it back.' },
];

const POSE = [
  { r: -18, x: -46 },
  { r: -9, x: -22 },
  { r: 0, x: 0 },
  { r: 9, x: 22 },
  { r: 18, x: 46 },
];

function fromChapters(chapters: Chapter[]): FanCard[] {
  const picks = chapters.filter((c) => c.id !== 'final-card').slice(0, 4);
  const last = chapters.at(-1);
  return [...picks, ...(last ? [last] : [])].map((c) => ({
    n: String(chapters.indexOf(c) + 1).padStart(2, '0'),
    big: c.caption.headline,
    small: c.caption.body,
  }));
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect x="6" y="5" width="14" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" transform="rotate(-14 13 16)" />
      <rect x="9" y="5" width="14" height="22" rx="3" fill="#fff" stroke="currentColor" strokeWidth="1.6" transform="rotate(-4 16 16)" />
      <rect x="12" y="5" width="14" height="22" rx="3" fill="currentColor" transform="rotate(8 19 16)" />
      <path d="M22.4 13.2l-3.2 2.4 3.2 2.4zM19 13.2l-3.2 2.4 3.2 2.4z" fill="#fafaf7" transform="rotate(8 19 16)" />
    </svg>
  );
}

function Icon({ icon, className }: { icon: typeof TiktokIcon; className?: string }) {
  return <HugeiconsIcon icon={icon} size={20} strokeWidth={1.8} className={className} aria-hidden="true" />;
}

function Fan({ cards, real }: { cards: FanCard[]; real: boolean }) {
  return (
    <div className="fan" aria-hidden={!real}>
      {!real && <span className="fan-note">example cards</span>}
      {cards.map((c, i) => {
        const pose = POSE[i] ?? POSE[2]!;
        const style = { '--r': `${pose.r}deg`, '--x': pose.x, '--d': `${i * 70}ms` } as CSSProperties;
        return (
          <div key={`${c.n}-${i}`} className={`card${i % 2 === 0 ? ' dark' : ''}${real ? ' real' : ''}`} style={style}>
            <span className="n">{c.n}</span>
            <div className="big">{c.big}</div>
            <p className="small">{c.small}</p>
          </div>
        );
      })}
    </div>
  );
}

export function Landing() {
  const config = appConfig();
  const state = useScrollback();
  const { session } = state;
  const fileInput = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<TikTokProfile | null>(() => loadProfile());
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const cb = readCallback(location.href);
    if (cb.kind === 'none') return;
    history.replaceState(null, '', location.pathname);
    if (cb.kind === 'error') return setAuthError(cb.message);
    if (!config.tiktok) return;
    setAuthBusy(true);
    exchangeCode(cb.code, config.tiktok.redirectUri)
      .then((p) => {
        saveProfile(p);
        setProfile(p);
      })
      .catch((e: Error) => setAuthError(e.message))
      .finally(() => setAuthBusy(false));
  }, [config.tiktok]);

  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const enter = (e: DragEvent) => has(e) && (e.preventDefault(), (depth += 1), setDragging(true));
    const over = (e: DragEvent) => has(e) && e.preventDefault();
    const leave = () => (depth = Math.max(0, depth - 1)) === 0 && setDragging(false);
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file) void session.load(file);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragover', over);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragover', over);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, [session]);

  const pickFile = () => fileInput.current?.click();
  const signOut = () => {
    clearProfile();
    setProfile(null);
  };

  const ready = state.status === 'ready' ? state : null;
  const year = ready?.year;
  const cards = ready ? fromChapters(ready.result.chapters) : EXAMPLE;
  const askToSignIn = state.status === 'idle' && !!config.tiktok && !profile;

  return (
    <div className="page">
      <header className="top">
        <a className="wordmark" href="/" aria-label="Scrollback home">
          <Mark />
          scrollback
        </a>
        <a className="top-link" href="/privacy.html">Privacy</a>
      </header>

      <main className="hero">
        <div className="copy">
          {ready ? (
            <h1>
              Your {year ?? 'TikTok'} is <em>ready.</em>
            </h1>
          ) : (
            <h1>
              Your TikTok year, <em>rewound.</em>
            </h1>
          )}

          <p className="lede">
            {ready ? (
              <>
                <strong>{ready.result.chapters.length} slides</strong>, built from your own data. The full story player is on its way.
              </>
            ) : (
              <>
                Bring your TikTok data and get your year back as stories. <strong>Your file never leaves this tab.</strong>
              </>
            )}
          </p>

          <div className="actions">
            {profile && state.status !== 'ready' && (
              <span className="signed-in">
                {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <span className="avatar">{profile.displayName[0]}</span>}
                Hi <b>{profile.displayName}</b>.{' '}
                <button className="text-btn" type="button" onClick={signOut}>
                  Sign out
                </button>
              </span>
            )}

            {state.status === 'processing' ? (
              <>
                <button className="btn" type="button" aria-busy="true" disabled>
                  <Icon icon={Loading03Icon} className="spin" />
                  Reading your year
                </button>
                <p className="status" aria-live="polite">
                  {state.steps.at(-1)?.detail ?? `Opening ${state.fileName}`}
                </p>
                <button className="text-btn" type="button" onClick={() => session.cancel()}>
                  Cancel
                </button>
              </>
            ) : ready ? (
              <>
                <button className="btn" type="button" onClick={() => session.reset()}>
                  Start over
                  <Icon icon={ArrowRight01Icon} className="arrow" />
                </button>
                {ready.result.aiError && <p className="status">AI writing was unavailable, so the slides use plain text.</p>}
              </>
            ) : askToSignIn ? (
              <>
                <button className="btn" type="button" onClick={() => config.tiktok && beginLogin(config.tiktok)} aria-busy={authBusy}>
                  <Icon icon={authBusy ? Loading03Icon : TiktokIcon} className={authBusy ? 'spin' : undefined} />
                  Continue with TikTok
                </button>
                <button className="text-btn" type="button" onClick={pickFile}>
                  or upload your TikTok data
                </button>
              </>
            ) : (
              <>
                <button className="btn" type="button" onClick={pickFile}>
                  <Icon icon={Upload04Icon} />
                  Upload your TikTok data
                </button>
                <p className="hint">
                  In TikTok: <b>Settings › Account › Download your data</b>, pick JSON.
                </p>
              </>
            )}

            {(state.status === 'error' || authError) && (
              <p className="alert" role="alert">
                <Icon icon={Alert02Icon} />
                {state.status === 'error' ? state.error.message : authError}
              </p>
            )}
          </div>

          <input
            ref={fileInput}
            className="sr-only"
            type="file"
            accept=".zip,.json,application/zip,application/json"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void session.load(file);
            }}
          />
        </div>

        <Fan cards={cards} real={!!ready} />
      </main>

      <footer className="foot">
        <span>Unofficial. Not affiliated with TikTok.</span>
        <span className="made">Open source, MIT</span>
      </footer>

      {dragging && <div className="drop">Drop it here.</div>}
    </div>
  );
}
