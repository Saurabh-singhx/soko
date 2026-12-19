import type {
  AgentCluster,
  DiscoveredSessionSummary,
  ReasoningStep,
  SwarmAgent,
  SwarmAgentStatus,
  SwarmState,
  SwarmStateListener,
  TerminalLogEntry,
  TranscriptTurn,
} from '../types.ts';
import { connectionService } from '../../../services/connection.ts';
import type { AgentActivityStatus, AgentSessionInfo } from '../../../types/index.ts';

export interface DynamicRoleVisuals {
  category: string;
  clusterTitle: string;
  iconType: string;
  themeColor: 'cyan' | 'amber' | 'purple' | 'emerald' | 'indigo' | 'rose' | 'orange' | 'sky';
  accentColor: string;
}

/**
 * Maps arbitrary agent roles or titles into dynamic visual themes, icons, and color palettes.
 * Supports 1, 2, 4, 6, 8+ distinct cluster roles.
 */
export function resolveRoleVisuals(roleOrName: string): DynamicRoleVisuals {
  const text = (roleOrName || '').toLowerCase();

  // 1. Security / Audit / Auth / RBAC / Vulnerability
  if (
    text.includes('audit') ||
    text.includes('security') ||
    text.includes('auth') ||
    text.includes('rbac') ||
    text.includes('secret') ||
    text.includes('leak') ||
    text.includes('cve') ||
    text.includes('vulnerability') ||
    text.includes('guard') ||
    text.includes('policy')
  ) {
    return {
      category: 'security',
      clusterTitle: 'DB & Security Auditors',
      iconType: 'auditor',
      themeColor: 'amber',
      accentColor: '#F59E0B',
    };
  }

  // 2. QA / Testing / Verification / E2E
  if (
    text.includes('qa') ||
    text.includes('test') ||
    text.includes('vitest') ||
    text.includes('playwright') ||
    text.includes('cypress') ||
    text.includes('verify') ||
    text.includes('verifier') ||
    text.includes('spec') ||
    text.includes('benchmark') ||
    text.includes('coverage') ||
    text.includes('assert')
  ) {
    return {
      category: 'qa',
      clusterTitle: 'QA & Test Engineers',
      iconType: 'qa',
      themeColor: 'emerald',
      accentColor: '#10B981',
    };
  }

  // 3. UI / Frontend / Design / Components / Canvas / Mobile
  if (
    text.includes('ui') ||
    text.includes('frontend') ||
    text.includes('component') ||
    text.includes('design') ||
    text.includes('mobile') ||
    text.includes('visual') ||
    text.includes('css') ||
    text.includes('layout') ||
    text.includes('style') ||
    text.includes('canvas') ||
    text.includes('view')
  ) {
    return {
      category: 'frontend',
      clusterTitle: 'UI & Frontend Architects',
      iconType: 'design',
      themeColor: 'purple',
      accentColor: '#A855F7',
    };
  }

  // 4. Database / Storage / Migrations / Cache
  if (
    text.includes('db') ||
    text.includes('database') ||
    text.includes('sql') ||
    text.includes('migration') ||
    text.includes('cache') ||
    text.includes('redis') ||
    text.includes('prisma') ||
    text.includes('storage') ||
    text.includes('blob') ||
    text.includes('s3')
  ) {
    return {
      category: 'database',
      clusterTitle: 'Database & Storage Engineers',
      iconType: 'database',
      themeColor: 'orange',
      accentColor: '#F97316',
    };
  }

  // 5. System Monitor / Watchdog / Stall Monitor / Sentinel
  if (
    text.includes('monitor') ||
    text.includes('watchdog') ||
    text.includes('stall') ||
    text.includes('sentinel') ||
    text.includes('supervisor') ||
    text.includes('gate') ||
    text.includes('heartbeat')
  ) {
    return {
      category: 'monitor',
      clusterTitle: 'System Stall Monitors',
      iconType: 'monitor',
      themeColor: 'rose',
      accentColor: '#F43F5E',
    };
  }

  // 6. Performance / Profiler / Metrics / Telemetry / Latency
  if (
    text.includes('perf') ||
    text.includes('profil') ||
    text.includes('latency') ||
    text.includes('metric') ||
    text.includes('telemetry') ||
    text.includes('otel') ||
    text.includes('tracing')
  ) {
    return {
      category: 'analytics',
      clusterTitle: 'Performance & Telemetry',
      iconType: 'analytics',
      themeColor: 'sky',
      accentColor: '#0EA5E9',
    };
  }

  // 7. DevOps / Deploy / Cloud / Infra / Network / Docker
  if (
    text.includes('devops') ||
    text.includes('deploy') ||
    text.includes('cloud') ||
    text.includes('docker') ||
    text.includes('infra') ||
    text.includes('pipeline') ||
    text.includes('network') ||
    text.includes('gateway')
  ) {
    return {
      category: 'network',
      clusterTitle: 'DevOps & Infrastructure',
      iconType: 'network',
      themeColor: 'indigo',
      accentColor: '#6366F1',
    };
  }

  // 8. Backend / Engine / Core / Server / API / RPC / Remote
  if (
    text.includes('backend') ||
    text.includes('engine') ||
    text.includes('worker') ||
    text.includes('core') ||
    text.includes('server') ||
    text.includes('api') ||
    text.includes('graphql') ||
    text.includes('rpc') ||
    text.includes('remote')
  ) {
    return {
      category: 'backend',
      clusterTitle: 'Backend Core Workers',
      iconType: 'worker',
      themeColor: 'cyan',
      accentColor: '#06B6D4',
    };
  }

  // Dynamic role title derivation
  const title = roleOrName
    ? roleOrName
        .split(/[-_ ]+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')
    : 'Specialist Agents';

  return {
    category: text.replace(/[^a-z0-9]/g, '_') || 'custom',
    clusterTitle: `${title} Cluster`,
    iconType: 'worker',
    themeColor: 'cyan',
    accentColor: '#3B82F6',
  };
}

/**
 * Extracts and derives proper subagent role and clean task description
 * from discovered session metadata, taskSummary, transcript turns, and dispatch prompts.
 */
export function extractSubagentRoleAndTask(
  sess: DiscoveredSessionSummary | AgentSessionInfo,
  turns: TranscriptTurn[] = [],
  index: number = 0
): { role: string; taskSummary: string } {
  const rawRole = ((sess as any).role || '').trim();
  const rawName = (sess.name || '').trim();
  const workspaceName = (sess.workspaceName || '').trim().toLowerCase();
  let rawTask = (sess.taskSummary || '').trim();

  let fullPrompt = '';
  if (turns && turns.length > 0) {
    fullPrompt = (turns[0]?.userInput || '').trim();
    if (!fullPrompt && turns[0]?.thinking && turns[0].thinking.length > 0) {
      fullPrompt = turns[0].thinking[0].split('\n')[0] || '';
    }
  }

  // 1. Clean Task Summary
  let cleanTask = '';

  // Check both rawTask and fullPrompt for explicit task tags
  const candidates = [rawTask, fullPrompt].filter(Boolean);
  for (const candidate of candidates) {
    const taskMatch = candidate.match(/<(?:original_task|task|user_task|assignment)>([\s\S]*?)<\/(?:original_task|task|user_task|assignment)>/i);
    if (taskMatch && taskMatch[1]) {
      cleanTask = taskMatch[1].trim();
      break;
    }
  }

  // If no explicit task tag found, strip system wrappers and metadata
  if (!cleanTask) {
    const cleanSource = (src: string) => {
      if (!src) return '';
      return src
        .replace(/The following is a <SYSTEM_MESSAGE>[\s\S]*?(?:attention to\.|<\/?SYSTEM_MESSAGE>|\n\n)/gi, '')
        .replace(/<\/?SYSTEM_MESSAGE>/gi, '')
        .replace(/<Identity>[\s\S]*?(?:<\/Identity>|$)/gi, '')
        .replace(/\[Message\][\s\S]*?\bcontent=\s*/gi, '')
        .replace(/^content=\s*/i, '')
        .trim();
    };

    const cleanedRaw = cleanSource(rawTask);
    const cleanedFull = cleanSource(fullPrompt);

    // If cleanedRaw was truncated (starts with fragment or is very short) and cleanedFull is more descriptive, prefer cleanedFull
    if (cleanedFull && (!cleanedRaw || cleanedFull.length > cleanedRaw.length + 10 || cleanedRaw.length < 15)) {
      cleanTask = cleanedFull;
    } else {
      cleanTask = cleanedRaw || cleanedFull;
    }
  }

  // Strip markdown headers from beginning of task text
  cleanTask = cleanTask.replace(/^#+\s+/gm, '').trim();

  // Take first meaningful sentence or paragraph if lengthy
  const firstParagraph = cleanTask.split(/\n\s*\n/)[0]?.trim() || cleanTask;
  if (firstParagraph) {
    cleanTask = firstParagraph.replace(/\s+/g, ' ').slice(0, 240);
  }

  // 2. Extract Proper Role
  let properRole = '';

  const isGeneric = (r: string) => {
    const l = (r || '').trim().toLowerCase();
    return (
      !l ||
      l === 'sub-agent' ||
      l === 'subagent' ||
      l === 'agent' ||
      l === 'specialist agent' ||
      l === 'teamwork agent' ||
      l.startsWith('specialist agent')
    );
  };

  // Check if explicit role is non-generic
  if (!isGeneric(rawRole)) {
    properRole = rawRole;
  }

  // Check name if role was generic
  if (!properRole && rawName) {
    const lName = rawName.toLowerCase();
    const isIdOrWorkspace =
      lName === workspaceName ||
      lName === sess.sessionId.toLowerCase() ||
      lName === sess.sessionId.slice(0, 8).toLowerCase();
    if (!isIdOrWorkspace && !isGeneric(rawName)) {
      properRole = rawName;
    }
  }

  // Check task summary or raw transcript for role markers across all sources
  const textSources = [rawTask, fullPrompt].filter(Boolean);
  if (!properRole) {
    for (const src of textSources) {
      // 2a. Header inside <Identity> block, e.g. # SWE Light Implementer
      const identityHeaderMatch = src.match(/<Identity>[\s\S]*?#+\s*([A-Za-z0-9_\- ]{3,40})/i);
      if (identityHeaderMatch && identityHeaderMatch[1]) {
        properRole = identityHeaderMatch[1].trim();
        break;
      }
      // 2b. Explicit roles tag, e.g. "roles: reviewer, qa" or "Role: Security Auditor"
      const rolesMatch = src.match(/(?:roles?|Identity|Role)\s*:\s*([A-Za-z0-9_\-, ]{3,40})/i);
      if (rolesMatch && rolesMatch[1] && !isGeneric(rolesMatch[1])) {
        properRole = rolesMatch[1].trim();
        break;
      }
      // 2c. "You are an? <Role>" pattern
      const youAreMatch = src.match(
        /You are (?:a|an)\s+([A-Za-z0-9_\- ]{3,40}?)(?:,|\.|\s+specializing|\s+in|\s+responsible|\s+with\b|\s+one\b)/i
      );
      if (youAreMatch && youAreMatch[1] && !isGeneric(youAreMatch[1])) {
        properRole = youAreMatch[1].trim();
        break;
      }
      // 2d. Explicit <role> or <identity> tags
      const tagMatch = src.match(/<(?:role|identity)>([A-Za-z0-9_\- ]{3,40})<\/(?:role|identity)>/i);
      if (tagMatch && tagMatch[1] && !isGeneric(tagMatch[1])) {
        properRole = tagMatch[1].trim();
        break;
      }
    }
  }

  // If still generic, infer from task intent keywords
  if (!properRole || isGeneric(properRole)) {
    const text = `${cleanTask} ${rawTask} ${fullPrompt}`.toLowerCase();
    if (text.includes('security') || text.includes('audit') || text.includes('cve') || text.includes('vulnerability') || text.includes('auth') || text.includes('rbac') || text.includes('jwt') || text.includes('secret')) {
      properRole = 'Security Auditor';
    } else if (text.includes('qa') || text.includes('test') || text.includes('verify') || text.includes('spec') || text.includes('assertion') || text.includes('vitest') || text.includes('playwright') || text.includes('cypress') || text.includes('defect')) {
      properRole = 'QA Engineer';
    } else if (text.includes('ui') || text.includes('frontend') || text.includes('css') || text.includes('design') || text.includes('canvas') || text.includes('layout') || text.includes('component') || text.includes('tailwind')) {
      properRole = 'UI Architect';
    } else if (text.includes('database') || text.includes('sql') || text.includes('migration') || text.includes('db') || text.includes('redis') || text.includes('cache') || text.includes('postgres')) {
      properRole = 'Database Engineer';
    } else if (text.includes('monitor') || text.includes('watchdog') || text.includes('stall') || text.includes('sentinel')) {
      properRole = 'System Stall Monitor';
    } else if (text.includes('perf') || text.includes('latency') || text.includes('telemetry') || text.includes('profil') || text.includes('leak')) {
      properRole = 'Performance Engineer';
    } else if (text.includes('devops') || text.includes('deploy') || text.includes('docker') || text.includes('cloud') || text.includes('k8s')) {
      properRole = 'DevOps Engineer';
    } else if (text.includes('backend') || text.includes('api') || text.includes('server') || text.includes('service') || text.includes('bridge')) {
      properRole = 'Backend Engineer';
    } else if (text.includes('review') || text.includes('critique') || text.includes('inspector')) {
      properRole = 'Code Reviewer';
    } else if (text.includes('fix') || text.includes('implement') || text.includes('feature') || text.includes('refactor') || text.includes('bug')) {
      properRole = 'Code Implementer';
    } else {
      properRole = `Specialist Agent ${index + 1}`;
    }
  }

  // Format properRole: handle comma-separated lists and capitalize acronyms (QA, UI, UX, DB, SWE, DevOps, etc.)
  const acronyms: Record<string, string> = {
    QA: 'QA',
    UI: 'UI',
    UX: 'UX',
    DB: 'DB',
    SWE: 'SWE',
    API: 'API',
    CLI: 'CLI',
    CVE: 'CVE',
    E2E: 'E2E',
    DAG: 'DAG',
    DEVOPS: 'DevOps',
    JWT: 'JWT',
    RBAC: 'RBAC',
    REST: 'REST',
    AI: 'AI',
    ML: 'ML',
  };
  const formatWord = (w: string) => {
    const upper = w.toUpperCase();
    if (acronyms[upper]) return acronyms[upper];
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  };

  if (properRole.includes(',')) {
    properRole = properRole
      .split(',')
      .map((s) => s.trim().split(/[\s_\-]+/).filter(Boolean).map(formatWord).join(' '))
      .filter(Boolean)
      .join(' / ');
  } else {
    properRole = properRole
      .replace(/[_\-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map(formatWord)
      .join(' ');
  }

  if (!cleanTask) {
    cleanTask = `Executing ${properRole} assignment`;
  }

  return { role: properRole, taskSummary: cleanTask };
}

/**
 * SwarmDataEngine
 *
 * Real-time dynamic multi-agent telemetry and historical replay engine for Soko.
 * Ingests real CLI agent sessions, sub-agents, transcripts, thinking steps,
 * file diffs, and tool execution spans from Soko Bridge.
 *
 * Zero mock fixtures or static 28-worker dummy data.
 * Pure real telemetry with dynamic N-cluster grouping and turn-based time travel.
 */
export class SwarmDataEngine {
  private static instance: SwarmDataEngine;
  public listeners: Set<SwarmStateListener> = new Set();
  public state: SwarmState;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private unsubNotification: (() => void) | null = null;
  private unsubActivity: (() => void) | null = null;
  private transcriptCache: Map<string, { mtimeMs: number; turns: TranscriptTurn[] }> = new Map();
  private revision = 0;
  private liveSnapshot: SwarmState | null = null;
  public isSyncing = false;
  public hasPendingSync = false;

  // Real token rate tracking (delta tokens over elapsed time, no mock rate)
  private tokenSessionKey = '';
  private lastTokenCheckTime = 0;
  private lastTotalTokens = 0;
  private currentCalculatedTokenRate = 0;

  private constructor() {
    this.state = this.buildInitialState();
  }

  public static getInstance(): SwarmDataEngine {
    if (!SwarmDataEngine.instance) {
      SwarmDataEngine.instance = new SwarmDataEngine();
    }
    return SwarmDataEngine.instance;
  }

  /**
   * Subscribe to state updates. Returns an unsubscription function.
   */
  public subscribe(listener: SwarmStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Current snapshot of the swarm visualizer state.
   */
  public getState(): SwarmState {
    return this.state;
  }

  /**
   * Query whether the live streaming engine is active.
   */
  public isRunning(): boolean {
    return this.state.isRunning;
  }

  /**
   * Start live streaming and telemetry ingestion.
   * Starts timers and subscriptions ONLY upon explicit user invocation.
   */
  public start(): void {
    if (this.state.isRunning) return;

    this.state = {
      ...this.state,
      isRunning: true,
      stats: {
        ...this.state.stats,
        isRunning: true,
      },
    };

    this.addTerminalLog('info', 'Swarm telemetry engine connected. Monitoring real agent sessions.');

    // Connect to Soko connectionService for notifications (completion, subagent events)
    try {
      this.unsubNotification = connectionService.onNotification((notif) => {
        if (
          notif.isSubagent ||
          notif.isAgentDone ||
          notif.isTaskDone ||
          notif.appName?.includes('Agent') ||
          notif.title?.includes('Agent') ||
          notif.title?.includes('Sub-Agent')
        ) {
          this.addTerminalLog('info', `[Notification] ${notif.title}: ${notif.body}`);
          if (this.state.viewMode === 'live') {
            this.syncLiveTelemetry().catch(() => {});
          } else {
            this.checkBackgroundLiveAgentStatus().catch(() => {});
          }
        }
      });
    } catch (err) {
      console.warn('[SwarmDataEngine] Notification subscription failed:', err);
    }

    // Connect to Soko connectionService for real-time agent activity stream
    try {
      this.unsubActivity = connectionService.subscribeAgentActivity((activity) => {
        this.handleExternalAgentActivity(activity);
      });
    } catch (err) {
      console.warn('[SwarmDataEngine] Activity subscription failed:', err);
    }

    // Trigger initial live telemetry sync
    this.syncLiveTelemetry().catch((err) => {
      console.warn('[SwarmDataEngine] Initial telemetry sync error:', err);
    });

    // Real-time update loop (1.5s tick)
    this.tickInterval = setInterval(() => {
      this.tick();
    }, 1500);

    this.notify();
  }

  /**
   * Stop live simulation and tear down all timers and subscriptions immediately.
   * Strictly enforces 0% CPU consumption when stopped.
   */
  public stop(): void {
    if (!this.state.isRunning && !this.tickInterval && !this.state.loadingSessionId) return;

    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }

    if (this.unsubNotification) {
      this.unsubNotification();
      this.unsubNotification = null;
    }

    if (this.unsubActivity) {
      this.unsubActivity();
      this.unsubActivity = null;
    }

    this.revision++;
    this.hasPendingSync = false;
    this.currentCalculatedTokenRate = 0;

    this.state = {
      ...this.state,
      isRunning: false,
      historyError: this.state.loadingSessionId ? 'Session loading paused.' : this.state.historyError,
      loadingSessionId: null,
      stats: {
        ...this.state.stats,
        isRunning: false,
        tokenRate: 0,
      },
    };

    this.addTerminalLog('info', 'Telemetry monitoring paused.');
    this.notify();
  }

  /**
   * Set view mode between 'live' streaming and 'history' replay.
   */
  public setViewMode(mode: 'live' | 'history'): void {
    if (this.state.viewMode === mode && this.state.isLiveSource === (mode === 'live')) return;

    this.revision++;
    const { availableSessions, terminalLogs, isRunning, telemetryError, lastSyncedAt } = this.state;
    if (mode === 'history') this.liveSnapshot = this.state;
    const base = mode === 'live' && this.liveSnapshot ? this.liveSnapshot : this.buildInitialState();
    this.state = {
      ...base, availableSessions, terminalLogs, isRunning, telemetryError, lastSyncedAt,
      viewMode: mode, isLiveSource: mode === 'live',
      selectedAgent: null, selectedAgentId: null, filterQuery: '',
      stats: { ...base.stats, viewMode: mode, isRunning, tokenRate: 0 },
    };
    if (mode === 'live') this.liveSnapshot = null;
    this.notify();
    if (mode === 'live' && isRunning) void this.syncLiveTelemetry();
  }

  /**
   * Backwards-compatible toggle for live source.
   */
  public setLiveSource(isLive: boolean): void {
    this.setViewMode(isLive ? 'live' : 'history');
  }

  /**
   * Load any discovered session (root or subagent) for detailed inspection and replay.
   */
  public async loadSession(sessionId: string, options: { mode?: 'live' | 'history' } = {}): Promise<void> {
    if (options.mode) this.setViewMode(options.mode);
    const revision = ++this.revision;
    const history = this.state.viewMode === 'history';
    if (history) {
      // Never label the previous transcript with the newly chosen session.
      this.state = {
        ...this.state, loadingSessionId: sessionId, historyError: null,
        selectedSessionId: sessionId, rootSessionId: null, activeSession: null,
        clusters: [], turns: [], selectedAgent: null, selectedAgentId: null,
        activeTurnIndex: 0, maxTimeMs: 0, timeTravelCursorMs: 0,
      };
      this.notify();
    }
    try {
      const transcriptRes = await connectionService.fetchSessionTranscript(sessionId);
      if (revision !== this.revision) return;
      if (!transcriptRes?.success || !Array.isArray(transcriptRes.turns)) throw new Error('Transcript unavailable');
      const turns: TranscriptTurn[] = transcriptRes.turns;

      // 2. Refresh discovered sessions if empty
      let availableSessions = this.state.availableSessions;
      if (availableSessions.length === 0) {
        const rawSessions = await connectionService.fetchDiscoveredAgentSessions();
        availableSessions = this.mapRawSessionsToSummaries(rawSessions || []);
      }

      const activeSession = availableSessions.find((s) => s.sessionId === sessionId) || {
        sessionId,
        name: sessionId.slice(0, 8),
        mtimeMs: Date.now(),
        isLocked: false,
        status: 'completed',
        role: 'Orchestrator',
      };

      // 3. Find child subagents of this session
      const childSessions = this.collectDescendantSessions(
        availableSessions,
        sessionId,
        false
      );

      // 4. Fetch transcripts for child subagents
      const childTranscripts = new Map<string, TranscriptTurn[]>();
      await Promise.all(
        childSessions.map(async (child) => {
          try {
            const cached = this.transcriptCache.get(child.sessionId);
            if (cached && cached.mtimeMs === child.mtimeMs) {
              childTranscripts.set(child.sessionId, cached.turns);
              return;
            }
            const res = await connectionService.fetchSessionTranscript(child.sessionId);
            if (res && res.success && Array.isArray(res.turns)) {
              this.transcriptCache.set(child.sessionId, {
                mtimeMs: child.mtimeMs,
                turns: res.turns,
              });
              childTranscripts.set(child.sessionId, res.turns);
            }
          } catch {
            // Ignore individual child transcript failure
          }
        })
      );

      // 5. Build SwarmAgents from child sessions
      if (revision !== this.revision) return;
      const agents: SwarmAgent[] = [this.mapSessionToSwarmAgent(activeSession, turns), ...childSessions.map((child) => {
        const cTurns = childTranscripts.get(child.sessionId) || [];
        return this.mapSessionToSwarmAgent(child, cTurns);
      })];

      // 6. Dynamically group subagents into N clusters
      const clusters = this.groupSubagentsIntoClusters(agents);

      // 7. Determine time bounds & turn cursor
      let maxTimeMs = 60000;
      if (turns.length > 1) {
        const firstTime = turns[0].timestamp;
        const lastTime = turns[turns.length - 1].timestamp;
        maxTimeMs = Math.max(5000, lastTime - firstTime);
      } else if (turns.length === 1) {
        maxTimeMs = 10000;
      }

      const activeTurnIndex = Math.max(0, turns.length - 1);
      const isSessionActive = Boolean(
        activeSession.isLocked ||
        activeSession.status === 'working' ||
        activeSession.status === 'active' ||
        activeSession.status === 'thinking' ||
        activeSession.status === 'waiting' ||
        childSessions.some((child) => this.isSessionRecentlyActive(child))
      );

      const targetMode: 'live' | 'history' =
        options.mode || (history || !isSessionActive ? 'history' : 'live');

      let selectedAgentId = this.state.selectedAgentId;
      if (!selectedAgentId || !agents.some((a) => a.id === selectedAgentId)) {
        selectedAgentId = agents[0]?.id || null;
      }

      this.state = {
        ...this.state,
        clusters,
        availableSessions,
        selectedSessionId: sessionId,
        loadingSessionId: null,
        historyError: null,
        rootSessionId: sessionId,
        activeSession,
        turns,
        viewMode: targetMode,
        isLiveSource: targetMode === 'live',
        activeTurnIndex,
        timeTravelCursorMs: maxTimeMs,
        maxTimeMs,
        selectedAgentId,
        selectedAgent: agents.find((a) => a.id === selectedAgentId) || null,
        stats: {
          ...this.state.stats,
          activeClusters: clusters.length,
          totalParallel: agents.length,
          timeTravelCursorMs: maxTimeMs,
          maxTimeMs,
          viewMode: targetMode,
          tokenRate: targetMode === 'history' ? 0 : this.currentCalculatedTokenRate,
        },
      };

      this.addTerminalLog(
        'info',
        `Loaded session [${sessionId.slice(0, 8)}] (${turns.length} turns, ${agents.length} subagents).`
      );
      this.notify();
    } catch {
      if (revision !== this.revision) return;
      if (history) {
        this.state = { ...this.state, loadingSessionId: null, historyError: 'Could not load this session.' };
      }
      this.addTerminalLog('error', 'Could not load session history.');
      this.notify();
    }
  }

  /**
   * Set time travel cursor in milliseconds. Replays history up to that point.
   */
  public setTimeTravelCursor(ms: number): void {
    const clamped = Math.max(0, Math.min(ms, this.state.maxTimeMs));
    const turns = this.state.turns || [];

    let activeTurnIndex = 0;
    if (turns.length > 0) {
      if (this.state.maxTimeMs > 0) {
        const pct = clamped / this.state.maxTimeMs;
        activeTurnIndex = Math.min(turns.length - 1, Math.max(0, Math.floor(pct * turns.length)));
      } else {
        activeTurnIndex = turns.length - 1;
      }
    }

    this.applyTurnScrubbing(activeTurnIndex, clamped);
  }

  /**
   * Directly scrub to an explicit turn index for fine-grained replay.
   */
  public setActiveTurnIndex(turnIndex: number): void {
    const turns = this.state.turns || [];
    const clampedIndex = Math.min(Math.max(0, turns.length - 1), Math.max(0, turnIndex));
    const fraction = turns.length > 1 ? clampedIndex / (turns.length - 1) : 1;
    const clampedMs = Math.round(fraction * this.state.maxTimeMs);

    this.applyTurnScrubbing(clampedIndex, clampedMs);
  }

  /**
   * Internal handler to apply historical turn scrub to agents and state diffs.
   */
  private applyTurnScrubbing(activeTurnIndex: number, cursorMs: number): void {
    // Re-slice reasoning steps and spans for subagents up to scrubbed index
    const updatedClusters = this.state.clusters.map((cluster) => {
      const updatedAgents = cluster.agents.map((agent) => {
        const fullSteps = agent.rawReasoningSteps || agent.reasoningSteps;
        const fullSpans = agent.rawTraceSpans || agent.traceSpans;

        const slicedSteps = fullSteps.slice(0, Math.max(1, activeTurnIndex + 1));
        const slicedSpans = fullSpans.slice(0, Math.max(1, activeTurnIndex + 2));

        return {
          ...agent,
          rawReasoningSteps: fullSteps,
          rawTraceSpans: fullSpans,
          reasoningSteps: slicedSteps,
          traceSpans: slicedSpans,
          turnIndex: activeTurnIndex,
        };
      });

      return {
        ...cluster,
        agents: updatedAgents,
      };
    });

    let selectedAgent = this.state.selectedAgent;
    if (this.state.selectedAgentId) {
      for (const cluster of updatedClusters) {
        const found = cluster.agents.find((a) => a.id === this.state.selectedAgentId);
        if (found) {
          selectedAgent = found;
          break;
        }
      }
    }

    this.state = {
      ...this.state,
      clusters: updatedClusters,
      selectedAgent,
      activeTurnIndex,
      timeTravelCursorMs: cursorMs,
      stats: {
        ...this.state.stats,
        timeTravelCursorMs: cursorMs,
      },
    };

    this.notify();
  }

  /**
   * Select an agent by ID to show in the right Inspector panel.
   */
  public selectAgent(agentId: string | null): void {
    let selectedAgent: SwarmAgent | null = null;
    if (agentId) {
      selectedAgent = this.findAgent(agentId);
    }

    this.state = {
      ...this.state,
      selectedAgentId: selectedAgent?.id || null,
      selectedAgent,
      ...(this.state.viewMode === 'live' && selectedAgent?.sessionId ? {
        activeSession: this.state.availableSessions.find(s => s.sessionId === selectedAgent.sessionId),
        selectedSessionId: selectedAgent.sessionId,
        turns: this.transcriptCache.get(selectedAgent.sessionId)?.turns || [],
      } : {}),
    };
    this.notify();
  }

  /**
   * Set search/filter query for agents.
   */
  public setFilterQuery(query: string): void {
    this.state = {
      ...this.state,
      filterQuery: query,
    };
    this.notify();
  }

  /**
   * Toggle cluster collapse/expand state.
   */
  public toggleClusterCollapse(clusterId: string): void {
    const clusters = this.state.clusters.map((c) => {
      if (c.id === clusterId) {
        return { ...c, isCollapsed: !c.isCollapsed };
      }
      return c;
    });
    this.state = {
      ...this.state,
      clusters,
    };
    this.notify();
  }

  /**
   * Toggle Arize Phoenix synchronization.
   */
  public toggleArizeSync(): void {
    this.state = {
      ...this.state,
      isSynchronizedWithArize: !this.state.isSynchronizedWithArize,
    };
    this.addTerminalLog(
      'info',
      `Arize Phoenix sync ${this.state.isSynchronizedWithArize ? 'enabled' : 'disabled'}.`
    );
    this.notify();
  }

  /**
   * Set viewport alignment ('CENTER' | 'TOP' | 'BOTTOM').
   */
  public setViewAlignment(viewAlignment: 'CENTER' | 'TOP' | 'BOTTOM'): void {
    this.state = {
      ...this.state,
      viewAlignment,
    };
    this.notify();
  }

  /**
   * Clear terminal logs.
   */
  public clearTerminalLogs(): void {
    this.state = {
      ...this.state,
      terminalLogs: [],
    };
    this.notify();
  }

  /**
   * Reset simulation / re-sync live telemetry.
   */
  public resetSimulation(): void {
    this.syncLiveTelemetry().catch(() => {});
  }

  /**
   * Approve a pending agent tool execution or prompt gate.
   */
  public async approveAction(agentId: string, actionId?: string): Promise<void> {
    const targetAgent = this.findAgent(agentId);
    const sessionId = targetAgent?.sessionId || this.state.rootSessionId;

    if (sessionId) {
      try {
        await connectionService.dispatchSessionPrompt(
          sessionId,
          `APPROVED: Proceed with tool execution (${actionId || 'authorized'})`
        );
      } catch (err) {
        console.warn('[SwarmDataEngine] Failed to dispatch approval prompt:', err);
      }
    }

    const clusters = this.state.clusters.map((cluster) => {
      const agents = cluster.agents.map((agent) => {
        const isTarget =
          agent.id === agentId ||
          agent.sessionId === agentId ||
          (targetAgent && (agent.id === targetAgent.id || agent.sessionId === targetAgent.sessionId));
        if (isTarget) {
          const fullSteps = agent.rawReasoningSteps || agent.reasoningSteps;
          const updatedSteps = [
            ...fullSteps,
            {
              id: `rs-approved-${Date.now()}`,
              title: `Operator Approved Execution: ${agent.actionRequired?.label || 'Action'}`,
              detail: `Tool '${agent.actionRequired?.toolName || 'unknown'}' authorization dispatched. Resuming execution cycle.`,
              timestamp: Date.now(),
              status: 'completed' as const,
            },
          ];

          const fullSpans = agent.rawTraceSpans || agent.traceSpans;
          const updatedSpans = fullSpans.map((span) => {
            if (span.status === 'running') {
              return { ...span, status: 'success' as const };
            }
            return span;
          });

          return {
            ...agent,
            status: 'working' as const,
            actionRequired: undefined,
            rawReasoningSteps: updatedSteps,
            reasoningSteps: updatedSteps,
            rawTraceSpans: updatedSpans,
            traceSpans: updatedSpans,
          };
        }
        return agent;
      });

      const activeCount = agents.filter(
        (a) => a.status === 'working' || a.status === 'awaiting_approval' || a.status === 'thinking'
      ).length;

      return {
        ...cluster,
        activeCount,
        agents,
      };
    });

    this.addTerminalLog('success', `Action approved for ${agentId}. Dispatched authorization prompt.`, agentId);
    this.updateStateAndRecomputeStats({ clusters });
  }

  /**
   * Reject a pending agent tool execution.
   */
  public async rejectAction(agentId: string, actionId?: string): Promise<void> {
    const targetAgent = this.findAgent(agentId);
    const sessionId = targetAgent?.sessionId || this.state.rootSessionId;

    if (sessionId) {
      try {
        await connectionService.dispatchSessionPrompt(
          sessionId,
          `REJECTED: Operator cancelled tool execution (${actionId || 'rejected'})`
        );
      } catch (err) {
        console.warn('[SwarmDataEngine] Failed to dispatch rejection prompt:', err);
      }
    }

    const clusters = this.state.clusters.map((cluster) => {
      const agents = cluster.agents.map((agent) => {
        const isTarget =
          agent.id === agentId ||
          agent.sessionId === agentId ||
          (targetAgent && (agent.id === targetAgent.id || agent.sessionId === targetAgent.sessionId));
        if (isTarget) {
          const fullSteps = agent.rawReasoningSteps || agent.reasoningSteps;
          const updatedSteps = [
            ...fullSteps,
            {
              id: `rs-rejected-${Date.now()}`,
              title: `Operator Rejected Action (${actionId || 'rejected'})`,
              detail: `Action cancelled by operator. Branch execution aborted.`,
              timestamp: Date.now(),
              status: 'completed' as const,
            },
          ];

          return {
            ...agent,
            status: 'idle' as const,
            actionRequired: undefined,
            rawReasoningSteps: updatedSteps,
            reasoningSteps: updatedSteps,
          };
        }
        return agent;
      });

      const activeCount = agents.filter(
        (a) => a.status === 'working' || a.status === 'awaiting_approval' || a.status === 'thinking'
      ).length;

      return {
        ...cluster,
        activeCount,
        agents,
      };
    });

    this.addTerminalLog('warn', `Action rejected for ${agentId}. Sub-agent halted.`, agentId);
    this.updateStateAndRecomputeStats({ clusters });
  }

  /**
   * Retry a failed or retrying agent.
   */
  public async retryAgent(agentId: string): Promise<void> {
    const targetAgent = this.findAgent(agentId);
    const sessionId = targetAgent?.sessionId || this.state.rootSessionId;

    if (sessionId) {
      try {
        await connectionService.dispatchSessionPrompt(
          sessionId,
          `RETRY: Please retry the failed step with alternative parameters.`
        );
      } catch (err) {
        console.warn('[SwarmDataEngine] Failed to dispatch retry prompt:', err);
      }
    }

    const clusters = this.state.clusters.map((cluster) => {
      const agents = cluster.agents.map((agent) => {
        const isTarget =
          agent.id === agentId ||
          agent.sessionId === agentId ||
          (targetAgent && (agent.id === targetAgent.id || agent.sessionId === targetAgent.sessionId));
        if (isTarget) {
          const fullSteps = agent.rawReasoningSteps || agent.reasoningSteps;
          const updatedSteps = [
            ...fullSteps,
            {
              id: `rs-retry-${Date.now()}`,
              title: `Retrying execution suite for ${agentId}`,
              detail: `Dispatched retry request to sub-agent sandbox.`,
              timestamp: Date.now(),
              status: 'running' as const,
            },
          ];

          return {
            ...agent,
            status: 'working' as const,
            progress: 25,
            rawReasoningSteps: updatedSteps,
            reasoningSteps: updatedSteps,
          };
        }
        return agent;
      });

      const activeCount = agents.filter(
        (a) => a.status === 'working' || a.status === 'awaiting_approval' || a.status === 'thinking'
      ).length;

      return {
        ...cluster,
        activeCount,
        agents,
      };
    });

    this.addTerminalLog('info', `Retry triggered for ${agentId}. Status reset to working.`, agentId);
    this.updateStateAndRecomputeStats({ clusters });
  }

  /**
   * Dispatch an interactive prompt or instruction to an agent.
   */
  public async sendPrompt(agentId: string, promptText: string): Promise<void> {
    const targetAgent = this.findAgent(agentId);
    const sessionId = targetAgent?.sessionId || this.state.rootSessionId;

    if (sessionId) {
      try {
        await connectionService.dispatchSessionPrompt(sessionId, promptText);
      } catch (err) {
        console.warn('[SwarmDataEngine] Failed to dispatch prompt:', err);
      }
    }

    const clusters = this.state.clusters.map((cluster) => {
      const agents = cluster.agents.map((agent) => {
        const isTarget =
          agent.id === agentId ||
          agent.sessionId === agentId ||
          (targetAgent && (agent.id === targetAgent.id || agent.sessionId === targetAgent.sessionId));
        if (isTarget) {
          const fullSteps = agent.rawReasoningSteps || agent.reasoningSteps;
          const updatedSteps = [
            ...fullSteps,
            {
              id: `rs-prompt-${Date.now()}`,
              title: `Operator Dispatched Instruction: "${promptText.slice(0, 60)}${promptText.length > 60 ? '...' : ''}"`,
              detail: promptText,
              timestamp: Date.now(),
              status: 'running' as const,
            },
          ];

          return {
            ...agent,
            status: 'working' as const,
            progress: 25,
            rawReasoningSteps: updatedSteps,
            reasoningSteps: updatedSteps,
          };
        }
        return agent;
      });

      const activeCount = agents.filter(
        (a) => a.status === 'working' || a.status === 'awaiting_approval' || a.status === 'thinking'
      ).length;

      return {
        ...cluster,
        activeCount,
        agents,
      };
    });

    this.addTerminalLog('info', `Dispatched prompt to [${agentId}]: "${promptText}"`, agentId);
    this.updateStateAndRecomputeStats({ clusters });
  }

  /**
   * Main periodic telemetry tick.
   */
  private tick(): void {
    if (!this.state.isRunning) return;

    if (this.state.viewMode === 'live') {
      this.syncLiveTelemetry().catch((err) => {
        console.warn('[SwarmDataEngine] Telemetry sync error:', err);
      });
    } else {
      // In history mode: check if any new active agent has appeared in the background
      this.checkBackgroundLiveAgentStatus().catch(() => {});
    }
  }

  /**
   * Query and ingest live session telemetry from local Soko Bridge.
   */
  public async syncLiveTelemetry(): Promise<void> {
    if (this.isSyncing) {
      this.hasPendingSync = true;
      return;
    }
    this.isSyncing = true;
    const revision = this.revision;

    try {
      const rawSessions = await connectionService.fetchDiscoveredAgentSessions(true);
      if (revision !== this.revision) return;
      const availableSessions = this.mapRawSessionsToSummaries(rawSessions || []);

      const now = Date.now();
      // Identify active live sessions (locked or actively working within last 20m)
      const activeSessions = availableSessions.filter((session) => this.isSessionRecentlyActive(session, now));
      const activeSessionIds = new Set(activeSessions.map((session) => session.sessionId));
      const liveRoots = this.getLiveRootSessions(availableSessions, activeSessionIds);
      const hasActive = activeSessions.length > 0;

      if (this.state.viewMode === 'history') {
        this.updateStateAndRecomputeStats({ availableSessions, hasBackgroundLiveAgent: hasActive,
          telemetryError: null, lastSyncedAt: now });
        return;
      }

      // Keep just-finished sessions briefly so completion does not make a card vanish.
      const previouslyVisible = new Set(this.state.clusters.flatMap(c => c.agents.map(a => a.sessionId)));
      const recentCompletions = availableSessions.filter(s => previouslyVisible.has(s.sessionId)
        && s.status === 'completed' && now - s.mtimeMs < 120000);
      // Keep an empty live overview when all observed sessions have finished.
      if (!hasActive && recentCompletions.length === 0) {
        this.currentCalculatedTokenRate = 0;
        this.lastTotalTokens = 0;
        this.lastTokenCheckTime = 0;
        this.state = {
          ...this.state,
          clusters: [],
          telemetryError: null,
          lastSyncedAt: now,
          availableSessions,
          selectedAgentId: null,
          selectedAgent: null,
          rootSessionId: null,
          selectedSessionId: null,
          activeSession: null,
          turns: [],
          activeTurnIndex: 0,
          timeTravelCursorMs: 0,
          maxTimeMs: 0,
          viewMode: 'live',
          isLiveSource: true,
          hasBackgroundLiveAgent: false,
          stats: {
            ...this.state.stats,
            totalParallel: 0,
            awaitingApproval: 0,
            activeClusters: 0,
            tokenRate: 0,
            timeTravelCursorMs: 0,
            maxTimeMs: 0,
            viewMode: 'live',
            hasBackgroundLiveAgent: false,
          },
        };
        this.notify();
        return;
      }

      // Every live root, its descendants, and unlinked live workers remain visible.
      // Never infer ownership from sharing a workspace or being the only root.
      const visible = new Map<string, DiscoveredSessionSummary>();
      for (const root of liveRoots) {
        visible.set(root.sessionId, root);
        for (const child of this.collectDescendantSessions(availableSessions, root.sessionId, false)) {
          visible.set(child.sessionId, { ...child, workspace: child.workspace || root.workspace,
            workspaceName: child.workspaceName || root.workspaceName });
        }
      }
      for (const session of [...activeSessions, ...recentCompletions]) {
        if (!visible.has(session.sessionId)) visible.set(session.sessionId, session);
      }
      const sessionsToFetch = [...visible.values()];
      const transcriptMap = new Map<string, TranscriptTurn[]>();

      // Bound concurrent transcript reads for large teams. Metadata still includes every agent.
      for (let offset = 0; offset < sessionsToFetch.length; offset += 6) {
        if (revision !== this.revision) return;
        await Promise.all(
          sessionsToFetch.slice(offset, offset + 6).map(async (sess) => {
            try {
              const cached = this.transcriptCache.get(sess.sessionId);
              if (cached && cached.mtimeMs === sess.mtimeMs) {
                transcriptMap.set(sess.sessionId, cached.turns);
                return;
              }

              const data = await connectionService.fetchSessionTranscript(sess.sessionId);
              if (data && data.success && Array.isArray(data.turns)) {
                this.transcriptCache.set(sess.sessionId, {
                  mtimeMs: sess.mtimeMs,
                  turns: data.turns,
                });
                transcriptMap.set(sess.sessionId, data.turns);
              }
            } catch {
              // Transcript fetch failure fallback
            }
          })
        );
      }
      if (revision !== this.revision) return;
      const tokenSessionKey = sessionsToFetch.map(s => s.sessionId).sort().join('|');
      if (tokenSessionKey !== this.tokenSessionKey) {
        this.tokenSessionKey = tokenSessionKey;
        this.lastTokenCheckTime = 0;
      }
      this.computeRealTokenRate(sessionsToFetch.reduce((sum, s) => sum + (s.tokensUsed || 0), 0), hasActive);
      const agents = sessionsToFetch.map(sess =>
        this.mapSessionToSwarmAgent(sess, transcriptMap.get(sess.sessionId) || []));

      // Group subagents dynamically into N clusters
      const clusters = this.groupSubagentsIntoClusters(agents);

      // Preserve an explicit selection without opening the inspector automatically.
      let selectedAgentId = this.state.selectedAgentId;
      if (!selectedAgentId || !agents.some((a) => a.id === selectedAgentId)) {
        selectedAgentId = null;
      }
      const rootSession = sessionsToFetch.find(s => s.sessionId === selectedAgentId)
        || sessionsToFetch.find(s => s.sessionId === this.state.selectedSessionId) || sessionsToFetch[0];
      const rootSessionId = rootSession.sessionId;
      const rootTurns = transcriptMap.get(rootSessionId) || [];

      this.updateStateAndRecomputeStats({
        clusters,
        telemetryError: null,
        lastSyncedAt: now,
        rootSessionId,
        selectedSessionId: rootSessionId,
        activeSession: rootSession,
        availableSessions,
        selectedAgentId,
        turns: rootTurns,
        activeTurnIndex: Math.max(0, rootTurns.length - 1),
        viewMode: 'live',
        hasBackgroundLiveAgent: false,
        isLiveSource: true,
      });
    } catch {
      if (revision === this.revision) this.updateStateAndRecomputeStats({
        telemetryError: 'Bridge unavailable. Retrying automatically.',
      });
    } finally {
      this.isSyncing = false;
      if (this.hasPendingSync) {
        this.hasPendingSync = false;
        // A resume or view switch may have queued a sync under a newer revision.
        const queuedRevision = this.revision;
        setTimeout(() => {
          if (queuedRevision === this.revision) void this.syncLiveTelemetry();
        }, 50);
      }
    }
  }

  /**
   * Check if a live session starts while the user is browsing historical transcripts.
   */
  private async checkBackgroundLiveAgentStatus(): Promise<void> {
    await this.syncLiveTelemetry();
  }

  /**
   * Computes real aggregate token rate from delta tokens over elapsed seconds.
   * Returns 0 when agents are idle, completed, or in history mode.
   */
  private computeRealTokenRate(currentTotalTokens: number, isAnyAgentActive: boolean): number {
    if (!isAnyAgentActive || this.state.viewMode === 'history') {
      this.currentCalculatedTokenRate = 0;
      this.lastTotalTokens = currentTotalTokens;
      this.lastTokenCheckTime = Date.now();
      return 0;
    }

    const now = Date.now();
    if (this.lastTokenCheckTime === 0) {
      this.lastTokenCheckTime = now;
      this.lastTotalTokens = currentTotalTokens;
      this.currentCalculatedTokenRate = 0;
      return 0;
    }

    const elapsedSec = (now - this.lastTokenCheckTime) / 1000;
    if (elapsedSec >= 1.0) {
      const deltaTokens = currentTotalTokens - this.lastTotalTokens;
      if (deltaTokens > 0) {
        this.currentCalculatedTokenRate = Math.round(deltaTokens / elapsedSec);
      } else {
        // Smooth decay towards 0 when no tokens arrive between turns
        this.currentCalculatedTokenRate = Math.max(0, Math.round(this.currentCalculatedTokenRate * 0.7));
      }
      this.lastTotalTokens = currentTotalTokens;
      this.lastTokenCheckTime = now;
    }

    return this.currentCalculatedTokenRate;
  }

  /**
   * Group subagents dynamically into N clusters by semantic role keywords.
   * Supports 1, 2, 4, 6, 8+ arbitrary roles.
   * If 0 subagents, returns an empty cluster array for single-agent pipeline.
   */
  public groupSubagentsIntoClusters(agents: SwarmAgent[]): AgentCluster[] {
    if (!agents || agents.length === 0) {
      return [];
    }

    const clusterMap = new Map<string, { visuals: DynamicRoleVisuals; agents: SwarmAgent[] }>();

    for (const agent of agents) {
      const visuals = resolveRoleVisuals(agent.role || agent.name);
      const key = visuals.category;

      if (!clusterMap.has(key)) {
        clusterMap.set(key, { visuals, agents: [] });
      }

      const group = clusterMap.get(key)!;
      agent.clusterId = key;
      agent.clusterName = visuals.clusterTitle;
      agent.roleCategory = visuals.category;
      agent.roleIcon = visuals.iconType;
      agent.roleColor = visuals.accentColor;
      group.agents.push(agent);
    }

    const clusters: AgentCluster[] = [];
    clusterMap.forEach((entry, key) => {
      const activeCount = entry.agents.filter(
        (a) => a.status === 'working' || a.status === 'active' || a.status === 'awaiting_approval' || a.status === 'thinking'
      ).length;

      const existingCluster = this.state?.clusters?.find((c) => c.id === key);

      clusters.push({
        id: key,
        name: `${entry.visuals.clusterTitle} [${entry.agents.length} ${entry.agents.length === 1 ? 'Agent' : 'Agents'}]`,
        iconType: entry.visuals.iconType,
        activeCount,
        isCollapsed: existingCluster?.isCollapsed ?? false,
        agents: entry.agents,
        role: entry.visuals.clusterTitle,
        roleCategory: entry.visuals.category,
        themeColor: entry.visuals.themeColor,
        accentColor: entry.visuals.accentColor,
      });
    });

    return clusters;
  }

  private isSessionRecentlyActive(session: DiscoveredSessionSummary, now = Date.now()): boolean {
    if (session.status === 'completed') return false;
    if (session.isLocked) {
      return now - session.mtimeMs < 20 * 60 * 1000;
    }
    return now - session.mtimeMs < 20 * 60 * 1000 &&
      ['working', 'active', 'thinking', 'waiting', 'awaiting_approval', 'retrying'].includes(session.status || '');
  }

  private getLiveRootSessions(
    sessions: DiscoveredSessionSummary[],
    activeSessionIds: Set<string>
  ): DiscoveredSessionSummary[] {
    return sessions.filter((session) =>
      !session.isSubagent && (
        activeSessionIds.has(session.sessionId) ||
        this.collectDescendantSessions(sessions, session.sessionId, false)
          .some((child) => activeSessionIds.has(child.sessionId))
      )
    );
  }

  /** Walk all discovered child-session links so nested swarms appear under their root. */
  private collectDescendantSessions(
    sessions: DiscoveredSessionSummary[],
    rootSessionId: string,
    attachUnlinkedSubagents: boolean
  ): DiscoveredSessionSummary[] {
    const descendants: DiscoveredSessionSummary[] = [];
    const visited = new Set([rootSessionId]);
    let frontier = [{ sessionId: rootSessionId, depth: 0 }];

    while (frontier.length > 0) {
      const next: typeof frontier = [];
      for (const parent of frontier) {
        const children = sessions.filter((session) =>
          session.isSubagent &&
          !visited.has(session.sessionId) &&
          (session.parentSessionId === parent.sessionId ||
            (attachUnlinkedSubagents && parent.depth === 0 && !session.parentSessionId))
        );

        for (const child of children) {
          visited.add(child.sessionId);
          descendants.push({ ...child, depth: parent.depth + 1 });
          next.push({ sessionId: child.sessionId, depth: parent.depth + 1 });
        }
      }
      frontier = next;
    }

    return descendants;
  }

  /**
   * Maps a discovered session and its parsed transcript turns into a high-fidelity SwarmAgent.
   */
  private mapSessionToSwarmAgent(
    sess: DiscoveredSessionSummary | AgentSessionInfo,
    turns: TranscriptTurn[]
  ): SwarmAgent {
    const agentId = sess.sessionId;
    const { role: properRole, taskSummary: extractedTask } = extractSubagentRoleAndTask(sess, turns);
    const cleanTask = extractedTask || sess.taskSummary || sess.detail || '';

    // Real status mapping
    let status: SwarmAgent['status'] = 'idle';
    if (sess.status === 'working') {
      status = 'working';
    } else if (sess.status === 'active') {
      status = 'active';
    } else if (sess.status === 'thinking') {
      status = 'thinking';
    } else if (sess.status === 'waiting' || sess.status === 'awaiting_approval') {
      status = 'awaiting_approval';
    } else if (sess.status === 'completed') {
      status = 'completed';
    } else if ((sess.status as string) === 'retrying') {
      status = 'retrying';
    }

    // Parse reasoning steps from turns
    const reasoningSteps: ReasoningStep[] = [];
    const traceSpans: SwarmAgent['traceSpans'] = [];
    let actionRequired: SwarmAgent['actionRequired'];

    // Process turns (most recent turns up to 4)
    const recentTurns = turns.slice(-4);
    recentTurns.forEach((turn, tIdx) => {
      const isLatestTurn = tIdx === recentTurns.length - 1;

      // Codex publishes commentary separately from tool calls. Preserve its actual
      // event order instead of dropping responses or grouping all tools at the end.
      if (turn.activity?.length) {
        turn.activity.forEach((event, index) => {
          const lines = event.text.trim().split('\n');
          reasoningSteps.push({
            id: `activity-${turn.id || turn.stepIndex}-${index}`,
            title: lines[0],
            detail: lines.slice(1).join('\n').trim() || undefined,
            timestamp: event.timestamp,
            status: isLatestTurn && turn.status === 'running' && index === turn.activity!.length - 1 ? 'running' : 'completed',
          });
        });
        return;
      }

      // 1. Thinking steps
      if (turn.thinking && turn.thinking.length > 0) {
        turn.thinking.forEach((th, thIdx) => {
          const paragraphs = th.split(/\n\s*\n/).filter(Boolean);
          paragraphs.forEach((p, pIdx) => {
            const lines = p.trim().split('\n');
            const title = lines[0]?.replace(/^[#*>\-\s]+/, '').trim() || 'Reasoning Analysis';
            const detail = lines.slice(1).join('\n').trim();

            reasoningSteps.push({
              id: `rs-${turn.id || turn.stepIndex}-${thIdx}-${pIdx}`,
              title,
              detail: detail || undefined,
              timestamp: turn.timestamp + thIdx * 500,
              status: isLatestTurn && turn.status === 'running' ? 'running' : 'completed',
            });
          });
        });
      }

      // Tool calls are shown as observed actions. We do not fabricate durations,
      // completion states, or file diffs from a tool request payload.
      if (turn.toolCalls && turn.toolCalls.length > 0) {
        turn.toolCalls.forEach((tool, toolIdx) => {
          reasoningSteps.push({
            id: `action-${turn.id || turn.stepIndex}-${toolIdx}`,
            title: tool.summary || tool.name,
            timestamp: turn.timestamp,
            status: isLatestTurn && turn.status === 'running' ? 'running' : 'completed',
          });
        });
      }
    });

    if (reasoningSteps.length === 0 && sess.detail) {
      reasoningSteps.push({
        id: `observed-${agentId}`,
        title: sess.detail,
        timestamp: (sess as any).mtimeMs || (sess as any).timestamp || 0,
        status: status === 'working' || status === 'thinking' ? 'running' : 'completed',
      });
    }

    const tokensUsed = sess.tokensUsed || 0;
    // Per-agent rates cannot be attributed accurately from aggregate provider data.
    const tokensPerSec = 0;

    return {
      id: agentId,
      provider: sess.agent,
      model: (sess as DiscoveredSessionSummary).model,
      lastModified: (sess as DiscoveredSessionSummary).mtimeMs,
      name: properRole || sess.name || agentId,
      clusterId: 'backend',
      clusterName: 'Backend Core Workers',
      role: properRole,
      taskSummary: cleanTask,
      task: cleanTask,
      status,
      tokensPerSec,
      totalTokens: tokensUsed,
      rawReasoningSteps: [...reasoningSteps],
      reasoningSteps,
      rawTraceSpans: [...traceSpans],
      traceSpans,
      actionRequired,
      sessionId: sess.sessionId,
      isSubagent: sess.isSubagent,
      parentSessionId: sess.parentSessionId,
      workspace: sess.workspace,
      workspaceName: sess.workspaceName,
      depth: (sess as any).depth || (sess.isSubagent ? 1 : 0),
      totalTurns: turns.length || (sess as DiscoveredSessionSummary).totalTurns || 0,
    };
  }

  /**
   * Transforms raw bridge session objects into standardized DiscoveredSessionSummary items.
   */
  private mapRawSessionsToSummaries(rawSessions: AgentSessionInfo[]): DiscoveredSessionSummary[] {
    return rawSessions.map((s) => {
      const isLocked = Boolean((s as any).isLocked);
      const mtimeMs = (s as any).mtimeMs || s.timestamp || 0;
      const status = s.status || (isLocked ? 'working' : 'completed');
      const { role: resolvedRole, taskSummary: resolvedTask } = extractSubagentRoleAndTask(s, []);

      const isSub = Boolean(s.isSubagent);
      const name = (s.name && s.name !== s.workspace && s.name !== s.workspaceName && s.name.toLowerCase() !== 'sub-agent')
        ? s.name
        : (isSub ? resolvedRole : (s.workspaceName || s.sessionId.slice(0, 8)));

      const rawTaskSummary = s.taskSummary || '';
      const isPreamble =
        rawTaskSummary.toLowerCase().startsWith('the following is a <system_message>') ||
        rawTaskSummary.startsWith('<SYSTEM_MESSAGE>') ||
        rawTaskSummary.startsWith('[Message]');
      const safeTaskSummary = resolvedTask || (isPreamble ? '' : rawTaskSummary);

      return {
        sessionId: s.sessionId,
        agent: s.agent,
        name,
        detail: s.detail,
        workspaceName: s.workspaceName,
        workspace: s.workspace,
        mtimeMs,
        isLocked,
        isSubagent: isSub,
        parentSessionId: s.parentSessionId || null,
        tokensUsed: s.tokensUsed || 0,
        taskSummary: safeTaskSummary,
        status,
        role: (s as any).role || (isSub ? resolvedRole : ''),
        subagentCount: (s as any).subagentCount || 0,
        totalTurns: (s as any).totalTurns || 0,
        activeTurnIndex: (s as any).activeTurnIndex || 0,
        depth: (s as any).depth || (isSub ? 1 : 0),
        model: (s as any).model,
      };
    });
  }

  /**
   * Helper to append an entry to terminal logs.
   */
  private addTerminalLog(level: 'info' | 'warn' | 'error' | 'success', message: string, agentId?: string): void {
    const entry: TerminalLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      level,
      message,
      agentId,
    };
    const logs = [...this.state.terminalLogs, entry];
    if (logs.length > 120) {
      logs.splice(0, logs.length - 120);
    }
    this.state = {
      ...this.state,
      terminalLogs: logs,
    };
  }

  /**
   * Real-time handler for external agent activity emitted by bridge / WebSocket.
   */
  public handleExternalAgentActivity(activity: AgentActivityStatus): void {
    if (!activity || !this.state.isRunning) return;

    if (activity.detail) {
      this.addTerminalLog('info', `[${activity.name || activity.agent || 'CLI Agent'}] ${activity.detail}`, activity.sessionId?.slice(0, 8));
    }

    // Historical inspection must not be changed by unrelated live events.
    if (this.state.viewMode === 'history') {
      this.checkBackgroundLiveAgentStatus().catch(() => {});
      return;
    }

    // Direct in-memory update for instant visual feedback on emitted agent state change
    let stateChanged = false;
    if (activity.sessionId) {
      const sessId = activity.sessionId;
      const agent = this.findAgent(sessId);
      if (agent) {
        const rawStatus = String(activity.status);
        if (['working', 'thinking', 'waiting', 'completed', 'idle', 'retrying', 'running', 'failed'].includes(rawStatus)) {
          const mappedStatus: SwarmAgentStatus =
            rawStatus === 'waiting'
              ? 'awaiting_approval'
              : rawStatus === 'running'
              ? 'working'
              : rawStatus === 'failed'
              ? 'retrying'
              : (rawStatus as SwarmAgentStatus);
          if (agent.status !== mappedStatus) {
            agent.status = mappedStatus;
            stateChanged = true;
          }
        }
        if (activity.detail && agent.reasoningSteps[agent.reasoningSteps.length - 1]?.title !== activity.detail.slice(0, 80)) {
          const step = {
            id: `rs-${Date.now()}`,
            title: activity.detail.slice(0, 80),
            timestamp: Date.now(),
            status: agent.status === 'working' ? ('running' as const) : ('completed' as const),
          };
          agent.reasoningSteps.push(step);
          if (agent.rawReasoningSteps && agent.rawReasoningSteps !== agent.reasoningSteps) {
            agent.rawReasoningSteps.push(step);
          }
          stateChanged = true;
        }
        if (activity.taskSummary && (!agent.taskSummary || agent.taskSummary.startsWith('Executing '))) {
          agent.taskSummary = activity.taskSummary;
          agent.task = activity.taskSummary;
          stateChanged = true;
        }
        if (typeof activity.tokensUsed === 'number' && agent.totalTokens !== activity.tokensUsed) {
          agent.totalTokens = activity.tokensUsed;
          stateChanged = true;
        }
        if (agent.status !== 'awaiting_approval' && agent.actionRequired) {
          agent.actionRequired = undefined;
          stateChanged = true;
        } else if (activity.status === 'waiting' && !agent.actionRequired) {
          agent.actionRequired = {
            actionId: `act-${agent.id}`,
            label: activity.detail || 'Approve Tool Execution',
            toolName: 'confirm_action',
            args: {},
          };
          stateChanged = true;
        } else if ((activity as any).actionRequired) {
          agent.actionRequired = (activity as any).actionRequired;
          stateChanged = true;
        }
      }
    }

    if (stateChanged) {
      this.updateStateAndRecomputeStats({ clusters: [...this.state.clusters] });
    }

    // Trigger full telemetry sync to ingest new turns/diffs/spans
    if (this.state.viewMode === 'live') {
      this.syncLiveTelemetry().catch((err) => {
        console.warn('[SwarmDataEngine] Telemetry sync error on activity update:', err);
      });
    } else {
      this.checkBackgroundLiveAgentStatus().catch(() => {});
    }
  }

  /**
   * Find an agent by ID across all clusters.
   */
  public findAgent(agentId: string): SwarmAgent | null {
    if (!agentId) return null;
    const agents = this.state.clusters.flatMap(cluster => cluster.agents);
    const exact = agents.find(a => a.id === agentId || a.sessionId === agentId);
    if (exact) return exact;
    // Compatibility with legacy short IDs only when the prefix is unambiguous.
    const matches = agents.filter(a => a.sessionId?.startsWith(agentId) || a.id.startsWith(agentId));
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * Recompute aggregate stats and notify subscribers.
   */
  public updateStateAndRecomputeStats(patch: Partial<SwarmState>): void {
    const nextState = {
      ...this.state,
      ...patch,
    };

    let totalParallel = 0;
    let awaitingApproval = 0;
    let tokenRate = 0;

    for (const cluster of nextState.clusters) {
      let clusterActive = 0;
      for (const agent of cluster.agents) {
        if (agent.status !== 'idle' && agent.status !== 'completed') {
          totalParallel += 1;
          clusterActive += 1;
        }
        if (agent.status === 'awaiting_approval') {
          awaitingApproval += 1;
        }
        tokenRate += agent.tokensPerSec;
      }
      cluster.activeCount = clusterActive;
    }

    if (nextState.clusters.length === 0) {
      const rootStatus = nextState.activeSession?.status;
      if (rootStatus && !['idle', 'completed'].includes(rootStatus)) {
        totalParallel = 1;
      }
    }

    let selectedAgent = nextState.selectedAgent;
    if (nextState.selectedAgentId) {
      selectedAgent = null;
      for (const cluster of nextState.clusters) {
        const found = cluster.agents.find(
          (a) => a.id === nextState.selectedAgentId || a.sessionId === nextState.selectedAgentId
        );
        if (found) {
          selectedAgent = found;
          break;
        }
      }
    } else {
      selectedAgent = null;
    }

    nextState.stats = {
      ...nextState.stats,
      totalParallel,
      awaitingApproval,
      tokenRate: nextState.viewMode === 'history' ? 0 : (tokenRate || this.currentCalculatedTokenRate),
      activeClusters: nextState.clusters.length,
      timeTravelCursorMs: nextState.timeTravelCursorMs,
      maxTimeMs: nextState.maxTimeMs,
      isRunning: nextState.isRunning,
      viewMode: nextState.viewMode,
      hasBackgroundLiveAgent: nextState.hasBackgroundLiveAgent,
    };

    nextState.selectedAgent = selectedAgent;
    this.state = nextState;
    this.notify();
  }

  /**
   * Publish state change to all listeners.
   */
  private notify(): void {
    const snapshot = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[SwarmDataEngine] Error in state listener:', err);
      }
    });
  }

  /**
   * Initial blank/standby state. No mock fixtures.
   */
  private buildInitialState(): SwarmState {
    return {
      clusters: [],
      stats: {
        totalParallel: 0,
        awaitingApproval: 0,
        tokenRate: 0,
        activeClusters: 0,
        isRunning: false,
        timeTravelCursorMs: 0,
        maxTimeMs: 0,
        viewMode: 'live',
        hasBackgroundLiveAgent: false,
      },
      selectedAgentId: null,
      selectedAgent: null,
      timeTravelCursorMs: 0,
      maxTimeMs: 0,
      isRunning: false,
      filterQuery: '',
      viewAlignment: 'CENTER',
      isSynchronizedWithArize: true,
      terminalLogs: [
        {
          id: 'log-init-1',
          timestamp: Date.now(),
          level: 'info',
          message: 'Swarm visualizer initialized.',
        },
      ],
      isLiveSource: true,
      rootSessionId: null,
      availableSessions: [],
      viewMode: 'live',
      selectedSessionId: null,
      activeTurnIndex: 0,
      hasBackgroundLiveAgent: false,
      activeSession: null,
      turns: [],
    };
  }
}

export const swarmDataEngine = SwarmDataEngine.getInstance();
