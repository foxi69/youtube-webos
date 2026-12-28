// Adapted from https://github.com/reisxd/TizenTube/blob/522f83cc012d5b1c75181b651e084a3afa280323/mods/resolveCommand.js

declare global {
  interface Window {
    _yttv?: Record<string, unknown>;
    // Debug toggle read by hooks/fetch.ts (set via devtools); optional.
    __foxtended_debug__?: boolean;
  }
}

export type ResolveCommandPayload = Record<string, unknown>;

interface ResolveCommand {
  (command: ResolveCommandPayload, extra?: unknown): unknown;
}

export interface ResolveCommandHook {
  (
    originalFn: ResolveCommand,
    payload: ResolveCommandPayload,
    extra: unknown
  ): unknown;
}

let registry: ResolveCommandRegistry | null = null;
let initializing: Promise<ResolveCommandRegistry> | null = null;
// When the lookup in `initializing` started (Date.now()).
let initializingSince = 0;
// Outside the registry: a hook set while the resolver is still looked for, or
// after a startup lookup ran out, is in place once a later lookup finds it.
const cmds = new Map<string, ResolveCommandHook>();

export class ResolveCommandRegistry {
  #originalFn: ResolveCommand;

  private resolveCommand = (
    command: Record<string, unknown>,
    extra?: unknown
  ) => {
    if (window.__foxtended_debug__) {
      console.group(`[${this.constructor.name}] Resolving`);
      console.debug(`Command:`);
      console.debug(command);
      console.debug(`Extra:`);
      console.debug(extra);
      console.groupEnd();
    }

    for (const [key, hook] of cmds) {
      // Anything but an object is YouTube's resolver's to deal with.
      if (command && typeof command === 'object' && key in command) {
        // A hook of ours that throws before it hands anything to YouTube's
        // resolver must not break the command: it goes to the resolver
        // instead. One that throws after (YouTube's resolver threw, or a
        // hook that hands on several commands failed part way) is passed
        // on: the command, or a part of it, already ran, and must not run
        // twice.
        let delegated = false;
        const delegate: ResolveCommand = (cmd, ex) => {
          delegated = true;
          return this.#originalFn(cmd, ex);
        };
        try {
          return hook(delegate, command, extra);
        } catch (e) {
          if (delegated) throw e;
          console.warn('[app_api] command hook failed for', key, e);
          return this.#originalFn(command, extra);
        }
      }
    }

    return this.#originalFn(command, extra);
  };

  // Only getInstance() constructs, with a key getHookTarget() has just
  // checked.
  private constructor(hookTargetName: string) {
    const hookTarget = window._yttv![hookTargetName] as {
      instance: { resolveCommand: ResolveCommand };
    };

    this.#originalFn = hookTarget.instance.resolveCommand.bind(
      hookTarget.instance
    );

    hookTarget.instance.resolveCommand = this.resolveCommand;

    console.debug(`[${this.constructor.name}] Hooked:`, this.#originalFn);
  }

  private static checkHookTarget(targetName: string) {
    const target = window._yttv?.[targetName];

    return !!(
      target &&
      typeof target === 'function' &&
      'instance' in target &&
      // typeof null is 'object': a constructor whose instance is not made yet.
      typeof target.instance === 'object' &&
      target.instance !== null &&
      typeof (target.instance as Record<string, unknown>).resolveCommand ===
      'function'
    );
  }

  private static findHookTarget() {
    if (typeof window?._yttv !== 'object') return null;

    // A candidate whose getter throws is passed over; the scan fails with
    // that error only when no other candidate is the resolver.
    // Whether one threw is kept apart from what it threw (a getter may throw
    // false or undefined).
    let failed = false;
    let failure: unknown;
    for (const key in window._yttv) {
      try {
        if (this.checkHookTarget(key)) return key;
      } catch (error) {
        if (!failed) failure = error;
        failed = true;
      }
    }
    if (failed) throw failure;

    return null;
  }

  // How many of the names peekHookTarget() has been through, and the first
  // class with a resolveCommand() method among them: the resolver's, from the
  // base script. YouTube's buttons have one too, from the scripts after it.
  private static namesPeeked = 0;
  private static resolverClass: string | null = null;

