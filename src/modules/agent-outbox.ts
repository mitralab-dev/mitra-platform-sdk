import type {
  AgentTaskEvent,
  AgentTaskInput,
  AgentTaskSession,
  AgentTasksModule,
  AgentUnansweredRetry,
} from '@mitralab.io/sdk-core';

/**
 * Waits between retries of a message whose request got no response. While the browser does not
 * say it is offline the list is also the bound: past it the message fails the way it always did.
 * While it does say so and a session still hears the message, it keeps trying on the last wait,
 * however long that takes: `navigator.onLine` can stay false with the network up (Chrome on Mac
 * after a VPN toggle, 2026-12-09), so it never stops an attempt. The `online` event tries again
 * at once.
 */
export const OUTBOX_DELAYS_MS: readonly number[] = [2_000, 5_000, 10_000, 20_000, 40_000];

export interface OutboxNetwork {
  /** True only when the browser says there is no network. Unknown counts as online. */
  isOffline(): boolean;
  /** Calls the listener when the browser reports the network is back. Returns the unsubscribe. */
  onOnline(listener: () => void): () => void;
}

interface NetworkGlobals {
  navigator?: { onLine?: boolean };
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export const browserNetwork: OutboxNetwork = {
  isOffline: () => (globalThis as NetworkGlobals).navigator?.onLine === false,
  onOnline: (listener) => {
    const target = globalThis as NetworkGlobals;
    if (typeof target.addEventListener !== 'function') return () => undefined;
    target.addEventListener('online', listener);
    return () => target.removeEventListener?.('online', listener);
  },
};

/**
 * `fetch` rejects with a TypeError when no response came back at all. Every other failure
 * either carries the server's answer (`MitraApiError`) or never left this SDK, and neither is
 * retried: a prompt the server refused would be refused again, and one it accepted would be
 * sent twice. The TypeError still covers the request that reached the server and lost its
 * response on the way back; only a server-side idempotency key could make that retry safe.
 */
function sendGotNoResponse(error: unknown): boolean {
  return error instanceof TypeError;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One message's retries, from its first request that got no response until it settles. */
class Retries {
  attempts = 0;
  // Failures while the browser says offline count toward the bound only once no session hears.
  boundedFailures = 0;
  /** Set when the session closed with the message still unsent. */
  abandoned: Error | null = null;
  /** Ends the current wait, if any. */
  wake: () => void = () => undefined;

  // The `POST /inputs` itself: a try that reached the server and lost its response would write the
  // message twice, so it keeps the five waits even while the browser says offline.
  constructor(
    public readonly taskId: string,
    readonly writes = false,
  ) {}
}

function neverSent(pending: number): Error {
  return new Error(
    `Agent prompt was never sent: the session closed while it waited for the network (${pending} pending).`
  );
}

/** A wrapped session that hears the outbox's frames for its task. */
interface Hearer {
  readonly taskId: () => string | null;
  hear(event: AgentTaskEvent): void;
}

/**
 * The one pace of retries for a message whose request got no response: the core asks it for the
 * steps before the message leaves (channel, history), through `retryUnanswered`, and the
 * outbox for the message's own request, which the core sends by REST. The core's `send()` awaits
 * the promise, so the turn it started stays open while the prompt waits; what the app sees
 * meanwhile comes through the session's `raw` event as `inputUnsent` and `inputSent` frames, and
 * as an `error` frame if the session closes first. Nothing here changes the message: the retry
 * is the same request again.
 */
export class AgentInputOutbox {
  private readonly held = new Set<Retries>();
  private readonly hearers = new Set<Hearer>();

  constructor(
    private readonly tasks: AgentTasksModule,
    private readonly network: OutboxNetwork = browserNetwork
  ) {}

  /** Returns the way to stop hearing. */
  listen(hearer: Hearer): () => void {
    this.hearers.add(hearer);
    return () => this.hearers.delete(hearer);
  }

  private announce(taskId: string, event: AgentTaskEvent): void {
    for (const hearer of this.hearers) {
      if (hearer.taskId() === taskId) hearer.hear(event);
    }
  }

  private heard(taskId: string): boolean {
    return [...this.hearers].some((hearer) => hearer.taskId() === taskId);
  }

  /** The core's `retryUnanswered`: one pace per message, held only while it waits. */
  pace(): AgentUnansweredRetry {
    let retries: Retries | undefined;
    return async ({ taskId, error }, signal) => {
      retries ??= new Retries(taskId);
      this.held.add(retries);
      try {
        return await this.next(retries, error, signal);
      } finally {
        this.held.delete(retries);
      }
    };
  }

  async sendInput(taskId: string, input: AgentTaskInput): Promise<void> {
    if (input.type !== 'message') return this.tasks.sendInput(taskId, input);
    const retries = new Retries(taskId, true);
    try {
      for (;;) {
        try {
          await this.tasks.sendInput(taskId, input);
        } catch (error) {
          await this.waitToRetry(retries, error);
          continue;
        }
        if (retries.abandoned) throw retries.abandoned;
        if (retries.attempts > 0) {
          this.announce(taskId, {
            type: 'inputSent',
            payload: { attempts: retries.attempts + 1 },
            timestamp: Date.now(),
          });
        }
        return;
      }
    } finally {
      this.held.delete(retries);
    }
  }

  /** Resolves when the prompt should go out again, throws when it gives up. */
  private async waitToRetry(retries: Retries, error: unknown): Promise<void> {
    // Abandoned while the request was out: already reported.
    if (retries.abandoned) throw retries.abandoned;
    if (!sendGotNoResponse(error)) throw error;
    this.held.add(retries);
    if (await this.next(retries, error)) return;
    throw retries.abandoned ?? new Error(
      `Agent prompt was not sent after ${retries.attempts} attempts: ${reasonOf(error)}`
    );
  }

  /** The session is closing: a prompt still waiting is reported, never dropped in silence. */
  abandon(taskId: string): void {
    const pending = [...this.held].filter((retries) => retries.taskId === taskId);
    if (!pending.length) return;
    const error = neverSent(pending.length);
    this.announce(taskId, {
      type: 'error',
      payload: { code: 'INPUT_UNSENT', message: error.message },
      timestamp: Date.now(),
    });
    for (const retries of pending) {
      this.held.delete(retries);
      retries.abandoned = error;
      retries.wake();
    }
  }

  /**
   * Waits for the message's next try: true when it is time, false when the bound is reached, the
   * session gave up on it, or the signal aborted.
   */
  private async next(retries: Retries, cause: unknown, signal?: AbortSignal): Promise<boolean> {
    if (retries.abandoned || signal?.aborted) return false;
    retries.attempts += 1;
    const waitingForOnline = this.network.isOffline();
    // A session closed while its channel opened offline hands the message to `sendInput` after
    // `abandon` ran, so nothing would ever end those waits: with no session left, the bound holds.
    if (!waitingForOnline || retries.writes || !this.heard(retries.taskId)) retries.boundedFailures += 1;
    if (retries.boundedFailures > OUTBOX_DELAYS_MS.length) return false;
    const retryInMs = OUTBOX_DELAYS_MS[Math.min(retries.attempts, OUTBOX_DELAYS_MS.length) - 1];
    this.announce(retries.taskId, {
      type: 'inputUnsent',
      payload: { attempt: retries.attempts, reason: reasonOf(cause), waitingForOnline, retryInMs },
      timestamp: Date.now(),
    });
    await new Promise<void>((resolve) => {
      const wake = () => {
        globalThis.clearTimeout(timer);
        offOnline();
        signal?.removeEventListener('abort', wake);
        retries.wake = () => undefined;
        resolve();
      };
      const timer = globalThis.setTimeout(wake, retryInMs);
      const offOnline = this.network.onOnline(wake);
      signal?.addEventListener('abort', wake, { once: true });
      retries.wake = wake;
    });
    return !retries.abandoned && !signal?.aborted;
  }
}

type Listener = (payload: unknown) => void;

/** As the core's own emit: a listener that throws never stops the others nor the caller. */
function notify(listeners: ReadonlySet<Listener>, payload: unknown): void {
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch {
      // The app's listener failed; the session goes on.
    }
  }
}

/**
 * The outbox frames reach the app through this wrapper's own `raw` and `error` listeners: a chat
 * on the direct channel is served by Core without the event source, so no observer of this SDK
 * sees its stream. Closing the wrapper reports a prompt still waiting for the network. Everything
 * else on the session, `send` included, is the core's, untouched.
 */
export function reportOutboxFrames(
  session: AgentTaskSession,
  outbox: AgentInputOutbox
): AgentTaskSession {
  const raws = new Set<Listener>();
  const errors = new Set<Listener>();
  const outboxListeners: Partial<Record<string, Set<Listener>>> = { raw: raws, error: errors };
  const stopHearing = outbox.listen({
    taskId: () => session.taskId,
    hear: (event) => {
      // Two `session({ taskId })` calls share one core session: the closed wrapper stays quiet.
      if (session.status === 'closed') return;
      notify(raws, event);
      if (event.type !== 'error') return;
      // The outbox's only error frame is INPUT_UNSENT, which always carries its code.
      const payload = event.payload as { code: string; message: string };
      notify(errors, { code: payload.code, error: payload.message });
    },
  });
  // `session({ taskId, reopen: true })` closes a core session in `error` without this wrapper's
  // `close`; the core's close ends its own waits for the network.
  const stopWatchingClose = session.on('statusChange', ({ status }) => {
    if (status !== 'closed') return;
    stopHearing();
    raws.clear();
    errors.clear();
  });
  const wrapped: Pick<AgentTaskSession, 'close' | 'on'> = {
    on: (event, handler) => {
      const off = session.on(event, handler);
      const own = outboxListeners[event];
      if (!own) return off;
      own.add(handler as Listener);
      return () => {
        own.delete(handler as Listener);
        off();
      };
    },
    close: () => {
      if (session.status !== 'closed' && session.taskId) outbox.abandon(session.taskId);
      stopWatchingClose();
      stopHearing();
      raws.clear();
      errors.clear();
      session.close();
    },
  };
  return new Proxy(session, {
    get: (target, key) => (key in wrapped ? wrapped[key as keyof typeof wrapped] : Reflect.get(target, key, target)),
  });
}
