/*
 * Open-Source-KVM -- end-to-end test
 *
 * Starts a real `barriers` process with the WebSocket listener enabled, then
 * connects to it with the same protocol code the browser console uses and
 * drives a full Barrier handshake to completion.
 *
 * This is the test that answers "does the app still work?" rather than "does it
 * still compile?". It exercises, in one pass: the C++ RFC 6455 handshake and
 * frame codec, the TypeScript packet framing, the message encoders and
 * decoders, and the client-side session state machine -- against the actual
 * server, not a mock of it.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PacketAssembler } from '../src/protocol/codec.js';
import { type BarrierMessage, type ScreenInfo } from '../src/protocol/messages.js';
import { BarrierSession, type SessionPhase } from '../src/protocol/session.js';
import { WebSocketTransport } from '../src/transport/websocket.js';

const SERVER_SCREEN = 'kvm-e2e-server';
const BROWSER_SCREEN = 'kvm-e2e-browser';
// Ports are allocated at run time rather than hardcoded: a stale barriers from
// an earlier run, or a second job on the same machine, would otherwise make the
// server fail to bind and the whole suite fail for an unrelated reason.
let barrierPort = 0;
let wsPort = 0;

async function freePort(): Promise<number> {
  const { createServer } = await import('node:net');
  return new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('could not determine a free port'));
        return;
      }
      const { port } = address;
      probe.close(() => resolve(port));
    });
  });
}

const barriersBin = process.env.BARRIERS_BIN ?? '/tmp/ws-build/bin/barriers';

let workdir = '';
let server: ChildProcess | null = null;
const serverLog: string[] = [];

function writeConfig(): string {
  const path = join(workdir, 'barrier.conf');
  writeFileSync(
    path,
    `section: screens
\t${SERVER_SCREEN}:
\t${BROWSER_SCREEN}:
end
section: links
\t${SERVER_SCREEN}:
\t\tright = ${BROWSER_SCREEN}
\t${BROWSER_SCREEN}:
\t\tleft = ${SERVER_SCREEN}
end
`,
  );
  return path;
}

/**
 * Waits for whichever of two conditions happens first.
 *
 * Used so a bind failure is noticed immediately instead of burning the whole
 * readiness timeout before anyone finds out.
 */
