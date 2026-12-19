import React, { useState, useRef } from 'react';
import { motion, useIsPresent, useReducedMotion } from 'framer-motion';
import {
  Smartphone,
  Wifi,
  Bluetooth,
  RefreshCw,
  Power,
  ShieldCheck,
  Radio,
  ExternalLink,
  Battery,
  X,
  Copy,
  Check,
  Globe,
  Terminal,
  FolderDown,
  FolderOpen,
  Sparkles,
  Headphones,
  Play,
  Pause,
  Pin,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  GitBranch,
  ArrowLeft,
  CheckCircle2,
  ArrowUpRight,
  Settings2,
  AlertTriangle,
  QrCode,
} from 'lucide-react';
import { AudioStreamStatus, ConnectionStatus, PairedDevice, DiscoveredDevice, AiTokenSummary, AgentActivityStatus, FileTransferStatus } from '../../types/index.ts';
import { connectionService } from '../../services/connection.ts';
import { getAgentProjectTheme } from '../../utils/agentTheme.ts';
import './ConnectionPopover.css';
import { UniversalQrCard } from './pairing/index.ts';

interface ConnectionPopoverProps {
  audioStatus: AudioStreamStatus;
  mediaPending: boolean;
  mediaError: boolean;
  onMediaControl: (action: 'play' | 'pause' | 'prev' | 'next') => void;
  pinnedSessionId: string | null;
  status: ConnectionStatus;
  device: PairedDevice | null;
  sasPin: string;
  onDisconnect: () => void;
  onRegeneratePin: () => void;
  onOpenSettings: (tab?: string) => void;
  onClose: () => void;
  agentActivity: AgentActivityStatus | null;
  onFocusSession: (id: string | null) => void;
  onSendFile?: () => void;
}

export const HUB_EXIT_SECONDS = 0.16;

const views = [
  { id: 'activity', label: 'Activity' },
  { id: 'quick', label: 'Quick settings' },
  { id: 'connection', label: 'Connection' },
] as const;

