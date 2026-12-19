import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, startTransition } from 'react';
import { motion, AnimatePresence, MotionConfig, useReducedMotion } from 'framer-motion';
import './island.css';
import {
  Check,
  Zap,
  ChevronDown,
  Folder,
  Layers,
  GitCommitHorizontal,
  GitBranch,
  WifiOff,
  UploadCloud,
  Pin,
  Hourglass,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CharacterHost } from '../../characters/CharacterHost.tsx';
import {
  getActiveCharacter,
  getCharacterBackground,
  subscribeToCharacterChanges,
} from '../../characters/registry.ts';
import { CharacterDefinition } from '../../characters/types.ts';
import { NotificationBanner } from './NotificationBanner.tsx';
import { CliStatusWidget } from './CliStatusWidget.tsx';
import { TransferProgress } from './TransferProgress.tsx';
import { ConnectionPopover, HUB_EXIT_SECONDS } from './ConnectionPopover.tsx';
import { IslandErrorBoundary } from '../common/IslandErrorBoundary.tsx';
import { getGeneralPreferences, useGeneralPreferences } from '../../features/settings/preferences.ts';
import { connectionService } from '../../services/connection.ts';
import { getAgentProjectTheme } from '../../utils/agentTheme.ts';
import {
  IslandMode,
  MascotMood,
  MirroredNotification,
  CliProcessStatus,
  FileTransferStatus,
  ConnectionStatus,
  PairedDevice,
  PairRequestPending,
  AudioStreamStatus,
  AgentActivityStatus,
  AgentSessionInfo,
} from '../../types/index.ts';

const HUB_WINDOW_HEIGHT = 516;

interface DynamicIslandProps {
  onOpenSettings: (tab?: string) => void;
}

