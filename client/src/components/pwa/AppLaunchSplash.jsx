import React, { useEffect, useLayoutEffect, useState } from 'react';
import {
  shouldRenderSplashForBoot,
  markLaunchSplashShown,
  computeRemainingSplashMs,
} from '../../utils/displayMode';
import BrandLogo from '../ui/BrandLogo';
import './AppLaunchSplash.css';

const FULL_DURATION_MS = 1360;
const MIN_HANDOFF_VISIBLE_MS = 420;
const EXIT_TRANSITION_MS = 260;
const REDUCED_DURATION_MS = 200;

/**
 * Single centralized Map Ripple launch overlay for full page loads, browser reloads,
 * and installed standalone PWA launches. Hands off pixel-for-pixel from
 * `#sn-boot-splash` in index.html so the SkillNear mark stays stationary at
 * 50%/50% center with zero flash, zero double splash, and zero location UI.
 */
const AppLaunchSplash = ({ appType = 'CUSTOMER', onComplete }) => {
  const normalizedApp = String(appType || 'CUSTOMER').toUpperCase();
  const [phase, setPhase] = useState(() =>
    shouldRenderSplashForBoot(normalizedApp) ? 'visible' : 'hidden'
  );

  // Remove the inline HTML boot frame on the exact commit where .sn-splash paints
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    if (phase === 'hidden') return;
    const bootEl = document.getElementById('sn-boot-splash');
    if (bootEl && bootEl.parentNode) {
      bootEl.parentNode.removeChild(bootEl);
    }
    delete document.documentElement.dataset.snSplash;
  }, [phase]);

  useEffect(() => {
    if (phase === 'hidden') return undefined;

    markLaunchSplashShown(normalizedApp);
    if (typeof window !== 'undefined' && window.__SN_BOOT_ACTIVE_APP__ === normalizedApp) {
      // Delay clearing until after unmount so StrictMode dev double-effect stays synchronized
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    const bootTimeMs =
      typeof window !== 'undefined' ? Number(window.__SN_BOOT_TIME__ || 0) : 0;

    const holdMs = prefersReduced
      ? REDUCED_DURATION_MS
      : computeRemainingSplashMs({
          bootTimeMs,
          nowMs: Date.now(),
          targetDurationMs: FULL_DURATION_MS,
          minVisibleMs: MIN_HANDOFF_VISIBLE_MS,
        });
    const fadeMs = prefersReduced ? 150 : EXIT_TRANSITION_MS;

    const exitTimer = window.setTimeout(() => {
      setPhase('exiting');
    }, holdMs);

    const unmountTimer = window.setTimeout(() => {
      if (typeof window !== 'undefined' && window.__SN_BOOT_ACTIVE_APP__ === normalizedApp) {
        delete window.__SN_BOOT_ACTIVE_APP__;
      }
      setPhase('hidden');
      onComplete?.();
    }, holdMs + fadeMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(unmountTimer);
    };
    // Run exactly once on cold mount; phase updates must not reschedule timers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase === 'hidden') return null;

  const isProvider = normalizedApp === 'PROVIDER';

  return (
    <div
      className={`sn-splash${phase === 'exiting' ? ' is-exiting' : ''}`}
      aria-hidden="true"
      data-app-splash={isProvider ? 'provider' : 'customer'}
    >
      {/* Purely abstract monochrome street-map pattern — no real locations, labels, or APIs */}
      <div className="sn-splash__map-wrap">
        <svg
          className="sn-splash__map-svg"
          viewBox="0 0 800 800"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          <g fill="#f4f4f5">
            <rect x="64" y="88" width="96" height="72" rx="8" />
            <rect x="184" y="76" width="110" height="84" rx="8" />
            <rect x="320" y="96" width="92" height="64" rx="8" />
            <rect x="444" y="82" width="124" height="78" rx="8" />
            <rect x="598" y="92" width="118" height="68" rx="8" />
            <rect x="78" y="196" width="84" height="106" rx="8" />
            <rect x="190" y="192" width="102" height="96" rx="8" />
            <rect x="324" y="194" width="104" height="74" rx="8" />
            <rect x="458" y="190" width="96" height="108" rx="8" />
            <rect x="582" y="194" width="134" height="94" rx="8" />
            <rect x="66" y="330" width="112" height="88" rx="8" />
            <rect x="204" y="324" width="86" height="98" rx="8" />
            <rect x="476" y="332" width="108" height="84" rx="8" />
            <rect x="608" y="326" width="104" height="96" rx="8" />
            <rect x="74" y="454" width="104" height="92" rx="8" />
            <rect x="206" y="456" width="96" height="102" rx="8" />
            <rect x="330" y="468" width="118" height="76" rx="8" />
            <rect x="476" y="452" width="104" height="104" rx="8" />
            <rect x="606" y="458" width="118" height="88" rx="8" />
            <rect x="86" y="578" width="94" height="86" rx="8" />
            <rect x="210" y="588" width="112" height="74" rx="8" />
            <rect x="348" y="576" width="98" height="88" rx="8" />
            <rect x="474" y="584" width="116" height="80" rx="8" />
            <rect x="614" y="576" width="98" height="92" rx="8" />
          </g>
          <g stroke="#e4e4e7" strokeWidth="5" strokeLinecap="round">
            <path d="M0 174 H800" />
            <path d="M0 310 H800" />
            <path d="M0 434 H800" />
            <path d="M0 562 H800" />
            <path d="M174 0 V800" />
            <path d="M308 0 V800" />
            <path d="M446 0 V800" />
            <path d="M588 0 V800" />
          </g>
          <g stroke="#d4d4d8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M-20 264 C160 250, 260 368, 400 398 C530 426, 650 316, 820 302" />
            <path d="M236 -20 C248 160, 344 260, 400 400 C456 540, 528 634, 540 820" />
          </g>
          <g stroke="#ebebee" strokeWidth="2.5" strokeLinecap="round">
            <path d="M60 80 L280 280" />
            <path d="M740 120 L520 310" />
            <path d="M110 640 L310 470" />
            <path d="M700 660 L500 490" />
            <circle cx="400" cy="400" r="92" />
          </g>
        </svg>
      </div>

      {/* Logo marker stays dead-center (50% / 50%) matching #sn-boot-splash and OS splash */}
      <div className="sn-splash__marker-stage">
        <span className="sn-splash__ripple sn-splash__ripple--1" />
        <span className="sn-splash__ripple sn-splash__ripple--2" />
        <span className="sn-splash__ripple sn-splash__ripple--3" />
        <BrandLogo
          size={156}
          alt="SkillNear"
          className="sn-splash__logo"
          decoding="sync"
          fetchPriority="high"
        />
        <div className="sn-splash__wordmark-wrap">
          <p className="sn-splash__wordmark">SkillNear</p>
          {isProvider && <p className="sn-splash__subtitle">Provider</p>}
        </div>
      </div>
    </div>
  );
};

export default AppLaunchSplash;
