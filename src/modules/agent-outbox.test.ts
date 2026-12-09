import type { AgentTaskEvent, AgentTaskSession } from '@mitralab.io/sdk-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpClient } from '../utils/http-client';
import { OUTBOX_DELAYS_MS } from './agent-outbox';
import { createBrowserAgentTasksModule } from './agent-tasks';
import type { AuthSessionPort } from './auth';

const task = {
  id: 'task-1',
  appId: 'app-1',
  agentId: null,
  userId: 'user-1',
  title: 'Chat',
  agentType: 'CLAUDE',
  reasoningEffort: null,
  archived: false,
  createdAt: '2026-08-22T00:00:00Z',
  updatedAt: '2026-08-22T00:00:00Z',
};

const emptyPage = {
  content: [],
  page: { size: 100, totalElements: 0, totalPages: 0, number: 0 },
};

/** The browser as the session sees it: whether it says it is offline, and what that does to fetch. */
const browser = { offline: false };

class FakeWebSocket {
  static readonly instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readyState = 0;
  close = vi.fn((code = 1000) => {
    this.readyState = 3;
    this.onclose?.({ code } as CloseEvent);
  });
  send = vi.fn();

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (browser.offline) {
        this.onerror?.();
        return;
      }
      this.readyState = 1;
      this.onopen?.();
      // The box ends its open with `stateSent`; sdk-core 0.3.13 keeps the session out of `idle`
      // until it arrives, up to 2 s.
      this.message({ type: 'stateSent', payload: {}, timestamp: 0 });
    });
  }

  message(value: unknown): void {
    this.onmessage?.({ data: JSON.stringify(value) } as MessageEvent);
  }

  frames(): unknown[] {
    return this.send.mock.calls.map(([frame]) => JSON.parse(String(frame)) as unknown);
  }
}

// The core gives every message a random UUID v4 as its `clientMessageId`, or its own id where the
// runtime has no global crypto (Node 18).
const CLIENT_MESSAGE_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|m-\d+-\d+)$/;

const BOX_WS_URL = 'wss://api.mitra.io/__ide/3773-box.e2b.app/api/mitra/chat/ws?grant=g&ticket=t';

const auth: AuthSessionPort = {
  accessToken: 'access',
  ensureFreshSession: vi.fn().mockResolvedValue(true),
  handleUnauthorized: vi.fn().mockResolvedValue(false),
  readSessionTokens: vi.fn().mockReturnValue({ token: 'access', refreshToken: 'refresh' }),
  isTabScoped: vi.fn().mockReturnValue(false),
  onSessionChange: vi.fn().mockReturnValue(() => undefined),
  adoptSession: vi.fn(),
  rotateSession: vi.fn(),
};

type InputAnswer = () => Promise<unknown>;

const networkLost: InputAnswer = () => Promise.reject(new TypeError('Failed to fetch'));
const accepted: InputAnswer = () => Promise.resolve({ ok: true, status: 204 });
const rejected: InputAnswer = () => Promise.resolve({
  ok: false,
  status: 400,
  json: async () => ({ message: 'Prompt too long' }),
});

/**
 * The copilot as the session sees it: the task, an empty history, the box channel only when
 * the test offers one, and `/inputs` answering in the order the test scripted, the last answer
 * repeating. `inputs` is called with the request body, so a test can read what went by REST.
 */
