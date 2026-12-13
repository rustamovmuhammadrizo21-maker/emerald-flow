import { memo, useEffect, useMemo, useState } from 'react';
import Particles, { initParticlesEngine } from '@tsparticles/react';
import type { ISourceOptions } from '@tsparticles/engine';
import { loadSlim } from '@tsparticles/slim';

let enginePromise: Promise<void> | null = null;

function cssRgb(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  const [r, g, b] = v.split(/\s+/).map(Number);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Subtle emerald particle network + geometric grid. Purely decorative:
 * pointer-events are disabled so it never intercepts clicks, and it is
 * skipped entirely for reduced-motion users.
 */
function ParticleBackgroundImpl({ enabled, dark }: { enabled: boolean; dark: boolean }) {
  const [ready, setReady] = useState(false);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 768px)').matches);
  const reduce = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  useEffect(() => {
    if (!enabled || reduce) return;
    enginePromise ??= initParticlesEngine(async (engine) => {
      await loadSlim(engine);
    });
    enginePromise.then(() => setReady(true));
  }, [enabled, reduce]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const fn = () => setMobile(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const options = useMemo<ISourceOptions>(() => {
    const color = cssRgb('--emerald', '#07875B');
    return {
      fullScreen: { enable: false },
      background: { color: { value: 'transparent' } },
      fpsLimit: 45,
      detectRetina: true,
      pauseOnBlur: true,
      pauseOnOutsideViewport: true,
      particles: {
        number: { value: mobile ? 22 : 58, density: { enable: true, width: 1400, height: 900 } },
        color: { value: color },
        opacity: { value: { min: 0.18, max: dark ? 0.4 : 0.32 } },
        size: { value: { min: 1, max: 2.4 } },
        links: { enable: true, distance: mobile ? 110 : 150, color, opacity: dark ? 0.14 : 0.1, width: 0.6 },
        move: { enable: true, speed: 0.35, direction: 'none', outModes: { default: 'out' }, random: true },
      },
      interactivity: {
        detectsOn: 'window',
        events: { onHover: { enable: !mobile, mode: 'grab' }, resize: { enable: true } },
        modes: { grab: { distance: 160, links: { opacity: 0.22 } } },
      },
    };
  }, [mobile, dark]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="grid-pattern absolute inset-0" />
      <div className="absolute -top-40 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-mint/40 blur-3xl dark:bg-mint/20" />
      {enabled && !reduce && ready && <Particles id="ef-particles" className="absolute inset-0" options={options} />}
    </div>
  );
}

export const ParticleBackground = memo(ParticleBackgroundImpl);
