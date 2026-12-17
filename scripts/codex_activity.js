const fs = require('fs');

// Read back to the current turn boundary, and far enough to include the
// latest token usage record when a new turn just started. Codex tool output
// can be much larger than a fixed tail buffer.
function readCodexActivityTail(file, size) {
  const fd = fs.openSync(file, 'r');
  try {
    let length = Math.min(size, 65536);
    let raw = '';
    while (true) {
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, size - length);
      raw = buffer.toString('utf8');
      const hasTurnStart = /"type"\s*:\s*"(?:task|turn)_started"/.test(raw);
      const hasTokenUsage = /"(?:total_token_usage|thread_token_usage)"\s*:/.test(raw)
        || /"type"\s*:\s*"token_count"[\s\S]*?"total_tokens"\s*:\s*\d+/.test(raw);
      if (length === size || (hasTurnStart && hasTokenUsage) || length >= 8 * 1024 * 1024) {
        return raw;
      }
      length = Math.min(size, length * 2);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function extractCodexTotalTokens(item, currentTokens) {
  const payload = item?.payload;
  if (!payload) return null;

  const cumulative = payload.info?.total_token_usage || payload.thread_token_usage;
  if (cumulative) {
    if (Number.isFinite(cumulative.total_tokens)) return cumulative.total_tokens;
    if (Number.isFinite(cumulative.input_tokens) || Number.isFinite(cumulative.output_tokens)) {
      return (cumulative.input_tokens || 0) + (cumulative.output_tokens || 0) + (cumulative.reasoning_output_tokens || 0);
    }
  }

  if (item.type === 'token_count' || payload.type === 'token_count') {
    const fallback = payload.info?.last_token_usage || payload.usage;
    if (Number.isFinite(fallback?.total_tokens)) return fallback.total_tokens;
  }

  if (item.type === 'token_usage_record' && currentTokens === 0) {
    const turnOrReq = payload.turn_token_usage || payload.usage;
    if (Number.isFinite(turnOrReq?.total_tokens)) return turnOrReq.total_tokens;
  }

  return null;
}

// Extract the current turn from the recent tail of a Codex rollout JSONL file.
function parseCodexActivity(raw) {
  const records = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { records.push(JSON.parse(line)); } catch {}
  }

  const isEvent = (item, type) => item.type === 'event_msg' && item.payload?.type === type;
  let start = records.findLastIndex((item) => isEvent(item, 'task_started') || isEvent(item, 'turn_started'));
  if (start < 0) {
    start = records.findLastIndex((item) => item.type === 'response_item' &&
      item.payload?.type === 'message' && item.payload?.role === 'user');
  }
  const turn = start >= 0 ? records.slice(start) : records;
  let taskSummary = '';
  let assistantDetail = '';
  let toolDetail = '';
  let detailKind = '';
  let tokensUsed = 0;
  let cwd = '';
  let completed = false;
  let finalMessage = '';

  const shortText = (value) => {
    if (typeof value !== 'string') return '';
    const first = value.split('\n').map((part) => part.replace(/^[#*>`\s-]+/, '').trim())
      .find((part) => part && !part.startsWith('<environment_context>'));
    return first ? first.slice(0, 90) : '';
  };

  for (const item of records) {
    if (typeof item.payload?.cwd === 'string') cwd = item.payload.cwd;
    const usage = extractCodexTotalTokens(item, tokensUsed);
    if (Number.isFinite(usage) && (usage > 0 || tokensUsed === 0)) tokensUsed = usage;
  }

  for (const item of turn) {
    if (isEvent(item, 'task_started') || isEvent(item, 'turn_started')) completed = false;
    if (isEvent(item, 'task_complete') || isEvent(item, 'turn_complete')) {
      completed = true;
      finalMessage = shortText(item.payload.last_agent_message) || assistantDetail;
    }
    if (isEvent(item, 'agent_message') || isEvent(item, 'agent_reasoning')) {
      const text = shortText(item.payload.message || item.payload.text);
      if (text) { assistantDetail = text; detailKind = 'assistant'; }
    }

    const payload = item.payload;
    if (item.type !== 'response_item' || !payload) continue;
    if (payload.type === 'message' && payload.role === 'user') {
      const text = payload.content?.filter((part) => part.type === 'input_text')
        .map((part) => shortText(part.text)).find(Boolean);
      if (text) taskSummary = text;
      completed = false;
      assistantDetail = '';
      toolDetail = '';
      detailKind = '';
    } else if (payload.type === 'message' && payload.role === 'assistant') {
      const text = payload.content?.filter((part) => part.type === 'output_text')
        .map((part) => shortText(part.text)).find(Boolean);
      if (text) {
        assistantDetail = text;
        detailKind = 'assistant';
      }
    } else if (payload.type === 'reasoning') {
      const text = (payload.summary || []).map(part => shortText(part.text)).find(Boolean);
      if (text) { assistantDetail = text; detailKind = 'assistant'; }
    } else if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
      if (payload.name) {
        let args = payload.arguments || {};
        if (typeof args === 'string') {
          try { args = JSON.parse(args); } catch { args = {}; }
        }
        // The exec wrapper contains JavaScript, not JSON. Extract literal command
        // strings for display only; never evaluate the wrapper or expose outputs.
        const wrapped = typeof payload.input === 'string'
          ? payload.input.match(/(?:cmd|command|CommandLine)\s*:\s*("(?:\\.|[^"\\])*")/)
          : null;
        let command = args.cmd || args.command || args.CommandLine;
        if (!command && wrapped) {
          try { command = JSON.parse(wrapped[1]); } catch {}
        }
        const name = payload.name.replace(/^functions\./, '');
        toolDetail = command ? `$ ${shortText(command)}`
          : name === 'apply_patch' ? 'Updating project files'
          : name === 'exec' ? (assistantDetail || 'Running tools')
          : `Using ${name}`;
        detailKind = 'tool';
      }
    }
  }

  return {
    isDone: completed,
    taskSummary: taskSummary || 'Codex task',
    finalMessage: finalMessage || assistantDetail,
    detail: completed ? (finalMessage || assistantDetail || 'Task completed')
      : detailKind === 'assistant' ? assistantDetail : detailKind === 'tool' ? toolDetail
      : taskSummary ? `Working on: ${taskSummary}` : 'Working on Codex task',
    tokensUsed,
    cwd,
  };
}

module.exports = { parseCodexActivity, readCodexActivityTail };
