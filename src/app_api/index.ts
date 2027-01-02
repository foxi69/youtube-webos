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
// Kept outside the registry, so a hook set before the resolver is found is in
// place once a lookup finds it.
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
        // A hook that throws before it hands anything on must not break the
        // command: it goes to YouTube's resolver instead. An error after that
        // is passed on, as the command, or a part of it, already ran and must
        // not run twice.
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

    // A candidate whose getter throws is passed over; the scan fails with its
    // error only when no other one is the resolver. `failed` is kept apart from
    // the error, as a getter may throw undefined.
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

  // How many names peekHookTarget() has been through, and the first class with
  // a resolveCommand() method among them: the resolver's. YouTube's buttons
  // have one too, but come with later scripts.
  private static namesPeeked = 0;
  private static resolverClass: string | null = null;

  /**
   * The quick look between two scans: goes through the names added since the
   * last look until it finds the resolver's class, and from then on asks only
   * that one for its instance. A resolver of any other shape is left to the
   * next scan.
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
  // The quick look between the scans, for the first 10 s: a scan goes through
  // all of YouTube's names, too much for a slow TV 20 times a second.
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
        // The TV can halt the app between two looks, past the deadline: the last is at all names.
        const last = Date.now() >= deadline;
        const scan = last || waited === scanAt;
        let hook: string | null;
        // A scan that throws (a YouTube getter) ends this lookup, so a later
        // one can start anew.
        try {
          hook = scan ? this.findHookTarget() : this.peekHookTarget();
        } catch (error) {
          return reject(error);
        }
        if (hook) return resolve(hook);

        if (last) {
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

    // All callers share one lookup. A failed one is let go too, so a later call
    // can try again.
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
      // A caller that joined a lookup with less than half of its time left gets
      // one fresh lookup.
      if (retry && calledAt - since > this.POLL_TIMEOUT_MS / 2) return this.getInstance(false);
      throw error;
    }
  }

  /**
   * Sets hooks by command key and returns the lookup, for its failure. The
   * hooks hold also when only a later lookup finds the resolver.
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