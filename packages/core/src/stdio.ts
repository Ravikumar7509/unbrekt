import { spawn } from 'node:child_process';
import type { MCPTool, StdioCommandOptions } from './types.js';

const MAX_STDIO_BYTES = 2 * 1024 * 1024;
const MAX_DISCOVERED_TOOLS = 250;

/**
 * Parses a local stdio command string into executable + argument vector without using a shell.
 * Supports single quotes, double quotes, and backslash escaping inside double quotes or spaces.
 */
export function parseStdioCommand(commandLine: string): { cmd: string; args: string[] } {
  if (typeof commandLine !== 'string') {
    throw new Error('Stdio command must be a non-empty string.');
  }
  const raw = commandLine.trim();
  if (!raw) {
    throw new Error('Stdio command cannot be empty.');
  }
  if (/[\0\r\n]/.test(raw)) {
    throw new Error('Stdio command cannot contain newline or null-byte characters.');
  }

  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    if (quote) {
      if (ch === quote) {
        quote = null;
        continue;
      }
      if (ch === '\\' && quote === '"' && i + 1 < raw.length) {
        const next = raw[i + 1];
        if (next === '"' || next === '\\') {
          current += next;
          hasToken = true;
          i++;
          continue;
        }
      }
      current += ch;
      hasToken = true;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (quote) {
    throw new Error(`Unterminated ${quote === '"' ? 'double' : 'single'} quote in stdio command.`);
  }

  if (hasToken) {
    tokens.push(current);
  }

  if (tokens.length === 0 || !tokens[0]) {
    throw new Error('Stdio command executable could not be resolved.');
  }

  return {
    cmd: tokens[0],
    args: tokens.slice(1)
  };
}

function extractToolsList(payload: any): MCPTool[] | null {
  if (payload?.result?.tools && Array.isArray(payload.result.tools)) {
    return payload.result.tools.slice(0, MAX_DISCOVERED_TOOLS);
  }
  if (payload?.tools && Array.isArray(payload.tools)) {
    return payload.tools.slice(0, MAX_DISCOVERED_TOOLS);
  }
  return null;
}

/**
 * Spawns a local MCP server process over stdio (`shell: false`) and performs a bounded
 * JSON-RPC `initialize` -> `notifications/initialized` -> `tools/list` inspection.
 * Never intended for multi-tenant SaaS API servers; run locally via CLI or isolated CI runners.
 */
export async function fetchStdioMCPTools(
  commandOrOptions: string | StdioCommandOptions,
  timeoutMsArg: number = 20000
): Promise<MCPTool[]> {
  const opts: StdioCommandOptions =
    typeof commandOrOptions === 'string'
      ? { command: commandOrOptions, timeoutMs: timeoutMsArg }
      : commandOrOptions;

  const timeoutMs = opts.timeoutMs ?? timeoutMsArg;
  const maxOutputBytes = opts.maxOutputBytes ?? MAX_STDIO_BYTES;
  const { cmd, args } = parseStdioCommand(opts.command);

  const child = spawn(cmd, args, {
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true
  });

  return await new Promise<MCPTool[]>((resolve, reject) => {
    let settled = false;
    let totalBytes = 0;
    let stdoutBuf = '';
    let stderrSnippet = '';
    let toolsRequested = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      clearTimeout(timeoutHandle);
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      try {
        if (!child.stdin.destroyed) {
          child.stdin.end();
        }
      } catch {
        // ignore stdin close errors
      }
      if (!child.killed) {
        try {
          child.kill('SIGTERM');
          killTimer = setTimeout(() => {
            if (!child.killed) {
              try {
                child.kill('SIGKILL');
              } catch {
                // ignore SIGKILL failure
              }
            }
          }, 150);
          killTimer.unref?.();
        } catch {
          // ignore kill failures
        }
      }
    };

    const fail = (err: Error) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    };

    const succeed = (tools: MCPTool[]) => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(tools);
      }
    };

    const timeoutHandle = setTimeout(() => {
      fail(new Error(`Stdio MCP inspection timed out after ${timeoutMs / 1000} seconds`));
    }, timeoutMs);

    const requestToolsList = () => {
      if (toolsRequested || settled) return;
      toolsRequested = true;
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n'
      );
    };

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrSnippet.length < 4096) {
        stderrSnippet += chunk.toString('utf8');
        if (stderrSnippet.length > 4096) {
          stderrSnippet = stderrSnippet.slice(-4096);
        }
      }
    });

    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxOutputBytes) {
        fail(new Error('Stdio MCP server output exceeds maximum allowed size (2MB).'));
        return;
      }

      stdoutBuf += chunk.toString('utf8').replace(/\r\n/g, '\n');

      let nlIndex: number;
      while ((nlIndex = stdoutBuf.indexOf('\n')) !== -1) {
        const line = stdoutBuf.slice(0, nlIndex).trim();
        stdoutBuf = stdoutBuf.slice(nlIndex + 1);
        if (!line) continue;

        let msg: any;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }

        const inlineTools = extractToolsList(msg);
        if (inlineTools && (msg?.id === 2 || msg?.id === undefined || Array.isArray(msg?.result?.tools))) {
          succeed(inlineTools);
          return;
        }

        if (msg?.id === 1) {
          if (msg.error && msg.error.code !== -32601) {
            fail(
              new Error(
                `Stdio MCP initialize error (${msg.error.code ?? 'unknown'}): ${msg.error.message || 'Unknown error'}`
              )
            );
            return;
          }
          requestToolsList();
          continue;
        }

        if (msg?.id === 2 && msg?.error) {
          fail(
            new Error(
              `Stdio MCP tools/list error (${msg.error.code ?? 'unknown'}): ${msg.error.message || 'Unknown error'}`
            )
          );
          return;
        }
      }
    });

    child.on('error', (err: Error) => {
      fail(new Error(`Failed to launch stdio MCP command "${cmd}": ${err.message}`));
    });

    child.on('close', (code) => {
      if (!settled) {
        const trimmedLine = stdoutBuf.trim();
        if (trimmedLine) {
          try {
            const trailing = JSON.parse(trimmedLine);
            const trailingTools = extractToolsList(trailing);
            if (trailingTools) {
              succeed(trailingTools);
              return;
            }
          } catch {
            // ignore partial trailing line
          }
        }
        const stderrHint = stderrSnippet.trim()
          ? ` | stderr: ${stderrSnippet.trim().slice(-300)}`
          : '';
        fail(
          new Error(
            `Stdio MCP process exited (code ${code ?? 'unknown'}) before returning tools/list response.${stderrHint}`
          )
        );
      }
    });

    // Send initialize handshake
    try {
      child.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'unbrekt', version: '2.1.0' }
          }
        }) + '\n'
      );
    } catch (err: any) {
      fail(new Error(`Failed writing initialize payload to stdio MCP server: ${err.message}`));
    }
  });
}
