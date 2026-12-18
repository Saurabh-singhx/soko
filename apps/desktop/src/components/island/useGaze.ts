import { useEffect, useRef, useState } from 'react';
import type { AgentActivityStatus, CliAgentId, MascotMood } from '../../types/index.ts';

// Offsets use the visor's 44-unit viewBox. Apertures are fractions of the
// open height. A slower spring on the head lets the eyes lead each turn.
function look(x = 0, y = 0, tilt = 0, left = 1, right = left) {
  return { x, y, tilt, left, right };
}
type Gaze = ReturnType<typeof look>;
const center = look();
const range = (low: number, high: number) => low + Math.random() * (high - low);

function follow(x: number, y: number, radius: number) {
  const near = Math.max(0, 1 - Math.hypot(x, y) / (radius * 1.5));
  const horizontal = Math.tanh(x / (radius * 2.7));
  const vertical = Math.tanh(y / (radius * 1.7));
  // Keep diagonals inside the round visor even when looking far down the Hub.
  return look(
    horizontal * (3.35 - 0.7 * Math.abs(vertical)),
    vertical * 2.1,
    horizontal * 3.6 - near * 3,
    1 + near * 0.13,
    1 - near * 0.09,
  );
}

type Attention = MascotMood | 'sleep' | 'drag' | 'music' | 'waiting';
type Beat = [target: Gaze, holdMs: number];

// A brief correction followed by a longer fixation gives the eyes time to
// settle between glances. A zero hold leaves a pose in place until interrupted.
function sequence(state: Attention, agent?: CliAgentId): Beat[] {
  switch (state) {
    case 'alert':
      return [
        [look(0, -0.6, -2, 1.13), 210],
        [look(2.9, -0.65, 3), 520],
        [look(1.4, 0.7, 2, 0.92), 225],
        [look(3, 0.7, 3, 0.92), 730],
        [look(0.6, 0, -4, 1.04, 0.69), 950],
        [look(1.6, 0.15, 1), 2600],
      ];
    case 'working': {
      const pace = agent === 'codex' ? 0.84 : agent === 'claude' ? 1.2 : 1;
      return [
        [look(0.45, -0.4, 0, 0.92), 480 * pace],
        [look(2.8, -0.45, 2, 0.9), 380 * pace],
        [look(1, 0.65, 1, 0.84), 280 * pace],
        [look(2.5, 0.6, 2, 0.84), range(530, 960) * pace],
        [look(-0.35, 0, -1, 1), range(860, 1580)],
      ];
    }
    case 'thinking':
      return [
        [look(-1.8, -1.65, -4, 1.04, 0.76), range(1050, 2100)],
        [look(-1.45, -1.45, -3, 1.05, 0.8), 420],
        [look(2.3, 0, 2, 0.94), range(1100, 2200)],
      ];
    case 'waiting':
      return [
        [look(2.7, 0.2, 3), 980],
        [look(0, -0.25, -5, 1.1, 0.81), 1350],
        [center, range(1800, 3100)],
      ];
    case 'searching':
      return [
        [look(-2.6, 0, -2, 0.87), 850],
        [look(2.6, 0, 2, 0.9), 1050],
        [center, 1450],
      ];
    case 'idle': {
      const side = Math.random() < 0.38 ? -1 : 1;
      const choice = Math.random();
      const glance =
        choice < 0.25
          ? look(side * 1.65, -1.4, side * 3, 1.04)
          : choice < 0.48
            ? look(side, -0.1, side * 4.5, side < 0 ? 0.65 : 1.03, side > 0 ? 0.65 : 1.03)
            : look(side * 2.6, range(-0.65, 0.8), side * 1.8);
      return [
        [center, range(1200, 2900)],
        [glance, range(350, 760)],
        [{ ...glance, x: glance.x * 0.84, y: glance.y + 0.18 }, range(400, 1050)],
        [look(0, 0.2, 0, choice > 0.85 ? 0.78 : 1), range(680, 1550)],
      ];
    }
    case 'drag':
      return [[look(0, -1.4, 2, 1.12), 0]];
    case 'happy':
      return [
        [look(0, -0.7, -4), 350],
        [look(0, 0, 2), 720],
        [center, 0],
      ];
    case 'sleep':
      return [[look(0, 0, 4), 0]];
    default:
      return [[center, 0]];
  }
}

interface GazeOptions {
  mood: MascotMood;
  notificationKey?: string | number;
  activeAgent?: CliAgentId;
  status?: AgentActivityStatus['status'];
  isDragging: boolean;
  isMusicPlaying: boolean;
  isIdleMascotOnly: boolean;
  enableCursorTracking?: boolean;
}

function trackingPreference() {
  try {
    return localStorage.getItem('soko_cursor_tracking') !== 'false';
  } catch {
    return true;
  }
}

