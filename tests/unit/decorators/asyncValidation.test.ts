import { describe, expect, it, vi } from 'vitest';
import { ViewModel } from '@mvvm/viewModel';
import { validateAsync, validate, propertyChange, propertyAlias } from '@mvvm/propertyDecorators';
import { own } from '../helpers/resources';

describe('@validateAsync', () => {

  it('registers a reactive accessor without running I/O on initialization or writes', async () => {

    const rule = vi.fn(async (value: unknown) => value === 'ok');
    class Model extends ViewModel {
      @validateAsync({ isValid: rule, getMessage: () => 'Taken' }) accessor name = 'initial';
    }
    const vm = own(new Model()); const changed = vi.fn(); vm.subscribeProperties(changed);
    vm.name = 'next';
    expect(vm.getPropertyValue('name')).toBe('next');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(rule).not.toHaveBeenCalled();
    expect(await vm.validateAsync()).toBe(false);
    expect(vm.getPropertyValidationMessage('name')).toBe('Taken');
    vm.name = 'ok';
    expect(await vm.validateAsync()).toBe(true);

  });

  it.each(['async-first', 'async-last'])('stacks with sync validation, aliases and reactive decorators: %s', async order => {

    const remote = vi.fn(async () => true);
    const factory = vi.fn(() => ({ isValid: remote }));

    class First extends ViewModel {
      @validateAsync(factory) @validate({ isValid: value => value !== '' })
      @propertyChange() @propertyAlias('canonical') accessor name = '';
    }

    class Last extends ViewModel {
      @propertyAlias('canonical') @propertyChange()
      @validate({ isValid: value => value !== '' }) @validateAsync(factory) accessor name = '';
    }

    const vm = own(order === 'async-first' ? new First() : new Last());
    expect(factory).toHaveBeenCalledTimes(1);
    expect(await vm.validateAsync()).toBe(false);
    expect(remote).not.toHaveBeenCalled();
    vm.setPropertyValueFromView('canonical', 'ok');
    expect(vm.name).toBe('ok');
    expect(remote).toHaveBeenCalledTimes(1); // Automatic binding validation.
    expect(await vm.validateAsync()).toBe(true);
    expect(remote).toHaveBeenCalledTimes(2); // Explicit calls revalidate immediately.

  });

  it('resolves factories per instance and preserves array ordering', async () => {

    const calls: number[] = [];
    const factory = vi.fn(() => {
      let checks = 0;
      return { isValid: async () => { calls.push(++checks); return true; } };
    });
    const last = vi.fn(async () => false);

    class Model extends ViewModel {
      @validateAsync([factory, { isValid: last }]) accessor name = 'x';
    }

    const a = own(new Model()), b = own(new Model());
    expect(factory).toHaveBeenCalledTimes(2);
    await a.validateAsync(); await a.validateAsync(); await b.validateAsync();
    expect(calls).toEqual([1, 2, 1]); expect(last).toHaveBeenCalledTimes(3);

  });

  it('replaces inherited rules and leaves sibling metadata unchanged', async () => {

    const base = vi.fn(async () => false), child = vi.fn(async () => true);
    class Base extends ViewModel { @validateAsync({ isValid: base }) accessor name = 'base'; }
    class Child extends Base { @validateAsync({ isValid: child }) accessor name = 'child'; }
    class Without extends Base { @propertyChange() accessor name = 'none'; }
    class Sibling extends Base {}
    const a = own(new Child()), b = own(new Without()), c = own(new Sibling());
    expect(await a.validateAsync()).toBe(true);
    expect(await b.validateAsync()).toBe(true);
    expect(base).not.toHaveBeenCalled();
    expect(await c.validateAsync()).toBe(false);
    expect(base).toHaveBeenCalledTimes(1); expect(child).toHaveBeenCalledTimes(1);

  });

  it('uses normal callback semantics and cancels pending validation on accessor writes', async () => {

    let signal!: AbortSignal;
    const changed = vi.fn();
    class Model extends ViewModel {
      @validateAsync({ isValid: (_, s) => { signal = s; return new Promise<boolean>(() => {}); } }, 'changed')
      accessor name = 'initial';
      changed() { changed(); }
    }
    const vm = own(new Model());
    expect(changed).not.toHaveBeenCalled();
    const pending = vm.validatePropertyAsync('name');
    vm.name = 'assigned';
    expect(signal.aborted).toBe(true); expect(await pending).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    vm.setPropertyValueFromView('name', 'edited');
    expect(changed).toHaveBeenCalledTimes(1);

  });
  
});