function copilot(inputAnswers: InputAnswer[], boxWsUrl?: string) {
  const inputs = vi.fn();
  vi.stubGlobal('fetch', vi.fn((input: unknown, init?: { body?: string }) => {
    const url = String(input);
    if (browser.offline) return Promise.reject(new TypeError('Failed to fetch'));
    if (url.includes('/inputs')) {
      inputs(JSON.parse(init?.body ?? '{}'));
      const answer = inputAnswers[Math.min(inputs.mock.calls.length, inputAnswers.length) - 1];
      return answer();
    }
    if (url.includes('/channel')) {
      return Promise.resolve(boxWsUrl
        ? { ok: true, status: 200, json: async () => ({ wsUrl: boxWsUrl, lastSequence: 0 }) }
        : { ok: false, status: 404 });
    }
    if (url.includes('/events')) {
      return Promise.resolve({ ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start() {} }) });
    }
    if (url.includes('/messages')) return Promise.resolve({ ok: true, status: 200, json: async () => emptyPage });
    // Only a business agent's chat has a box, so the box is offered on one.
    const served = boxWsUrl ? { ...task, agentId: 'agent-1' } : task;
    return Promise.resolve({ ok: true, status: 200, json: async () => served });
  }));
  return inputs;
}

interface Watched {
  session: AgentTaskSession;
  errors: Array<{ code?: string; error: string }>;
  raws: AgentTaskEvent[];
}

function browserTasks() {
  return createBrowserAgentTasksModule(
    new HttpClient({ baseUrl: 'https://api.mitra.io/copilot' }),
    auth,
    'https://api.mitra.io'
  );
}

async function openSession(tasks = browserTasks()): Promise<Watched> {
  const session = tasks.session({ taskId: 'task-1' });
  const errors: Watched['errors'] = [];
  const raws: AgentTaskEvent[] = [];
  session.on('error', (payload) => errors.push(payload));
  session.on('raw', (event) => raws.push(event));
  await vi.waitFor(() => expect(session.status).toBe('idle'));
  return { session, errors, raws };
}

const outboxEvents = (raws: AgentTaskEvent[]) => raws
  .filter((event) => event.type.startsWith('input'))
  .map(({ type, payload }) => ({ type, payload }));

