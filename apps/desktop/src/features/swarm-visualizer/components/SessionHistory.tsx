import { ChevronRight, GitFork, List, Search } from 'lucide-react';
import type { SwarmAgent, SwarmState } from '../types';
import { ActivityTimeline, AgentStatus, ProviderIcon, providerName, shortId } from './ActivityBoard';

export function HistoryMatches({
  sessions,
  query,
  select,
}: {
  sessions: SwarmState['availableSessions'];
  query: string;
  select: (id: string) => void;
}) {
  const matching = sessions.filter((s) =>
    [s.agent, s.name, s.taskSummary, s.workspace, s.workspaceName, s.sessionId].some((value) =>
      value?.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  return (
    <div className="activity-projects activity-history">
      <h3>
        {matching.length} matching {matching.length === 1 ? 'session' : 'sessions'}
      </h3>
      {matching.length ? (
        <div className="activity-rows">
          {matching.map((s) => (
            <button type="button" key={s.sessionId} className="activity-agent-card" onClick={() => select(s.sessionId)}>
              <ProviderIcon provider={s.agent} />
              <span className="activity-description">
                <span className="activity-row-meta">
                  {s.workspaceName || s.workspace} · {shortId(s.sessionId)}
                </span>
                <span className="activity-task">{s.taskSummary || s.name}</span>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      ) : (
        <div className="activity-empty">
          <Search />
          <h3>Try another project or session ID</h3>
        </div>
      )}
    </div>
  );
}

export function SessionHistory({
  root,
  workers,
  inspect,
  showMap,
  toggleMap,
  children,
}: {
  root: SwarmAgent;
  workers: SwarmAgent[];
  inspect: (id: string) => void;
  showMap: boolean;
  toggleMap: () => void;
  children: React.ReactNode;
}) {
  const steps = root.reasoningSteps.slice().reverse();
  return (
    <div className="activity-board">
      <div className="activity-history-header">
        <button type="button" className="activity-agent-card" onClick={() => inspect(root.id)} title="Inspect session">
          <ProviderIcon provider={root.provider} />
          <span className="activity-description">
            <span className="activity-row-meta">
              {providerName(root)} · {root.workspaceName || 'Session'} · {shortId(root.id)}
            </span>
            <span className="activity-task">{root.taskSummary || root.name}</span>
          </span>
          <AgentStatus status={root.status} />
          <ChevronRight size={15} className="activity-arrow" />
        </button>
        <button type="button" className="activity-map-switch" onClick={toggleMap} aria-pressed={showMap}>
          {showMap ? <List size={14} /> : <GitFork size={14} />}
          {showMap ? 'Activity' : 'Map'}
        </button>
      </div>
      {showMap ? (
        children
      ) : (
        <div className="activity-projects activity-history">
          {workers.length > 0 && (
            <>
              <h3>Workers · {workers.length}</h3>
              <div className="activity-rows">
                {workers.map((a) => (
                  <button className="activity-agent-card" key={a.id} onClick={() => inspect(a.id)}>
                    <ProviderIcon provider={a.provider} />
                    <span className="activity-task">{a.taskSummary || a.name}</span>
                    <AgentStatus status={a.status} />
                    <ChevronRight size={15} className="activity-arrow" />
                  </button>
                ))}
              </div>
            </>
          )}
          <h3>Recent activity</h3>
          {steps.length > 0 ? (
            <ActivityTimeline steps={steps} history />
          ) : (
            <p>No activity recorded for this session.</p>
          )}
        </div>
      )}
    </div>
  );
}
