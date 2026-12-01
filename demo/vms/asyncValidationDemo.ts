import { ViewModel } from '@mvvm/viewModel';
import { propertyChange, validate, validateAsync } from '@mvvm/propertyDecorators';
import { Command } from '@mvvm/command';
import type { IAsyncViewModelValidator } from '@mvvm/validation/asyncValidation';

/** Local service simulation: no network, credentials or persistent data. */
class UsernameAvailability implements IAsyncViewModelValidator {
    isValid(value: unknown, signal: AbortSignal): Promise<boolean> {
        const name = String(value).trim().toLowerCase();
        return new Promise((resolve, reject) => {
            const abort = () => {
                clearTimeout(timer);
                signal.removeEventListener('abort', abort);
                reject(new DOMException('Cancelled', 'AbortError'));
            };
            // Taken names are deliberately slower to demonstrate replacement.
            const timer = setTimeout(() => {
                signal.removeEventListener('abort', abort);
                if (name === 'offline') reject(new Error('Simulated service outage'));
                else resolve(!['anna', 'admin'].includes(name));
            }, ['anna', 'admin'].includes(name) ? 1400 : 800);
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
        });
    }

    getMessage(): string { return 'This username is already taken.'; }
}

export class AsyncValidationDemoModel extends ViewModel {
    @validate({
        isValid: value => /^[a-z][a-z0-9_-]{2,19}$/i.test(String(value).trim()),
        getMessage: () => 'Use 3–20 characters: start with a letter, then letters, numbers, _ or -.'
    })
    @validateAsync(() => new UsernameAvailability())
    accessor username = '';

    @propertyChange() accessor checking = false;
    @propertyChange() accessor status = 'idle';
    @propertyChange() accessor feedback = 'Choose a username to check its availability.';
    @propertyChange() accessor serviceError = '';
    @propertyChange() accessor submission = '';

    private stopped = false;
    private readonly unsubscribe: () => void;

    constructor() {
        super();
        // Keep the initial form quiet; sync rules still run on edits.
        this.resetPropertyValidationState('username');
        this.unsubscribe = this.subscribeAsyncValidationState(event => {
            if ((event as CustomEvent).detail.propertyName !== 'username') return;
            const state = this.getPropertyAsyncValidationState('username');
            if (state.status === 'pending') this.submission = '';
            this.checking = this.isValidating;
            this.status = state.status;
            this.serviceError = state.status === 'error'
                ? 'The demo service is unavailable. Change the name or retry.' : '';
            this.feedback = {
                idle: 'Choose a username to check its availability.',
                pending: `Checking “${this.username.trim()}”…`,
                valid: `“${this.username.trim()}” is available.`,
                invalid: 'Please choose a different username.',
                error: 'Availability could not be checked.'
            }[state.status];
            this.getCommand('submitAsync')?.notifyCanExecuteChanged?.();
        });

        this.registerCommand('checkUsername', new Command(async () => {
            this.submission = '';
            try { await this.validatePropertyAsync('username'); }
            catch { /* Execution errors are displayed by the async state listener. */ }
        }));
        this.registerCommand('submitAsync', new Command(async () => {
            this.submission = '';
            try {
                const valid = await this.validateAsync();
                if (!this.stopped && valid) this.submission = `Account “${this.username.trim()}” validated. Nothing was sent or stored.`;
            } catch { /* Form execution failures use the same separate service message. */ }
        }, undefined, { canExecute: () => !this.checking, blockWhileExecuting: true }));
    }

    override dispose(): void {
        this.stopped = true;
        this.unsubscribe();
        super.dispose(); // Aborts pending signals and suppresses obsolete results.
    }
}