function attentionFor({ isIdleMascotOnly, isDragging, mood, status, isMusicPlaying }: GazeOptions): Attention {
  if (isIdleMascotOnly) return 'sleep';
  if (isDragging) return 'drag';
  if (mood === 'alert' || mood === 'error' || mood === 'happy') return mood;
  if (status === 'working' || status === 'thinking' || status === 'waiting') return status;
  return isMusicPlaying && mood === 'idle' ? 'music' : mood;
}

export function useGaze(options: GazeOptions) {
  const { notificationKey, activeAgent, enableCursorTracking } = options;
  const ref = useRef<HTMLDivElement>(null);
  const [tracking, setTracking] = useState(trackingPreference);
  const [motion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)'));
  const [animate, setAnimate] = useState(() => !motion.matches && !document.hidden);
  const [resting, setResting] = useState(false);
  const [pointer, setPointer] = useState<Gaze | null>(null);
  const [pose, setPose] = useState(center);
  const [blinking, setBlinking] = useState(false);
  const [ear, setEar] = useState<'left' | 'right' | 'both' | null>(null);
  const [taps, setTaps] = useState(0);

  useEffect(() => {
    const update = () => setTracking(trackingPreference());
    const storage = (event: StorageEvent) => {
      if (event.key === 'soko_cursor_tracking' || event.key === null) update();
    };
    const visibility = () => setAnimate(!motion.matches && !document.hidden);
    window.addEventListener('storage', storage);
    window.addEventListener('soko:cursor-tracking-changed', update);
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', visibility);
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener('soko:cursor-tracking-changed', update);
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', visibility);
    };
  }, [motion]);

  const state = attentionFor(options);
  const canTrack = animate && (enableCursorTracking ?? tracking) && state === 'idle';
  useEffect(() => {
    if (!canTrack) {
      setPointer(null);
      return;
    }
    let frame = 0;
    let release: ReturnType<typeof setTimeout>;
    let x = 0,
      y = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      clearTimeout(release);
      setPointer(null);
    };
    const move = (event: PointerEvent) => {
      x = event.clientX;
      y = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = ref.current?.getBoundingClientRect();
        if (!box?.width) return;
        setPointer(follow(x - box.left - box.width / 2, y - box.top - box.height / 2, box.width / 2));
        clearTimeout(release);
        release = setTimeout(stop, 2400);
      });
    };
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('mouseleave', stop);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('pointermove', move);
      document.removeEventListener('mouseleave', stop);
      window.removeEventListener('blur', stop);
    };
  }, [canTrack]);

  const following = canTrack && pointer !== null;
  useEffect(() => {
    if (state !== 'idle' || following) {
      setResting(false);
      return;
    }
    let nap: ReturnType<typeof setTimeout>;
    const wake = () => {
      clearTimeout(nap);
      setResting(false);
      nap = setTimeout(() => setResting(true), 300000);
    };
    wake();
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(nap);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [state, following]);

  const attention = resting && state === 'idle' && !following ? 'sleep' : state;
  useEffect(() => {
    if (!animate || following) {
      setPose(center);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let beats = sequence(attention, activeAgent);
    const play = () => {
      if (!beats.length) {
        // Startle once per arrival, then keep reading the message.
        beats = attention === 'alert' ? sequence('working') : sequence(attention, activeAgent);
      }
      const [target, hold] = beats.shift()!;
      setPose(target);
      if (hold) timer = setTimeout(play, hold);
    };
    play();
    return () => clearTimeout(timer);
  }, [animate, attention, activeAgent, notificationKey, following]);

  // Close quickly, reopen more slowly. Keep a single pending timer per
  // expression so an old double blink can't interrupt the next reaction.
  useEffect(() => {
    setBlinking(false);
    setEar(null);
    if (!animate || attention === 'sleep' || attention === 'music') return;
    let blinkTimer: ReturnType<typeof setTimeout>;
    let earTimer: ReturnType<typeof setTimeout>;
    const blink = (again: boolean) => {
      setBlinking(true);
      blinkTimer = setTimeout(() => {
        setBlinking(false);
        blinkTimer = again
          ? setTimeout(() => blink(false), 175)
          : setTimeout(() => blink(Math.random() < 0.12), range(2600, 5500));
      }, 82);
    };
    const twitch = (both: boolean) => {
      setEar(both ? 'both' : Math.random() < 0.5 ? 'left' : 'right');
      earTimer = setTimeout(() => {
        setEar(null);
        earTimer = setTimeout(() => twitch(false), range(5200, 9300));
      }, 280);
    };
    blinkTimer = setTimeout(() => blink(false), range(1650, 3800));
    if (attention === 'alert' || attention === 'happy' || attention === 'drag') twitch(true);
    else earTimer = setTimeout(() => twitch(false), range(3700, 7400));
    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(earTimer);
    };
  }, [animate, attention, notificationKey, taps]);

  return {
    ref,
    attention,
    animate,
    blinking,
    ear,
    following,
    gaze: following ? pointer : pose,
    spin: taps * 360,
    tap: () => {
      if (animate) setTaps((count) => count + 1);
    },
  };
}