const formatTokens = (tokens?: number): string => {
  if (!tokens || tokens <= 0) return '0 tokens';
  if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1)}M tokens`;
  if (tokens >= 10000) return `${(tokens / 1000).toFixed(1)}k tokens`;
  return `${tokens.toLocaleString()} tokens`;
};

const isLive = (session: AgentActivityStatus) =>
  Boolean(session.agent && ['working', 'thinking', 'waiting'].includes(session.status));

// The bridge orders sessions by last activity. Preserve row positions as agents
// take turns emitting telemetry, and keep finished sessions out of the carousel.
function orderedSessions(status: AgentActivityStatus, previous: AgentSessionInfo[]) {
  const sessions = status.activeSessions?.length
    ? status.activeSessions
    : status.sessionId
      ? [{ ...status, sessionId: status.sessionId, name: status.name || status.agent || 'Agent' }]
      : [];
  const order = new Map(previous.map((session, index) => [session.sessionId, index]));
  const rank = (session: AgentSessionInfo) => order.get(session.sessionId) ?? previous.length;
  return [...sessions].sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || rank(a) - rank(b));
}

// Keep the mascot mounted while the activity beside it changes.
const reveal = {
  initial: { opacity: 0, y: 9, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -6, scale: 0.98, pointerEvents: 'none' as const, transition: { duration: 0.1 } },
  transition: { duration: 0.25, ease: [0.2, 0.85, 0.25, 1] },
};

export const DynamicIsland: React.FC<DynamicIslandProps> = ({ onOpenSettings }) => {
  const reduceMotion = useReducedMotion();
  const [bridgeOnline, setBridgeOnline] = useState(connectionService.isBridgeOnline());
  useEffect(() => connectionService.subscribeBridge(setBridgeOnline), []);
  const preferences = useGeneralPreferences();
  const [mode, setMode] = useState<IslandMode>('compact');
  const [mood, setMood] = useState<MascotMood>('idle');
  const [activeChar, setActiveChar] = useState<CharacterDefinition>(() => getActiveCharacter());

  // Listen to character updates across all windows in real time
  useEffect(() => {
    return subscribeToCharacterChanges((newId) => {
      setActiveChar(getActiveCharacter(newId));
    });
  }, []);

  // Live connection state
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(connectionService.getStatus());
  const [pairedDevice, setPairedDevice] = useState<PairedDevice | null>(connectionService.getActiveDevice());
  const [sasPin, setSasPin] = useState(connectionService.getSasPin());
  const [hubPhase, setHubPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const isConnectionPopoverOpen = hubPhase === 'open';
  const closingHub = hubPhase === 'closing' && !reduceMotion;
  const closeHub = () => setHubPhase((phase) => (phase === 'open' ? 'closing' : phase));
  const finishHubClose = () => setHubPhase((phase) => (phase === 'closing' ? 'closed' : phase));

  useEffect(() => {
    if (hubPhase !== 'closing') return;
    if (reduceMotion) {
      finishHubClose();
      return;
    }
    // A hidden renderer may stop producing animation frames. Bound the native
    // window's lifetime independently of telemetry updates or layout changes.
    const fallback = setTimeout(finishHubClose, HUB_EXIT_SECONDS * 1000 + 80);
    return () => clearTimeout(fallback);
  }, [hubPhase, reduceMotion]);

  // Active state payloads
  const [activeNotification, setActiveNotification] = useState<MirroredNotification | null>(null);
  const activeNotificationRef = useRef<MirroredNotification | null>(null);
  const notificationQueueRef = useRef<MirroredNotification[]>([]);
  const [activeCli, setActiveCli] = useState<CliProcessStatus | null>(null);
  const [activeTransfer, setActiveTransfer] = useState<FileTransferStatus | null>(null);
  const [pendingPair, setPendingPair] = useState<PairRequestPending | null>(null);
  const [audioStatus, setAudioStatus] = useState<AudioStreamStatus>(connectionService.getAudioStatus());
  const [agentStatus, setAgentStatus] = useState<AgentActivityStatus | null>(() =>
    connectionService.getAgentActivity(),
  );
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [pinnedSessionId, setPinnedSessionId] = useState<string | null>(null);

  // Completed Agent task notice state (holds message & highlighted tokens)
  const [completedTaskNotice, setCompletedTaskNotice] = useState<AgentActivityStatus | null>(null);
  const completedTaskTimerRef = useRef<any>(null);

  const [isBotClicked, setIsBotClicked] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isCharging, setIsCharging] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [gitAction, setGitAction] = useState<'commit' | 'push' | null>(null);
  const gitTimerRef = useRef<any>(null);

  // Internet connectivity state listener
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setMood('happy');
      setTimeout(() => setMood((prev) => (prev === 'happy' ? 'idle' : prev)), 4500);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Battery charging detection with hardware fallback
  useEffect(() => {
    let isMounted = true;
    let batteryObj: any = null;

    const updateChargingStatus = () => {
      if (!isMounted || !batteryObj) return;
      try {
        const charging = batteryObj.charging && batteryObj.level < 1;
        setIsCharging(charging);
      } catch {}
    };

    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      (navigator as any)
        .getBattery()
        .then((battery: any) => {
          if (!isMounted) return;
          batteryObj = battery;
          updateChargingStatus();
          battery.addEventListener('chargingchange', updateChargingStatus);
          battery.addEventListener('levelchange', updateChargingStatus);
        })
        .catch(() => {
          // Battery API gracefully ignored on unsupported hardware
        });
    }

    return () => {
      isMounted = false;
      if (batteryObj) {
        try {
          batteryObj.removeEventListener('chargingchange', updateChargingStatus);
          batteryObj.removeEventListener('levelchange', updateChargingStatus);
        } catch {}
      }
    };
  }, []);

  // Git activity broadcast subscription
  useEffect(() => {
    return connectionService.subscribeGitActivity((event) => {
      if (gitTimerRef.current) {
        clearTimeout(gitTimerRef.current);
      }
      setGitAction(event.action);
      gitTimerRef.current = setTimeout(() => {
        setGitAction(null);
      }, 5000);
    });
  }, []);

  // Auto-detect git operations from agentStatus detail or activeCli
  useEffect(() => {
    const detail = (agentStatus?.detail || activeCli?.title || activeCli?.commandId || '').toLowerCase();
    if (detail.includes('git push') || detail.includes('pushing') || detail.includes('pushed')) {
      if (gitTimerRef.current) clearTimeout(gitTimerRef.current);
      setGitAction('push');
      gitTimerRef.current = setTimeout(() => setGitAction(null), 5000);
    } else if (detail.includes('git commit') || detail.includes('committing') || detail.includes('committed')) {
      if (gitTimerRef.current) clearTimeout(gitTimerRef.current);
      setGitAction('commit');
      gitTimerRef.current = setTimeout(() => setGitAction(null), 5000);
    }
  }, [agentStatus?.detail, activeCli?.title, activeCli?.commandId]);

  const [mediaPending, setMediaPending] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  useEffect(() => {
    setMediaError(false);
  }, [audioStatus.playerId, audioStatus.playbackStatus, audioStatus.title]);
  useEffect(() => {
    if (!mediaError) return;
    const timer = setTimeout(() => setMediaError(false), 3000);
    return () => clearTimeout(timer);
  }, [mediaError]);

  const controlMedia = async (action: 'play' | 'pause' | 'prev' | 'next') => {
    if (mediaPending) return;
    setMediaPending(true);
    setMediaError(false);
    const success = await connectionService.controlAudio(action, audioStatus.playerId);
    setMediaPending(false);
    if (!success && connectionService.getAudioStatus().playerId === audioStatus.playerId) {
      setMediaError(true);
      void connectionService.fetchAudioStatus();
    }
  };

  const sessions = agentStatus?.activeSessions?.filter(isLive) ?? [];
  const sessionCount = sessions.length;
  const currentSession = sessions.find(s => s.sessionId === selectedSessionId)
    ?? sessions.find(s => s.sessionId === agentStatus?.sessionId)
    ?? sessions[0]
    ?? (agentStatus && isLive(agentStatus) ? agentStatus : null);
  const activeSessionIndex = sessions.findIndex(s => s.sessionId === currentSession?.sessionId);
  const nextSessionId = sessionCount > 1 ? sessions[(activeSessionIndex + 1) % sessionCount].sessionId : null;
  const currentId = currentSession?.sessionId ?? null;
  const isAgentRunning = Boolean(currentSession);
  const [hasFocus, setHasFocus] = useState(false);

  const focusSession = (id: string | null) => {
    if (id) setSelectedSessionId(id);
    setPinnedSessionId(id);
    connectionService.setFocusedAgentSession(id);
  };

  useEffect(() => {
    setSelectedSessionId(currentId);
    if (pinnedSessionId && currentId !== pinnedSessionId) {
      setPinnedSessionId(null);
      connectionService.setFocusedAgentSession(null);
    }
  }, [currentId, pinnedSessionId]);

  useEffect(() => {
    if (!nextSessionId || pinnedSessionId || isHovered || hasFocus ||
        isConnectionPopoverOpen || reduceMotion) return;
    const timer = setTimeout(() => setSelectedSessionId(nextSessionId), 4500);
    return () => clearTimeout(timer);
  }, [nextSessionId, pinnedSessionId, isHovered, hasFocus, isConnectionPopoverOpen, reduceMotion]);

  const showAudio = audioStatus.isPlaying;
  const task = currentSession ?? completedTaskNotice;
  const done = task?.status === 'completed';
  const workspace = task?.workspaceName || task?.workspace?.split(/[\\/]/).filter(Boolean).pop();
  const theme = getAgentProjectTheme(task?.agent, task?.sessionId, workspace);
  const taskText =
    task?.detail ||
    task?.message ||
    task?.taskSummary ||
    (done
      ? 'Task complete'
      : task?.status === 'waiting'
        ? 'Waiting for input'
        : task?.status === 'thinking'
          ? 'Thinking…'
          : 'Working…');
  const [isIdleMascotOnly, setIsIdleMascotOnly] = useState(false);
  const previewing = useRef(false);
  const keepAwake =
    mode !== 'compact' ||
    isConnectionPopoverOpen ||
    isHovered ||
    hasFocus ||
    Boolean(completedTaskNotice) ||
    showAudio ||
    isAgentRunning ||
    isDragOver ||
    isDragging;
  const keepAwakeRef = useRef(keepAwake);
  keepAwakeRef.current = keepAwake;
  const idleTimerRef = useRef<any>(null);

  const isMultiSession = sessionCount > 1;

  const effectiveDragging = isDragging || isDragOver;

  // Character-controlled atmospheric background for the active state
  const characterBg = useMemo(() => {
    return getCharacterBackground(activeChar, mood, {
      isMusicPlaying: audioStatus.isPlaying,
      isSleeping: isIdleMascotOnly,
      isDragging: effectiveDragging,
      isHovered,
      isCharging,
      isOnline,
      isMultiSession,
      gitAction,
    });
  }, [
    activeChar,
    mood,
    audioStatus.isPlaying,
    isIdleMascotOnly,
    effectiveDragging,
    isHovered,
    isCharging,
    isOnline,
    isMultiSession,
    gitAction,
  ]);

  // Dynamic eye and agent color for ambient backlight glow
  const activeEyeColor = useMemo(() => {
    if (isOnline === false || mood === 'alert') {
      return '#EF4444'; // Red alert / disconnected / offline
    }
    if (isIdleMascotOnly) return '#a9acff';
    if (done) return '#63efc0';
    if (effectiveDragging) {
      return '#FB923C'; // Dragging Neon Orange
    }
    if (gitAction === 'push') {
      return '#A855F7'; // Git Push Purple
    }
    if (gitAction === 'commit') {
      return '#2DD4BF'; // Git Commit Cyber Teal
    }
    if (task?.status === 'waiting') return '#ffc065';
    if (task?.agent === 'antigravity') return '#83bcff';
    if (task?.agent === 'codex') return '#63efc0';
    if (task?.agent === 'claude') return '#ffab81';
    if (mood === 'working') {
      return '#38BDF8'; // Active Working Sky Cyan
    }
    if (mood === 'thinking') {
      return '#818CF8'; // Cognitive Indigo
    }
    if (audioStatus.isPlaying) {
      return '#C084FC'; // Synthwave Violet for Music
    }
    if (mood === 'happy') {
      return '#34D399'; // Joyful Emerald
    }
    if (isCharging) {
      return '#FBBF24'; // Charging Amber / Lightning Gold
    }
    if (isMultiSession) {
      return '#6366F1'; // Multi-Session Neon Indigo
    }
    if (isHovered) {
      return '#7DD3FC'; // Soft Cyan Hover
    }
    return bridgeOnline ? '#63efc0' : '#a0b4ce';
  }, [
    bridgeOnline,
    isIdleMascotOnly,
    mood,
    done,
    task?.agent,
    task?.status,
    isAgentRunning,
    audioStatus.isPlaying,
    isOnline,
    gitAction,
    isCharging,
    effectiveDragging,
    isMultiSession,
    isHovered,
  ]);
  const islandRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isFileDialogOpenRef = useRef(false);
  const [measuredNotificationHeight, setMeasuredNotificationHeight] = useState<number | null>(null);

  // Stable refs to prevent unmount / teardown loops on hover or popover toggles
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // Idle Mascot Mode Configuration & Timers
  const getIdleTimeoutMs = () => {
    try {
      const stored = localStorage.getItem('soko_idle_timeout');
      if (stored !== null) {
        const val = parseInt(stored, 10);
        if (!isNaN(val)) return val;
      }
    } catch {}
    return 60000; // Default: 60 seconds (1 minute) of inactivity
  };

  const wakeToNormalMode = (gracePeriodMs?: number) => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    previewing.current = false;
    setIsIdleMascotOnly(false);
    const timeoutMs = getIdleTimeoutMs();
    if (timeoutMs > 0 && !keepAwakeRef.current) {
      const delay = Math.max(timeoutMs, gracePeriodMs || 0);
      idleTimerRef.current = setTimeout(() => {
        if (!keepAwakeRef.current) setIsIdleMascotOnly(true);
      }, delay);
    }
  };

  const resetIdleTimer = () => {
    wakeToNormalMode();
  };

  const showNextNotification = () => {
    const next = notificationQueueRef.current.shift() || null;
    activeNotificationRef.current = next;
    setActiveNotification(next);
    setIsBotClicked(false);
    if (next) {
      wakeToNormalMode();
      setMood('alert');
      setMode('notification');
    } else {
      setMode('compact');
      setMood('idle');
    }
  };

  // Historical completed rows are useful in the Hub. Only a transition
  // from live work to completion should wake the mascot or start a timer.
  useEffect(() => {
    let previous: AgentSessionInfo[] = [];
    let happyTimer: ReturnType<typeof setTimeout>;
    const unsubAgent = connectionService.subscribeAgentActivity((status) => {
      const rows = status ? orderedSessions(status, previous) : [];
      const running = rows.find(isLive) ?? (status && isLive(status) ? status : null);
      const finished = !running && rows.find(row => row.status === 'completed' && !row.isSubagent &&
        previous.some(old => old.sessionId === row.sessionId && isLive(old)));
      previous = rows;
      startTransition(() => {
        setAgentStatus(status ? { ...status, activeSessions: rows } : null);
        if (running) {
          clearTimeout(happyTimer);
          clearTimeout(completedTaskTimerRef.current);
          setCompletedTaskNotice(null);
          wakeToNormalMode(10000);
          setMood(running.status === 'working' ? 'working' : 'thinking');
        } else if (finished) {
          wakeToNormalMode(20000);
          setMood('happy');
          clearTimeout(happyTimer);
          happyTimer = setTimeout(() => {
            setMood((prev) => (prev === 'happy' ? 'idle' : prev));
          }, 4000);
          setCompletedTaskNotice({ ...finished, detail: finished.message || finished.detail });
          clearTimeout(completedTaskTimerRef.current);
          completedTaskTimerRef.current = setTimeout(() => setCompletedTaskNotice(null), 20000);
        } else {
          setMood((prev) => (prev === 'thinking' || prev === 'working' ? 'idle' : prev));
        }
      });
    });
    return () => {
      unsubAgent();
      clearTimeout(happyTimer);
      clearTimeout(completedTaskTimerRef.current);
      clearTimeout(gitTimerRef.current);
    };
  }, []);

  const dynamicStatusText = isDragOver
    ? 'Drop to send'
    : gitAction === 'push'
      ? 'Git push'
      : gitAction === 'commit'
        ? 'Commit recorded'
        : !isOnline
          ? 'Offline'
          : connectionStatus === 'connected'
            ? pairedDevice?.name || 'Connected'
            : connectionStatus === 'connecting'
              ? 'Connecting…'
              : connectionStatus === 'discovered'
                ? 'Device found'
                : connectionStatus === 'scanning'
                  ? 'Scanning…'
                  : bridgeOnline
                    ? 'Ready'
                    : 'Bridge offline';
  const StatusIcon = isDragOver
    ? UploadCloud
    : gitAction === 'push'
      ? GitBranch
      : gitAction
        ? GitCommitHorizontal
        : !isOnline
          ? WifiOff
          : isCharging
            ? Zap
            : null;

  // Auto-close Connection Popover when desktop window loses focus,
  // but preserve popover while the native OS file picker is active
  useEffect(() => {
    const cleanup = window.electronAPI?.onWindowBlur?.(() => {
      if (isFileDialogOpenRef.current) {
        return;
      }
      closeHub();
    });

    const handleWindowFocus = () => {
      setTimeout(() => {
        isFileDialogOpenRef.current = false;
      }, 350);
    };

    window.addEventListener('focus', handleWindowFocus);

    return () => {
      cleanup?.();
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, []);

  // Proactively warm and synchronize AI token telemetry in background
  useEffect(() => {
    const unsubTokens = connectionService.subscribeTokenStats(() => {});
    return () => {
      unsubTokens();
    };
  }, []);

  // Subscribe to live connection manager events
  useEffect(() => {
    const unsubStatus = connectionService.subscribeStatus((status, dev) => {
      startTransition(() => {
        setConnectionStatus(status);
        setPairedDevice(dev);
        setSasPin(connectionService.getSasPin());
      });
    });

    const unsubNotif = connectionService.onNotification((notif) => {
      if (!getGeneralPreferences().phoneNotifications && !notif.isAgentDone && !notif.isTaskDone) return;
      // Guardrail: Ignore subagent completion notifications so they never show as completed tasks
      if ((notif.isAgentDone || notif.isTaskDone) && notif.isSubagent === true) {
        return;
      }

      const isDuplicate = (item: MirroredNotification) =>
        item.id === notif.id ||
        (item.packageName === notif.packageName &&
          item.title === notif.title &&
          item.body === notif.body &&
          Math.abs(item.timestamp - notif.timestamp) < 1500);
      if (
        (activeNotificationRef.current && isDuplicate(activeNotificationRef.current)) ||
        notificationQueueRef.current.some(isDuplicate)
      )
        return;

      // Preserve arrivals during an open card instead of replacing its text mid-read.
      if (activeNotificationRef.current) {
        notificationQueueRef.current.push(notif);
        if (notificationQueueRef.current.length > 20) notificationQueueRef.current.shift();
        return;
      }
      activeNotificationRef.current = notif;

      startTransition(() => {
        wakeToNormalMode();
        setActiveNotification(notif);
        setMood('alert');
        setMode('notification');
        closeHub();
      });
    });

    const unsubCli = connectionService.onCli((cli) => {
      startTransition(() => {
        activeNotificationRef.current = null;
        setActiveNotification(null);
        wakeToNormalMode();
        setActiveCli(cli);
        setMood(cli.status === 'running' ? 'working' : 'happy');
        setMode('cli');
        closeHub();
      });
    });

    const unsubTransfer = connectionService.onTransfer((transfer) => {
      startTransition(() => {
        activeNotificationRef.current = null;
        setActiveNotification(null);
        wakeToNormalMode();
        setActiveTransfer(transfer);
        setMood(transfer.status === 'active' ? 'working' : 'happy');
        setMode('transfer');
        closeHub();
      });
    });

    const unsubPair = connectionService.onPendingPair((pairReq) => {
      startTransition(() => {
        activeNotificationRef.current = null;
        setActiveNotification(null);
        wakeToNormalMode();
        setPendingPair(pairReq);
        setMood('alert');
        setMode('pairing');
        closeHub();
      });
    });

    const unsubAudio = connectionService.onAudioStatus((status) => {
      setAudioStatus(status);
      if (status.isPlaying) wakeToNormalMode();
    });

    const handleWakeEvent = () => {
      wakeToNormalMode();
    };
    window.addEventListener('soko:wake-to-normal-mode', handleWakeEvent);

    return () => {
      unsubStatus();
      unsubNotif();
      unsubCli();
      unsubTransfer();
      unsubPair();
      unsubAudio();
      window.removeEventListener('soko:wake-to-normal-mode', handleWakeEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Remove phone alerts immediately when interruptions are turned off, including queued alerts.
  useEffect(() => {
    if (preferences.phoneNotifications) return;
    notificationQueueRef.current = notificationQueueRef.current.filter(item => item.isAgentDone || item.isTaskDone);
    const current = activeNotificationRef.current;
    if (current && !current.isAgentDone && !current.isTaskDone) showNextNotification();
  }, [preferences.phoneNotifications]);

  // Auto-collapse notification after delay if not actively hovered
  useEffect(() => {
    if (mode === 'notification') {
      if (isHovered) {
        return; // Pause auto-collapse so user can comfortably read large messages!
      }
      const bodyLen = activeNotification?.body?.length || 0;
      // Generous reading duration: 8s for short, 12s for medium, 18s for long messages
      const isPhoneNotification = !activeNotification?.isAgentDone && !activeNotification?.isTaskDone;
      const readDelay = (isPhoneNotification && preferences.notificationDuration) ||
        (bodyLen > 180 ? 18000 : bodyLen > 80 ? 12000 : 8000);
      const timer = setTimeout(() => {
        showNextNotification();
      }, readDelay);
      return () => clearTimeout(timer);
    }
  }, [mode, isHovered, activeNotification, preferences.notificationDuration]);

  // Resume queued phone notifications after a CLI, transfer, or pairing card closes.
  useEffect(() => {
    if (mode === 'compact' && !activeNotificationRef.current && notificationQueueRef.current.length > 0) {
      showNextNotification();
    }
  }, [mode]);

  // Auto-collapse completed, cancelled, or failed file transfer and clear activeTransfer
  useEffect(() => {
    if (!activeTransfer) return;
    if (
      activeTransfer.status === 'completed' ||
      activeTransfer.status === 'cancelled' ||
      activeTransfer.status === 'failed'
    ) {
      if (isHovered && mode === 'transfer') return;
      const delay = activeTransfer.status === 'completed' ? 6000 : 2500;
      const timer = setTimeout(() => {
        setActiveTransfer(null);
        if (mode === 'transfer') {
          setMode('compact');
          setMood('idle');
        }
      }, delay);
      return () => clearTimeout(timer);
    }
  }, [mode, activeTransfer, isHovered]);

  // Safety watchdog: clear stale active transfer if no updates arrive within 6 seconds
  useEffect(() => {
    if (activeTransfer && activeTransfer.status === 'active') {
      const watchdog = setTimeout(() => {
        setActiveTransfer(null);
        if (mode === 'transfer') {
          setMode('compact');
          setMood('idle');
        }
      }, 6000);
      return () => clearTimeout(watchdog);
    }
  }, [activeTransfer, mode]);

  // Auto-collapse completed or failed CLI command after 6s (paused when hovered)
  useEffect(() => {
    if (mode === 'cli' && (activeCli?.status === 'completed' || activeCli?.status === 'failed')) {
      if (isHovered) return;
      const timer = setTimeout(() => {
        setMode('compact');
        setMood('idle');
      }, 6000);
      return () => clearTimeout(timer);
    }
  }, [mode, activeCli?.status, isHovered]);

  // Close notification / connection popover when clicking anywhere outside on screen or pressing Escape
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      if (islandRef.current && !islandRef.current.contains(e.target as Node)) {
        if (modeRef.current === 'notification') {
          showNextNotification();
        }
        closeHub();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.activeElement?.closest('.soko-hub'))
          islandRef.current?.querySelector<HTMLButtonElement>('.island-mascot')?.focus();
        if (modeRef.current === 'notification') {
          showNextNotification();
        }
        closeHub();
      }
    };

    window.addEventListener('click', handleGlobalClick);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('click', handleGlobalClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!previewing.current) wakeToNormalMode();
    return () => clearTimeout(idleTimerRef.current);
  }, [keepAwake]);

  // Synchronize with settings updates or instant preview triggers
  useEffect(() => {
    const handleSettingsChange = (event: Event) => {
      if (event instanceof StorageEvent) {
        if (event.key === 'soko_preview_mascot' && event.newValue) handlePreview();
        if (event.key !== 'soko_idle_timeout') return;
      }
      resetIdleTimer();
    };

    const handlePreview = () => {
      clearTimeout(idleTimerRef.current);
      previewing.current = true;
      closeHub();
      setIsIdleMascotOnly(true);
    };

    window.addEventListener('soko:idle-settings-changed', handleSettingsChange);
    window.addEventListener('soko:preview-mascot-mode', handlePreview);
    window.addEventListener('storage', handleSettingsChange);

    return () => {
      window.removeEventListener('soko:idle-settings-changed', handleSettingsChange);
      window.removeEventListener('soko:preview-mascot-mode', handlePreview);
      window.removeEventListener('storage', handleSettingsChange);
    };
  }, []);

  const avatarSize = isIdleMascotOnly ? 56 : mode === 'notification' ? (isBotClicked ? 68 : 50) : 44;

  // Use stable widths per activity so individual stream updates don't resize the OS window.
  const getIslandDimensions = (): { width: number; height?: number } => {
    if (isIdleMascotOnly) return { width: 68, height: 64 };
    switch (mode) {
      case 'compact':
        if (!isDragOver && (task || showAudio)) return { width: 410, height: 64 };
        return { width: isConnectionPopoverOpen ? 360 : 248, height: 56 };
      case 'pairing':
        return { width: 420, height: 80 };
      case 'notification': {
        // Comfortably sized pill, stretches vertically to fit content naturally
        return { width: isBotClicked ? 430 : 410, height: undefined };
      }
      case 'cli': {
        const hasMultiline = Boolean(activeCli?.output && activeCli.output.includes('\n'));
        return { width: 420, height: hasMultiline ? 136 : 96 };
      }
      case 'transfer':
        return { width: 420, height: 92 };
    }
  };

  const dims = getIslandDimensions();

  const springTransition = reduceMotion
    ? { duration: 0 }
    : {
        type: 'spring' as const,
        stiffness: 485,
        damping: 36,
        mass: 0.78,
      };

  const currentWindowWidthRef = useRef(0);
  const currentWindowHeightRef = useRef(0);

  // Dynamically measure rendered notification height directly from the DOM
  useEffect(() => {
    if (mode !== 'notification') {
      setMeasuredNotificationHeight(null);
      return;
    }

    const updateHeight = () => {
      if (islandRef.current) {
        const rect = islandRef.current.getBoundingClientRect();
        const scrollH = islandRef.current.scrollHeight;
        const pillH = Math.max(rect.height, scrollH);
        if (pillH > 0) {
          // Window has pt-1 (4px). Add 20px transparent clearance so pill shadow & corners never touch window boundary.
          const neededWindowH = Math.ceil(pillH + 20);
          setMeasuredNotificationHeight((prev) => (prev !== neededWindowH ? neededWindowH : prev));
        }
      }
    };

    updateHeight();
    const frame = requestAnimationFrame(updateHeight);
    let roTimer: ReturnType<typeof setTimeout> | null = null;
    const ro = new ResizeObserver(() => {
      // Debounce to break ResizeObserver → setState → resize → ResizeObserver feedback loop
      if (roTimer) clearTimeout(roTimer);
      roTimer = setTimeout(updateHeight, 60);
    });

    if (islandRef.current) {
      ro.observe(islandRef.current);
    }

    return () => {
      cancelAnimationFrame(frame);
      if (roTimer) clearTimeout(roTimer);
      ro.disconnect();
    };
  }, [mode, activeNotification]);

  useLayoutEffect(() => {
    // Leave only a few transparent pixels around the interactive surface.
    let targetW = dims.width + 4;
    let targetH = 68;

    if (isIdleMascotOnly) {
      targetW = 74;
      targetH = 72;
    } else if (isConnectionPopoverOpen) {
      targetW = Math.max(380, dims.width + 4);
      targetH = HUB_WINDOW_HEIGHT;
    } else if (mode === 'notification') {
      const rawBody = (activeNotification?.body || '').trim();
      const paragraphs = rawBody ? rawBody.split('\n') : [''];
      let totalLines = 0;
      for (const p of paragraphs) {
        if (p.length === 0) {
          totalLines += 0.5;
        } else {
          totalLines += Math.max(1, Math.ceil(p.length / 36));
        }
      }
      // Base overhead:
      // Window pt-1 (4px) + pill pt-2.5 pb-3.5 (24px) + border (2px) + header (~26px) + gap (6px) + bottom clearance buffer (18px) = 80px
      // Plus 21px per line of text
      const calculatedH = Math.max(110, 80 + Math.ceil(totalLines * 21) + (isBotClicked ? 24 : 0));
      const measuredH = measuredNotificationHeight || 0;
      targetH = Math.min(320, Math.max(calculatedH, measuredH));
    } else if (mode === 'cli') {
      targetH = 152;
    } else if (mode === 'transfer') {
      targetH = 110;
    } else if (mode === 'pairing') {
      targetH = 96;
    } else {
      targetH = Math.max(54, (dims.height || 54) + 6);
    }

    const currentW = currentWindowWidthRef.current;
    const currentH = currentWindowHeightRef.current;

    // Keep the outgoing panel at full size for its exit, then release the
    // transparent area as soon as the panel is gone. The destination may
    // change mid-exit (e.g. an incoming notification or an agent finishing).
    if (closingHub && currentH === HUB_WINDOW_HEIGHT) {
      targetW = Math.max(currentW, targetW);
      targetH = HUB_WINDOW_HEIGHT;
    }

    if (targetW === currentW && targetH === currentH) {
      return;
    }

    const resize = (width: number, height: number) => {
      window.electronAPI?.setWindowSize?.(width, height);
      currentWindowWidthRef.current = width;
      currentWindowHeightRef.current = height;
    };
    const hubClosed = currentH === HUB_WINDOW_HEIGHT && targetH < HUB_WINDOW_HEIGHT;
    if (reduceMotion || hubClosed || (targetW >= currentW && targetH >= currentH)) {
      resize(targetW, targetH);
      return;
    }
    // On a diagonal resize (e.g. orb to pill), reserve BOTH frames until the spring settles.
    if (targetW > currentW || targetH > currentH) {
      resize(Math.max(currentW, targetW), Math.max(currentH, targetH));
    }
    const timer = setTimeout(() => resize(targetW, targetH), 320);
    return () => clearTimeout(timer);
  }, [
    mode,
    isConnectionPopoverOpen,
    closingHub,
    activeNotification,
    isIdleMascotOnly,
    measuredNotificationHeight,
    isBotClicked,
    dims.width,
    dims.height,
    reduceMotion,
  ]);

  // Ensure OS mouse events are active for the interactive Dynamic Island
  useEffect(() => {
    window.electronAPI?.setIgnoreMouseEvents?.(false);
  }, [isConnectionPopoverOpen, mode]);

  useEffect(() => {
    return () => {
      window.electronAPI?.setIgnoreMouseEvents?.(false);
    };
  }, []);

  const handleTriggerSendFile = () => {
    isFileDialogOpenRef.current = true;
    fileInputRef.current?.click();
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    isFileDialogOpenRef.current = false;
    const file = e.target.files?.[0];
    if (file) {
      setMood('working');
      setMode('transfer');
      closeHub();
      connectionService.sendRealFile(file);
      e.target.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.dataTransfer.types.includes('Files')) return;
    if (isIdleMascotOnly) resetIdleTimer();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setMood('working');
      setMode('transfer');
      connectionService.sendRealFile(file);
    }
  };

  // Window dragging handlers (Electron OS window movement)
  const isDraggingRef = useRef(false);

  const handleDragStart = (e: React.MouseEvent) => {
    // Only drag on primary mouse button
    if (e.button !== 0) return;
    // Do not trigger window drag if clicking on buttons, avatar, inputs, or popovers
    if ((e.target as HTMLElement).closest('button, input, a, [data-no-drag]')) return;

    // Prevent native browser element/text drag ghost
    e.preventDefault();

    let lastX = e.screenX;
    let lastY = e.screenY;
    isDraggingRef.current = false;

    let pendingDeltaX = 0;
    let pendingDeltaY = 0;
    let rafId: number | null = null;

    const flushDeltas = () => {
      if (pendingDeltaX !== 0 || pendingDeltaY !== 0) {
        const dx = pendingDeltaX;
        const dy = pendingDeltaY;
        pendingDeltaX = 0;
        pendingDeltaY = 0;
        (window as any).electronAPI?.moveWindow?.(dx, dy);
      }
      rafId = null;
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      // If primary mouse button was released outside the window
      if ((moveEvent.buttons & 1) === 0) {
        handleMouseUp();
        return;
      }

      const deltaX = moveEvent.screenX - lastX;
      const deltaY = moveEvent.screenY - lastY;
      if (!isDraggingRef.current && Math.hypot(deltaX, deltaY) < 4) return;
      lastX = moveEvent.screenX;
      lastY = moveEvent.screenY;

      if (Math.abs(deltaX) > 0 || Math.abs(deltaY) > 0) {
        if (!isDraggingRef.current) {
          isDraggingRef.current = true;
          setIsDragging(true);
          window.electronAPI?.setIgnoreMouseEvents?.(false);
        }
        pendingDeltaX += deltaX;
        pendingDeltaY += deltaY;

        if (rafId === null) {
          rafId = requestAnimationFrame(flushDeltas);
        }
      }
    };

    const handleMouseUp = () => {
      window.removeEventListener('blur', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);

      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        flushDeltas();
      }

      setIsDragging(false);
      // Suppress only the click generated by this mouseup.
      setTimeout(() => {
        isDraggingRef.current = false;
      }, 0);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, a, [data-no-drag]')) return;
    (window as any).electronAPI?.resetPosition?.();
  };

  const handlePillClick = () => {
    if (isDraggingRef.current) return;
    if (isIdleMascotOnly) {
      resetIdleTimer();
      setMood('happy');
      setTimeout(() => setMood((prev) => (prev === 'happy' ? 'idle' : prev)), 2500);
      return;
    }
    if (mode === 'compact') {
      setHubPhase((phase) => (phase === 'open' ? 'closing' : 'open'));
    }
  };

  const scene = isDragOver ? 'drop' : task ? (done ? 'done' : 'agent') : showAudio ? 'audio' : 'status';

  return (
    <MotionConfig reducedMotion="user">
      <div className="soko-island flex flex-col items-center justify-start w-full h-full pt-1 select-none">
        {/* Hidden Native File Input for Real Desktop File Selection */}
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileSelect}
          onClick={(e) => {
            (e.target as HTMLInputElement).value = '';
          }}
        />

        {/* Morphing Dynamic Island Pill */}
        <motion.div
          ref={islandRef}
          data-scene={isIdleMascotOnly ? 'sleep' : mode === 'compact' ? scene : mode}
          data-open={isConnectionPopoverOpen}
          onFocusCapture={(e) => setHasFocus(e.target.matches(':focus-visible'))}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setHasFocus(false);
          }}
          initial={false}
          animate={{
            width: dims.width,
            height: dims.height ?? 'auto',
            borderRadius: mode === 'compact' ? 34 : 24,
            scale: isDragging ? 0.965 : 1,
          }}
          transition={closingHub
            ? { type: 'tween', duration: HUB_EXIT_SECONDS, ease: [0.2, 0.85, 0.25, 1] }
            : springTransition}
          style={
            {
              '--accent': activeEyeColor,
              '--character-bg': characterBg || 'transparent',
            } as React.CSSProperties
          }
          onMouseDown={handleDragStart}
          onDoubleClick={handleDoubleClick}
          onClick={handlePillClick}
          onMouseEnter={() => {
            setIsHovered(true);
            resetIdleTimer();
            window.electronAPI?.setIgnoreMouseEvents?.(false);
          }}
          onMouseMove={() => {
            if (isIdleMascotOnly) {
              resetIdleTimer();
            }
          }}
          onMouseLeave={() => {
            setIsHovered(false);
            // Shrinking to the preview can move the pill out from under the cursor.
            if (!previewing.current) resetIdleTimer();
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`island-shell group relative shrink-0 border flex flex-col overflow-hidden font-sans select-none ${
            isIdleMascotOnly
              ? 'px-1 items-center justify-center rounded-full border-white/20'
              : mode === 'notification'
                ? 'px-4 pt-2.5 pb-3.5 rounded-[24px] border-white/15'
                : 'px-3.5 py-2 rounded-[30px] border-white/15'
          } ${
            isDragOver ? 'border-emerald-400 ring-2 ring-emerald-400/30 ' : isHovered ? 'border-white/30' : ''
          } ${
            mode === 'compact'
              ? 'cursor-grab active:cursor-grabbing items-center justify-center'
              : mode === 'notification'
                ? 'min-h-[72px] max-h-[300px] justify-start cursor-default'
                : 'items-center py-2.5 cursor-default'
          }`}
          title={
            isDragOver
              ? 'Drop file to send'
              : isIdleMascotOnly
                ? 'Soko Mascot — Hover or click to wake'
                : mode === 'compact'
                  ? 'Soko Island — Drag to move • Double-click to center • Click to open Hub'
                  : undefined
          }
        >
          <div className="island-light" aria-hidden="true" />
          {!isIdleMascotOnly && mode === 'compact' && <div className="island-grip" aria-hidden="true" />}
          {scene === 'done' && mode === 'compact' && !isIdleMascotOnly && (
            <span className="island-sweep" aria-hidden="true" />
          )}

          <div
            className={`flex ${isIdleMascotOnly ? 'items-center w-full h-full' : mode === 'notification' ? 'items-start w-full' : 'items-center w-full my-auto'}`}
          >
            {/* Left Anchor: Mascot Character Avatar (Highest stacking layer to guarantee face is never overlapped) */}
            <motion.button
              type="button"
              aria-label={
                isIdleMascotOnly
                  ? 'Wake Soko'
                  : mode === 'compact'
                    ? 'Soko Hub'
                    : mode === 'notification'
                      ? 'Resize mascot'
                      : 'Collapse island'
              }
              aria-expanded={mode === 'compact' && !isIdleMascotOnly ? isConnectionPopoverOpen : undefined}
              data-no-drag="true"
              className={`island-mascot relative z-20 shrink-0 flex items-center justify-center ${mode === 'notification' ? 'self-start' : ''}`}
              initial={false}
              animate={{ rotate: isDragging ? -10 : isHovered ? 4 : 0, scale: isHovered ? 1.06 : 1 }}
              whileTap={{ scale: 0.88 }}
              transition={{ type: 'spring', stiffness: 480, damping: 22 }}
              onClick={(e) => {
                e.stopPropagation();
                if (mode === 'compact' || isIdleMascotOnly) {
                  handlePillClick();
                } else if (mode === 'notification') {
                  // Clicked on bot while notification is visible: toggles enlarged bot size!
                  setIsBotClicked((prev) => !prev);
                } else {
                  setMode('compact');
                  setMood('idle');
                  setIsBotClicked(false);
                }
              }}
              title={
                isIdleMascotOnly
                  ? 'Click to wake Soko'
                  : mode === 'notification'
                    ? isBotClicked
                      ? 'Click to normal size'
                      : 'Click to enlarge bot'
                    : mode === 'compact'
                      ? 'Soko Hub'
                      : 'Collapse island'
              }
            >
              <IslandErrorBoundary name="Mascot" compact>
                <CharacterHost
                  character={activeChar}
                  mood={isIdleMascotOnly ? 'idle' : mood}
                  size={avatarSize}
                  notificationKey={activeNotification?.id}
                  isMusicPlaying={audioStatus.isPlaying}
                  isIdleMascotOnly={isIdleMascotOnly}
                  connectionStatus={connectionStatus}
                  activeAgent={task?.agent}
                  agentStatus={currentSession}
                  isDragging={effectiveDragging}
                  isHovered={isHovered}
                  isCharging={isCharging && !isIdleMascotOnly}
                  isOnline={isOnline}
                  isMultiSession={isMultiSession}
                  gitAction={gitAction}
                />
              </IslandErrorBoundary>
            </motion.button>

            <AnimatePresence initial={false} mode="popLayout">
              {!isIdleMascotOnly && (
                <motion.div
                  key={mode === 'compact' ? scene : mode}
                  {...reveal}
                  className="island-body relative z-10 flex-1 min-w-0"
                >
                  {mode === 'compact' &&
                    (scene === 'audio' ? (
                      <div className="island-player">
                        <div className="island-wave" data-playing={audioStatus.isPlaying} aria-hidden="true">
                          {[9, 17, 24, 13, 20, 10, 16].map((height, i) => (
                            <i key={i} style={{ height, animationDelay: `${-i * 0.29}s` }} />
                          ))}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            key={audioStatus.title}
                            className="island-roll truncate text-[13px] font-semibold"
                            title={audioStatus.title}
                          >
                            {audioStatus.title || audioStatus.activeApp || 'Desktop audio'}
                          </div>
                          <div className="truncate text-[11px] text-emerald-200" role="status">
                            {mediaError ? 'Control unavailable' : audioStatus.isStreamingToMobile
                              ? 'Streaming'
                              : (audioStatus.title && audioStatus.activeApp) || 'Now playing'}
                          </div>
                        </div>
                        {([
                          { action: 'prev', Icon: SkipBack, label: 'Previous Track', supported: audioStatus.canGoPrevious },
                          { action: 'pause', Icon: Pause, label: 'Pause', supported: audioStatus.canPause },
                          { action: 'next', Icon: SkipForward, label: 'Next Track', supported: audioStatus.canGoNext },
                          { action: 'mute', Icon: audioStatus.isSpeakerMuted ? VolumeX : Volume2,
                            label: audioStatus.isSpeakerMuted ? 'Unmute PC Speaker' : 'Mute PC Speaker', supported: true },
                        ] as const).map(({ action, Icon, label, supported }) => {
                          if (supported === false) return null;
                          return (
                            <button
                              key={action}
                              title={label}
                              aria-label={label}
                              data-control={action}
                              disabled={action !== 'mute' && mediaPending}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (action === 'mute') void connectionService.toggleSpeakerMute();
                                else void controlMedia(action);
                              }}
                            >
                              <Icon
                                key={label}
                                className="island-roll"
                                size={15}
                                fill={action === 'mute' ? 'none' : 'currentColor'}
                              />
                            </button>
                          );
                        })}
                      </div>
                    ) : scene !== 'drop' && task ? (
                      <div className="island-task">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div
                            key={task.sessionId || task.agent}
                            className="island-roll min-w-0 flex-1 overflow-hidden flex items-center gap-1.5"
                          >
                            <span className="island-agent-name truncate capitalize">
                              {task.name || task.agent || 'Agent'}
                            </span>
                            <span className="island-task-state" data-state={task.status}>
                              {done ? <Check className="island-check" size={13} strokeWidth={3} />
                                : task.status === 'waiting' ? <Hourglass size={12} />
                                : <span className="island-pulse" aria-hidden="true"><i /><i /><i /></span>}
                              {done ? 'Done' : task.status === 'waiting' ? 'Waiting' :
                                task.status === 'thinking' ? 'Thinking' : 'Working'}
                            </span>
                            {workspace && <span
                              className={`island-workspace ${theme.text} ${theme.bg}`}
                              title={task.workspace || workspace}
                            >
                              <Folder size={11} />
                              <span className="truncate">{workspace}</span>
                            </span>}
                          </div>
                          {done && task.tokensUsed != null && task.tokensUsed > 0 && (
                            <button
                              className="island-tokens shrink-0 flex items-center gap-1 whitespace-nowrap ml-auto border border-emerald-400/30 text-emerald-300"
                              title="View token telemetry"
                              onClick={(e) => {
                                e.stopPropagation();
                                closeHub();
                                onOpenSettings('tokens');
                              }}
                            >
                              <Zap size={11} />
                              {formatTokens(task.tokensUsed)}
                            </button>
                          )}
                          {!done && sessionCount > 1 && (
                            <button
                              className="island-switch"
                              aria-label="Next agent session"
                              title={`${sessionCount} active sessions · Switch agent`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (pinnedSessionId) focusSession(null);
                                if (nextSessionId) setSelectedSessionId(nextSessionId);
                              }}
                            >
                              {pinnedSessionId ? <Pin size={12} /> : <Layers size={12} />}
                              {activeSessionIndex + 1} / {sessionCount}
                            </button>
                          )}
                        </div>
                        <div className="flex min-w-0 text-white/90">
                          <span
                            key={task.sessionId || task.agent}
                            className="island-roll truncate min-w-0 flex-1"
                            title={taskText}
                          >
                            {taskText}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div key="default-status-pill" className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] leading-[18px] font-semibold tracking-tight">Soko</div>
                          <div
                            key={dynamicStatusText}
                            className="island-roll flex items-center gap-1 text-[11px] leading-4 text-slate-300"
                          >
                            {StatusIcon && <StatusIcon size={12} />}
                            <span className="truncate">{dynamicStatusText}</span>
                          </div>
                        </div>
                        <div aria-hidden="true" className="island-signal" data-live={bridgeOnline && isOnline}>
                          {[1, 2, 1, 3, 5, 2, 1, 3, 1].map((n, i) => (
                            <i key={i} style={{ height: n * 4 - 1, animationDelay: `${i * 65}ms` }} />
                          ))}
                        </div>
                        <span className="island-chevron">
                          <ChevronDown size={16} />
                        </span>
                      </div>
                    ))}

                  {mode === 'notification' && activeNotification && (
                    <IslandErrorBoundary name="NotificationBanner">
                      <NotificationBanner
                        key={activeNotification.id}
                        notification={activeNotification}
                        hidePreview={!preferences.messagePreviews && !activeNotification.isAgentDone && !activeNotification.isTaskDone}
                        onDismiss={() => {
                          showNextNotification();
                        }}
                      />
                    </IslandErrorBoundary>
                  )}

                  {mode === 'cli' && activeCli && (
                    <IslandErrorBoundary name="CliStatusWidget">
                      <CliStatusWidget
                        key="cli"
                        status={activeCli}
                        onCancel={() => {
                          setMode('compact');
                          setMood('idle');
                        }}
                      />
                    </IslandErrorBoundary>
                  )}

                  {mode === 'transfer' && activeTransfer && (
                    <IslandErrorBoundary name="TransferProgress">
                      <TransferProgress
                        key="transfer"
                        transfer={activeTransfer}
                        onCancel={() => {
                          connectionService.stopTransferSimulation();
                          connectionService.cancelTransfer(activeTransfer.id, activeTransfer.filename);
                          setActiveTransfer({
                            ...activeTransfer,
                            status: 'cancelled',
                          });
                          setMood('error');
                        }}
                        onRetry={() => {
                          connectionService.retryTransfer(activeTransfer.id, activeTransfer.filename);
                          setMood('working');
                        }}
                        onDismiss={() => {
                          setActiveTransfer(null);
                          setMode('compact');
                          setMood('idle');
                        }}
                      />
                    </IslandErrorBoundary>
                  )}

                  {mode === 'pairing' && pendingPair && (
                    <motion.div
                      key="pairing"
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ duration: 0.2 }}
                      className="flex items-center justify-between w-full select-none"
                    >
                      <div className="flex flex-col min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 font-mono">
                            Link Request
                          </span>
                          <span className="text-white/30">•</span>
                          <span className="text-xs font-semibold text-white truncate max-w-[150px]">
                            {pendingPair.deviceName}
                          </span>
                        </div>
                        <div className="text-[11px] text-linear-text-secondary font-mono flex items-center gap-1.5 mt-0.5">
                          <span>PIN:</span>
                          <span className="text-emerald-400 font-bold bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.2 rounded">
                            {pendingPair.pin}
                          </span>
                          <span className="text-white/40 truncate text-[10px]">({pendingPair.model})</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0" data-no-drag="true">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            connectionService.approvePairing(pendingPair.deviceId, false);
                            setPendingPair(null);
                            setMode('compact');
                            setMood('idle');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-xs font-medium active:scale-95 transition-all"
                          title="Reject device connection"
                        >
                          Deny
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            connectionService.approvePairing(pendingPair.deviceId, true);
                            setPendingPair(null);
                            setMode('compact');
                            setMood('happy');
                          }}
                          className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-semibold shadow-[0_0_12px_rgba(52,211,153,0.4)] active:scale-95 transition-all"
                          title="Approve device connection"
                        >
                          Approve
                        </button>
                      </div>
                    </motion.div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>

        {/* Floating Connection Popover */}
        <AnimatePresence onExitComplete={finishHubClose}>
          {isConnectionPopoverOpen && (
            <IslandErrorBoundary name="ConnectionPopover">
              <ConnectionPopover
                audioStatus={audioStatus}
                mediaPending={mediaPending}
                mediaError={mediaError}
                onMediaControl={controlMedia}
                status={connectionStatus}
                device={pairedDevice}
                sasPin={sasPin}
                agentActivity={agentStatus && { ...(task ?? agentStatus), activeSessions: agentStatus.activeSessions, activeCount: sessionCount }}
                pinnedSessionId={pinnedSessionId}
                onFocusSession={focusSession}
                onDisconnect={() => connectionService.disconnectDevice()}
                onRegeneratePin={() => setSasPin(connectionService.regeneratePin())}
                onOpenSettings={(tab) => {
                  closeHub();
                  onOpenSettings(tab);
                }}
                onClose={closeHub}
                onSendFile={handleTriggerSendFile}
              />
            </IslandErrorBoundary>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
};
