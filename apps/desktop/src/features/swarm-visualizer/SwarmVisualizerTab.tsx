import React, { useState, useEffect, useMemo, useRef, useLayoutEffect, useCallback } from 'react';
import { X, Copy, Check, Trash2, Terminal, History } from 'lucide-react';
import { SwarmState, SwarmAgent } from './types';
import { swarmDataEngine } from './services/swarmDataEngine';
import { TopBarControls } from './components/TopBarControls';
import { SwarmCanvas } from './components/SwarmCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { TraceWaterfall } from './components/TraceWaterfall';
import { ActivityBoard } from './components/ActivityBoard';
import { SessionHistory, HistoryMatches } from './components/SessionHistory';
import './activity.css';

export interface SwarmVisualizerTabProps {
  className?: string;
}

// Native dialogs keep focus inside the active panel and restore it on close.
function ActivityDialog({
  label,
  close,
  children,
  side = false,
}: {
  label: string;
  close: () => void;
  children: React.ReactNode;
  side?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={side ? 'activity-drawer' : 'activity-log'}
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {children}
    </dialog>
  );
}

export const SwarmVisualizerTab: React.FC<SwarmVisualizerTabProps> = ({ className = '' }) => {
  // Swarm Engine telemetry state
  const [state, setState] = useState<SwarmState>(() => swarmDataEngine.getState());
  const filterQuery = state.filterQuery;
  const [isWaterfallCollapsed, setIsWaterfallCollapsed] = useState(true);
  const [showMap, setShowMap] = useState(false);
  const [showTerminalLogs, setShowTerminalLogs] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [copyState, setCopyState] = useState<'Copy' | 'Copied' | 'Copy failed'>('Copy');
  const [docked, setDocked] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const logsRef = useRef<HTMLDivElement>(null);
  const followLogs = useRef(true);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setDocked(entry.contentRect.width >= 1000));
    observer.observe(boardRef.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!state.selectedAgent) setInspecting(false);
  }, [state.selectedAgent]);

  useEffect(() => {
    if (!showTerminalLogs) {
      followLogs.current = true;
      setCopyState('Copy');
    } else if (logsRef.current && followLogs.current) {
      logsRef.current.scrollTop = logsRef.current.scrollHeight;
    }
  }, [state.terminalLogs, showTerminalLogs]);
  useEffect(() => {
    if (copyState === 'Copy') return;
    const timer = setTimeout(() => setCopyState('Copy'), 2000);
    return () => clearTimeout(timer);
  }, [copyState]);

  useEffect(() => {
    swarmDataEngine.start();
    setState(swarmDataEngine.getState());

    const unsubscribe = swarmDataEngine.subscribe((nextState) => {
      setState(nextState);
    });

    return () => {
      unsubscribe();
      swarmDataEngine.stop();
      swarmDataEngine.selectAgent(null);
      swarmDataEngine.setFilterQuery('');
    };
  }, []);

  const handleSelectAgent = (agentId: string) => {
    swarmDataEngine.selectAgent(agentId);
    setInspecting(true);
  };

  const handleCloseInspector = useCallback(() => {
    setInspecting(false);
    swarmDataEngine.selectAgent(null);
  }, []);

  const handleFilterChange = (query: string) => {
    swarmDataEngine.setFilterQuery(query);
  };

  // Flattened list of all agents across clusters for inspector selector
  const allAgents = useMemo<SwarmAgent[]>(() => {
    return state.clusters.flatMap((cluster) => cluster.agents);
  }, [state.clusters]);

  const activeAgent = state.selectedAgent;

  // Copy raw terminal logs to clipboard
  const handleCopyLogs = async () => {
    const raw = state.terminalLogs
      .map(
        (l) =>
          `[${new Date(l.timestamp).toISOString()}] [${l.level.toUpperCase()}] ${l.agentId ? `(${l.agentId}) ` : ''}${l.message}`,
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(raw);
      setCopyState('Copied');
    } catch {
      setCopyState('Copy failed');
    }
  };
  const inspector = inspecting && activeAgent && (
    <InspectorPanel
      key={activeAgent.id}
      agent={activeAgent}
      allAgents={allAgents}
      onSelectAgent={handleSelectAgent}
      onClose={handleCloseInspector}
      onApprove={(agentId, actionId) => swarmDataEngine.approveAction(agentId, actionId)}
      onReject={(agentId, actionId) => swarmDataEngine.rejectAction(agentId, actionId)}
      onRetry={(agentId) => swarmDataEngine.retryAgent(agentId)}
      onSendPrompt={(agentId, prompt) => swarmDataEngine.sendPrompt(agentId, prompt)}
      viewMode={state.viewMode}
      className="h-full border-none"
    />
  );
  const root = allAgents.find((agent) => agent.id === state.rootSessionId);
  const spans = (activeAgent || root)?.traceSpans || [];
  const workerClusters = useMemo(
    () =>
      !root
        ? []
        : state.clusters
            .map((cluster) => {
              const agents = cluster.agents.filter((agent) => agent.id !== state.rootSessionId);
              return {
                ...cluster,
                agents,
                activeCount: agents.filter((a) => !['completed', 'idle'].includes(a.status)).length,
              };
            })
            .filter((cluster) => cluster.agents.length),
    [state.clusters, state.rootSessionId, root],
  );
  const openSession = (id: string) => {
    handleFilterChange('');
    setShowMap(false);
    setInspecting(false);
    void swarmDataEngine.loadSession(id, { mode: 'history' });
  };

  return (
    <div
      ref={boardRef}
      data-paused={state.viewMode === 'history' || !state.isRunning || !!state.telemetryError}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && docked && inspector && !showTerminalLogs && !event.defaultPrevented) {
          event.preventDefault();
          handleCloseInspector();
        }
      }}
      className={`agent-activity w-full h-full flex flex-col text-slate-100 select-none overflow-hidden relative ${className}`}
    >
      {/* Top Bar Controls & Telemetry Stats */}
      <TopBarControls
        stats={state.stats}
        filterQuery={filterQuery}
        onFilterChange={handleFilterChange}
        isRunning={state.isRunning}
        onToggleRunning={() => {
          if (state.isRunning) {
            swarmDataEngine.stop();
          } else {
            swarmDataEngine.start();
          }
        }}
        currentAlignment={state.viewAlignment}
        onAlignView={(align) => swarmDataEngine.setViewAlignment(align)}
        showLogsModal={showTerminalLogs}
        onToggleLogsModal={() => setShowTerminalLogs((prev) => !prev)}
        sessions={state.availableSessions}
        activeSessionId={state.viewMode === 'live' ? state.selectedAgentId : state.selectedSessionId}
        onSelectSession={openSession}
        viewMode={state.viewMode}
        hasBackgroundLiveAgent={state.hasBackgroundLiveAgent}
        onSwitchToLive={() => swarmDataEngine.setViewMode('live')}
        onToggleViewMode={(mode) => swarmDataEngine.setViewMode(mode)}
      />

      {!state.isRunning ? (
        <div className="activity-connection-error" role="status">
          Monitoring paused. Resume to receive updates.
        </div>
      ) : (
        state.telemetryError && (
          <div className="activity-connection-error" role="status">
            {state.telemetryError}
          </div>
        )
      )}
      {/* Main Workspace Layout */}
      <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden">
        {/* Workspace Upper Region: Canvas & Inspector */}
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          {/* Central Multi-Agent Graph Canvas */}
          <div className="flex-1 min-w-0 h-full relative overflow-hidden bg-[#0A0D14]">
            {state.viewMode === 'live' ? (
              <ActivityBoard
                agents={allAgents}
                selectedAgentId={activeAgent?.id || null}
                onSelectAgent={handleSelectAgent}
                onClearSelection={handleCloseInspector}
                query={filterQuery}
                onClearSearch={() => handleFilterChange('')}
                isRunning={state.isRunning}
                isLoading={!state.lastSyncedAt}
                error={state.telemetryError}
              />
            ) : filterQuery.trim() ? (
              <HistoryMatches sessions={state.availableSessions} query={filterQuery} select={openSession} />
            ) : !root || state.historyError || state.loadingSessionId ? (
              <div className="activity-empty h-full" role="status">
                <History size={26} />
                <h3>
                  {state.loadingSessionId
                    ? 'Loading session…'
                    : state.historyError ||
                      (state.availableSessions.length ? 'Choose a session' : 'No session history yet')}
                </h3>
                {state.historyError && state.selectedSessionId && (
                  <button onClick={() => swarmDataEngine.loadSession(state.selectedSessionId!, { mode: 'history' })}>
                    Try again
                  </button>
                )}
              </div>
            ) : (
              <SessionHistory
                key={root.id}
                root={root}
                workers={workerClusters.flatMap((c) => c.agents)}
                inspect={handleSelectAgent}
                showMap={showMap}
                toggleMap={() => setShowMap((v) => !v)}
              >
                <SwarmCanvas
                  clusters={workerClusters}
                  stats={state.stats}
                  selectedAgentId={activeAgent?.id || null}
                  onSelectAgent={handleSelectAgent}
                  viewAlignment="TOP"
                  filterQuery={filterQuery}
                  isRunning={false}
                  sessionId={state.selectedSessionId || state.activeSession?.sessionId || undefined}
                  workspaceName={state.activeSession?.workspaceName}
                  model={state.activeSession?.model}
                  agentName={state.activeSession?.name}
                  agentStatus={state.activeSession?.status}
                  agentDetail={state.activeSession?.detail || state.activeSession?.taskSummary}
                  turns={state.turns || []}
                  activeTurnIndex={state.activeTurnIndex}
                  viewMode={state.viewMode}
                  onToggleClusterCollapse={(clusterId) => swarmDataEngine.toggleClusterCollapse(clusterId)}
                  className="w-full min-h-0 flex-1"
                />
              </SessionHistory>
            )}
          </div>
          {inspector &&
            (docked ? (
              <div className="activity-inspector-dock">{inspector}</div>
            ) : (
              <ActivityDialog label="Agent inspector" side close={handleCloseInspector}>
                {inspector}
              </ActivityDialog>
            ))}
        </div>

        {/* Workspace Bottom Region: Trace Waterfall Timeline */}
        {state.viewMode === 'history' &&
          root &&
          !filterQuery.trim() &&
          showMap &&
          (spans.length > 0 || (state.turns?.length ?? 0) > 1) && (
            <div className="shrink-0 border-t border-white/[0.08] bg-[#0E121B] z-10">
              <TraceWaterfall
                cursorMs={state.timeTravelCursorMs}
                maxTimeMs={state.maxTimeMs}
                onTimeTravelChange={(ms) => swarmDataEngine.setTimeTravelCursor(ms)}
                isSynchronized={state.isSynchronizedWithArize}
                onToggleSync={() => swarmDataEngine.toggleArizeSync()}
                spans={spans}
                turns={state.turns || []}
                isCollapsed={isWaterfallCollapsed}
                onToggleCollapse={() => setIsWaterfallCollapsed((prev) => !prev)}
                className="w-full"
              />
            </div>
          )}
      </div>

      {/* Raw Terminal Logs Viewer Modal / Drawer */}
      {showTerminalLogs && (
        <ActivityDialog label="Activity event log" close={() => setShowTerminalLogs(false)}>
          <div className="w-full max-w-4xl h-[70vh] bg-[#0C0D12] border border-white/15 rounded-xl shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 py-3 bg-[#12151F] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Terminal size={15} className="text-[#5E6AD2]" />
                <span className="text-xs font-mono font-semibold text-white tracking-wide">Activity log</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 border border-white/10 text-slate-400">
                  {state.terminalLogs.length} events
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!state.terminalLogs.length}
                  onClick={handleCopyLogs}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-slate-300 hover:text-white transition-colors"
                  title="Copy logs to clipboard"
                >
                  {copyState === 'Copied' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  <span role="status">{copyState}</span>
                </button>
                <button
                  type="button"
                  onClick={() => swarmDataEngine.clearTerminalLogs()}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/5 hover:bg-rose-500/10 text-xs text-slate-300 hover:text-rose-400 transition-colors"
                  title="Clear event logs"
                >
                  <Trash2 size={12} />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  aria-label="Close event log"
                  onClick={() => setShowTerminalLogs(false)}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/5 transition-colors ml-1"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Modal Logs Body */}
            <div
              ref={logsRef}
              onScroll={(event) => {
                const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
                followLogs.current = scrollHeight - scrollTop - clientHeight < 24;
              }}
              className="flex-1 p-4 overflow-y-auto font-mono text-[11px] leading-relaxed space-y-1.5 bg-[#08090E]"
            >
              {state.terminalLogs.length === 0 ? (
                <div className="text-center py-12 text-slate-500">No log entries recorded yet.</div>
              ) : (
                state.terminalLogs.map((log) => {
                  const levelColors =
                    {
                      info: 'text-sky-400 bg-sky-500/10 border-sky-500/20',
                      warn: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
                      error: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
                      success: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
                    }[log.level] || 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20';

                  const timeStr = new Date(log.timestamp).toLocaleTimeString();

                  return (
                    <div
                      key={log.id}
                      className="flex items-start gap-2.5 py-1 px-2 rounded hover:bg-white/[0.02] border-b border-white/[0.02]"
                    >
                      <span className="text-zinc-400 shrink-0">{timeStr}</span>
                      <span
                        className={`text-[9px] font-semibold px-1.5 py-0.2 rounded border uppercase shrink-0 ${levelColors}`}
                      >
                        {log.level}
                      </span>
                      {log.agentId && <span className="text-[#2DD4BF] font-semibold shrink-0">[{log.agentId}]</span>}
                      <span className="text-zinc-300 break-all">{log.message}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </ActivityDialog>
      )}
    </div>
  );
};
