import React, { useState, useRef } from 'react';
import { motion } from 'framer-motion';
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
  ArrowLeft,
  CheckCircle2,
  Zap,
  AlertTriangle,
  QrCode,
} from 'lucide-react';
import { ConnectionStatus, PairedDevice, DiscoveredDevice, AiTokenSummary, AgentActivityStatus, FileTransferStatus } from '../../types/index.ts';
import { connectionService } from '../../services/connection.ts';
import { getAgentProjectTheme } from '../../utils/agentTheme.ts';
import { UniversalQrCard } from './pairing/index.ts';

interface ConnectionPopoverProps {
  status: ConnectionStatus;
  device: PairedDevice | null;
  sasPin: string;
  onDisconnect: () => void;
  onRegeneratePin: () => void;
  onOpenSettings: (tab?: string) => void;
  onClose: () => void;
  onSendFile?: () => void;
}

/**
 * Premium Glassmorphic Connection Hub Popover.
 *
 * Displays live device pairing details, signal metrics (RSSI, ping),
 * SAS cryptographic PIN, transport protocol status, local network pairing IP,
 * and quick workstation actions.
 */
export const ConnectionPopover: React.FC<ConnectionPopoverProps> = ({
  status,
  device,
  sasPin,
  onDisconnect,
  onRegeneratePin,
  onOpenSettings,
  onClose,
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
  const [activeView, setActiveView] = useState<'connection' | 'quick'>('connection');
  const [localIps, setLocalIps] = useState<string[]>(() => connectionService.getLocalIps());

  const isMountedRef = useRef(true);
  const hasAutoScannedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const qrSectionRef = useRef<HTMLDivElement>(null);
  const isConnected = status === 'connected' && Boolean(device?.isAuthorized);
  const isScanning = isScanningDevices || (!isConnected && status === 'scanning') || status === 'connecting';
  const primaryIp = localIps[0] || '';
  const bridgePort = Number(new URL(connectionService.getBridgeUrl()).port) || 8766;
  const mobileUrl = primaryIp ? `http://${primaryIp}:${bridgePort}` : '';

  React.useEffect(() => connectionService.subscribeBridge((_online, _count, ips) => setLocalIps(ips)), []);

  React.useEffect(() => {
    if (showQrModal) {
      requestAnimationFrame(() => qrSectionRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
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
    if (isConnected || status === 'connected' || Boolean(device?.isAuthorized)) {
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
  }, [isConnected]);

  const [tokenSummary, setTokenSummary] = useState<AiTokenSummary | null>(() => connectionService.getTokenSummary());
  const [agentActivity, setAgentActivity] = useState<AgentActivityStatus | null>(() => connectionService.getAgentActivity());
  const [activeTransfer, setActiveTransfer] = useState<FileTransferStatus | null>(() => connectionService.getCurrentTransfer());

  React.useEffect(() => {
    const unsubTokens = connectionService.subscribeTokenStats((stats) => {
      setTokenSummary(stats);
    });
    const unsubAgent = connectionService.subscribeAgentActivity((status) => {
      setAgentActivity(status);
    });
    const unsubTransfer = connectionService.onTransfer((transfer) => {
      setActiveTransfer(transfer);
    });
    if (!connectionService.getTokenSummary()) {
      connectionService.fetchTokenSummary().catch(() => {});
    }
    return () => {
      unsubTokens();
      unsubAgent();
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

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8, scale: 0.95 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      onClick={(e) => e.stopPropagation()}
      data-no-drag="true"
      className="relative mt-2 z-50 w-[360px] max-h-[min(82vh,560px)] flex flex-col bg-[#0A0C14]/90 border border-white/[0.14] rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.8),inset_0_1px_1px_rgba(255,255,255,0.16)] p-3.5 backdrop-blur-3xl font-sans text-linear-text-primary overflow-hidden"
    >
      {/* Header with Glass Accent */}
      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-[#5E6AD2]/20 border border-[#5E6AD2]/40 flex items-center justify-center text-[#5E6AD2] shadow-[0_0_12px_rgba(94,106,210,0.3)]">
            <Radio size={13} />
          </div>
          <span className="text-xs font-semibold tracking-tight text-white">Connection Hub</span>
          <span className="text-[10px] font-mono font-medium text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded-md border border-emerald-500/30">
            :8766
          </span>
          {Boolean(
            (agentActivity?.activeCount && agentActivity.activeCount > 0) ||
            agentActivity?.status === 'working' ||
            agentActivity?.status === 'thinking' ||
            agentActivity?.status === 'waiting'
          ) && (
            <span
              className="text-[9.5px] font-mono font-medium px-1.5 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 shrink-0 truncate max-w-[110px]"
              title={`Active Agent Working Directory: ${agentActivity?.workspaceName || 'soko'}\nPath: ${agentActivity?.workspace || '/home/saurabh/coding/soko'}`}
            >
              📁 {agentActivity?.workspaceName || 'soko'}
            </span>
          )}
        </div>

        <button
          onClick={onClose}
          className="p-1 rounded-lg text-linear-text-tertiary hover:text-white hover:bg-white/10 active:scale-90 transition-all duration-150"
          title="Close connection hub"
        >
          <X size={14} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1 shrink-0 mb-2" role="group" aria-label="Connection hub views">
        <button
          type="button"
          aria-pressed={activeView === 'connection'}
          onClick={() => setActiveView('connection')}
          className={`min-h-9 rounded-lg text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9da7ff] ${activeView === 'connection' ? 'bg-[#5E6AD2] text-white shadow-sm' : 'text-white/65 hover:bg-white/[0.07] hover:text-white'}`}
        >
          Connection
        </button>
        <button
          type="button"
          aria-pressed={activeView === 'quick'}
          onClick={() => setActiveView('quick')}
          className={`min-h-9 rounded-lg text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9da7ff] ${activeView === 'quick' ? 'bg-[#5E6AD2] text-white shadow-sm' : 'text-white/65 hover:bg-white/[0.07] hover:text-white'}`}
        >
          Quick settings
        </button>
      </div>

      {/* Scrollable Body Container */}
      <div className="flex-1 overflow-y-auto pr-0.5 space-y-2.5 custom-scrollbar">
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-200">
          Phone LAN pairing is temporarily unavailable. Soko currently listens on this computer only.
        </p>
        <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileSelect} />
        {activeView === 'connection' ? <>
        {/* Main Connection State Card */}
        <div className="bg-white/[0.035] hover:bg-white/[0.05] border border-white/[0.08] rounded-xl p-3 backdrop-blur-xl transition-all duration-200">
          {isConnected ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#5E6AD2]/15 border border-[#5E6AD2]/30 flex items-center justify-center text-[#5E6AD2] shadow-[0_0_12px_rgba(94,106,210,0.2)]">
                    <Smartphone size={16} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-white tracking-tight">{device?.name || 'Mobile Companion (Android)'}</h4>
                    <span className="text-[10px] text-linear-text-secondary block font-mono">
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
              <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/[0.06] text-[10px] font-mono text-linear-text-secondary">
                <div className="flex flex-col items-center justify-center bg-black/30 p-1.5 rounded-lg border border-white/[0.05]">
                  <span className="text-[9px] text-linear-text-tertiary">PING</span>
                  <span className="text-white font-medium">{device?.pingMs ?? 8} ms</span>
                </div>
                <div className="flex flex-col items-center justify-center bg-black/30 p-1.5 rounded-lg border border-white/[0.05]">
                  <span className="text-[9px] text-linear-text-tertiary">SIGNAL</span>
                  <span className="text-white font-medium">{device?.rssi ?? -45} dBm</span>
                </div>
                <div className="flex flex-col items-center justify-center bg-black/30 p-1.5 rounded-lg border border-white/[0.05]">
                  <span className="text-[9px] text-linear-text-tertiary">BATTERY</span>
                  <span className="text-white font-medium flex items-center gap-1">
                    <Battery size={11} className="text-emerald-400" /> {device?.batteryLevel ?? 95}%
                  </span>
                </div>
              </div>

              {/* Protocols Active */}
              <div className="flex items-center justify-between pt-0.5 text-[10px] text-linear-text-tertiary font-mono">
                <span className="flex items-center gap-1">
                  <Bluetooth size={11} className="text-[#5E6AD2]" /> BLE 5.3 Active
                </span>
                <span className="flex items-center gap-1">
                  <Wifi size={11} className="text-emerald-400" /> Direct LAN 42MB/s
                </span>
              </div>

              {/* Manual Scan Devices while Connected */}
              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between">
                <span className="text-[10px] text-linear-text-tertiary font-mono">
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
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#5E6AD2]/15 hover:bg-[#5E6AD2]/25 border border-[#5E6AD2]/30 text-[10.5px] text-[#818cf8] hover:text-white font-medium transition-all active:scale-95 disabled:opacity-50"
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
                      className="text-[9.5px] text-linear-text-tertiary hover:text-white transition-colors"
                    >
                      Hide
                    </button>
                  </div>
                  {isScanningDevices && discoveredDevices.length === 0 ? (
                    <div className="py-2.5 text-center text-[10px] text-linear-text-secondary flex items-center justify-center gap-1.5">
                      <RefreshCw size={11} className="animate-spin text-[#5E6AD2]" />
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
                              <Bluetooth size={11} className="text-[#5E6AD2] shrink-0" />
                            ) : (
                              <Wifi size={11} className="text-emerald-400 shrink-0" />
                            )}
                            <span className="text-white truncate font-medium">{dev.name}</span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-medium font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 shrink-0">
                              <span className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
                              Open Soko Mobile
                            </span>
                            <span className="text-[9px] text-linear-text-tertiary font-mono">{dev.rssi}dBm</span>
                          </div>
                          <button
                            onClick={() => setSelectedDeviceToPair(dev)}
                            className="px-2 py-0.5 rounded bg-[#5E6AD2]/30 hover:bg-[#5E6AD2] text-white text-[10px] font-medium transition-colors"
                          >
                            Pair
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-2 text-center text-[10px] text-linear-text-tertiary">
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
                  className="flex items-center gap-1 text-[11px] text-linear-text-secondary hover:text-white transition-colors"
                >
                  <ArrowLeft size={12} />
                  <span>Back to list</span>
                </button>
                <span className="text-[10px] font-mono font-medium text-amber-400 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30">
                  Pairing SAS
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#5E6AD2]/20 border border-[#5E6AD2]/35 flex items-center justify-center text-[#5E6AD2]">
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
                  <span className="text-[10px] text-linear-text-secondary block font-mono truncate">
                    {selectedDeviceToPair.model || (selectedDeviceToPair.transport === 'wifi' ? 'Wi-Fi LAN' : selectedDeviceToPair.transport)}
                  </span>
                </div>
              </div>

              {/* 6-Digit PIN Verification Code Card */}
              <div className="bg-black/50 border border-white/[0.08] rounded-xl p-2.5 flex flex-col items-center justify-center gap-1 text-center">
                <span className="text-[9.5px] uppercase font-mono tracking-wider text-linear-text-tertiary flex items-center gap-1">
                  <ShieldCheck size={11} className="text-emerald-400" /> Verify SAS Pairing PIN
                </span>
                <span className="text-base font-mono font-bold tracking-widest text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-lg border border-emerald-500/25 my-0.5">
                  {sasPin}
                </span>
                <span className="text-[9.5px] text-linear-text-secondary">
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
                <div className="flex items-center gap-2 p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-linear-text-secondary text-[10.5px]">
                  <RefreshCw size={12} className="animate-spin text-[#5E6AD2]" />
                  <span>Waiting for phone to enter PIN {sasPin}...</span>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => {
                    setSelectedDeviceToPair(null);
                    setPairError(null);
                  }}
                  className="flex-1 py-1.5 px-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-linear-text-secondary hover:text-white text-[11px] font-medium border border-white/[0.08] transition-all"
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
                  <span className="text-[9.5px] font-mono text-linear-text-tertiary">
                    ({discoveredDevices.length})
                  </span>
                </div>
                <button
                  onClick={fetchDiscoveredDevices}
                  disabled={isScanningDevices}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#5E6AD2]/20 hover:bg-[#5E6AD2]/30 border border-[#5E6AD2]/40 text-[10.5px] text-[#818cf8] hover:text-white font-medium transition-all disabled:opacity-50 active:scale-95 shadow-[0_0_12px_rgba(94,106,210,0.15)]"
                  title="Scan for nearby devices"
                >
                  <RefreshCw size={11} className={isScanningDevices ? 'animate-spin' : ''} />
                  <span>{isScanningDevices ? 'Scanning...' : 'Scan Devices'}</span>
                </button>
              </div>

              {isScanning && discoveredDevices.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-5 gap-2 text-center">
                  <RefreshCw size={18} className="text-[#5E6AD2] animate-spin" />
                  <span className="text-xs font-medium text-white">Scanning for Soko Mobile devices...</span>
                  <span className="text-[10px] text-linear-text-tertiary">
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
                        <div className="w-7 h-7 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-[#5E6AD2] shrink-0">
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
                          <div className="flex items-center gap-1.5 text-[9.5px] text-linear-text-tertiary font-mono">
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
                        className="px-2.5 py-1 rounded-lg bg-[#5E6AD2] hover:bg-[#6875E3] text-white text-[10.5px] font-semibold shrink-0 shadow-[0_0_12px_rgba(94,106,210,0.3)] active:scale-95 transition-all"
                      >
                        Pair
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-5 px-3 gap-2 text-center">
                  <div className="w-9 h-9 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-linear-text-tertiary">
                    <Smartphone size={16} />
                  </div>
                  <div className="max-w-[260px]">
                    <h5 className="text-[11.5px] font-semibold text-white">No phone found yet</h5>
                    <p className="text-[10px] text-linear-text-secondary mt-0.5">
                      Open Soko Mobile on your phone and scan this desktop's QR code, or scan the network again.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowQrModal(true)}
                    className="mt-1 px-3 py-1.5 rounded-lg bg-[#5E6AD2] hover:bg-[#6875E3] text-white text-[11px] font-semibold flex items-center gap-1.5"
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
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-linear-text-secondary">
                <Globe size={11} className="text-[#5E6AD2]" />
                <span>Mobile Link:</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowQrModal(!showQrModal)}
                  className={`flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg transition-colors ${
                    showQrModal
                      ? 'bg-[#5E6AD2] text-white shadow-[0_0_10px_rgba(94,106,210,0.4)]'
                      : 'text-[#818cf8] hover:text-white bg-[#5E6AD2]/15 hover:bg-[#5E6AD2]/30 border border-[#5E6AD2]/30'
                  }`}
                  title="Show pairing QR code"
                >
                  <QrCode size={10} />
                  <span>{showQrModal ? 'Hide code' : 'Show QR code'}</span>
                </button>
                <button
                  onClick={openMobileApp}
                  disabled={!mobileUrl}
                  className="flex items-center gap-1 text-[10px] text-[#5E6AD2] hover:text-[#7C88E8] hover:underline font-mono transition-colors"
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
                className="p-1 rounded-md hover:bg-white/10 active:scale-90 text-linear-text-tertiary hover:text-white transition-all"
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
              <ShieldCheck size={13} className="text-[#5E6AD2]" />
              <span className="text-[10px] text-linear-text-tertiary font-mono uppercase tracking-wider">
                Pairing PIN (SAS):
              </span>
              <span className="text-xs font-mono font-semibold tracking-wider text-white bg-black/40 px-1.5 py-0.5 rounded border border-white/[0.06]">
                {sasPin}
              </span>
            </div>

            <button
              onClick={onRegeneratePin}
              title="Regenerate Pairing PIN"
              className="p-1 rounded-md hover:bg-white/10 active:scale-90 text-linear-text-tertiary hover:text-white transition-all"
            >
              <RefreshCw size={11} />
            </button>
          </div>
        </div>

        {/* Active CLI Agent Sessions Section */}
        {agentActivity?.activeSessions && agentActivity.activeSessions.length > 0 && (
          <div className="bg-white/[0.035] border border-white/[0.08] rounded-xl p-2.5 backdrop-blur-xl flex flex-col gap-2 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <div className="w-5 h-5 rounded-md bg-cyan-500/20 border border-cyan-500/35 flex items-center justify-center text-cyan-400">
                  <Terminal size={11} className="text-cyan-400" />
                </div>
                <span className="text-[11px] font-semibold text-white tracking-tight flex items-center gap-1.5">
                  Active CLI Sessions
                  <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    {agentActivity.activeCount || agentActivity.activeSessions.length} active
                  </span>
                </span>
              </div>
              <span className="text-[9.5px] font-mono text-linear-text-tertiary">
                Real-Time Watcher
              </span>
            </div>

            <div className="flex flex-col gap-1.5 pt-1 border-t border-white/[0.05]">
              {agentActivity.activeSessions.map((s, idx) => {
                const isWorking = s.status === 'working' || s.status === 'thinking';
                const isWaiting = s.status === 'waiting';
                const isCompleted = s.status === 'completed';
                const isFocused = agentActivity.sessionId === s.sessionId;

                const sessionTheme = getAgentProjectTheme(s.agent, s.sessionId, s.workspaceName, idx);

                const agentBadgeColor = s.agent === 'antigravity'
                  ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                  : s.agent === 'codex'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30';

                return (
                  <div
                    key={s.sessionId}
                    onClick={() => {
                      connectionService.setFocusedAgentSession(s.sessionId);
                    }}
                    className={`group/session flex flex-col gap-1 p-2 rounded-lg border transition-all cursor-pointer ${
                      isFocused
                        ? 'bg-cyan-500/10 border-cyan-500/35 shadow-[0_0_12px_rgba(6,182,212,0.15)]'
                        : 'bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.06] hover:border-white/15'
                    }`}
                    title="Click to focus this session on Dynamic Island HUD"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-[9px] font-mono font-medium px-1.5 py-0.2 rounded border ${agentBadgeColor}`}>
                          {s.name || s.agent}
                        </span>
                        {(() => {
                          const wsName = s.workspaceName || (s.workspace ? s.workspace.split('/').filter(Boolean).pop() : '') || agentActivity?.workspaceName || 'soko';
                          const wsPath = s.workspace || agentActivity?.workspace || wsName;
                          return (
                            <span
                              className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded border truncate max-w-[110px] shrink-0 transition-colors ${sessionTheme.bg} ${sessionTheme.text} ${sessionTheme.border}`}
                              title={`Project: ${wsName}\nPath: ${wsPath}`}
                            >
                              📁 {wsName}
                            </span>
                          );
                        })()}
                      </div>

                      <div className="flex items-center gap-1 shrink-0 text-[9.5px] font-mono">
                        {isWorking && (
                          <span className="flex items-center gap-1 text-cyan-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                            working
                          </span>
                        )}
                        {isWaiting && (
                          <span className="flex items-center gap-1 text-amber-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            waiting
                          </span>
                        )}
                        {isCompleted && (
                          <span className="flex items-center gap-1 text-emerald-300">
                            <Check size={10} className="text-emerald-400" />
                            done
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-[10px] text-linear-text-secondary truncate font-sans">
                      {s.detail || s.message || s.taskSummary || 'Session active'}
                    </div>

                    <div className="flex items-center justify-between text-[9px] font-mono text-linear-text-tertiary pt-0.5 border-t border-white/[0.03]">
                      <span>⚡ {formatTokens(s.tokensUsed || 0)} tokens</span>
                      {isFocused && (
                        <span className="text-cyan-400 font-semibold tracking-wide">
                          FOCUSED HUD
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Native AI Token Telemetry Quick Glance */}
        <div
          onClick={() => {
            onClose();
            onOpenSettings('tokens');
          }}
          className="group cursor-pointer bg-white/[0.035] hover:bg-white/[0.06] border border-white/[0.08] hover:border-[#5E6AD2]/40 rounded-xl p-2.5 backdrop-blur-xl transition-all duration-200 flex flex-col gap-1.5 shadow-sm hover:shadow-[0_0_16px_rgba(94,106,210,0.15)]"
          title="Click to view AI Token Telemetry dashboard"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <div className="w-5 h-5 rounded-md bg-[#5E6AD2]/20 border border-[#5E6AD2]/35 flex items-center justify-center text-[#7C88E8] group-hover:scale-110 transition-transform">
                <Zap size={11} className="text-[#5E6AD2]" />
              </div>
              <span className="text-[11px] font-semibold text-white tracking-tight flex items-center gap-1.5">
                AI Token Telemetry
                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  Native
                </span>
              </span>
            </div>
            <span className="text-[10px] text-[#7C88E8] group-hover:text-white font-mono flex items-center gap-0.5 transition-colors">
              Details &rarr;
            </span>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-white/[0.05] text-[10px] font-mono">
            <div className="flex flex-col">
              <span className="text-[8.5px] uppercase text-linear-text-tertiary">Today's Tokens</span>
              <span className="text-white font-bold text-xs tracking-tight">
                {formatTokens(tokenSummary?.todayTokens ?? connectionService.getTokenSummary()?.todayTokens ?? 0)}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[9px] text-linear-text-secondary">
              {tokenSummary?.byPlatform?.antigravity?.sessionsCount ? (
                <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/25">
                  Antigravity
                </span>
              ) : null}
              {tokenSummary?.byPlatform?.codex?.sessionsCount ? (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                  Codex
                </span>
              ) : null}
              {tokenSummary?.byPlatform?.claude?.sessionsCount ? (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25">
                  Claude
                </span>
              ) : null}
            </div>
          </div>
        </div>

        </> : <>
        {/* Quick workstation actions */}
        <section aria-labelledby="quick-actions-title">
          <div className="mb-2 px-0.5">
            <h3 id="quick-actions-title" className="text-xs font-semibold text-white">Quick actions</h3>
            <p className="mt-0.5 text-[11px] text-white/60">Files and tools for this desktop</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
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
            </button>
            <button
              type="button"
              onClick={() => {
                connectionService.executeCliCommand('sysinfo');
                onClose();
              }}
              title="Show desktop system information"
              className="flex min-h-11 items-center gap-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] px-3 text-white/90 border border-white/[0.12] active:scale-[0.98] transition-[background-color,transform] duration-150 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9da7ff]"
            >
              <Terminal size={15} aria-hidden="true" /> System info
            </button>
            <button
              type="button"
              onClick={() => connectionService.openTransfersFolder()}
              title="Open the transfers folder"
              className="flex min-h-11 items-center gap-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] px-3 text-white/90 border border-white/[0.12] active:scale-[0.98] transition-[background-color,transform] duration-150 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9da7ff]"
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
                        : 'text-[#7C88E8]'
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
                      : 'text-[#7C88E8]'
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
                      : 'bg-[#5E6AD2]'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((activeTransfer.bytesDownloaded / Math.max(activeTransfer.totalBytes, 1)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[9px] text-linear-text-tertiary">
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
                <Sparkles size={13} className="text-[#9da7ff]" aria-hidden="true" /> Idle mascot
              </h3>
              <p className="mt-1 text-[11px] leading-4 text-white/60">Choose when the expanded mascot returns to the island.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('soko:preview-mascot-mode'));
              }}
              className="shrink-0 min-h-8 text-[11px] text-[#b8bfff] hover:text-white bg-[#5E6AD2]/15 hover:bg-[#5E6AD2]/25 px-2.5 rounded-lg border border-[#5E6AD2]/30 active:scale-[0.98] transition-[background-color,transform] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9da7ff]"
              title="Preview enlarged mascot orb now"
            >
              Preview
            </button>
          </div>
          <div className="mt-3">
            <span id="mascot-timeout-label" className="text-[11px] font-medium text-white/80">Return to island after</span>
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
                  aria-label={opt.label === 'Off' ? 'Never return automatically' : `Return after ${opt.label}`}
                  onClick={() => {
                    setIdleTimeoutVal(opt.val);
                    localStorage.setItem('soko_idle_timeout', String(opt.val));
                    window.dispatchEvent(new Event('soko:idle-settings-changed'));
                  }}
                  className={`min-h-9 rounded-lg text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9da7ff] ${
                    idleTimeoutVal === opt.val
                      ? 'bg-[#5E6AD2] text-white shadow-sm'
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
              <span className="text-linear-text-secondary truncate font-mono">
                Last: {connectionService.getTransferHistory()[0].filename}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 ml-2">
              <button
                onClick={() => connectionService.openTransferredFile(connectionService.getTransferHistory()[0].filename)}
                className="text-[10px] text-[#5E6AD2] hover:text-[#7C88E8] hover:underline font-mono"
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
                className="text-[10px] text-linear-text-secondary hover:text-white font-mono"
              >
                History &rarr;
              </button>
            </div>
          </div>
        )}
        </>}
      </div>

      {/* Action Footer (Permanently Pinned at Bottom, Never Cut Off) */}
      <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-white/[0.08] shrink-0">
        {isConnected ? (
          <button
            onClick={onDisconnect}
            className="px-3 py-1.5 rounded-xl text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold border border-rose-500/25 hover:border-rose-500/40 hover:shadow-[0_0_12px_rgba(244,63,94,0.25)] active:scale-[0.96] transition-all duration-150"
          >
            Disconnect & Forget
          </button>
        ) : (
          <span className="text-[10px] text-linear-text-tertiary font-mono">Status: Offline</span>
        )}

        <div className="flex items-center gap-2 ml-auto">
          <button
            onClick={() => (window as any).electronAPI?.quitApp?.()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 text-[11px] font-semibold border border-rose-500/25 hover:border-rose-500/40 hover:shadow-[0_0_12px_rgba(244,63,94,0.2)] active:scale-[0.96] transition-all duration-150"
            title="Quit Soko Application"
          >
            <Power size={11} />
            <span>Quit</span>
          </button>

          <button
            onClick={() => onOpenSettings()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white bg-white/[0.08] hover:bg-white/[0.14] text-[11px] font-semibold border border-white/[0.12] hover:border-white/20 hover:shadow-[0_0_14px_rgba(255,255,255,0.15)] active:scale-[0.96] transition-all duration-150"
          >
            <span>Open Settings</span>
            <ExternalLink size={12} />
          </button>
        </div>
      </div>
    </motion.div>
  );
};