describe('agent input outbox', () => {
  let onlineListeners: Array<() => void>;

  beforeEach(() => {
    onlineListeners = [];
    browser.offline = false;
    FakeWebSocket.instances.length = 0;
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('addEventListener', vi.fn((type: string, listener: () => void) => {
      if (type === 'online') onlineListeners.push(listener);
    }));
    vi.stubGlobal('removeEventListener', vi.fn((_type: string, listener: () => void) => {
      onlineListeners = onlineListeners.filter((candidate) => candidate !== listener);
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const goOffline = () => {
    browser.offline = true;
    vi.stubGlobal('navigator', { onLine: false });
    // The browser drops the socket it held, the way a network going away does.
    FakeWebSocket.instances.at(-1)?.onclose?.({ code: 1006 } as CloseEvent);
  };
  const goOnline = () => {
    browser.offline = false;
    vi.stubGlobal('navigator', { onLine: true });
    for (const listener of [...onlineListeners]) listener();
  };

  it('keeps a prompt whose request got no response and sends it once when the browser says the network is back', async () => {
    // Tester, 2026-09-13: send() failed with "Failed to send Agent prompt: Failed to fetch" and
    // the message was gone. Here the browser still says it is online, so the request goes out
    // and is what fails; the `online` event is the earliest of the two retry triggers.
    const inputs = copilot([networkLost, accepted]);
    const { session, errors, raws } = await openSession();

    session.send('hello');
    await vi.waitFor(() => expect(inputs).toHaveBeenCalledTimes(1));

    expect(errors).toEqual([]);
    expect(outboxEvents(raws)).toEqual([{
      type: 'inputUnsent',
      payload: { attempt: 1, reason: 'Failed to fetch', waitingForOnline: false, retryInMs: OUTBOX_DELAYS_MS[0] },
    }]);
    // The turn is held, not failed: the prompt is still on its way.
    expect(session.status).toBe('streaming');
    expect(onlineListeners).toHaveLength(1);

    for (const listener of onlineListeners) listener();
    await vi.waitFor(() => expect(inputs).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(outboxEvents(raws).at(-1)).toEqual({
      type: 'inputSent',
      payload: { attempts: 2 },
    }));
    expect(errors).toEqual([]);
    expect(onlineListeners).toHaveLength(0);
    session.close();
  });

  it('does not retry a prompt the server answered with an error', async () => {
    const inputs = copilot([rejected]);
    const { session, errors, raws } = await openSession();

    session.send('hello');
    await vi.waitFor(() => expect(errors).toHaveLength(1));

    expect(errors[0].error).toBe('Failed to send Agent prompt: Prompt too long');
    for (const listener of onlineListeners) listener();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(inputs).toHaveBeenCalledTimes(1);
    expect(outboxEvents(raws)).toEqual([]);
    session.close();
  });

  it('says so when the session closes with a prompt still unsent', async () => {
    copilot([networkLost]);
    const { session, errors, raws } = await openSession();
    session.send('hello');
    await vi.waitFor(() => expect(outboxEvents(raws)).toHaveLength(1));

    session.close();

    expect(errors).toEqual([{
      code: 'INPUT_UNSENT',
      error: expect.stringContaining('never sent'),
    }]);
    expect(onlineListeners).toHaveLength(0);
  });

  it('sends at once while the browser says offline with the network up', async () => {
    // Chrome on Mac after a VPN toggle (2026-12-09): `navigator.onLine` stayed false with the
    // network working, no `online` event ever came, and no message was ever sent, F5 or not.
    const inputs = copilot([accepted]);
    const { session, errors, raws } = await openSession();
    vi.stubGlobal('navigator', { onLine: false });

    const id = session.send('hello');

    expect(id).toMatch(CLIENT_MESSAGE_ID);
    await vi.waitFor(() => expect(inputs).toHaveBeenCalledExactlyOnceWith({
      type: 'message',
      content: 'hello',
      clientMessageId: id,
    }));
    expect(outboxEvents(raws)).toEqual([]);
    expect(errors).toEqual([]);
    expect(session.status).toBe('streaming');
    session.close();
  });

  describe('with the network really down', () => {
    // Tester, 2026-09-13: with the network off, send() failed with "Failed to send Agent prompt:
    // Failed to fetch" and the message was gone. Offline, the core reads the history and opens the
    // channel before the prompt reaches /inputs, and those requests are the ones that fail.

    it('keeps the prompt and sends it once when the `online` event comes before the timer', async () => {
      const inputs = copilot([accepted]);
      const { session, errors, raws } = await openSession();
      goOffline();

      session.send('hello');
      await vi.waitFor(() => expect(outboxEvents(raws)).toEqual([{
        type: 'inputUnsent',
        payload: { attempt: 1, reason: 'Failed to fetch', waitingForOnline: true, retryInMs: OUTBOX_DELAYS_MS[0] },
      }]));
      expect(errors).toEqual([]);
      expect(inputs).not.toHaveBeenCalled();
      expect(session.status).toBe('idle');
      expect(onlineListeners).toHaveLength(1);

      // Well before the 2 s timer: `vi.waitFor` gives up after 1 s.
      goOnline();
      await vi.waitFor(() => expect(inputs).toHaveBeenCalledTimes(1));
      expect(errors).toEqual([]);
      expect(session.status).toBe('streaming');
      expect(onlineListeners).toHaveLength(0);
      session.close();
    });

    it('tries again on a timer with no `online` event, without giving up, and sends once', async () => {
      const inputs = copilot([accepted]);
      const { session, errors, raws } = await openSession();
      vi.useFakeTimers();
      goOffline();

      session.send('hello');
      await vi.advanceTimersByTimeAsync(0);
      const delays = [...OUTBOX_DELAYS_MS, OUTBOX_DELAYS_MS.at(-1)!, OUTBOX_DELAYS_MS.at(-1)!];
      for (const [index, delayMs] of delays.entries()) {
        expect(outboxEvents(raws).at(-1)).toEqual({
          type: 'inputUnsent',
          payload: { attempt: index + 1, reason: 'Failed to fetch', waitingForOnline: true, retryInMs: delayMs },
        });
        await vi.advanceTimersByTimeAsync(delayMs);
      }
      expect(outboxEvents(raws)).toHaveLength(delays.length + 1);
      expect(errors).toEqual([]);
      expect(inputs).not.toHaveBeenCalled();

      // The network is back but the browser still says offline and sends no `online` event.
      browser.offline = false;
      await vi.advanceTimersByTimeAsync(OUTBOX_DELAYS_MS.at(-1)!);

      expect(inputs).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(inputs).toHaveBeenCalledTimes(1);
      expect(errors).toEqual([]);
      expect(session.status).toBe('streaming');
      session.close();
    });

    it('sends with the token in hand when it expired during the wait and the refresh still fails', async () => {
      const inputs = copilot([accepted]);
      const { session, errors, raws } = await openSession();
      vi.useFakeTimers();
      goOffline();
      try {
        session.send('hello');
        await vi.advanceTimersByTimeAsync(0);
        expect(outboxEvents(raws)).toHaveLength(1);

        // The token's lifetime ended during the wait, and the refresh fails for the network when
        // the copilot answers again: the session keeps its token, and the channel opens with it.
        vi.mocked(auth.ensureFreshSession).mockResolvedValue(false);
        goOnline();
        await vi.advanceTimersByTimeAsync(0);

        expect(inputs).toHaveBeenCalledTimes(1);
        expect(errors).toEqual([]);
        expect(session.status).toBe('streaming');
      } finally {
        vi.mocked(auth.ensureFreshSession).mockResolvedValue(true);
        session.close();
      }
    });

    it('keeps the order of a prompt sent while the first one waits', async () => {
      const inputs = copilot([accepted]);
      const { session, errors } = await openSession();
      goOffline();

      session.send('first');
      session.send('second');
      goOnline();

      await vi.waitFor(() => expect(inputs).toHaveBeenCalledTimes(2));
      expect(inputs.mock.calls.map(([body]) => body)).toEqual([
        { type: 'message', content: 'first', clientMessageId: expect.stringMatching(CLIENT_MESSAGE_ID) },
        { type: 'message', content: 'second', clientMessageId: expect.stringMatching(CLIENT_MESSAGE_ID) },
      ]);
      expect(session.queue).toEqual([]);
      expect(errors).toEqual([]);
      session.close();
    });

    it('says so when the session closes with a prompt still waiting for the network, and never sends it', async () => {
      const inputs = copilot([accepted]);
      const { session, errors, raws } = await openSession();
      goOffline();
      const waiting = session.sendAndWait('hello');
      const waitingFailure = waiting.catch((error: Error) => error.message);
      await vi.waitFor(() => expect(outboxEvents(raws)).toHaveLength(1));

      session.close();

      expect(errors).toEqual([{ code: 'INPUT_UNSENT', error: expect.stringContaining('never sent') }]);
      await expect(waitingFailure).resolves.toContain('never sent');
      expect(onlineListeners).toHaveLength(0);
      goOnline();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(inputs).not.toHaveBeenCalled();
    });

    it('stops after the bounded waits a prompt the core hands over after its session closed', async () => {
      // The session closes while its channel opens offline: the core still sends the prompt once by
      // REST, after `abandon` ran, so no session is left to end its waits. The open session's case,
      // unbounded, is 'tries again on a timer with no `online` event, without giving up'.
      copilot([accepted]);
      const { session } = await openSession();
      vi.useFakeTimers();
      goOffline();
      // The first request of the channel's opening stays out until the session closed.
      let failOpening: () => void = () => undefined;
      vi.mocked(fetch).mockImplementationOnce(() => new Promise((_resolve, reject) => {
        failOpening = () => reject(new TypeError('Failed to fetch'));
      }));
      const inputRequests = () => vi.mocked(fetch).mock.calls
        .filter(([url]) => String(url).includes('/inputs')).length;

      const waiting = session.sendAndWait('hello').catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(0);
      session.close();
      failOpening();
      await vi.advanceTimersByTimeAsync(0);
      expect(inputRequests()).toBe(1);

      for (const [index, delayMs] of OUTBOX_DELAYS_MS.entries()) {
        await vi.advanceTimersByTimeAsync(delayMs);
        expect(inputRequests()).toBe(index + 2);
      }
      await expect(waiting).resolves.toBe('Agent task session is closed.');
      await vi.advanceTimersByTimeAsync(10 * OUTBOX_DELAYS_MS.at(-1)!);
      expect(inputRequests()).toBe(OUTBOX_DELAYS_MS.length + 1);
      expect(onlineListeners).toHaveLength(0);
    });
  });

  describe('on the direct channel', () => {
    // Issue #116: every send went to `/inputs` and the copilot opened a host socket to the box
    // just to hand it over, which put the copilot's socket buffer between the person and the
    // box. The box reads the client frame itself and asks the copilot only for admission.
    const box = () => FakeWebSocket.instances[0];

    it('writes the message on the box socket instead of calling the copilot REST', async () => {
      const inputs = copilot([accepted], BOX_WS_URL);
      const { session, errors } = await openSession();

      session.send('hello', { agentType: 'CLAUDE' });
      await vi.waitFor(() => expect(box().frames()).toEqual([
        { type: 'message', content: 'hello', agentType: 'CLAUDE', clientMessageId: expect.stringMatching(CLIENT_MESSAGE_ID) },
      ]));

      expect(box().url).toBe(BOX_WS_URL);
      expect(inputs).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
      expect(session.status).toBe('streaming');
      session.close();
    });

    it('writes the interrupt on the box socket', async () => {
      const inputs = copilot([accepted], BOX_WS_URL);
      const { session, errors } = await openSession();
      session.send('hello');
      await vi.waitFor(() => expect(box().frames()).toHaveLength(1));

      // A stop pressed before the box starts the turn waits for that start (sdk-core 0.2.12).
      const cancelling = session.cancel();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(box().frames()).toHaveLength(1);
      box().message({ type: 'stepStart', payload: {}, timestamp: 1, sequence: 1 });
      await cancelling;

      expect(box().frames().at(-1)).toEqual({ type: 'interrupt' });
      expect(inputs).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
      session.close();
    });

    it('falls back to REST while the box socket is being redialed', async () => {
      const inputs = copilot([accepted], BOX_WS_URL);
      const { session, errors } = await openSession();
      session.send('hello');
      await vi.waitFor(() => expect(box().frames()).toHaveLength(1));
      box().message({ type: 'stepStart', payload: {}, timestamp: 1, sequence: 1 });
      box().message({ type: 'textDelta', payload: { text: 'a' }, timestamp: 1, sequence: 2 });
      box().onclose?.({ code: 1006 } as CloseEvent);

      await session.cancel();

      expect(inputs).toHaveBeenCalledExactlyOnceWith({ type: 'interrupt' });
      expect(box().frames()).toHaveLength(1);
      expect(errors).toEqual([]);
      session.close();
    });

    it('says through the session that a prompt waits for the network, and sends it on the box', async () => {
      // Core serves this chat without the SDK's event source, so the outbox frames reach the
      // app through the session wrapper itself, not through a stream observer. The socket is
      // still up; the read of the turn's baseline is what the network fails.
      const inputs = copilot([accepted], BOX_WS_URL);
      const { session, errors, raws } = await openSession();
      browser.offline = true;
      vi.stubGlobal('navigator', { onLine: false });

      session.send('hello');
      await vi.waitFor(() => expect(outboxEvents(raws)).toEqual([{
        type: 'inputUnsent',
        payload: { attempt: 1, reason: 'Failed to fetch', waitingForOnline: true, retryInMs: OUTBOX_DELAYS_MS[0] },
      }]));
      expect(box().frames()).toEqual([]);

      goOnline();
      await vi.waitFor(() => expect(box().frames()).toEqual([
        { type: 'message', content: 'hello', clientMessageId: expect.stringMatching(CLIENT_MESSAGE_ID) },
      ]));
      expect(inputs).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
      session.close();
    });

    it('says so when a chat on the box closes with a prompt still waiting for the network', async () => {
      copilot([accepted], BOX_WS_URL);
      const { session, errors, raws } = await openSession();
      goOffline();
      const waiting = session.sendAndWait('hello').catch((error: Error) => error.message);
      await vi.waitFor(() => expect(outboxEvents(raws)).toHaveLength(1));

      session.close();

      expect(errors).toEqual([{ code: 'INPUT_UNSENT', error: expect.stringContaining('never sent') }]);
      await expect(waiting).resolves.toContain('never sent');
      expect(onlineListeners).toHaveLength(0);
    });

    it('stops telling a listener the app removed', async () => {
      copilot([accepted], BOX_WS_URL);
      const { session, errors, raws } = await openSession();
      const late: unknown[] = [];
      const off = session.on('raw', (event) => late.push(event));
      const offError = session.on('error', (payload) => late.push(payload));
      off();
      offError();
      goOffline();

      session.send('hello');
      await vi.waitFor(() => expect(outboxEvents(raws)).toHaveLength(1));
      session.close();

      expect(outboxEvents(raws)).toHaveLength(1);
      expect(errors).toHaveLength(1);
      expect(late).toEqual([]);
    });

    it('keeps holding and closing when a listener of the app throws', async () => {
      const inputs = copilot([accepted], BOX_WS_URL);
      const { session, errors, raws } = await openSession();
      session.on('raw', () => { throw new Error('app listener'); });
      session.on('error', () => { throw new Error('app listener'); });
      goOffline();

      session.send('first');
      // The throw did not keep the prompt from waiting for the network.
      await vi.waitFor(() => expect(onlineListeners).toHaveLength(1));
      goOnline();
      const reopenedBox = () => FakeWebSocket.instances.at(-1)!;
      await vi.waitFor(() => expect(reopenedBox().frames()).toEqual([
        { type: 'message', content: 'first', clientMessageId: expect.stringMatching(CLIENT_MESSAGE_ID) },
      ]));
      reopenedBox().message({ type: 'stepStart', payload: {}, timestamp: 1, sequence: 1 });
      reopenedBox().message({
        type: 'stepFinish',
        payload: { reason: 'endTurn' },
        timestamp: 2,
        sequence: 2,
      });
      await vi.waitFor(() => expect(session.status).toBe('idle'));

      goOffline();
      session.send('second');
      await vi.waitFor(() => expect(outboxEvents(raws)).toHaveLength(2));
      session.close();

      expect(errors).toEqual([{ code: 'INPUT_UNSENT', error: expect.stringContaining('never sent') }]);
      expect(outboxEvents(raws).map((event) => event.type)).toEqual(['inputUnsent', 'inputUnsent']);
      expect(session.status).toBe('closed');
      expect(inputs).not.toHaveBeenCalled();
    });

    it('keeps a closed wrapper quiet when the same chat is opened again', async () => {
      copilot([accepted], BOX_WS_URL);
      const tasks = browserTasks();
      const first = await openSession(tasks);
      const sameCore = tasks.session({ taskId: 'task-1' });
      const stale: unknown[] = [];
      sameCore.on('raw', (event) => stale.push(event));
      first.session.close();
      const reopened = await openSession(tasks);
      goOffline();

      reopened.session.send('hello');
      await vi.waitFor(() => expect(outboxEvents(reopened.raws)).toHaveLength(1));

      expect(stale).toEqual([]);
      reopened.session.close();
    });

    it('reports an interrupt the network lost while the box is being redialed, once', async () => {
      const inputs = copilot([networkLost], BOX_WS_URL);
      const { session, errors, raws } = await openSession();
      session.send('hello');
      await vi.waitFor(() => expect(box().frames()).toHaveLength(1));
      box().message({ type: 'stepStart', payload: {}, timestamp: 1, sequence: 1 });
      box().onclose?.({ code: 1006 } as CloseEvent);
      expect(raws.map((event) => event.type)).toContain('channelReconnecting');

      await expect(session.cancel()).rejects.toThrow('Failed to fetch');

      // An interrupt is not a prompt: it is not held for the network, it fails where it was asked.
      expect(inputs).toHaveBeenCalledExactlyOnceWith({ type: 'interrupt' });
      expect(outboxEvents(raws)).toEqual([]);
      expect(errors).toEqual([{ error: 'Failed to cancel Agent task: Failed to fetch' }]);
      expect(box().frames()).toHaveLength(1);
      session.close();
    });

    it('answers an approval by REST', async () => {
      const inputs = copilot([accepted], BOX_WS_URL);
      const { session, errors } = await openSession();

      session.respondApproval(true);

      await vi.waitFor(() => expect(inputs).toHaveBeenCalledExactlyOnceWith({ type: 'approval_response', approved: true }));
      expect(box().frames()).toEqual([]);
      expect(errors).toEqual([]);
      session.close();
    });
  });

  it('sends by REST for a chat served by the copilot socket', async () => {
    const inputs = copilot([accepted]);
    const { session, errors } = await openSession();

    session.send('hello');

    await vi.waitFor(() => expect(inputs).toHaveBeenCalledExactlyOnceWith({
      type: 'message',
      content: 'hello',
      clientMessageId: expect.stringMatching(CLIENT_MESSAGE_ID),
    }));
    expect(FakeWebSocket.instances[0].frames()).toEqual([]);
    expect(errors).toEqual([]);
    session.close();
  });

  it('retries on a bounded backoff when the browser does not say it is offline, then gives up', async () => {
    vi.stubGlobal('navigator', {});
    const inputs = copilot([networkLost]);
    const { session, errors, raws } = await openSession();
    vi.useFakeTimers();

    session.send('hello');
    await vi.advanceTimersByTimeAsync(0);
    expect(inputs).toHaveBeenCalledTimes(1);

    for (const [index, delayMs] of OUTBOX_DELAYS_MS.entries()) {
      expect(outboxEvents(raws).at(-1)).toEqual({
        type: 'inputUnsent',
        payload: { attempt: index + 1, reason: 'Failed to fetch', waitingForOnline: false, retryInMs: delayMs },
      });
      expect(errors).toEqual([]);
      await vi.advanceTimersByTimeAsync(delayMs);
      expect(inputs).toHaveBeenCalledTimes(index + 2);
    }

    expect(errors).toEqual([{
      error: `Failed to send Agent prompt: Agent prompt was not sent after ${OUTBOX_DELAYS_MS.length + 1} attempts: Failed to fetch`,
    }]);
    expect(session.status).toBe('idle');
    session.close();
  });

  it('gives up on /inputs after the bounded backoff even while the browser says offline', async () => {
    // Each POST reaches the server and loses its response: trying past the bound would write the
    // message again on every try, and the session hears the task the whole time.
    vi.stubGlobal('navigator', { onLine: false });
    const inputs = copilot([networkLost]);
    const { session, errors } = await openSession();
    vi.useFakeTimers();

    session.send('hello');
    await vi.advanceTimersByTimeAsync(0);
    for (const delayMs of OUTBOX_DELAYS_MS) await vi.advanceTimersByTimeAsync(delayMs);
    await vi.advanceTimersByTimeAsync(OUTBOX_DELAYS_MS.at(-1)! * 3);

    expect(inputs).toHaveBeenCalledTimes(OUTBOX_DELAYS_MS.length + 1);
    expect(errors).toEqual([{
      error: `Failed to send Agent prompt: Agent prompt was not sent after ${OUTBOX_DELAYS_MS.length + 1} attempts: Failed to fetch`,
    }]);
    session.close();
  });
});
