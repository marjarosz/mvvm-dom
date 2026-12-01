import { ValidationErrorBinding } from '../validationErrorBinding.js';
import type { IValidationStateChangeEventTarget } from '../validationStateEventTarget.js';

/** Opt-in field semantics; messageId refers to an existing error message node. */
export class AriaValidationErrorBinding extends ValidationErrorBinding {

    private readonly original = new Map<string, string | null>();

    private readonly written = new Map<string, string>();

    private readonly messageId?: string;

    private addedDescription = false;

    constructor(element: HTMLElement, name: string, args: string[], target: IValidationStateChangeEventTarget) {

        super(element, name, args, target);

        this.messageId = this.argsList.messageId;

        if (this.messageId !== undefined && (!this.messageId || /\s/.test(this.messageId))) {
            throw new Error('aria validation messageId must be a single non-empty element ID');
        }

        for (const attribute of ['aria-invalid', 'aria-errormessage', 'aria-busy']) {
            this.original.set(attribute, element.getAttribute(attribute));
        }
    }

    private write(attribute: string, value: string): void {

        this.element.setAttribute(attribute, value);
        this.written.set(attribute, value);
    }

    private restore(attribute: string): void {

        if (this.written.has(attribute) && this.element.getAttribute(attribute) === this.written.get(attribute)) {

            const value = this.original.get(attribute);
            if (value == null) this.element.removeAttribute(attribute);
            else this.element.setAttribute(attribute, value);

        }

        this.written.delete(attribute);
    }

    private describe(invalid: boolean): void {

        if (!this.messageId) return;

        const tokens = (this.element.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);

        if (invalid) {

            this.write('aria-errormessage', this.messageId);

            if (!tokens.includes(this.messageId)) {
                tokens.push(this.messageId);
                this.element.setAttribute('aria-describedby', tokens.join(' '));
                this.addedDescription = true;
            }

        } else {

            this.restore('aria-errormessage');

            if (this.addedDescription) {

                const remaining = tokens.filter(token => token !== this.messageId);
                if (remaining.length) this.element.setAttribute('aria-describedby', remaining.join(' '));
                else this.element.removeAttribute('aria-describedby');
                this.addedDescription = false;
            }

        }
    }

    override setValid(valid: boolean): void {

        if (this.disposed) return;
        super.setValid(valid);
        this.write('aria-invalid', String(!valid));
        this.describe(!valid);

    }

    /** Pending is independent of the last completed validity result. */
    setValidating(pending: boolean): void {

        if (!this.disposed) this.write('aria-busy', String(pending));

    }

    override reset(): void {

        if (this.disposed) return;
        super.reset();
        this.restore('aria-invalid');
        this.describe(false);

    }

    override dispose(): void {

        if (this.disposed) return;
        this.reset();
        this.restore('aria-busy');
        super.dispose();
        
    }
}
