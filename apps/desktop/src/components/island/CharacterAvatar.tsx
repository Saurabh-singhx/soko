import React, { useEffect, useState, useRef, useId } from 'react';
import { useGaze } from './useGaze.ts';
import { motion } from 'framer-motion';
import { MascotMood, ConnectionStatus, CliAgentId, AgentActivityStatus } from '../../types/index.ts';

interface CharacterAvatarProps {
  mood: MascotMood;
  size?: number;
  notificationKey?: string | number;
  isMusicPlaying?: boolean;
  isIdleMascotOnly?: boolean;
  enableCursorTracking?: boolean;
  connectionStatus?: ConnectionStatus;
  activeAgent?: CliAgentId;
  agentStatus?: AgentActivityStatus | null;
  isDragging?: boolean;
  isHovered?: boolean;
  isCharging?: boolean;
  isOnline?: boolean;
  isMultiSession?: boolean;
  gitAction?: 'commit' | 'push' | null;
}

// The blink pivot sits below center so the upper lid travels farther.
// Keeping the pupil and catchlight inside this group closes them together.
function Eye({
  side,
  openness,
  x,
  y,
  blinking,
  color,
  animate,
}: {
  side: -1 | 1;
  openness: number;
  x: number;
  y: number;
  blinking: boolean;
  color: string;
  animate: boolean;
}) {
  const cx = 22 + side * 6;
  const away = Math.max(0, (x * side) / 3.35);
  const height = blinking ? 0.105 : openness;
  return (
    <g
      style={{
        transformOrigin: cx + 'px 24px',
        transform:
          'scale(' + (1 - away * 0.115) + ', ' + height + ') rotate(' + side * (openness - 1) * 13 + 'deg)',
        transition: !animate
          ? 'none'
          : blinking
            ? 'transform 57ms ease-in'
            : 'transform 165ms cubic-bezier(.2,.86,.32,1)',
      }}
    >
      <rect
        x={cx - 3.55}
        y={16}
        width={7.1}
        height={12}
        rx={3.55}
        fill={color}
        style={{ transition: animate ? 'fill 260ms ease' : 'none' }}
      />
      <g
        style={{
          transform: 'translate(' + x * 0.28 + 'px,' + y * 0.38 + 'px)',
          transition: animate ? 'transform 85ms ease-out' : 'none',
        }}
      >
        <ellipse cx={cx} cy={22} rx={1.75} ry={2.25} fill="#070e19" opacity={blinking ? 0 : 0.85} />
        <circle cx={cx - 0.56} cy={21.15} r={0.63} fill="white" opacity={blinking ? 0 : 0.96} />
      </g>
    </g>
  );
}