  /**
   * The quick look between two scans. The resolver's class is there well
   * before its instance, which comes without a new name: the class is
   * remembered, and from then on only that one is asked. Until there is one,
   * only the names added since the last look are gone through. A resolver of
   * any other shape is the next scan's to find.
   */
  private static peekHookTarget() {
    try {
      const names = window._yttv;
      if (!names) return null;
      if (!this.resolverClass) {
        const keys = Object.keys(names);
        while (!this.resolverClass && this.namesPeeked < keys.length) {
          const key = keys[this.namesPeeked++]!;
          const target = names[key];
          if (typeof target === 'function' && typeof target.prototype?.resolveCommand === 'function') this.resolverClass = key;
        }
      }
      return this.resolverClass && this.checkHookTarget(this.resolverClass) ? this.resolverClass : null;
    } catch {
      // A YouTube getter: the next scan's to tell.
      return null;
    }
  }

  private static readonly POLL_TIMEOUT_MS = 30_000;
  private static readonly POLL_MAX_DELAY_MS = 1_000;
  // Between the scans, for the first 10 s: the quick look. A scan goes through
  // all of YouTube's 1,855 names, half a millisecond in Chromium 38 on a PC:
  // too much for a slow TV 20 times a second.
  private static readonly PEEK_DELAY_MS = 50;
  private static readonly PEEK_FOR_MS = 10_000;

  private static async getHookTarget(): Promise<string> {
    const immediate = this.findHookTarget();
    if (immediate) return immediate;

    return new Promise((resolve, reject) => {
      const deadline = Date.now() + this.POLL_TIMEOUT_MS;
      let delay = 16;
      let waited = 0;
      let scanAt = delay;

      const wait = () => {
        const left = scanAt - waited;
        const ms = waited < this.PEEK_FOR_MS ? Math.min(left, this.PEEK_DELAY_MS) : left;
        waited += ms;
        setTimeout(poll, ms);
      };

      const poll = () => {
        const scan = waited === scanAt;
        let hook: string | null;
        // A scan that throws (a YouTube getter) ends this lookup, so the
        // callers waiting on it are let go and a later one can start anew.
        try {
          hook = scan ? this.findHookTarget() : this.peekHookTarget();
        } catch (error) {
          return reject(error);
        }
        if (hook) return resolve(hook);

        if (Date.now() >= deadline) {
          return reject(
            new Error(
              `No resolveCommand hook target in window._yttv after ${this.POLL_TIMEOUT_MS}ms`
            )
          );
        }

        if (scan) {
          delay = Math.min(delay * 2, this.POLL_MAX_DELAY_MS);
          scanAt += delay;
        }
        wait();
      };

      wait();
    });
  }

  static async getInstance(retry = true): Promise<ResolveCommandRegistry> {
    if (registry) return registry;

    // Startup consumers share one bounded discovery loop. A failed lookup
    // must be released too, so a later user action can try again.
    const calledAt = Date.now();
    if (!initializing) {
      initializingSince = calledAt;
      initializing = this.getHookTarget()
        .then((key) => (registry = registry ?? new ResolveCommandRegistry(key)))
        .then(
          (ready) => { initializing = null; return ready; },
          (error) => { initializing = null; throw error; }
        );
    }
    const since = initializingSince;
    try {
      return await initializing;
    } catch (error) {
      // A caller that joined a lookup with less than half of its window left
      // (a user action late after startup) gets one fresh lookup, shared with
      // whoever comes then. The startup consumers, there from the start, do not.
      if (retry && calledAt - since > this.POLL_TIMEOUT_MS / 2) return this.getInstance(false);
      throw error;
    }
  }

  /**
   * Sets hooks by command key, and returns the lookup, for its failure. The
   * hooks hold whenever the resolver is found, also by a later lookup.
   */
  static setHooks(hooks: Record<string, ResolveCommandHook>) {
    for (const key of Object.keys(hooks)) cmds.set(key, hooks[key]!);
    return this.getInstance();
  }

  dispatchCommand(payload: ResolveCommandPayload, extra?: unknown) {
    return this.#originalFn(payload, extra);
  }
}

ResolveCommandRegistry.getInstance().catch((e) => {
  console.warn('[app_api] resolveCommand hook unavailable:', e);
});