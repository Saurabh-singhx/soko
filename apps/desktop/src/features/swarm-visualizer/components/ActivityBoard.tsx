import { useEffect, useMemo, useState } from 'react';
import {
  Asterisk,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  CornerDownRight,
  Folder,
  GitBranch,
  MessageSquare,
  Orbit,
  PauseCircle,
  RefreshCw,
  Search,
  SquareTerminal,
  TriangleAlert,
  Unplug,
} from 'lucide-react';
import type { SwarmAgent, SwarmAgentStatus } from '../types';

const providers = { antigravity: 'Antigravity', codex: 'Codex', claude: 'Claude' };
const statuses: Record<SwarmAgentStatus, string> = {
  working: 'Working',
  active: 'Active',
  thinking: 'Thinking',
  awaiting_approval: 'Needs attention',
  retrying: 'Retrying',
  completed: 'Completed',
  idle: 'Idle',
};
const filters = { all: 'All', active: 'Running', attention: 'Needs attention', completed: 'Completed' };
type Filter = keyof typeof filters;
function category(agent: SwarmAgent) {
  if (agent.status === 'awaiting_approval') return 'attention';
  if (agent.status === 'completed' || agent.status === 'idle') return agent.status;
  return 'active';
}
export const shortId = (id: string) => id.replace(/^(codex|claude)-/, '').slice(-8);
export const providerName = (a: SwarmAgent) => (a.provider && providers[a.provider]) || 'CLI agent';
const tokenFormatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const taskLabel = (a: SwarmAgent) => a.taskSummary || a.task || a.name || 'Agent session';

export function ProviderIcon({ provider }: Pick<SwarmAgent, 'provider'>) {
  const Icon = provider === 'claude' ? Asterisk : provider === 'antigravity' ? Orbit : SquareTerminal;
  return (
    <span aria-hidden="true" className={`activity-provider-icon provider-${provider}`}>
      <Icon size={19} />
    </span>
  );
}