export const CharacterAvatar: React.FC<CharacterAvatarProps> = ({
  mood,
  size = 32,
  notificationKey,
  isMusicPlaying = false,
  isIdleMascotOnly = false,
  enableCursorTracking,
  connectionStatus = 'disconnected',
  activeAgent,
  agentStatus,
  isDragging = false,
  isHovered = false,
  isCharging = false,
  isOnline = true,
  isMultiSession = false,
  gitAction = null,
}) => {
  const { ref, gaze, attention, animate, following, blinking, ear, spin, tap } = useGaze({
    mood,
    notificationKey,
    activeAgent,
    status: agentStatus?.status,
    isDragging,
    isMusicPlaying,
    isIdleMascotOnly,
    enableCursorTracking,
  });
  const isSleeping = attention === 'sleep';
  const playing = attention === 'music';
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (animate) svgRef.current?.unpauseAnimations();
    else svgRef.current?.pauseAnimations();
  }, [animate, attention]);

  // Unique SVG def IDs (prevents collision when multiple instances render)
  const svgIdPrefix = useId();
  const visorClipId = `${svgIdPrefix}-visor-screen`;
  const visorGradientId = `${svgIdPrefix}-visor-black`;
  const rimGradientId = `${svgIdPrefix}-rim-mono`;
  const finGradientId = `${svgIdPrefix}-fin-mono`;
  const eyeBloomId = `${svgIdPrefix}-eye-bloom`;
  const musicGradientId = `${svgIdPrefix}-music-eq`;

  const [connected, setConnected] = useState(false);
  const previous = useRef(connectionStatus);
  useEffect(() => {
    const justConnected = previous.current !== 'connected' && connectionStatus === 'connected';
    previous.current = connectionStatus;
    setConnected(justConnected);
    if (!justConnected) return;
    const timer = setTimeout(() => setConnected(false), 4500);
    return () => clearTimeout(timer);
  }, [connectionStatus]);
  const eyeColor = connected ? '#63efc0' : connectionStatus === 'discovered' ? '#38bdf8' : '#effaff';

  // Agent-driven eye color & animation state
  const isAgentActive = Boolean(
    activeAgent &&
    agentStatus &&
    (agentStatus.status === 'working' || agentStatus.status === 'thinking' || agentStatus.status === 'waiting'),
  );

  const agentColor =
    activeAgent === 'antigravity'
      ? '#38BDF8' // Electric Sky Cyan for Google Antigravity
      : activeAgent === 'codex'
        ? '#10A37F' // Cyber Emerald for OpenAI Codex
        : activeAgent === 'claude'
          ? '#F59E0B' // Sunset Amber for Anthropic Claude
          : null;

  // Resolve effective eye color across all system triggers
  let computedColor = eyeColor;
  if (isOnline === false || attention === 'error' || attention === 'alert') {
    computedColor = '#EF4444';
  } else if (attention === 'waiting') {
    computedColor = '#ffc065';
  } else if (attention === 'happy') {
    computedColor = '#63efc0';
  } else if (isDragging) {
    computedColor = '#FB923C';
  } else if (gitAction === 'push') {
    computedColor = '#A855F7';
  } else if (gitAction === 'commit') {
    computedColor = '#2DD4BF';
  } else if (isAgentActive && agentColor) {
    computedColor = agentColor;
  } else if (mood === 'working') {
    computedColor = '#38BDF8';
  } else if (mood === 'thinking') {
    computedColor = '#818CF8';
  } else if (isMusicPlaying) {
    computedColor = '#C084FC';
  } else if (isCharging) {
    computedColor = '#FBBF24';
  } else if (isMultiSession) {
    computedColor = '#6366F1';
  } else if (isHovered) {
    computedColor = '#7DD3FC';
  }

  const effectiveEyeColor = computedColor;

  const fin = (side: -1 | 1) => {
    const flick = ear === 'both' || ear === (side < 0 ? 'left' : 'right');
    const angle = isSleeping ? -12 : attention === 'alert' ? 20 : 0;
    const rhythm = playing || attention === 'searching';
    const rotate = !animate
      ? angle * side
      : flick
        ? [0, 19 * side, -8 * side, angle * side]
        : rhythm
          ? [6 * side, -6 * side, 6 * side]
          : angle * side;
    return (
      <motion.path
        d={side < 0 ? 'M7 17C4 13 4 8 8 10C9 13 8 18 7 17Z' : 'M37 17C40 13 40 8 36 10C35 13 36 18 37 17Z'}
        fill={'url(#' + finGradientId + ')'}
        stroke="#FFFFFF"
        strokeOpacity={attention === 'alert' ? 0.9 : 0.45}
        strokeWidth="1.2"
        initial={false}
        animate={{ rotate }}
        style={{ originX: side < 0 ? '8px' : '36px', originY: '17px' }}
        transition={{
          duration: !animate ? 0 : flick ? 0.27 : rhythm ? 0.74 : 0.22,
          repeat: animate && rhythm && !flick ? Infinity : 0,
          ease: 'easeInOut',
        }}
      />
    );
  };

  return (
    <div
      ref={ref}
      data-attention={following ? 'tracking' : attention}
      className="relative flex items-center justify-center select-none shrink-0 aspect-square"
      style={{
        width: size,
        height: size,
        transition: animate ? 'width 220ms ease-out, height 220ms ease-out' : 'none',
      }}
      onClick={tap}
    >
      <motion.div
        className="w-full h-full aspect-square relative flex items-center justify-center"
        initial={false}
        animate={{ rotate: spin + (animate ? gaze.tilt : 0) }}
        transition={animate ? { type: 'spring', stiffness: 245, damping: 25, mass: 0.82 } : { duration: 0 }}
      >
        {/* Subtle OLED Ambient Halo (Zero vertical bob) - dynamic glow matching eye color & active CLI agent */}
        {!isIdleMascotOnly && (
          <div
            className={`absolute inset-0 rounded-full blur-md pointer-events-none transition-colors duration-500 ${
              isAgentActive && activeAgent === 'antigravity'
                ? 'bg-sky-400/35 shadow-[0_0_24px_rgba(56,189,248,0.5)]'
                : isAgentActive && activeAgent === 'codex'
                  ? 'bg-emerald-500/35 shadow-[0_0_24px_rgba(16,163,127,0.5)]'
                  : isAgentActive && activeAgent === 'claude'
                    ? 'bg-amber-500/35 shadow-[0_0_24px_rgba(245,158,11,0.5)]'
                    : effectiveEyeColor === '#EF4444'
                      ? 'bg-red-500/20'
                      : effectiveEyeColor === '#63efc0'
                        ? 'bg-emerald-500/25'
                        : 'bg-white/10'
            }`}
          />
        )}

        <svg
          ref={svgRef}
          aria-hidden="true"
          viewBox="0 0 44 44"
          preserveAspectRatio="xMidYMid meet"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`w-full h-full aspect-square relative z-10 ${isIdleMascotOnly ? '' : 'drop-shadow-md'}`}
        >
          <defs>
            {/* 
              HARD SCREEN CLIP:
              Guarantees 100% mathematically that NO pixel of the eyes 
              can ever bleed outside the circular black visor dome.
            */}
            <clipPath id={visorClipId}>
              <circle cx="22" cy="22" r="15" />
            </clipPath>

            {/* Deep OLED Black Gradient */}
            <radialGradient id={visorGradientId} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#141418" />
              <stop offset="70%" stopColor="#050507" />
              <stop offset="100%" stopColor="#000000" />
            </radialGradient>

            {/* Crisp Titanium Rim Stroke */}
            <linearGradient id={rimGradientId} x1="4" y1="4" x2="40" y2="40" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FFFFFF" stopOpacity="0.45" />
              <stop offset="50%" stopColor="#888892" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.35" />
            </linearGradient>

            {/* Graphite Ear-Fin Gradient */}
            <linearGradient id={finGradientId} x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#22222A" />
              <stop offset="100%" stopColor="#0A0A0E" />
            </linearGradient>

            {/* OLED High-Definition Bloom Filter */}
            <filter id={eyeBloomId} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="0.65" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            {/* Vibrant Music Equalizer Spectrum Gradient */}
            <linearGradient id={musicGradientId} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="50%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#60A5FA" />
            </linearGradient>
          </defs>

          {fin(-1)}
          {fin(1)}

          {/* 3. Deep Black Visor Dome */}
          <circle
            cx="22"
            cy="22"
            r="16"
            fill={`url(#${visorGradientId})`}
            stroke={`url(#${rimGradientId})`}
            strokeWidth="1.5"
          />

          <path d="M10 17C13 9 22 6 30 11" stroke="white" opacity=".13" strokeWidth="1.15" strokeLinecap="round" />
          <g clipPath={'url(#' + visorClipId + ')'}>
            <motion.g
              filter={'url(#' + eyeBloomId + ')'}
              initial={false}
              animate={{ x: gaze.x, y: gaze.y }}
              transition={
                !animate
                  ? { duration: 0 }
                  : {
                      type: 'spring',
                      stiffness: following ? 700 : 1020,
                      damping: 34,
                      mass: 0.34,
                    }
              }
            >
              {playing ? (
                // Musical Equalizer Dancing Spectrum Eyes (Replaces eyes during music idle mode)
                <motion.g
                  key="music-equalizer-eyes"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: animate ? 0.2 : 0 }}
                >
                  {/* Scale from the visor baseline on the same pulse as the island wave. */}
                  {[9, 12, 10, 7, 7, 10, 12, 9].map((height, index) => (
                    <rect
                      key={index}
                      className="soko-music-bar"
                      x={index < 4 ? 12.5 + index * 1.8 : 24.6 + (index - 4) * 1.8}
                      y={27.5 - height}
                      width="1.5"
                      height={height}
                      rx="0.75"
                      fill={`url(#${musicGradientId})`}
                      style={{ animationDelay: `${-index * 0.29}s`, animationPlayState: animate ? 'running' : 'paused' }}
                    />
                  ))}

                  {/* Micro Floating Music Note Centered at Eye Horizon cy = 22 */}
                  <text
                    x="22"
                    y="22"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="4"
                    fill="#34D399"
                    opacity="0.85"
                  >
                    <animate attributeName="y" values="22.5;20.5;22.5" dur="1.48s" repeatCount="indefinite" />
                    <animate attributeName="opacity" values="0.45;0.95;0.45" dur="1.48s" repeatCount="indefinite" />
                    ♪
                  </text>
                </motion.g>
              ) : attention === 'happy' ? (
                // Joyful Upward Curved Arcs (^^)
                <>
                  <path
                    d="M13 22C13 18.5 16 17.5 19 21"
                    stroke={effectiveEyeColor}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    style={{ transition: 'stroke 0.45s ease' }}
                  />
                  <path
                    d="M25 21C28 17.5 31 18.5 31 22"
                    stroke={effectiveEyeColor}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    style={{ transition: 'stroke 0.45s ease' }}
                  />
                </>
              ) : isSleeping ? (
                // Sleeping Mode: Peaceful resting closed eyes with gentle breathing pulse
                <motion.g
                  key="sleeping-eyes"
                  animate={{
                    y: animate ? [0, -0.4, 0] : 0,
                  }}
                  transition={{
                    repeat: animate ? Infinity : 0,
                    duration: 3.6,
                    ease: 'easeInOut',
                  }}
                >
                  <path
                    d="M12.5 24C14.5 25.5 17.5 25.5 19.5 24"
                    stroke={effectiveEyeColor}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                  <path
                    d="M24.5 24C26.5 25.5 29.5 25.5 31.5 24"
                    stroke={effectiveEyeColor}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                  {/* Subtle Zzz micro indicator */}
                  <text
                    x="33"
                    y="14"
                    fontSize="3.2"
                    fill={effectiveEyeColor}
                    opacity="0.6"
                    fontFamily="sans-serif"
                    fontWeight="bold"
                  >
                    <animate attributeName="opacity" values="0.2;0.8;0.2" dur="2.4s" repeatCount="indefinite" />
                    <animate attributeName="y" values="15;12;15" dur="2.4s" repeatCount="indefinite" />z
                  </text>
                </motion.g>
              ) : attention === 'error' ? (
                // Error / Slanted Slits (/ \)
                <>
                  <line
                    x1="12.5"
                    y1="20"
                    x2="19.5"
                    y2="23.5"
                    stroke={effectiveEyeColor}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    style={{ transition: 'stroke 0.45s ease' }}
                  />
                  <line
                    x1="24.5"
                    y1="23.5"
                    x2="31.5"
                    y2="20"
                    stroke={effectiveEyeColor}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    style={{ transition: 'stroke 0.45s ease' }}
                  />
                </>
              ) : (
                <>
                  <Eye
                    side={-1}
                    openness={gaze.left}
                    x={gaze.x}
                    y={gaze.y}
                    blinking={blinking}
                    color={effectiveEyeColor}
                    animate={animate}
                  />
                  <Eye
                    side={1}
                    openness={gaze.right}
                    x={gaze.x}
                    y={gaze.y}
                    blinking={blinking}
                    color={effectiveEyeColor}
                    animate={animate}
                  />
                </>
              )}
            </motion.g>
          </g>
        </svg>
      </motion.div>
    </div>
  );
};