export const ConnectionPopover: React.FC<ConnectionPopoverProps> = ({
  audioStatus,
  mediaPending,
  mediaError,
  onMediaControl,
  pinnedSessionId,
  status,
  device,
  sasPin,
  onDisconnect,
  onRegeneratePin,
  onOpenSettings,
  onClose,
  agentActivity,
  onFocusSession,
  onSendFile,
}) => {
  const [copiedIp, setCopiedIp] = useState(false);
  const [idleTimeoutVal, setIdleTimeoutVal] = useState<number>(() => {
    try {
      const stored = localStorage.getItem('soko_idle_timeout');
      if (stored !== null) {
        const val = parseInt(stored, 10);
        if (!isNaN(val)) return val;
      }
    } catch {}
    return 60000;
  });
  const [discoveredDevices, setDiscoveredDevices] = useState<DiscoveredDevice[]>([]);
  const [isScanningDevices, setIsScanningDevices] = useState(false);
  const [showDiscoveredWhileConnected, setShowDiscoveredWhileConnected] = useState(false);
  const [selectedDeviceToPair, setSelectedDeviceToPair] = useState<DiscoveredDevice | null>(null);
  const [isPairingInFlight, setIsPairingInFlight] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [activeView, setActiveView] = useState<typeof views[number]['id']>('activity');
  const reduceMotion = useReducedMotion();
  const isPresent = useIsPresent();
  const hubRef = useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    // AnimatePresence keeps the controls mounted while they fade out.
    if (hubRef.current) hubRef.current.inert = !isPresent;
  }, [isPresent]);
  const [bridgeOnline, setBridgeOnline] = useState(() => connectionService.isBridgeOnline());
  const [localIps, setLocalIps] = useState<string[]>(() => connectionService.getLocalIps());

  const isMountedRef = useRef(true);
  const hasAutoScannedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const qrSectionRef = useRef<HTMLDivElement>(null);
  const isConnected = status === 'connected' && Boolean(device?.isAuthorized);
  const isScanning = isScanningDevices || (!isConnected && status === 'scanning') || status === 'connecting';
  const primaryIp = localIps[0] || '';
  const bridgePort = Number(new URL(connectionService.getBridgeUrl()).port) || 8766;
  // The desktop-only bridge advertises no LAN addresses. Keep pairing
  // controls out of the way until a bridge actually supplies one.
  const localOnly = !primaryIp && !isConnected && !discoveredDevices.length;
  const mobileUrl = primaryIp ? `http://${primaryIp}:${bridgePort}` : '';

  React.useEffect(() => connectionService.subscribeBridge((online, _count, ips) => {
    setBridgeOnline(online);
    setLocalIps(ips);
  }), []);

  React.useEffect(() => {
    if (showQrModal) {
      requestAnimationFrame(() => qrSectionRef.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' }));
    }
  }, [showQrModal]);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchDiscoveredDevices = async () => {
    if (isScanningDevices) return;
    setIsScanningDevices(true);
    try {
      const list = await connectionService.scanForDevices();
      if (!isMountedRef.current) return;
      const disc = connectionService.getDiscoveredDevice();
      if (disc && !list.some((d) => d.id === disc.id)) {
        list.unshift(disc);
      }
      setDiscoveredDevices(list);
    } catch (e) {
      console.warn('Failed to scan devices:', e);
    } finally {
      if (isMountedRef.current) {
        setIsScanningDevices(false);
      }
    }
  };

  React.useEffect(() => {
    const unsubDiscovered = connectionService.subscribeDiscoveredDevices((devices) => {
      setDiscoveredDevices(devices);
    });
    return () => unsubDiscovered();
  }, []);

  React.useEffect(() => {
    // Edge case: If already connected, do NOT scan automatically.
    if (activeView !== 'connection' || localOnly || isConnected || status === 'connected' || Boolean(device?.isAuthorized)) {
      return;
    }
    // Only scan ONE time automatically across the session
    if (!hasAutoScannedRef.current && !connectionService.hasPerformedAutoScan()) {
      hasAutoScannedRef.current = true;
      const disc = connectionService.getDiscoveredDevice();
      if (disc) {
        setDiscoveredDevices((prev) => (prev.some((d) => d.id === disc.id) ? prev : [disc, ...prev]));
      }
      fetchDiscoveredDevices();
    }
  }, [isConnected, activeView, localOnly]);

  const [tokenSummary, setTokenSummary] = useState<AiTokenSummary | null>(() => connectionService.getTokenSummary());
  const [activeTransfer, setActiveTransfer] = useState<FileTransferStatus | null>(() => connectionService.getCurrentTransfer());

  React.useEffect(() => {
    const unsubTokens = connectionService.subscribeTokenStats((stats) => {
      setTokenSummary(stats);
    });
    const unsubTransfer = connectionService.onTransfer((transfer) => {
      setActiveTransfer(transfer);
    });
    if (!connectionService.getTokenSummary()) {
      connectionService.fetchTokenSummary().catch(() => {});
    }
    return () => {
      unsubTokens();
      unsubTransfer();
    };
  }, []);

  const formatTokens = (num?: number) => {
    const n = num || 0;
    if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return n.toLocaleString();
  };

  const [pairError, setPairError] = useState<string | null>(null);
  const [pendingVerified, setPendingVerified] = useState<boolean>(false);

  React.useEffect(() => {
    if (selectedDeviceToPair) {
      setPairError(null);
      connectionService.fetchPendingPair().then((p) => {
        if (
          p &&
          (p.deviceId === selectedDeviceToPair.id ||
            (selectedDeviceToPair.ipAddress && p.ip?.includes(selectedDeviceToPair.ipAddress)) ||
            (p.pin && p.pin.replace(/\s+/g, '') === sasPin.replace(/\s+/g, '')))
        ) {
          setPendingVerified(true);
        } else {
          setPendingVerified(false);
        }
      });
    } else {
      setPairError(null);
      setPendingVerified(false);
    }
  }, [selectedDeviceToPair, sasPin]);

  React.useEffect(() => {
    const unsubPending = connectionService.onPendingPair((pairReq) => {
      if (selectedDeviceToPair) {
        if (
          pairReq.deviceId === selectedDeviceToPair.id ||
          (selectedDeviceToPair.ipAddress && pairReq.ip?.includes(selectedDeviceToPair.ipAddress)) ||
          (pairReq.pin && pairReq.pin.replace(/\s+/g, '') === sasPin.replace(/\s+/g, ''))
        ) {
          setPendingVerified(true);
          setPairError(null);
        }
      }
    });
    return () => unsubPending();
  }, [selectedDeviceToPair, sasPin]);

  const handleConfirmPair = async () => {
    if (!selectedDeviceToPair) return;
    setIsPairingInFlight(true);
    setPairError(null);
    try {
      const result = await connectionService.pairWithDevice(selectedDeviceToPair, sasPin);
      if (result.success) {
        setSelectedDeviceToPair(null);
        setPairError(null);
        setPendingVerified(false);
      } else {
        setPairError(result.message || 'Mobile companion has not entered or verified the 6-digit PIN yet.');
      }
    } catch (e: any) {
      setPairError(e?.message || 'Pairing verification failed. Please check Wi-Fi connection.');
    } finally {
      setIsPairingInFlight(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      connectionService.sendRealFile(file);
      e.target.value = '';
    }
  };

  const copyMobileLink = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!mobileUrl) return;
    navigator.clipboard?.writeText(mobileUrl);
    setCopiedIp(true);
    setTimeout(() => setCopiedIp(false), 2000);
  };

  const openMobileApp = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!mobileUrl) return;
    window.open(mobileUrl, '_blank');
  };

  const cached = tokenSummary?.todayCachedTokens;
  const today = tokenSummary?.todayTokens;
  const cacheShare = today && cached !== undefined ? Math.min(1, cached / today) : 0;

  return (
    <motion.div
      ref={hubRef}
      role="region"
      aria-label="Soko Hub"
      initial={reduceMotion ? false : { y: -16, scale: 0.87 }}
      animate={{ y: 0, scale: 1 }}
      exit={reduceMotion ? { y: 0, transition: { duration: 0 } } : {
        y: -8, scale: 0.96,
        transition: { type: 'tween', duration: HUB_EXIT_SECONDS, ease: [0.4, 0, 0.7, 1] },
      }}
      transition={reduceMotion ? { duration: 0 } : {
        type: 'spring', stiffness: 445, damping: 31, mass: 0.82,
      }}
      onClick={(e) => e.stopPropagation()}
      data-no-drag="true"
      className="soko-hub relative mt-2 z-50 flex flex-col font-sans"
    >
      <header className="flex items-center gap-2.5">
        <Radio size={19} className="text-[#63efc0]" />
        <h2 className="text-[15px] font-semibold tracking-tight">Soko Hub</h2>
        {Boolean(
          (agentActivity?.activeCount && agentActivity.activeCount > 0) ||
          agentActivity?.status === 'working' ||
          agentActivity?.status === 'thinking' ||
          agentActivity?.status === 'waiting'
        ) && (
          <span
            className="text-[11px] text-white/75 truncate max-w-[145px]"
            title={agentActivity?.workspace || agentActivity?.workspaceName}
          >
            📁 {agentActivity?.workspaceName || 'soko'}
          </span>
        )}
        <button
          onClick={onClose}
          className="ml-auto p-1.5 rounded-full text-white/70 hover:text-white hover:bg-white/10"
          aria-label="Close Soko Hub"
        >
          <X size={16} />
        </button>
      </header>

      <div className="hub-views" role="group" aria-label="Soko Hub views">
        <motion.div
          aria-hidden="true"
          initial={false}
          animate={{ x: `${views.findIndex(view => activeView === view.id) * 100}%` }}
          transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 560, damping: 36 }}
        />
        {views.map(view => (
          <button
            type="button"
            key={view.id}
            aria-pressed={activeView === view.id}
            onClick={() => setActiveView(view.id)}
          >
            {view.label}
          </button>
        ))}
      </div>

      <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelect} />
      <div key={activeView} className="hub-page">
        {activeView === 'connection' ? <>
        <section className="p-4 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheck size={17} className="text-[#63efc0]" />
            <h3 className="text-[13px] font-semibold">Local bridge</h3>
          </div>
          <div className="flex justify-between items-center gap-3 py-2.5 border-y border-white/10">
            <span className="text-[11px] text-white/75">This computer</span>
            <code className="text-xs">127.0.0.1:{bridgePort}</code>
          </div>
          <p role="status" className="mt-3 text-xs text-white/75 leading-[18px]">
            Phone LAN pairing is temporarily unavailable. Soko currently listens on this computer only.
          </p>
        </section>
        {!localOnly && <>
        {/* Main Connection State Card */}
        <div className="bg-white/[0.035] hover:bg-white/[0.05] border border-white/[0.08] rounded-xl p-3 backdrop-blur-xl transition-all duration-200">
          {isConnected ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#63efc0]/15 border border-[#63efc0]/30 flex items-center justify-center text-[#63efc0] shadow-[0_0_12px_rgba(94,106,210,0.2)]">
                    <Smartphone size={16} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-white tracking-tight">{device?.name || 'Mobile Companion (Android)'}</h4>
                    <span className="text-[10px] text-white/75 block font-mono">
                      {device?.model || `Local Companion (${primaryIp}:8766)`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-medium font-mono shadow-[0_0_10px_rgba(52,211,153,0.25)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Active Link
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/[0.06] text-[10px] font-mono text-white/75">
                <div className="flex flex-col items-center justify-center bg-black/30 p-1.5 rounded-lg border border-white/[0.05]">
                  <span className="text-[9px] text-white/65">PING</span>
                  <span className="text-white font-medium">{device?.pingMs ?? 8} ms</span>
                </div>
                <div className="flex flex-col items-center justify-center bg-black/30 p-1.5 rounded-lg border border-white/[0.05]">
                  <span className="text-[9px] text-white/65">SIGNAL</span>
                  <span className="text-white font-medium">{device?.rssi ?? -45} dBm</span>
                </div>
                <div className="flex flex-col items-center justify-center bg-black/30 p-1.5 rounded-lg border border-white/[0.05]">
                  <span className="text-[9px] text-white/65">BATTERY</span>
                  <span className="text-white font-medium flex items-center gap-1">
                    <Battery size={11} className="text-emerald-400" /> {device?.batteryLevel ?? 95}%
                  </span>
                </div>
              </div>

              {/* Protocols Active */}
              <div className="flex items-center justify-between pt-0.5 text-[10px] text-white/65 font-mono">
                <span className="flex items-center gap-1">
                  <Bluetooth size={11} className="text-[#63efc0]" /> BLE 5.3 Active
                </span>
                <span className="flex items-center gap-1">
                  <Wifi size={11} className="text-emerald-400" /> Direct LAN 42MB/s
                </span>
              </div>

              {/* Manual Scan Devices while Connected */}
              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <span className="text-[10px] text-white/65 font-mono">
                  {showDiscoveredWhileConnected && discoveredDevices.length > 0
                    ? `${discoveredDevices.length} nearby device(s)`
                    : 'Discover other devices'}
                </span>
                <button
                  onClick={() => {
                    setShowDiscoveredWhileConnected(true);
                    fetchDiscoveredDevices();
                  }}
                  disabled={isScanningDevices}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#63efc0]/15 hover:bg-[#63efc0]/25 border border-[#63efc0]/30 text-[10.5px] text-[#63efc0] hover:text-white font-medium transition-all active:scale-95 disabled:opacity-50"
                  title="Scan for other nearby devices"
                >
                  <RefreshCw size={10} className={isScanningDevices ? 'animate-spin' : ''} />
                  <span>{isScanningDevices ? 'Scanning...' : 'Scan Devices'}</span>
                </button>
              </div>

              {/* Discovered nearby devices list while connected */}
              {showDiscoveredWhileConnected && (
                <div className="pt-2 border-t border-white/[0.06] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold text-white/90">Nearby Discovered</span>
                    <button
                      onClick={() => setShowDiscoveredWhileConnected(false)}
                      className="text-[9.5px] text-white/65 hover:text-white transition-colors"
                    >
                      Hide
                    </button>
                  </div>
                  {isScanningDevices && discoveredDevices.length === 0 ? (
                    <div className="py-2.5 text-center text-[10px] text-white/75 flex items-center justify-center gap-1.5">
                      <RefreshCw size={11} className="animate-spin text-[#63efc0]" />
                      <span>Scanning for Soko Mobile devices...</span>
                    </div>
                  ) : discoveredDevices.length > 0 ? (
                    <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto pr-0.5 custom-scrollbar">
                      {discoveredDevices.map((dev) => (
                        <div
                          key={dev.id}
                          className="flex items-center justify-between p-1.5 rounded-lg bg-black/30 border border-white/[0.05] text-[10.5px]"
                        >
                          <div className="flex items-center gap-1.5 min-w-0 mr-1.5">
                            {dev.transport === 'ble' ? (
                              <Bluetooth size={11} className="text-[#63efc0] shrink-0" />
                            ) : (
                              <Wifi size={11} className="text-emerald-400 shrink-0" />
                            )}
                            <span className="text-white truncate font-medium">{dev.name}</span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-medium font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 shrink-0">
                              <span className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
                              Open Soko Mobile
                            </span>
                            <span className="text-[9px] text-white/65 font-mono">{dev.rssi}dBm</span>
                          </div>
                          <button
                            onClick={() => setSelectedDeviceToPair(dev)}
                            className="px-2 py-0.5 rounded bg-[#63efc0]/30 hover:bg-[#63efc0] text-white hover:text-black text-[10px] font-medium transition-colors"
                          >
                            Pair
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-2 text-center text-[10px] text-white/65">
                      No Soko Mobile devices open nearby. Open Soko Mobile on your phone to connect.
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : selectedDeviceToPair ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                <button
                  onClick={() => setSelectedDeviceToPair(null)}
                  className="flex items-center gap-1 text-[11px] text-white/75 hover:text-white transition-colors"
                >
                  <ArrowLeft size={12} />
                  <span>Back to list</span>
                </button>
                <span className="text-[10px] font-mono font-medium text-amber-400 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30">
                  Pairing SAS
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#63efc0]/20 border border-[#63efc0]/35 flex items-center justify-center text-[#63efc0]">
                  {selectedDeviceToPair.transport === 'ble' ? (
                    selectedDeviceToPair.name.toLowerCase().includes('bud') ||
                    selectedDeviceToPair.name.toLowerCase().includes('ear') ? (
                      <Headphones size={16} />
                    ) : (
                      <Bluetooth size={16} />
                    )
                  ) : (
                    <Smartphone size={16} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h4 className="text-xs font-semibold text-white tracking-tight truncate">
                      {selectedDeviceToPair.name}
                    </h4>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-medium font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 shrink-0">
                      <span className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
                      Open Soko Mobile
                    </span>
                  </div>
                  <span className="text-[10px] text-white/75 block font-mono truncate">
                    {selectedDeviceToPair.model || (selectedDeviceToPair.transport === 'wifi' ? 'Wi-Fi LAN' : selectedDeviceToPair.transport)}
                  </span>
                </div>
              </div>

              {/* 6-Digit PIN Verification Code Card */}
              <div className="bg-black/50 border border-white/[0.08] rounded-xl p-2.5 flex flex-col items-center justify-center gap-1 text-center">
                <span className="text-[9.5px] uppercase font-mono tracking-wider text-white/65 flex items-center gap-1">
                  <ShieldCheck size={11} className="text-emerald-400" /> Verify SAS Pairing PIN
                </span>
                <span className="text-base font-mono font-bold tracking-widest text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-lg border border-emerald-500/25 my-0.5">
                  {sasPin}
                </span>
                <span className="text-[9.5px] text-white/75">
                  Enter this 6-digit PIN on your phone in the Soko companion app
                </span>
              </div>

              {/* Live Verification Status & Error Alert */}
              {pairError ? (
                <div className="flex items-start gap-2 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10.5px]">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5 text-rose-400" />
                  <div className="min-w-0">
                    <span className="font-semibold block text-rose-200">Verification Required</span>
                    <span className="text-white/80 leading-tight block">{pairError}</span>
                  </div>
                </div>
              ) : pendingVerified ? (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10.5px]">
                  <CheckCircle2 size={13} className="shrink-0 text-emerald-400" />
                  <span>✓ 6-Digit PIN verified on phone! Click Confirm Link to connect.</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white/75 text-[10.5px]">
                  <RefreshCw size={12} className="animate-spin text-[#63efc0]" />
                  <span>Waiting for phone to enter PIN {sasPin}...</span>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => {
                    setSelectedDeviceToPair(null);
                    setPairError(null);
                  }}
                  className="flex-1 py-1.5 px-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-white/75 hover:text-white text-[11px] font-medium border border-white/[0.08] transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmPair}
                  disabled={isPairingInFlight}
                  className={`flex-1 py-1.5 px-2 rounded-xl text-black text-[11px] font-semibold active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                    pendingVerified
                      ? 'bg-emerald-400 hover:bg-emerald-300 shadow-[0_0_20px_rgba(52,211,153,0.5)]'
                      : 'bg-emerald-500 hover:bg-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.35)]'
                  }`}
                >
                  {isPairingInFlight ? (
                    <RefreshCw size={12} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={13} />
                  )}
                  <span>{pendingVerified ? 'Approve & Link' : 'Confirm Link'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-white/[0.06]">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-white tracking-tight">Available Devices</span>
                  <span className="text-[9.5px] font-mono text-white/65">
                    ({discoveredDevices.length})
                  </span>
                </div>
                <button
                  onClick={fetchDiscoveredDevices}
                  disabled={isScanningDevices}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#63efc0]/20 hover:bg-[#63efc0]/30 border border-[#63efc0]/40 text-[10.5px] text-[#63efc0] hover:text-white font-medium transition-all disabled:opacity-50 active:scale-95 shadow-[0_0_12px_rgba(94,106,210,0.15)]"
                  title="Scan for nearby devices"
                >
                  <RefreshCw size={11} className={isScanningDevices ? 'animate-spin' : ''} />
                  <span>{isScanningDevices ? 'Scanning...' : 'Scan Devices'}</span>
                </button>
              </div>

              {isScanning && discoveredDevices.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-5 gap-2 text-center">
                  <RefreshCw size={18} className="text-[#63efc0] animate-spin" />
                  <span className="text-xs font-medium text-white">Scanning for Soko Mobile devices...</span>
                  <span className="text-[10px] text-white/65">
                    Looking for devices with Soko Mobile companion open on local Wi-Fi
                  </span>
                </div>
              ) : discoveredDevices.length > 0 ? (
                <div className="flex flex-col gap-1.5 max-h-[160px] overflow-y-auto pr-0.5 custom-scrollbar">
                  {discoveredDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="group flex items-center justify-between p-2 rounded-xl bg-black/30 hover:bg-white/[0.06] border border-white/[0.06] hover:border-white/[0.12] transition-all"
                    >
                      <div className="flex items-center gap-2 min-w-0 mr-2">
                        <div className="w-7 h-7 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-[#63efc0] shrink-0">
                          {dev.transport === 'ble' ? (
                            dev.name.toLowerCase().includes('bud') || dev.name.toLowerCase().includes('ear') ? (
                              <Headphones size={13} />
                            ) : (
                              <Bluetooth size={13} />
                            )
                          ) : (
                            <Wifi size={13} className="text-emerald-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h5 className="text-[11px] font-semibold text-white truncate">{dev.name}</h5>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-medium font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 shrink-0">
                              <span className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
                              Open Soko Mobile
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[9.5px] text-white/65 font-mono">
                            <span>{dev.model || (dev.transport === 'ble' ? 'BLE 5.3' : 'Wi-Fi LAN')}</span>
                            {dev.ipAddress && (
                              <>
                                <span>•</span>
                                <span>{dev.ipAddress}</span>
                              </>
                            )}
                            <span>•</span>
                            <span>{dev.rssi} dBm</span>
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={() => setSelectedDeviceToPair(dev)}
                        className="px-2.5 py-1 rounded-lg bg-[#63efc0] hover:bg-emerald-200 text-black text-[10.5px] font-semibold shrink-0 shadow-[0_0_12px_rgba(94,106,210,0.3)] active:scale-95 transition-all"
                      >
                        Pair
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-5 px-3 gap-2 text-center">
                  <div className="w-9 h-9 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-white/65">
                    <Smartphone size={16} />
                  </div>
                  <div className="max-w-[260px]">
                    <h5 className="text-[11.5px] font-semibold text-white">No phone found yet</h5>
                    <p className="text-[10px] text-white/75 mt-0.5">
                      Phone pairing is unavailable in this desktop release.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowQrModal(true)}
                    className="mt-1 px-3 py-1.5 rounded-lg bg-[#63efc0] hover:bg-emerald-200 text-black text-[11px] font-semibold flex items-center gap-1.5"
                  >
                    <QrCode size={13} /> Show QR code
                  </button>
                  <button
                    onClick={fetchDiscoveredDevices}
                    disabled={isScanningDevices}
                    className="px-3 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-white text-[10.5px] font-medium active:scale-95 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw size={11} className={isScanningDevices ? 'animate-spin' : ''} />
                    <span>{isScanningDevices ? 'Scanning...' : 'Scan Devices'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pairing Credentials Glass Card (Mobile URL + SAS PIN) */}
        <div className="bg-white/[0.035] hover:bg-white/[0.05] border border-white/[0.08] rounded-xl p-2.5 backdrop-blur-xl transition-all duration-200 flex flex-col gap-2">
          {/* Mobile Web URL Row */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-white/75">
                <Globe size={11} className="text-[#63efc0]" />
                <span>Mobile Link:</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowQrModal(!showQrModal)}
                  className={`flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg transition-colors ${
                    showQrModal
                      ? 'bg-[#63efc0] text-black shadow-[0_0_10px_rgba(94,106,210,0.4)]'
                      : 'text-[#63efc0] hover:text-white bg-[#63efc0]/15 hover:bg-[#63efc0]/30 border border-[#63efc0]/30'
                  }`}
                  title="Show pairing QR code"
                >
                  <QrCode size={10} />
                  <span>{showQrModal ? 'Hide code' : 'Show QR code'}</span>
                </button>
                <button
                  onClick={openMobileApp}
                  disabled={!mobileUrl}
                  className="flex items-center gap-1 text-[10px] text-[#63efc0] hover:text-white hover:underline font-mono transition-colors"
                  title="Open companion in browser"
                >
                  Open Web App <ExternalLink size={9} />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between bg-black/40 px-2 py-1 rounded-lg border border-white/[0.06] font-mono text-[11px]">
              <span className="text-white/90 select-all truncate mr-1.5">{mobileUrl || 'Waiting for local network address'}</span>
              <button
                onClick={copyMobileLink}
                disabled={!mobileUrl}
                className="p-1 rounded-md hover:bg-white/10 active:scale-90 text-white/65 hover:text-white transition-all"
                title="Copy URL"
              >
                {copiedIp ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
              </button>
            </div>
          </div>

          {/* Instant Universal QR Pairing Card (Option 3 Hybrid Engine) */}
          {showQrModal && (
            <div ref={qrSectionRef}>
              <UniversalQrCard
              sasPin={sasPin}
              certFingerprint={connectionService.getCertFingerprint()}
              localIps={localIps}
              port={bridgePort}
              onRegeneratePin={onRegeneratePin}
              />
            </div>
          )}

          {/* SAS PIN Row */}
          <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.05]">
            <div className="flex items-center gap-1.5">
              <ShieldCheck size={13} className="text-[#63efc0]" />
              <span className="text-[10px] text-white/65 font-mono uppercase tracking-wider">
                Pairing PIN (SAS):
              </span>
              <span className="text-xs font-mono font-semibold tracking-wider text-white bg-black/40 px-1.5 py-0.5 rounded border border-white/[0.06]">
                {sasPin}
              </span>
            </div>

            <button
              onClick={onRegeneratePin}
              title="Regenerate Pairing PIN"
              className="p-1 rounded-md hover:bg-white/10 active:scale-90 text-white/65 hover:text-white transition-all"
            >
              <RefreshCw size={11} />
            </button>
          </div>
        </div>

        </>}
        </> : activeView === 'activity' ? <>
          <button
            type="button"
            onClick={() => onOpenSettings('tokens')}
            className="hub-usage"
            title="Open token details"
          >
            <span className="flex min-w-0 flex-col items-start gap-1">
              <span className="flex gap-1.5 items-center text-xs font-medium text-white/80">
                Tokens today
                {today !== undefined && (
                  <strong className="text-base tracking-tight tabular-nums text-white">{formatTokens(today)}</strong>
                )}
                <ArrowUpRight size={13} />
              </span>
              <span className="text-[11px] text-white/70">
                {cached !== undefined && tokenSummary?.todayFreshTokens !== undefined
                  ? `${formatTokens(tokenSummary.todayFreshTokens)} fresh · ${formatTokens(cached)} cached`
                  : 'View token details'}
              </span>
            </span>
            <span className="relative grid place-items-center w-[52px] h-[52px] shrink-0">
              <svg className="absolute inset-0 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                <circle cx="40" cy="40" r="37" fill="none" stroke="#ffffff60" strokeWidth="3" strokeDasharray="1 4.81" />
                <circle cx="40" cy="40" r="30" fill="none" stroke="#ffffff20" strokeWidth="5" />
                <motion.circle
                  cx="40" cy="40" r="30" fill="none" stroke="#63efc0" strokeWidth="5"
                  initial={reduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: cacheShare }}
                  transition={{ duration: reduceMotion ? 0 : 0.6, ease: [0.16, 1, 0.3, 1] }}
                />
              </svg>
              <span className="text-center text-[10px] leading-3 text-white/70">
                <strong className="block text-[13px] leading-4 text-white">{today && cached !== undefined ? Math.round(cacheShare * 100) + '%' : '—'}</strong>
                cached
              </span>
            </span>
          </button>
          <section>
            <div className="hub-sessions-heading">
              <h3>Agent sessions</h3>
              <button type="button" onClick={() => onOpenSettings('swarm')}>
                View activity <ArrowUpRight size={13} />
              </button>
            </div>
            {agentActivity?.activeSessions?.length ? (
              <div className="hub-sessions">
                {agentActivity.activeSessions.map((s) => {
                  const isLive = s.status !== 'completed' && s.status !== 'idle';
                  const isFocused = isLive && agentActivity.sessionId === s.sessionId;
                  const isPinned = pinnedSessionId === s.sessionId;
                  const wsName = s.workspaceName || s.workspace?.split(/[\\/]/).filter(Boolean).pop();
                  const theme = getAgentProjectTheme(s.agent, s.sessionId, wsName);
                  const detail = (s.status === 'completed' ? s.message : s.detail) || s.taskSummary || s.message || s.detail;
                  const status = s.status === 'completed' ? 'Done' : s.status;
                  const label = s.name || s.agent || 'Agent';
                  return (
                    <button
                      type="button"
                      key={s.sessionId}
                      className="hub-session"
                      data-status={s.status}
                      data-focused={isFocused}
                      aria-pressed={isLive ? isPinned : undefined}
                      disabled={!isLive}
                      title={isLive ? isPinned ? 'Unpin session' : 'Pin this session to the island' : undefined}
                      onClick={() => onFocusSession(isPinned ? null : s.sessionId)}
                    >
                      <span className="hub-session-heading">
                        {s.isSubagent && <GitBranch size={12} aria-label="Subagent" />}
                        <strong className={`truncate capitalize ${theme.text}`}>{label}</strong>
                        {wsName && <span className="truncate" title={s.workspace}>📁 {wsName}</span>}
                        <span className="hub-session-status">
                          {isLive ? <i /> : <Check size={11} />}
                          {status}
                        </span>
                      </span>
                      <span className="hub-session-detail truncate" title={detail}>
                        {detail || (s.status === 'waiting' ? 'Waiting for input' : 'No activity details')}
                      </span>
                      <span className="hub-session-meta">
                        {s.tokensUsed != null && <span>{formatTokens(s.tokensUsed)} tokens</span>}
                        {isFocused && <span className="hub-session-focus">
                          {isPinned && <Pin size={10} fill="currentColor" />}
                          {isPinned ? 'Pinned' : 'On island'}
                        </span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.04]">
                <Terminal size={22} className="text-[#63efc0] shrink-0" />
                <div>
                  <p className="text-xs font-medium">No active sessions</p>
                  <p className="text-[11px] mt-1 leading-4 text-white/65">Start a coding agent in your terminal to see its progress here.</p>
                </div>
              </div>
            )}
          </section>
        </> : <>
        {/* Quick workstation actions */}
        <section aria-labelledby="quick-actions-title">
          <h3 id="quick-actions-title" className="mb-2 text-xs font-semibold text-white">Desktop tools</h3>
          <div className="grid grid-cols-2 gap-2">
            {audioStatus.isPlaying && (
              <div className="hub-media col-span-2" role="group" aria-label="Now playing">
                <span className="min-w-0 flex-1">
                  <strong className="truncate block" title={audioStatus.title}>
                    {audioStatus.title || audioStatus.activeApp || 'Desktop audio'}
                  </strong>
                  <span className="truncate block text-white/65" role="status">
                    {mediaError ? 'Control unavailable' : audioStatus.canPause === false && !audioStatus.canGoPrevious && !audioStatus.canGoNext
                      ? 'Speaker only' : audioStatus.activeApp || 'Now playing'}
                  </span>
                </span>
                {([
                  ['prev', SkipBack, 'Previous track', audioStatus.canGoPrevious],
                  ['pause', Pause, 'Pause', audioStatus.canPause],
                  ['next', SkipForward, 'Next track', audioStatus.canGoNext],
                ] as const).map(([action, Icon, label, supported]) => supported !== false && (
                  <button type="button" key={action} title={label} aria-label={label} data-control={action}
                    disabled={mediaPending} onClick={() => onMediaControl(action)}>
                    <Icon size={15} fill="currentColor" />
                  </button>
                ))}
                <button type="button" aria-label={audioStatus.isSpeakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                  onClick={() => void connectionService.toggleSpeakerMute()}>
                  {audioStatus.isSpeakerMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
              </div>
            )}
            {audioStatus.playbackStatus === 'paused' && audioStatus.canPlay && (
              <button
                type="button"
                data-control="resume"
                disabled={mediaPending}
                onClick={() => onMediaControl('play')}
                className="col-span-2 flex min-h-11 items-center gap-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 px-3 text-emerald-200 border border-emerald-500/30 active:scale-[0.98] transition-[background-color,transform] duration-150 text-[11px] font-semibold disabled:opacity-60"
              >
                <Play size={15} fill="currentColor" aria-hidden="true" />
                <span className="truncate" role="status">
                  {mediaError ? 'Could not resume playback' : `Resume ${audioStatus.title || audioStatus.activeApp || 'playback'}`}
                </span>
              </button>
            )}
            {isConnected && <button
              type="button"
              onClick={() => {
                if (onSendFile) {
                  onSendFile();
                } else {
                  fileInputRef.current?.click();
                }
              }}
              title="Choose a file to send to your phone"
              className="col-span-2 flex min-h-11 items-center gap-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 px-3 text-emerald-200 border border-emerald-500/30 active:scale-[0.98] transition-[background-color,transform] duration-150 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              <FolderDown size={16} aria-hidden="true" /> Send file to phone
            </button>}
            <button
              type="button"
              onClick={() => {
                connectionService.executeCliCommand('sysinfo');
                onClose();
              }}
              title="Show desktop system information"
              className="flex min-h-11 items-center gap-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] px-3 text-white/90 border border-white/[0.12] active:scale-[0.98] transition-[background-color,transform] duration-150 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63efc0]"
            >
              <Terminal size={15} aria-hidden="true" /> System info
            </button>
            <button
              type="button"
              onClick={() => connectionService.openTransfersFolder()}
              title="Open the transfers folder"
              className="flex min-h-11 items-center gap-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] px-3 text-white/90 border border-white/[0.12] active:scale-[0.98] transition-[background-color,transform] duration-150 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63efc0]"
            >
              <FolderOpen size={15} aria-hidden="true" /> Transfers
            </button>
          </div>

          {/* Active File Transfer Visualizer */}
          {activeTransfer && (
            <div className="mt-2 bg-black/40 border border-white/[0.08] rounded-xl p-2.5 flex flex-col gap-1.5 font-mono">
              <div className="flex items-center justify-between text-[10px]">
                <div className="flex items-center gap-1.5 truncate max-w-[200px]">
                  <FolderDown
                    size={11}
                    className={`shrink-0 ${
                      activeTransfer.status === 'completed'
                        ? 'text-emerald-400'
                        : activeTransfer.status === 'failed' || activeTransfer.status === 'cancelled'
                        ? 'text-rose-400'
                        : 'text-[#63efc0]'
                    }`}
                  />
                  <span className="text-white font-medium truncate">{activeTransfer.filename}</span>
                </div>
                <span
                  className={`text-[9.5px] font-semibold ${
                    activeTransfer.status === 'completed'
                      ? 'text-emerald-400'
                      : activeTransfer.status === 'failed' || activeTransfer.status === 'cancelled'
                      ? 'text-rose-400'
                      : 'text-[#63efc0]'
                  }`}
                >
                  {activeTransfer.status === 'active'
                    ? `${Math.round((activeTransfer.bytesDownloaded / Math.max(activeTransfer.totalBytes, 1)) * 100)}%`
                    : activeTransfer.status.toUpperCase()}
                </span>
              </div>
              <div className="w-full bg-white/10 rounded-full h-1 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    activeTransfer.status === 'completed'
                      ? 'bg-emerald-400'
                      : activeTransfer.status === 'failed' || activeTransfer.status === 'cancelled'
                      ? 'bg-rose-400'
                      : 'bg-[#63efc0]'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((activeTransfer.bytesDownloaded / Math.max(activeTransfer.totalBytes, 1)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[9px] text-white/65">
                <span>
                  {(activeTransfer.bytesDownloaded / 1_048_576).toFixed(1)} / {(activeTransfer.totalBytes / 1_048_576).toFixed(1)} MB
                </span>
                {activeTransfer.status === 'active' && (
                  <button
                    onClick={() => connectionService.cancelTransfer(activeTransfer.id, activeTransfer.filename)}
                    className="text-rose-400 hover:text-rose-300 font-semibold"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Ambient Mascot Orb Settings & Instant Preview */}
        <section aria-labelledby="mascot-setting-title" className="border-t border-white/[0.1] pt-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id="mascot-setting-title" className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Sparkles size={13} className="text-[#63efc0]" aria-hidden="true" /> Idle mascot
              </h3>
              <p className="mt-1 text-[11px] leading-4 text-white/60">After inactivity, show only your mascot.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('soko:preview-mascot-mode'));
              }}
              className="shrink-0 min-h-8 text-[11px] text-[#63efc0] hover:text-white bg-[#63efc0]/15 hover:bg-[#63efc0]/25 px-2.5 rounded-lg border border-[#63efc0]/30 active:scale-[0.98] transition-[background-color,transform] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63efc0]"
              title="Preview mascot now"
            >
              Preview
            </button>
          </div>
          <div className="mt-3">
            <span id="mascot-timeout-label" className="text-[11px] font-medium text-white/80">Switch to mascot after</span>
            <div className="grid grid-cols-5 gap-1.5 mt-1.5" role="group" aria-labelledby="mascot-timeout-label">
              {[
                { label: '30s', val: 30000 },
                { label: '1m', val: 60000 },
                { label: '2m', val: 120000 },
                { label: '5m', val: 300000 },
                { label: 'Off', val: 0 },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.label}
                  aria-pressed={idleTimeoutVal === opt.val}
                  aria-label={opt.label === 'Off' ? 'Never switch automatically' : `Switch after ${opt.label}`}
                  onClick={() => {
                    setIdleTimeoutVal(opt.val);
                    localStorage.setItem('soko_idle_timeout', String(opt.val));
                    window.dispatchEvent(new Event('soko:idle-settings-changed'));
                  }}
                  className={`min-h-9 rounded-lg text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63efc0] ${
                    idleTimeoutVal === opt.val
                      ? 'bg-[#63efc0] text-black shadow-sm'
                      : 'bg-white/[0.05] hover:bg-white/[0.1] text-white/70 hover:text-white border border-white/[0.1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Recent Transfer Pill */}
        {connectionService.getTransferHistory().length > 0 && (
          <div className="bg-white/[0.03] border border-white/[0.07] rounded-xl px-2.5 py-1.5 flex items-center justify-between text-[10px] backdrop-blur-md">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span className="text-white/75 truncate font-mono">
                Last: {connectionService.getTransferHistory()[0].filename}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 ml-2">
              <button
                onClick={() => connectionService.openTransferredFile(connectionService.getTransferHistory()[0].filename)}
                className="text-[10px] text-[#63efc0] hover:text-white hover:underline font-mono"
                title="Open transferred file"
              >
                Open
              </button>
              <span className="text-white/20">•</span>
              <button
                onClick={() => {
                  onClose();
                  onOpenSettings('files');
                }}
                className="text-[10px] text-white/75 hover:text-white font-mono"
              >
                History &rarr;
              </button>
            </div>
          </div>
        )}
        </>}
      </div>

      {/* Action Footer (Permanently Pinned at Bottom, Never Cut Off) */}
      <div className="hub-footer">
        {isConnected ? (
          <button
            onClick={onDisconnect}
            className="px-3 py-1.5 rounded-xl text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold border border-rose-500/25 hover:border-rose-500/40 hover:shadow-[0_0_12px_rgba(244,63,94,0.25)] active:scale-[0.96] transition-all duration-150"
          >
            Disconnect & Forget
          </button>
        ) : (
          <span className="flex items-center gap-1.5 text-[11px] text-white/70" title={`Local bridge on port ${bridgePort}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${bridgeOnline ? 'bg-[#63efc0]' : 'bg-amber-300'}`} />
            {bridgeOnline ? 'Bridge online' : 'Bridge offline'}
          </span>
        )}

        <div className="flex items-center gap-2 ml-auto">
          <button
            onClick={() => window.electronAPI?.quitApp?.()}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-white/70 hover:text-rose-300 hover:bg-rose-500/20 text-[11px] font-semibold"
            title="Quit Soko Application"
          >
            <Power size={11} />
            <span>Quit</span>
          </button>

          <button
            onClick={() => onOpenSettings()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-semibold border border-white/[0.12] hover:border-white/20 hover:shadow-[0_0_14px_rgba(255,255,255,0.15)] active:scale-[0.96] transition-all duration-150"
          >
            <Settings2 size={14} />
            <span>Settings</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
};
