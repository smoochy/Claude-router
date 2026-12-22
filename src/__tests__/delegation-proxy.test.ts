// The restriction Claude Code ships inside the Agent tool's description, and the routed path that removes it.
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { createProxyApp } from '../proxy/server.js';
import { resetDelegationReport, resetSystemPromptCapture, type HandlerConfig } from '../proxy/handler.js';
import { stripAgentToolBlockers, readDelegationDriftState, writeDelegationDriftState } from '../proxy/delegation.js';
import { DEFAULT_MODELS } from '../models.js';

// Wire-captured (Claude Code 2.1.355, request body of `claude -p`, models claude-opus-5-6, claude-sonnet-5-6, claude-fable-5-2 and claude-opus-5): the restriction ships as one paragraph of the Agent tool's description.
const SPAWN_LINE = '**Do not spawn agents unless the user asks.** Each spawn starts cold and re-derives context you already have — it\'s the expensive path on this plan. A task with "multiple angles," "thorough," or several parts is not a request to spawn; handle it inline with your own tools. Only use this tool when the user explicitly says to use a subagent, or names one of the available agent types.';
const AGENT_DESCRIPTION = ['Launch a new agent to handle complex, multi-step tasks.', '', SPAWN_LINE, '', 'When using the Agent tool, specify a subagent_type.'].join('\n');
const AGENT_DESCRIPTION_STRIPPED = ['Launch a new agent to handle complex, multi-step tasks.', '', '', 'When using the Agent tool, specify a subagent_type.'].join('\n');

describe('stripAgentToolBlockers', () => {
  it('removes the spawn paragraph from the Agent tool and keeps the rest of the tool list', () => {
    const read = { name: 'Read', description: 'Reads a file.' };
    const agent = { name: 'Agent', description: AGENT_DESCRIPTION, input_schema: { type: 'object' } };
    const { tools, removed } = stripAgentToolBlockers([read, agent]);
    assert.equal(removed, 1);
    assert.deepEqual(tools, [read, { ...agent, description: AGENT_DESCRIPTION_STRIPPED }]);
  });

  it('returns the original reference when nothing matches', () => {
    const tools = [{ name: 'Agent', description: 'Launch a new agent.' }];
    assert.equal(stripAgentToolBlockers(tools).tools, tools);
    assert.equal(stripAgentToolBlockers(undefined).removed, 0);
  });

  it('leaves the line alone in any other tool, and when quoted inside a sentence', () => {
    const tools = [
      { name: 'mcp__docs__search', description: SPAWN_LINE },
      { name: 'Agent', description: `The old prompt said "${SPAWN_LINE}"` },
    ];
    assert.equal(stripAgentToolBlockers(tools).removed, 0);
  });
});

describe('restore-delegation on a routed request', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crouter-strip-'));
    resetDelegationReport();
    resetSystemPromptCapture();
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const agentTool = { name: 'Agent', description: AGENT_DESCRIPTION, input_schema: { type: 'object' } };
  const readTool = { name: 'Read', description: 'Reads a file.', input_schema: { type: 'object' } };

  async function send(tools: unknown[], extra: Partial<HandlerConfig>) {
    let sent: Record<string, unknown> | undefined;
    const client = {
      messages: {
        create: async (params: Record<string, unknown>) => {
          sent = params;
          return { id: 'msg_1', type: 'message', role: 'assistant', model: params.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
        },
      },
    } as unknown as Anthropic;
    const app = createProxyApp({
      classifier: 'heuristic', defaultModel: DEFAULT_MODELS.sonnet, verbose: false, provider: 'bedrock',
      models: DEFAULT_MODELS, forceRoute: true, restoreDelegation: true, ...extra,
    }, client);
    const res = await app.request('/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'auto', max_tokens: 10, system: 'You are Claude Code.', tools, messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(res.status, 200);
    return sent!;
  }

  it('forwards the Agent tool without the spawn paragraph and resets the drift streak', async () => {
    const drift = path.join(dir, 'drift.json');
    writeDelegationDriftState(drift, { consecutiveMisses: 82 });
    const sent = await send([agentTool], { delegationDriftFile: drift });
    assert.deepEqual(sent['tools'], [{ ...agentTool, description: AGENT_DESCRIPTION_STRIPPED }]);
    assert.deepEqual(readDelegationDriftState(drift), { consecutiveMisses: 0 });
  });

  it('does not count a miss for a request that offers no Agent tool', async () => {
    const drift = path.join(dir, 'drift.json');
    await send([readTool], { delegationDriftFile: drift });
    assert.deepEqual(readDelegationDriftState(drift), { consecutiveMisses: 0 });
  });

  it('captures the raw tools alongside system, so the next rewording is visible', async () => {
    const file = path.join(dir, 'captured.json');
    await send([agentTool], { captureSystemPromptFile: file });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { system: 'You are Claude Code.', tools: [agentTool] });
  });
});
