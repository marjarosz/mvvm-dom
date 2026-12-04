# Asynchronous validation

Available since version 1.1.0. The synchronous validator interface,
`@validate` and `validate()` remain synchronous. Fields without async rules
retain their existing automatic validation behavior.
Async rules are registered separately and run automatically on changed values
from two-way bindings, or on explicit request.
Do not pass an async function to the synchronous `isValid` interface.

For a field with async rules, assignment and View focus do not publish a
sync-only result. The async decorator also defers initial sync validation.
Binding edits and explicit `validatePropertyAsync()` / `validateAsync()` run sync
rules first and publish a single combined result. While pending, classes,
messages and aria-invalid retain the last completed state (or remain untouched
before the first result); aria-busy may change immediately. Explicit calls to
`validate()` / `validateProperty()` still request sync-only validation.
Removing all async rules restores automatic sync validation on writes.

```ts
import { ViewModel, AsyncValidationError } from 'mvvm-dom';

const model = new ViewModel();
model.registerProperties({ username: '', checking: false, requestError: '' });
model.registerPropertyValidator('username', [{
  isValid: value => typeof value === 'string' && value.trim().length >= 3,
  getMessage: () => 'Enter at least three characters.'
}]);
model.registerPropertyAsyncValidator('username', [{
  async isValid(value, signal) {
    // Application endpoint; the library does not provide a backend.
    const response = await fetch(`/api/usernames/available?name=${encodeURIComponent(String(value))}`, { signal });
    if (!response.ok) throw new Error(`Request failed: ${response.status}`);
    const result: { available: boolean } = await response.json();
    return result.available;
  },
  getMessage: () => 'This username is already taken.'
}]);

const unsubscribe = model.subscribeAsyncValidationState(() => {
  model.setPropertyValueAndNotify('checking', model.isValidating);
});

async function submit() {
  model.setPropertyValueAndNotify('requestError', '');
  try {
    if (!await model.validateAsync()) return;
    // Save immediately using the values just checked.
  } catch (error) {
    if (!(error instanceof AsyncValidationError)) throw error;
    model.setPropertyValueAndNotify('requestError', 'Unable to check the form. Please retry.');
    // error.errors contains { propertyName, error } with original causes.
  }
}

// On application teardown: unsubscribe(); model.dispose();
```

Existing bindings display completed validation results:

```html
<input data-bind="{value: username, mode: twoWay, triggerType: input}">
<span data-validate-error="{message: username}"></span>
<span data-bind="{visibility: checking}">Checking…</span>
<span role="status" data-bind="{text: requestError}"></span>
```

### Per-field debounce

For `input` with async validators, **we recommend 300–500 ms of debounce** so
users can finish typing and avoid unnecessary requests. The application chooses
the delay independently for each binding; no delay is imposed by default:

```html
<input data-bind="{value: username, mode: twoWay, triggerType: input, debounce: 400}">
```

Model updates and sync checks are immediate. If a sync rule fails, its error is
published without waiting and async rules do not run. Otherwise async rules
start after the configured quiet period; sync success alone never marks the
field valid. A changed value restarts the timer and aborts an older request.
Separate properties have independent timers; bindings of the same property
share its validation run, with the latest edit taking precedence.

Omitting `debounce` or setting `0` starts async checks without delay. The value
must be a finite non-negative number of milliseconds, at most 2147483647.
`triggerType: change` checks when the field commits its change (usually on blur
for text inputs); `input` checks on edits. No event command is needed. Programmatic
assignments still invalidate pending checks without starting I/O.

`pending`, `isValidating` and `aria-busy` include the debounce interval.
`validatePropertyAsync()` and `validateAsync()` cancel any scheduled check and
validate immediately. Reset, rule changes, model disposal and disposal of the
originating view cancel its pending work. Automatic execution failures are
reported by async state (`error`); subscribe to display them. Explicit calls
still reject and must be caught. Use `@validateAsync` for async rules;
`@validate` remains synchronous.

## Decorator

```ts
import { ViewModel, validate, validateAsync } from 'mvvm-dom';

class AccountModel extends ViewModel {
  @validate({ isValid: value => String(value).length >= 3 })
  @validateAsync(() => ({
    async isValid(value, signal) {
      const response = await fetch(`/api/usernames/available?name=${encodeURIComponent(String(value))}`, { signal });
      if (!response.ok) throw new Error(`Request failed: ${response.status}`);
      return (await response.json()).available === true;
    },
    getMessage: () => 'This username is already taken.'
  }))
  accessor username = '';
}

const account = new AccountModel();
// Registration and assignment do not start asynchronous I/O.
account.username = 'anna';
const valid = await account.validateAsync();
account.dispose();
```