export function AgentStatus({ status }: Pick<SwarmAgent, 'status'>) {
  const Icon =
    status === 'completed'
      ? CheckCircle2
      : status === 'awaiting_approval'
        ? TriangleAlert
        : status === 'idle'
          ? PauseCircle
          : status === 'retrying'
            ? RefreshCw
            : status === 'thinking'
              ? CircleDashed
              : null;
  return (
    <span className={`activity-status status-${status}`}>
      {Icon ? (
        <Icon size={13} aria-hidden="true" />
      ) : (
        <span className="activity-bars" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      {statuses[status]}
    </span>
  );
}

export function ActivityTimeline({
  steps,
  history,
  running,
}: {
  steps: SwarmAgent['reasoningSteps'];
  history?: boolean;
  running?: boolean;
}) {
  return (
    <ol className="activity-timeline">
      {steps.map((step, index) => (
        <li key={step.id} data-running={!!running && index === 0 && step.status === 'running'}>
          {step.timestamp > 0 && (
            <time>
              {history
                ? new Date(step.timestamp).toLocaleString()
                : new Date(step.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
            </time>
          )}
          {step.detail ? (
            <details>
              <summary>{step.title}</summary>
              <p>{step.detail}</p>
            </details>
          ) : (
            <span>{step.title}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function projectRows(agents: SwarmAgent[]) {
  const byId = new Map(agents.map((a) => [a.sessionId || a.id, a]));
  return agents
    .map((agent) => {
      const chain = [agent];
      let parentId = agent.parentSessionId;
      while (parentId) {
        const parent = byId.get(parentId);
        if (!parent || chain.includes(parent)) break;
        chain.push(parent);
        parentId = parent.parentSessionId;
      }
      const path = chain.find((a) => a.workspace)?.workspace || '';
      const name =
        agent.workspaceName ||
        path.split(/[\\/]/).filter(Boolean).pop() ||
        chain.find((a) => a.workspaceName)?.workspaceName ||
        'Unassigned project';
      const project = path || `unassigned/${name}`;
      const order = chain
        .reverse()
        .map((a) => a.sessionId || a.id)
        .join('/');
      const latest = agent.reasoningSteps[agent.reasoningSteps.length - 1]?.title;
      return { agent, path, name, project, order, latest, level: chain.length - 1 };
    })
    .sort((a, b) => a.project.localeCompare(b.project) || a.order.localeCompare(b.order));
}

export function ActivityBoard({
  agents,
  selectedAgentId,
  onSelectAgent,
  onClearSelection,
  query,
  onClearSearch,
  isRunning,
  isLoading,
  error,
}: {
  agents: SwarmAgent[];
  selectedAgentId: string | null;
  onSelectAgent: (id: string) => void;
  onClearSelection: () => void;
  query: string;
  onClearSearch: () => void;
  isRunning: boolean;
  isLoading: boolean;
  error?: string | null;
}) {
  const [provider, setProvider] = useState('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const search = query.toLowerCase().trim();
  const rows = useMemo(() => projectRows(agents), [agents]);
  const matches = rows.filter(
    ({ agent, name, path, latest }) =>
      (provider === 'all' || agent.provider === provider) &&
      (!search ||
        [
          name,
          path,
          latest,
          agent.name,
          taskLabel(agent),
          agent.provider,
          agent.model,
          agent.sessionId,
          agent.role,
          statuses[agent.status],
          agent.status,
        ].some((v) => v?.toLowerCase().includes(search))),
  );
  const counts = { all: matches.length, active: 0, attention: 0, completed: 0, idle: 0 };
  const groups = new Map<string, typeof rows>();
  for (const row of matches) {
    const key = category(row.agent);
    counts[key]++;
    if (filter !== 'all' && filter !== key) continue;
    if (!groups.has(row.project)) groups.set(row.project, []);
    groups.get(row.project)!.push(row);
  }
  const filtered = search || provider !== 'all' || filter !== 'all';
  const visible = [...groups.entries()].filter(([key]) => search || !collapsed.has(key)).flatMap(([, group]) => group);
  const selectionHidden = selectedAgentId && !visible.some((row) => row.agent.id === selectedAgentId);
  useEffect(() => {
    if (selectionHidden) onClearSelection();
  }, [selectionHidden, onClearSelection]);
  const reset = () => {
    setProvider('all');
    setFilter('all');
    setCollapsed(new Set());
    onClearSearch();
  };
  return (
    <div className="activity-board">
      <div className="activity-filters">
        <div role="group" aria-label="Filter by agent status">
          {(Object.keys(filters) as Filter[]).map((key) => (
            <button
              key={key}
              type="button"
              data-filter={key}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {filters[key]}
              <span>{counts[key]}</span>
            </button>
          ))}
        </div>
        <select aria-label="Filter by CLI provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="all">All providers</option>
          {Object.entries(providers).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="activity-projects">
        {[...groups].map(([key, group]) => {
          const { name, path } = group[0];
          const open = !!search || !collapsed.has(key);
          return (
            <section className="activity-project" key={key}>
              <button
                type="button"
                className="activity-project-heading"
                aria-expanded={open}
                disabled={!!search}
                onClick={() =>
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })
                }
              >
                <ChevronDown size={14} />
                <Folder size={16} />
                <strong title={name}>{name}</strong>
                <span title={path}>{path}</span>
                <small>
                  {group.length} {group.length === 1 ? 'agent' : 'agents'}
                </small>
              </button>
              {open && (
                <div className="activity-rows">
                  {group.map(({ agent, latest, level }) => {
                    const title = taskLabel(agent);
                    const action = latest && latest !== title ? latest : undefined;
                    return (
                      <button
                        type="button"
                        key={agent.id}
                        className="activity-agent-card"
                        data-agent={agent.id}
                        style={{ paddingInlineStart: 14 + Math.min(level, 3) * 18 }}
                        aria-pressed={selectedAgentId === agent.id}
                        onClick={() => onSelectAgent(agent.id)}
                      >
                        {level > 0 && <CornerDownRight size={14} className="activity-branch" aria-hidden="true" />}
                        <ProviderIcon provider={agent.provider} />
                        <span className="activity-description">
                          <span className="activity-row-meta">
                            <strong>{providerName(agent)}</strong>
                            {agent.isSubagent && (
                              <span title={agent.parentSessionId ? 'Parent ' + agent.parentSessionId : undefined}>
                                <GitBranch size={11} />
                                Worker
                              </span>
                            )}
                            <code title={agent.sessionId || agent.id}>{shortId(agent.sessionId || agent.id)}</code>
                          </span>
                          <span className="activity-task" title={title}>
                            {title}
                          </span>
                          {action && (
                            <span className="activity-action" key={action} title={action}>
                              {action}
                            </span>
                          )}
                        </span>
                        <span className="activity-row-stats">
                          <AgentStatus status={agent.status} />
                          <span className="activity-usage">
                            {!!agent.totalTurns && (
                              <span title="Turns">
                                <MessageSquare size={11} />
                                {agent.totalTurns}
                              </span>
                            )}
                            {agent.totalTokens > 0 && (
                              <span title={agent.totalTokens.toLocaleString() + ' tokens'}>
                                {tokenFormatter.format(agent.totalTokens)} tokens
                              </span>
                            )}
                          </span>
                        </span>
                        <ChevronRight className="activity-arrow" size={15} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
        {!groups.size && (
          <div className="activity-empty" role="status">
            <div className="activity-empty-icon">
              {filtered ? (
                <Search size={25} />
              ) : error ? (
                <Unplug size={25} />
              ) : !isRunning ? (
                <PauseCircle size={25} />
              ) : (
                Object.keys(providers).map((id) => <ProviderIcon key={id} provider={id as SwarmAgent['provider']} />)
              )}
            </div>
            <h3>
              {filtered
                ? 'No matching agents'
                : error
                  ? 'Waiting for the bridge'
                  : !isRunning
                    ? 'Monitoring paused'
                    : isLoading
                      ? 'Looking for agents…'
                      : 'No agents running'}
            </h3>
            <p>
              {filtered
                ? 'Try another project, session ID or status.'
                : error
                  ? 'Activity will appear when the local bridge reconnects.'
                  : !isRunning
                    ? 'Resume monitoring to see new sessions.'
                    : isLoading
                      ? 'Checking local sessions.'
                      : 'Start a task in Codex, Claude or Antigravity to follow it here. Open History to review earlier sessions.'}
            </p>
            {filtered && (
              <button type="button" onClick={reset}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>
      <footer className="activity-board-footer">
        <span>
          {!isRunning
            ? 'Updates paused'
            : error
              ? 'Connection interrupted'
              : isLoading
                ? 'Connecting…'
                : 'Live updates'}
        </span>
        <span>
          {visible.length} of {agents.length} {agents.length === 1 ? 'agent' : 'agents'} shown
        </span>
      </footer>
    </div>
  );
}
