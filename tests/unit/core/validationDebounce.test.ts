import { afterEach, expect, it, vi } from 'vitest';
import { ViewModel } from '@mvvm/viewModel';
import { own } from '../helpers/resources';
import { mounted } from '../helpers/views';

afterEach(() => vi.useRealTimers());

function setup(args = ', triggerType: input, debounce: 300') {

  vi.useFakeTimers();
  const vm = own(new ViewModel());
  vm.registerProperty('name', '');
  const remote = vi.fn(async () => true);
  vm.registerPropertyValidator('name', [{ isValid: value => String(value).length >= 3, getMessage: () => 'Too short' }]);
  vm.registerPropertyAsyncValidator('name', [{ isValid: remote }]);
  const { host, view } = mounted(`<input data-bind="{value: name, mode: twoWay${args}}" data-validate-error="{class: name, noErrorClass: ok, errorClass: invalid}">`, vm);
  const input = host.querySelector('input')!;
  const edit = (value: string, event = 'input') => { input.value = value; input.dispatchEvent(new Event(event)); };
  return { vm, remote, host, view, input, edit };

}

it('writes immediately, rejects sync errors without waiting, and restarts the delay on edits', async () => {

  const { vm, remote, input, edit } = setup();
  edit('a');
  await vi.advanceTimersByTimeAsync(0);
  expect(vm.getPropertyValidationMessage('name')).toBe('Too short');
  expect(remote).not.toHaveBeenCalled();
  edit('ann');
  expect(vm.getPropertyValue('name')).toBe('ann');
  expect(input.className).toBe('invalid');
  await vi.advanceTimersByTimeAsync(200);
  edit('anna');
  await vi.advanceTimersByTimeAsync(299);
  expect(remote).not.toHaveBeenCalled();
  expect(input.className).toBe('invalid');
  await vi.advanceTimersByTimeAsync(1);
  expect(remote).toHaveBeenCalledExactlyOnceWith('anna', expect.any(AbortSignal));
  expect(input.className).toBe('ok');

});

it.each(['', ', debounce: 0'])('starts automatically on change without a delay (%s)', async args => {

  const { vm, remote, edit } = setup(args);
  edit('anna');
  expect(vm.getPropertyValue('name')).toBe('');
  expect(remote).not.toHaveBeenCalled();
  edit('anna', 'change');
  expect(remote).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(0);
  expect(vm.isPropertyValid('name')).toBe(true);

});

it('keeps independently configured delays for different fields', async () => {

  const { vm, remote, edit } = setup();
  vm.registerProperty('other', '');
  const other = vi.fn(async () => true);
  vm.registerPropertyAsyncValidator('other', [{ isValid: other }]);
  const { host } = mounted('<input data-bind="{value: other, mode: twoWay, triggerType: input, debounce: 500}">', vm);
  edit('anna');
  const input = host.querySelector('input')!;
  input.value = 'river'; input.dispatchEvent(new Event('input'));
  await vi.advanceTimersByTimeAsync(300);
  expect(remote).toHaveBeenCalledTimes(1);
  expect(other).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(other).toHaveBeenCalledTimes(1);

});

it.each(['view', 'model', 'reset', 'write', 'rules'])('%s cancels scheduled validation', async action => {

  const { vm, remote, edit, view } = setup();
  edit('anna');
  if (action === 'view') view.dispose();
  if (action === 'model') vm.dispose();
  if (action === 'reset') vm.resetPropertyValidationState('name');
  if (action === 'write') vm.setPropertyValue('name', 'river');
  if (action === 'rules') vm.unregisterPropertyAsyncValidator('name');
  await vi.advanceTimersByTimeAsync(1000);
  expect(remote).not.toHaveBeenCalled();
  expect(vm.isValidating).toBe(false);
  expect(vi.getTimerCount()).toBe(0);

});

it('explicit form validation bypasses and replaces pending debounce', async () => {

  const { vm, remote, edit } = setup();
  edit('anna');
  expect(await vm.validateAsync()).toBe(true);
  expect(remote).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(remote).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);

});

it('aborts a running request and ignores its stale result after another edit', async () => {

  const { vm, remote, edit } = setup();
  let resolve!: (value: boolean) => void;
  remote.mockImplementationOnce(() => new Promise<boolean>(done => { resolve = done; }));
  edit('anna'); await vi.advanceTimersByTimeAsync(300);
  const signal = (remote.mock.calls[0] as unknown as [unknown, AbortSignal])[1];
  edit('river');
  expect(signal.aborted).toBe(true);
  resolve(false);
  await vi.advanceTimersByTimeAsync(300);
  expect(vm.isPropertyValid('name')).toBe(true);
  expect(remote).toHaveBeenCalledTimes(2);

});

it('reports automatic execution errors through state without an unhandled rejection', async () => {

  const { vm, remote, edit } = setup();
  const error = new Error('offline'); remote.mockRejectedValueOnce(error);
  edit('anna'); await vi.advanceTimersByTimeAsync(300);
  expect(vm.getPropertyAsyncValidationState('name')).toEqual({ status: 'error', isValidating: false, error });

});

it('disposing an old view does not cancel a replacement explicit request', async () => {

  const { vm, remote, edit, view } = setup();
  edit('anna');
  let resolve!: (value: boolean) => void;
  remote.mockImplementationOnce(() => new Promise<boolean>(done => { resolve = done; }));
  const pending = vm.validatePropertyAsync('name');
  view.dispose();
  expect(vm.isValidating).toBe(true);
  resolve(true);
  expect(await pending).toBe(true);
  expect(vi.getTimerCount()).toBe(0);

});

it('debounce does not delay validation on sync-only fields', () => {

  const { vm, input, edit } = setup();
  vm.unregisterPropertyAsyncValidator('name');
  edit('a');
  expect(input.className).toBe('invalid');
  edit('anna');
  expect(input.className).toBe('ok');
  expect(vi.getTimerCount()).toBe(0);

});

it.each(['-1', 'NaN', 'Infinity', '2147483648', ''])('rejects invalid debounce %s', value => {

  const vm = own(new ViewModel()); vm.registerProperty('name', '');
  expect(() => mounted(`<input data-bind="{value: name, debounce: ${value}}">`, vm)).toThrow(/debounce/);
  
});