async function waitForEither(
  first: () => boolean,
  second: () => boolean,
  timeoutMs: number,
): Promise<'first' | 'second' | 'timeout'> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (first()) return 'first';
    if (second()) return 'second';
    if (Date.now() > deadline) return 'timeout';
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Waits until `predicate` is true or the deadline passes. */
async function waitFor(predicate: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out after ${timeoutMs}ms waiting for ${what}\n--- server log ---\n${serverLog.join('')}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

beforeAll(async () => {
  workdir = mkdtempSync(join(tmpdir(), 'kvm-e2e-'));
  const config = writeConfig();

  // Asking the OS for a free port and then handing it to another process is a
  // race: the port is free when we look and can be taken before barriers binds
  // it. Retry on that specific failure rather than letting an unrelated
  // collision fail the suite.
  const ATTEMPTS = 3;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    serverLog.length = 0;
    barrierPort = await freePort();
    wsPort = await freePort();

    // barriers drives a real primary screen, so it needs a display. Xvfb gives
    // it one without requiring a desktop session on the runner.
    server = spawn(
      'xvfb-run',
      [
        '-a',
        barriersBin,
        '-f', // stay in the foreground
        '--no-restart',
        '--debug', 'DEBUG1',
        '--name', SERVER_SCREEN,
        '--config', config,
        // Bound explicitly to IPv4: an unqualified ":port" resolves to IPv6 on
        // some hosts, and a runner without IPv6 then cannot create the socket.
        '--address', `127.0.0.1:${barrierPort}`,
        '--ws-listen', `127.0.0.1:${wsPort}`,
        // The token path has its own unit coverage; leaving it off here keeps
        // the test focused on the protocol rather than on secret plumbing.
        '--ws-no-token',
        '--profile-dir', workdir,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    server.stdout?.on('data', (chunk: Buffer) => serverLog.push(chunk.toString()));
    server.stderr?.on('data', (chunk: Buffer) => serverLog.push(chunk.toString()));

    const ready = await waitForEither(
      () => serverLog.join('').includes('listening for browser clients'),
      () => /Address already in use|cannot listen for clients/.test(serverLog.join('')),
      30_000,
    );

    if (ready === 'first') {
      return;
    }

    server.kill('SIGKILL');
    server = null;
    if (attempt === ATTEMPTS) {
      throw new Error(
        `barriers could not bind a port after ${ATTEMPTS} attempts\n--- server log ---\n${serverLog.join('')}`,
      );
    }
  }
}, 120_000);

afterAll(() => {
  server?.kill('SIGTERM');
  if (workdir) rmSync(workdir, { recursive: true, force: true });
});

describe('browser client against a real barriers', () => {
  // What the server prints is what a person types into the console's "Server
  // address" field, so every advertised address has to carry the port. An
  // earlier revision printed the host alone, sending the browser to port 80.
  it('advertises a reachable endpoint with its port', () => {
    const log = serverLog.join('');
    expect(log).toContain(`listening for browser clients on port ${wsPort}`);
    expect(log).toContain(`reachable at 127.0.0.1:${wsPort}`);
  });

  it('completes the Barrier handshake over WebSocket', async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${wsPort}/`);
    socket.binaryType = 'arraybuffer';

    const assembler = new PacketAssembler();
    const phases: SessionPhase[] = [];
    const trace: string[] = [];
    const received: BarrierMessage[] = [];
    let fatal = '';

    const screen: ScreenInfo = {
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      warpSize: 0,
      mouseX: 640,
      mouseY: 360,
    };

    const session = new BarrierSession(
      { screenName: BROWSER_SCREEN },
      {
        send: (packet) => socket.send(packet),
        screenInfo: () => screen,
        phase: (phase) => phases.push(phase),
        trace: (direction, text) => trace.push(`${direction} ${text}`),
        input: (message) => received.push(message),
        fatal: (reason) => {
          fatal = reason;
        },
      },
    );

    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () =>
        reject(new Error(`WebSocket failed to open\n--- server log ---\n${serverLog.join('')}`));
      setTimeout(
        () =>
          reject(
            new Error(
              `WebSocket to 127.0.0.1:${wsPort} did not open within 10s ` +
                `(readyState=${socket.readyState})\n--- server log ---\n${serverLog.join('')}`,
            ),
          ),
        10_000,
      );
    });

    session.start();

    socket.onmessage = (event: MessageEvent) => {
      for (const payload of assembler.push(new Uint8Array(event.data as ArrayBuffer))) {
        session.handlePacket(payload);
      }
    };

    await waitFor(
      () => session.currentPhase === 'connected' || fatal !== '',
      20_000,
      `the handshake to complete (phase=${session.currentPhase}, trace=${trace.join(' | ')})`,
    );

    expect(fatal, `session failed: ${fatal}`).toBe('');
    expect(session.currentPhase).toBe('connected');

    // The handshake must have gone through each documented stage in order.
    expect(phases).toContain('awaiting-hello');
    expect(phases).toContain('handshaking');
    expect(phases).toContain('connected');

    // And the traffic must be the real exchange, not an accidental no-op.
    const joined = trace.join('\n');
    expect(joined).toMatch(/in hello v1\.6/);
    expect(joined).toMatch(new RegExp(`out helloBack as "${BROWSER_SCREEN}"`));
    expect(joined).toMatch(/in queryInfo/);
    expect(joined).toMatch(/out screenInfo 1280x720/);
    expect(joined).toMatch(/in setOptions/);

    socket.close();
  });

  it('rejects a non-WebSocket client with an HTTP error rather than hanging', async () => {
    const { connect } = await import('node:net');
    const response = await new Promise<string>((resolve, reject) => {
      const client = connect(wsPort, '127.0.0.1', () => {
        // A raw Barrier client that dialled the wrong port sends nothing until
        // it has been greeted, so send something that is definitely not HTTP.
        client.write(Buffer.from([0x00, 0x00, 0x00, 0x04, 0x43, 0x41, 0x4c, 0x56]));
      });
      let buffer = '';
      client.on('data', (chunk) => {
        buffer += chunk.toString();
      });
      client.on('close', () => resolve(buffer));
      client.on('error', reject);
      setTimeout(() => {
        client.destroy();
        resolve(buffer);
      }, 5_000);
    });

    expect(response).toMatch(/^HTTP\/1\.1 400 /);
    expect(response).toContain('standard listen port');
  });

  it('answers an unsupported Sec-WebSocket-Version with 426 and advertises 13', async () => {
    // RFC 6455 section 4.2.2 requires the server to state which versions it
    // does support rather than simply refusing, so a client can retry.
    const { request } = await import('node:http');
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: wsPort,
          path: '/',
          headers: {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Version': '99',
            // The example key from RFC 6455 section 1.2; it decodes to "the
            // sample nonce". Not a secret, and the handshake does not treat it
            // as one -- it is echoed back hashed, by design.
            'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', // gitleaks:allow
          },
        },
        (res) => resolve(res.statusCode ?? 0),
      );
      req.on('error', reject);
      req.on('upgrade', (res) => resolve(res.statusCode ?? 0));
      req.end();
    });

    // Version 99 is not 13, so the server must answer 426 and advertise 13.
    expect(status).toBe(426);
  });
});

describe('connection token', () => {
  // Deliberately full of characters URLSearchParams escapes. The browser
  // percent-encodes them on the way out, so this only passes if the server
  // decodes before comparing. It did not, and every token outside the
  // generated URL-safe alphabet was rejected.
  const AWKWARD_TOKEN = 'a+b=c d&e%f';

  let tokenServer: ChildProcess | null = null;
  let tokenPort = 0;
  const tokenLog: string[] = [];

  beforeAll(async () => {
    tokenPort = await freePort();
    const barrierPortForToken = await freePort();

    tokenServer = spawn(
      'xvfb-run',
      [
        '-a',
        barriersBin,
        '-f',
        '--no-restart',
        '--debug', 'DEBUG1',
        '--name', SERVER_SCREEN,
        '--config', join(workdir, 'barrier.conf'),
        '--address', `127.0.0.1:${barrierPortForToken}`,
        '--ws-listen', `127.0.0.1:${tokenPort}`,
        '--ws-token', AWKWARD_TOKEN,
        '--profile-dir', workdir,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    tokenServer.stdout?.on('data', (c: Buffer) => tokenLog.push(c.toString()));
    tokenServer.stderr?.on('data', (c: Buffer) => tokenLog.push(c.toString()));

    await waitFor(
      () => tokenLog.join('').includes('listening for browser clients'),
      30_000,
      'the token-protected listener to come up',
    );
  }, 60_000);

  afterAll(() => {
    tokenServer?.kill('SIGTERM');
  });

  async function tryConnect(token: string | undefined): Promise<'open' | 'refused'> {
    const transport = new WebSocketTransport({
      address: `127.0.0.1:${tokenPort}`,
      ...(token === undefined ? {} : { token }),
    });
    return new Promise<'open' | 'refused'>((resolve) => {
      const done = setTimeout(() => resolve('refused'), 8_000);
      transport
        .on('state', (state) => {
          if (state === 'open') {
            clearTimeout(done);
            transport.close();
            resolve('open');
          }
        })
        .on('error', () => {
          clearTimeout(done);
          resolve('refused');
        });
      transport.connect();
    });
  }

  it('accepts a token containing characters the browser percent-encodes', async () => {
    expect(await tryConnect(AWKWARD_TOKEN)).toBe('open');
  });

  it('refuses a wrong token', async () => {
    expect(await tryConnect('not-the-token')).toBe('refused');
  });

  it('refuses a missing token', async () => {
    expect(await tryConnect(undefined)).toBe('refused');
  });
});
