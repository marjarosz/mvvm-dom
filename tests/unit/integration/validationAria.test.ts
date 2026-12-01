import { describe, expect, it, vi } from 'vitest';
import { ViewModel } from '@mvvm/viewModel';
import { ValidationErrorBindingFactory } from '@mvvm/validationErrorBindingFactory';
import { mounted } from '../helpers/views';
import { own } from '../helpers/resources';

describe('accessible validation', () => {

  it('sets invalid state, links errors and preserves help text through valid/reset', () => {

    const model = own(new ViewModel()); model.registerProperty('name', '');
    const { host } = mounted('<input aria-describedby="help" data-validate-error="{aria: name, messageId: error}"><span id="help">Help</span><span id="error" data-validate-error="{message: name}"></span>', model);
    const input = host.querySelector('input')!;
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    model.setPropertyValidationState('name', false, 'Required');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('help error');
    expect(input.getAttribute('aria-errormessage')).toBe('error');
    model.setPropertyValidationState('name', true);
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.getAttribute('aria-describedby')).toBe('help');
    expect(input.hasAttribute('aria-errormessage')).toBe(false);
    model.resetPropertyValidationState('name');
    expect(input.hasAttribute('aria-invalid')).toBe(false);

  });

  it('restores owned attributes on disposal and retains external description tokens', () => {

    const input = document.createElement('input');
    input.setAttribute('aria-invalid', 'grammar'); input.setAttribute('aria-describedby', 'help');
    const binding = ValidationErrorBindingFactory.createValidationErrorBinding('aria', input, 'name', ['messageId: error']);
    binding.setValid(false); binding.setValidating?.(true);
    input.setAttribute('aria-describedby', 'help error external');
    binding.dispose(); binding.dispose();
    expect(input.getAttribute('aria-invalid')).toBe('grammar');
    expect(input.getAttribute('aria-describedby')).toBe('help external');
    expect(input.hasAttribute('aria-busy')).toBe(false);
    binding.setValid(false); binding.setValidating?.(true);
    expect(input.getAttribute('aria-invalid')).toBe('grammar');

  });

  it('does not remove pre-existing error references or overwrite external scalar changes on reset', () => {

    const input = document.createElement('input'); input.setAttribute('aria-describedby', 'error help');
    const binding = own(ValidationErrorBindingFactory.createValidationErrorBinding('aria', input, 'name', ['messageId: error']));
    binding.setValid(false); input.setAttribute('aria-invalid', 'spelling');
    binding.reset();
    expect(input.getAttribute('aria-describedby')).toBe('error help');
    expect(input.getAttribute('aria-invalid')).toBe('spelling');

  });

  it('restores pending state on mount and clears busy after cancellation without later DOM changes', async () => {

    const model = own(new ViewModel()); model.registerProperty('name', 'a');
    model.registerPropertyAsyncValidator('name', [{ isValid: () => new Promise<boolean>(() => {}) }]);
    const pending = model.validatePropertyAsync('name');
    const { view, host } = mounted('<input data-validate-error="{aria: name}">', model);
    const input = host.querySelector('input')!;
    expect(input.getAttribute('aria-busy')).toBe('true');
    model.resetPropertyValidationState('name'); await pending;
    expect(input.getAttribute('aria-busy')).toBe('false');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    view.dispose();
    const next = model.validatePropertyAsync('name');
    expect(input.hasAttribute('aria-busy')).toBe(false);
    model.dispose(); await next;

  });

  it('reports async invalid input but never turns an execution error into invalid input', async () => {

    const model = own(new ViewModel()); model.registerProperty('name', 'a'); let fail = false;
    model.registerPropertyAsyncValidator('name', [{ isValid: async () => { if (fail) throw new Error('offline'); return false; } }]);
    const { host } = mounted('<input data-validate-error="{aria: name}">', model);
    const input = host.querySelector('input')!;
    await model.validatePropertyAsync('name'); expect(input.getAttribute('aria-invalid')).toBe('true');
    model.resetPropertyValidationState('name'); fail = true;
    await expect(model.validatePropertyAsync('name')).rejects.toThrow('offline');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.getAttribute('aria-busy')).toBe('false');

  });

  it('validates once on focus when aria and class bindings share a field', () => {

    const model = own(new ViewModel()); model.registerProperty('name', '');
    const check = vi.fn(() => false); model.registerPropertyValidator('name', [{ isValid: check }]);
    const { host } = mounted('<input data-validate-error="{class: name, errorClass: invalid} {aria: name}">', model);
    host.querySelector('input')!.dispatchEvent(new Event('focusin'));
    expect(check).toHaveBeenCalledTimes(1);

  });

  it('rejects a multi-token message ID', () => {

    expect(() => ValidationErrorBindingFactory.createValidationErrorBinding('aria', document.createElement('input'), 'name', ['messageId: first second'])).toThrow('single');

  });
  
});
