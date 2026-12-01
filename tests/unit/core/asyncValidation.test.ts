import { describe, expect, it, vi } from 'vitest';
import { ViewModel } from '@mvvm/viewModel';
import { AsyncValidationError } from '@mvvm/validation/asyncValidation';
import { propertyChange } from '@mvvm/propertyDecorators';
import { own } from '../helpers/resources';
import { mounted } from '../helpers/views';

function deferred<T>() {

  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };

}
function model() {

  const vm = own(new ViewModel());
  vm.registerProperty('name', 'Anna');
  return vm;

}

describe('explicit asynchronous validation', () => {

  it('keeps classes, messages and ARIA unchanged until the combined async result', async () => {

    const vm = model(); const replies = [deferred<boolean>(), deferred<boolean>()]; let index = 0;
    vm.registerPropertyValidator('name', [{ isValid: () => true }]);
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => replies[index++].promise, getMessage: () => 'Taken' }]);
    const { host } = mounted('<input data-bind="{value: name, mode: twoWay, triggerType: input}" data-validate-error="{class: name, errorClass: invalid, noErrorClass: ok} {aria: name}"><span data-validate-error="{message: name}"></span>', vm);
    const input = host.querySelector('input')!;
    const changes = vi.fn(); vm.subscribeValidationState(changes);
    input.dispatchEvent(new Event('focusin'));
    input.value = 'anna'; input.dispatchEvent(new Event('input'));
    const first = vm.validatePropertyAsync('name');
    expect(input.className).toBe('');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(changes).not.toHaveBeenCalled();
    replies[0].resolve(false); await first;
    expect(input.className).toBe('invalid');
    vm.setPropertyValueAndNotify('name', 'river');
    input.dispatchEvent(new Event('focusin'));
    const second = vm.validatePropertyAsync('name');
    expect(input.className).toBe('invalid');
    expect(host.querySelector('span')!.innerText).toBe('Taken');
    expect(changes).toHaveBeenCalledTimes(1);
    replies[1].resolve(true); await second;
    expect(input.className).toBe('ok');
    expect(host.querySelector('span')!.innerText).toBe('');
    expect(changes).toHaveBeenCalledTimes(2);
    vm.unregisterPropertyAsyncValidator('name');
    vm.setPropertyValue('name', 'sync');
    expect(input.className).toBe('ok');
    expect(changes).toHaveBeenCalledTimes(3);

  });

  it('keeps sync writes and validate synchronous and does not start async work', () => {

    const vm = model(); const rule = vi.fn(async () => true);
    vm.registerPropertyAsyncValidator('name', [{ isValid: rule }]);
    vm.setPropertyValueAndNotify('name', 'Ola');
    expect(vm.validate()).toBe(true);
    expect(rule).not.toHaveBeenCalled();
    expect(vm.isValidating).toBe(false);

  });

  it('publishes pending and completion while preserving the last completed result', async () => {

    const vm = model(); const check = deferred<boolean>(); const states: string[] = [];
    vm.setPropertyValidationState('name', false, 'Previous');
    vm.subscribeAsyncValidationState(event => states.push((event as CustomEvent).detail.status));
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => check.promise }]);
    const result = vm.validatePropertyAsync('name');
    expect(vm.isValidating).toBe(true);
    expect(vm.getPropertyAsyncValidationState('name')).toEqual({ status: 'pending', isValidating: true });
    expect(vm.getPropertyValidationMessage('name')).toBe('Previous');
    check.resolve(true);
    expect(await result).toBe(true);
    expect(vm.getPropertyValidationState('name')).toEqual({ isValid: true, validated: true, message: undefined });
    expect(vm.isValidating).toBe(false);
    expect(states).toEqual(['pending', 'valid']);

  });

  it('short circuits sync failures before async rules and keeps first failure order', async () => {

    const vm = model(); const remote = vi.fn(async () => false);
    vm.registerPropertyValidator('name', [{ isValid: () => false, getMessage: () => 'Required' }]);
    vm.registerPropertyAsyncValidator('name', [{ isValid: remote }]);
    expect(await vm.validatePropertyAsync('name')).toBe(false);
    expect(remote).not.toHaveBeenCalled();
    expect(vm.getPropertyValidationMessage('name')).toBe('Required');
    vm.unregisterPropertyValidator('name');
    const later = vi.fn(async () => true);
    vm.registerPropertyAsyncValidator('name', [{ isValid: later }]);
    expect(await vm.validatePropertyAsync('name')).toBe(false);
    expect(later).not.toHaveBeenCalled();
    expect(vm.getPropertyAsyncValidationState('name').status).toBe('invalid');

  });

  it('supersedes old requests, aborts their signal and ignores late rejections', async () => {

    const vm = model(); const old = deferred<boolean>(); let signal!: AbortSignal;
    vm.registerPropertyAsyncValidator('name', [{ isValid: (value, s) => { signal = s; return value === 'Anna' ? old.promise : true; } }]);
    const first = vm.validatePropertyAsync('name'); const oldSignal = signal;
    vm.setPropertyValueFromView('name', 'Ola');
    expect(oldSignal.aborted).toBe(true);
    expect(await first).toBe(false);
    expect(await vm.validatePropertyAsync('name')).toBe(true);
    old.reject(new Error('obsolete network failure'));
    await Promise.resolve(); await Promise.resolve();
    expect(vm.getPropertyAsyncValidationState('name').status).toBe('valid');
    expect(vm.isPropertyValid('name')).toBe(true);

  });

  it.each(['reset', 'remove', 'replace', 'rules', 'removeRules', 'syncRules', 'manual', 'sync', 'dispose'])(
    '%s cancels even a validator that never settles', async operation => {

      const vm = model(); let signal!: AbortSignal;
      vm.registerPropertyAsyncValidator('name', [{ isValid: (_, s) => { signal = s; return new Promise<boolean>(() => {}); } }]);
      const pending = vm.validatePropertyAsync('name');

      switch (operation) {

        case 'reset': vm.resetPropertyValidationState('name'); break;
        case 'remove': vm.unregisterProperty('name'); break;
        case 'replace': vm.registerProperty('name', 'New'); break;
        case 'rules': vm.registerPropertyAsyncValidator('name', [{ isValid: () => true }]); break;
        case 'removeRules': vm.unregisterPropertyAsyncValidator('name'); break;
        case 'syncRules': vm.registerPropertyValidator('name', [{ isValid: () => true }]); break;
        case 'manual': vm.setPropertyValidationState('name', false, 'Server'); break;
        case 'sync': vm.validateProperty('name'); break;
        case 'dispose': vm.dispose(); vm.dispose(); break;

      }

      expect(signal.aborted).toBe(true);
      expect(await pending).toBe(false);
      expect(vm.isValidating).toBe(false);
      expect(vm.getPropertyAsyncValidationState('name').status).toBe('idle');

    }

  );

  it.each([new Error('offline'), undefined, 'failed'])('distinguishes execution errors from invalid data (%s)', async failure => {

    const vm = model(); const changed = vi.fn();
    vm.subscribeValidationState(changed);
    vm.registerPropertyAsyncValidator('name', [{ isValid: async () => { throw failure; } }]);
    const result = await vm.validatePropertyAsync('name').then(() => ({ rejected: false }), error => ({ rejected: true, error }));
    expect(result).toEqual({ rejected: true, error: failure });
    expect(vm.getPropertyAsyncValidationState('name')).toEqual({ status: 'error', isValidating: false, error: failure });
    expect(changed).not.toHaveBeenCalled();

  });

  it('treats getMessage throwing as an execution error and permits recovery', async () => {

    const vm = model(); const failure = new Error('message'); let fail = true;
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => !fail, getMessage: () => { throw failure; } }]);
    await expect(vm.validatePropertyAsync('name')).rejects.toBe(failure);
    fail = false;
    expect(await vm.validatePropertyAsync('name')).toBe(true);
    expect(vm.getPropertyAsyncValidationState('name')).toEqual({ status: 'valid', isValidating: false });

  });

  it('waits for every field and aggregates errors with original causes', async () => {

    const vm = model(); vm.registerProperty('other', 'x');
    const other = deferred<boolean>(); const failure = new Error('network');
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => { throw failure; } }]);
    vm.registerPropertyAsyncValidator('other', [{ isValid: () => other.promise, getMessage: () => 'Taken' }]);
    let finished = false;
    const pending = vm.validateAsync().catch(error => { finished = true; return error; });
    await Promise.resolve(); await Promise.resolve();
    expect(finished).toBe(false); expect(vm.isValidating).toBe(true);
    other.resolve(false);
    const error = await pending;
    expect(error).toBeInstanceOf(AsyncValidationError);
    expect(error.errors).toEqual([{ propertyName: 'name', error: failure }]);
    expect(vm.getPropertyValidationMessage('other')).toBe('Taken');
    expect(vm.isValidating).toBe(false);

  });

  it('does not approve a form when an already checked property changes', async () => {

    const vm = model(); vm.registerProperty('other', 'x'); const other = deferred<boolean>();
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => true }]);
    vm.registerPropertyAsyncValidator('other', [{ isValid: () => other.promise }]);
    const pending = vm.validateAsync();
    await vi.waitFor(() => expect(vm.getPropertyAsyncValidationState('name').status).toBe('valid'));
    vm.setPropertyValue('name', 'Changed');
    other.resolve(true);
    expect(await pending).toBe(false);

  });

  it('does not approve a form when an already checked property starts a new check', async () => {

    const vm = model(); vm.registerProperty('other', 'x'); const other = deferred<boolean>();
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => true }]);
    vm.registerPropertyAsyncValidator('other', [{ isValid: () => other.promise }]);
    const pending = vm.validateAsync();
    await vi.waitFor(() => expect(vm.getPropertyAsyncValidationState('name').status).toBe('valid'));
    await vm.validatePropertyAsync('name'); other.resolve(true);
    expect(await pending).toBe(false);

  });

  it('handles cancellation from pending and completion listeners without reviving state', async () => {

    const vm = model(); const rule = vi.fn(async () => true);
    vm.registerPropertyAsyncValidator('name', [{ isValid: rule }]);
    const stop = vm.subscribeAsyncValidationState(() => vm.dispose());
    expect(await vm.validatePropertyAsync('name')).toBe(false);
    expect(rule).not.toHaveBeenCalled(); stop();
    const next = model(); next.registerPropertyAsyncValidator('name', [{ isValid: () => true }]);
    next.subscribeValidationState(() => next.resetPropertyValidationState('name'));
    expect(await next.validatePropertyAsync('name')).toBe(false);
    expect(next.getPropertyAsyncValidationState('name').status).toBe('idle');

  });

  it('invalidates decorated writes and returns independent state snapshots', async () => {

    class Model extends ViewModel { @propertyChange() accessor name = 'Anna'; }
    const vm = own(new Model()); const check = deferred<boolean>();
    vm.registerPropertyAsyncValidator('name', [{ isValid: () => check.promise }]);
    const result = vm.validatePropertyAsync('name');
    vm.getPropertyAsyncValidationState('name').status = 'valid';
    expect(vm.getPropertyAsyncValidationState('name').status).toBe('pending');
    vm.name = 'Ola'; check.resolve(false);
    expect(await result).toBe(false);

  });

  it('publishes async failures to two existing validation views', async () => {

    const vm = model();
    vm.registerPropertyAsyncValidator('name', [{ isValid: async () => false, getMessage: () => 'Already taken' }]);
    const a = mounted('<span data-validate-error="{message: name}"></span>', vm);
    const b = mounted('<span data-validate-error="{message: name}"></span>', vm);
    await vm.validatePropertyAsync('name');
    expect(a.host.querySelector('span')!.innerText).toBe('Already taken');
    expect(b.host.querySelector('span')!.innerText).toBe('Already taken');

  });

  it('validates a successful mixed form and handles empty/disposed models', async () => {

    const vm = model(); vm.registerProperty('other', 'x');
    vm.registerPropertyValidator('name', [{ isValid: () => true }]);
    vm.registerPropertyAsyncValidator('other', [{ isValid: async () => true }]);
    expect(await vm.validateAsync()).toBe(true);
    expect(await own(new ViewModel()).validateAsync()).toBe(true);
    await expect(vm.validatePropertyAsync('missing')).rejects.toThrow('not registered');
    vm.dispose();
    expect(await vm.validateAsync()).toBe(false);

  });

  it('allows a progress binding to update an unrelated property during form validation', async () => {

    const vm = model(); vm.registerProperty('checking', false);
    vm.registerPropertyAsyncValidator('name', [{ isValid: async () => true }]);
    const stop = vm.subscribeAsyncValidationState(() => vm.setPropertyValueAndNotify('checking', vm.isValidating));
    const view = mounted('<button data-bind="{disabled: checking}">Save</button>', vm);
    const pending = vm.validateAsync();
    expect(view.host.querySelector('button')!.disabled).toBe(true);
    expect(await pending).toBe(true);
    expect(view.host.querySelector('button')!.disabled).toBe(false);
    stop();

  });
  
});