`@validateAsync(input, callback?)` accepts an instance, a factory or an array
of either. Factories run once per accessor declaration per model instance.
It makes the accessor reactive and supports stacking with `@validate`,
`@propertyChange` and `@propertyAlias` in either order. Use the alias when
calling `validatePropertyAsync`. A decorated derived redeclaration for the same
property replaces inherited validators; undecorated inherited accessors retain
their rules. The optional callback is a method name with the same write-time
semantics as `@validate`; it is not an async completion callback.

## API and lifecycle contract

### Accessible field feedback

```html
<label for="username">Username</label>
<input id="username" aria-describedby="username-help"
       data-bind="{value: username, mode: twoWay, triggerType: input}"
       data-validate-error="{aria: username, messageId: username-error}">
<small id="username-help">Choose at least three characters.</small>
<span id="username-error" data-validate-error="{message: username}"></span>
```

The optional `aria` binding works with sync and async results. Invalid sets
`aria-invalid="true"` and adds `messageId` to `aria-describedby` and
`aria-errormessage`. Valid sets `aria-invalid="false"` and removes its error
references. Reset restores the original validity attributes. Existing help
references are retained. Omit `messageId` to expose validity alone. Use one
ARIA binding per field; provide a unique message ID in the document, including
repeated templates. The binding does not create or hide message elements.

For contexts exposing the optional async state methods, the binding also sets
`aria-busy` while validation is pending, including when mounting a new view.
Pending and execution errors preserve the last completed validity result.
View disposal restores owned scalar attributes unless externally changed and
removes only description tokens added by the binding. Do not simultaneously
bind the same scalar ARIA attributes with another binding. Async progress is
not automatically forwarded by collection scopes that lack these methods.

Labels, visible error messages and live announcements remain under application
control. The demo uses a separate `role="status"` region; this binding does not
move focus or automatically add alert roles. Follow
[WAI-ARIA error message semantics](https://www.w3.org/TR/wai-aria-1.2/#aria-errormessage)
and test your application with its target assistive technologies.

### Methods

| Member | Behavior |
| --- | --- |
| `registerPropertyAsyncValidator(name, rules)` | Merges rule objects in registration order, deduplicating by identity; does not start validation. |
| `unregisterPropertyAsyncValidator(name)` | Removes async rules, cancels pending work and resets the recorded validation result. Sync rules remain registered. |
| `hasPropertyAsyncValidator(name)` | Reports whether the property has registered async rules. A View then skips synchronous validation on writes and on focus. |
| `validatePropertyAsync(name): Promise<boolean>` | Runs sync rules first, then async rules sequentially against one captured value. First invalid rule wins. An unregistered property rejects. |
| `validateAsync(): Promise<boolean>` | Checks all fields with registered sync or async rules concurrently and waits for all of them. An empty live model returns true. |
| `isValidating` | True while any field has a current async validation request. |
| `getPropertyAsyncValidationState(name)` | Returns an independent snapshot with `status`, `isValidating` and optional `error`. |
| `subscribeAsyncValidationState(callback)` | Returns an unsubscribe function. Callback receives a CustomEvent with `detail.propertyName`, `status`, `isValidating`, `error`. |

Statuses: `idle`, `pending`, `valid`, `invalid`, `error`. The existing
`getPropertyValidationState()` and `isPropertyValid()` still describe the last
completed result; they are **not a submission gate while a check is pending or
has failed to execute**. Use the awaited boolean from `validateAsync()`.

An invalid value resolves false and publishes its rule message through existing
validation bindings. An execution error (including a thrown message formatter)
sets status `error`, preserves the last completed result and rejects with the
original thrown value. Form validation waits for all fields and rejects with
`AsyncValidationError`, whose `errors` includes every field execution failure.

A new check of the same field supersedes the previous one. Writes (including
silent and decorated writes), property removal/re-registration, rule changes,
manual validation state changes, reset and disposal invalidate affected work.
Cancelled calls promptly resolve false even if the rule ignores its signal;
late success or failure cannot overwrite newer state. `dispose()` aborts all
pending signals, clears progress subscriptions and prevents later publication.
Calls to async validation after disposal resolve false. Registering async rules
after disposal throws.

Form validation returns false if a checked field changes or is checked again
while another field is still pending, or if the set of validated fields changes.
Unrelated UI properties such as `checking` may update without invalidating the
form. Values are captured by reference; in-place mutation of an object without
a model write is not detected. Rules depending on other fields require the
application to explicitly revalidate those dependent fields.

Cancellation and invalid input both return false; inspect the async status to
distinguish them. Completion does not automatically save, retry or lock fields.
The caller controls these behaviors and must handle rejected promises.
