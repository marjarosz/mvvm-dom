/** An opt-in asynchronous property rule. Pass signal to cancellable I/O. */
export interface IAsyncViewModelValidator {

    isValid(value: unknown, signal: AbortSignal): PromiseLike<boolean> | boolean;
    getMessage?(value: unknown): string;

}

/** Async progress is separate from the last completed validation result. */
export interface AsyncValidationState {

    status: 'idle' | 'pending' | 'valid' | 'invalid' | 'error';
    isValidating: boolean;
    /** Present for status error, including when the thrown value is undefined. */
    error?: unknown;

}

/** All fields finish before validateAsync reports execution failures. */
export class AsyncValidationError extends Error {

    readonly errors: readonly { propertyName: string; error: unknown }[];

    constructor(errors: { propertyName: string; error: unknown }[]) {
        super('Asynchronous validation failed');
        this.name = 'AsyncValidationError';
        this.errors = Object.freeze(errors.map(error => Object.freeze({ ...error })));
    }

}

interface Run {

    controller: AbortController;
    cancel: () => void;

}

/** Internal lifecycle coordinator; deliberately independent of DOM bindings. */
export class AsyncValidationController {

    private readonly runs = new Map<string, Run>();

    private readonly states = new Map<string, AsyncValidationState>();

    private events = new EventTarget();

    private disposed = false;

    private readonly revisions = new Map<string, number>();

    revision(name: string): number { return this.revisions.get(name) ?? 0; }

    get isValidating(): boolean { return this.runs.size > 0; }

    state(name: string): AsyncValidationState {

        return { ...(this.states.get(name) ?? { status: 'idle', isValidating: false }) };

    }

    subscribe(callback: (event: Event) => void): () => void {

        const target = this.events;
        target.addEventListener('async-validation-change', callback);
        return () => target.removeEventListener('async-validation-change', callback);

    }

    private publish(name: string, state: AsyncValidationState): void {

        this.states.set(name, state);
        this.events.dispatchEvent(new CustomEvent('async-validation-change', { detail: { propertyName: name, ...state } }));

    }

    invalidate(name: string): void {

        this.revisions.set(name, this.revision(name) + 1);
        const run = this.runs.get(name);
        this.runs.delete(name);
        const hadState = this.states.delete(name);
        // Resolve cancellation even when the rule ignores AbortSignal forever.
        run?.cancel();
        run?.controller.abort();

        if (hadState && !this.disposed && !this.runs.has(name)) {

            this.events.dispatchEvent(new CustomEvent('async-validation-change', {
                detail: { propertyName: name, status: 'idle', isValidating: false }
            }));
        }
    }

    async validate(name: string, evaluate: (signal: AbortSignal) => Promise<{ valid: boolean; message?: string }>,
        commit: (valid: boolean, message?: string) => void, ownerSignal?: AbortSignal): Promise<boolean> {

        if (this.disposed || ownerSignal?.aborted) return false;

        this.invalidate(name);
        if (this.disposed || ownerSignal?.aborted) return false;

        // An invalidation listener may already have started a replacement run.
        if (this.runs.has(name)) return false;
        let cancel!: () => void;
        const cancelled = new Promise<undefined>(resolve => { cancel = () => resolve(undefined); });
        const run: Run = { controller: new AbortController(), cancel };

        this.runs.set(name, run);

        const abort = () => {
            if (this.runs.get(name) === run) this.invalidate(name);
        };

        ownerSignal?.addEventListener('abort', abort, { once: true });
        this.publish(name, { status: 'pending', isValidating: true });
        const current = () => !this.disposed && this.runs.get(name) === run;

        try {

            if (!current()) return false;
            const result = await Promise.race([evaluate(run.controller.signal), cancelled]);
            if (!current() || !result) return false;
            commit(result.valid, result.message);
            // commit may synchronously reset, dispose or start another validation.
            if (!current()) return false;
            this.runs.delete(name);
            const state: AsyncValidationState = { status: result.valid ? 'valid' : 'invalid', isValidating: false };
            this.publish(name, state);
            return this.states.get(name) === state && !this.disposed && result.valid;

        } catch (error) {

            if (!current()) return false;
            this.runs.delete(name);
            this.publish(name, { status: 'error', isValidating: false, error });
            throw error;

        } finally {

            ownerSignal?.removeEventListener('abort', abort);

        }
    }

    dispose(): void {

        this.disposed = true;
        this.events = new EventTarget();
        for (const name of [...this.runs.keys()]) this.invalidate(name);
        this.states.clear();
        this.revisions.clear();
        
    }
}
