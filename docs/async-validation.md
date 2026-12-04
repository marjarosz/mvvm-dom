# Walidacja asynchroniczna

Funkcja dostępna od wersji 1.1.0. Dotychczasowy interfejs walidatora, dekorator
`@validate` i `validate()` pozostają synchroniczne. Pola bez reguł async zachowują
dotychczasową automatyczną walidację. Reguły async
rejestruje się osobno; uruchamiają się automatycznie po zmianie wartości przez
binding dwukierunkowy lub na jawne żądanie. Nie przekazuj funkcji async do
synchronicznego `isValid`.

Dla pola z regułami async zapis i fokus w View nie publikują pośredniego wyniku
samych reguł sync. Dekorator async odracza również walidację początkową.
Edycja przez binding oraz jawne `validatePropertyAsync()` lub `validateAsync()`
najpierw sprawdzają reguły sync i publikują jeden łączny wynik. Podczas oczekiwania klasy,
komunikaty i aria-invalid zachowują ostatni zakończony stan (lub pozostają
neutralne przed pierwszym wynikiem); aria-busy może zmienić się od razu.
Jawne `validate()` / `validateProperty()` nadal żądają walidacji wyłącznie sync.
Usunięcie wszystkich reguł async przywraca automatyczną walidację sync przy zapisie.

```ts
import { ViewModel, AsyncValidationError } from 'mvvm-dom';

const model = new ViewModel();
model.registerProperties({ username: '', checking: false, requestError: '' });
model.registerPropertyValidator('username', [{
  isValid: value => typeof value === 'string' && value.trim().length >= 3,
  getMessage: () => 'Wpisz co najmniej trzy znaki.'
}]);
model.registerPropertyAsyncValidator('username', [{
  async isValid(value, signal) {
    // Endpoint aplikacji; biblioteka nie dostarcza backendu.
    const response = await fetch(`/api/usernames/available?name=${encodeURIComponent(String(value))}`, { signal });
    if (!response.ok) throw new Error(`Błąd żądania: ${response.status}`);
    const result: { available: boolean } = await response.json();
    return result.available;
  },
  getMessage: () => 'Ta nazwa jest już zajęta.'
}]);

const unsubscribe = model.subscribeAsyncValidationState(() => {
  model.setPropertyValueAndNotify('checking', model.isValidating);
});

async function submit() {
  model.setPropertyValueAndNotify('requestError', '');
  try {
    if (!await model.validateAsync()) return;
    // Zapisz właśnie sprawdzone wartości.
  } catch (error) {
    if (!(error instanceof AsyncValidationError)) throw error;
    model.setPropertyValueAndNotify('requestError', 'Nie udało się sprawdzić formularza. Spróbuj ponownie.');
    // error.errors zawiera { propertyName, error } z pierwotnymi przyczynami.
  }
}

// Przy zwalnianiu aplikacji: unsubscribe(); model.dispose();
```

Wyniki działają z istniejącymi bindingami:

```html
<input data-bind="{value: username, mode: twoWay, triggerType: input}">
<span data-validate-error="{message: username}"></span>
<span data-bind="{visibility: checking}">Sprawdzanie…</span>
<span role="status" data-bind="{text: requestError}"></span>
```

### Debounce osobno dla każdego pola

Przy `input` i walidatorach async **zalecamy debounce 300–500 ms**, aby użytkownik
mógł spokojnie wpisywać tekst i ograniczyć liczbę zapytań. Aplikacja dobiera
opóźnienie osobno dla każdego bindingu; domyślnie biblioteka go nie narzuca:

```html
<input data-bind="{value: username, mode: twoWay, triggerType: input, debounce: 400}">
```

Model i reguły sync aktualizują się od razu. Niepoprawny wynik sync publikuje
błąd bez czekania i blokuje reguły async. W przeciwnym razie async startuje po
ustawionym czasie bez kolejnej zmiany; sam sukces sync nie oznacza poprawności
pola. Kolejna zmiana restartuje licznik i anuluje poprzednie żądanie.
Różne właściwości mają niezależne liczniki; bindingi tej samej właściwości
współdzielą walidację, a ostatnia edycja ma pierwszeństwo.

Brak `debounce` lub `0` oznacza brak opóźnienia. Wartość musi być skończoną,
nieujemną liczbą milisekund, maksymalnie 2147483647. `triggerType: change`
sprawdza przy zatwierdzeniu zmiany (dla tekstu zwykle po opuszczeniu pola),
a `input` przy edycji. Dodatkowa komenda zdarzenia nie jest potrzebna.
Programowe przypisanie nadal anuluje oczekiwanie bez uruchamiania I/O.

`pending`, `isValidating` i `aria-busy` obejmują również czas debounce.
Jawne `validatePropertyAsync()` i `validateAsync()` zastępują zaplanowane
sprawdzenie i działają bez opóźnienia. Reset, zmiana reguł, dispose modelu
i zwolnienie widoku, z którego pochodzi edycja, anulują jego oczekującą pracę.
Błędy wykonania automatycznej walidacji są dostępne w stanie async (`error`);
subskrybuj go, aby je pokazać. Jawne wywołania nadal odrzucają Promise i wymagają
obsługi błędu. Reguły async rejestruje `@validateAsync`; `@validate` pozostaje synchroniczne.

## Dekorator

```ts
import { ViewModel, validate, validateAsync } from 'mvvm-dom';

class AccountModel extends ViewModel {
  @validate({ isValid: value => String(value).length >= 3 })
  @validateAsync(() => ({
    async isValid(value, signal) {
      const response = await fetch(`/api/usernames/available?name=${encodeURIComponent(String(value))}`, { signal });
      if (!response.ok) throw new Error(`Błąd żądania: ${response.status}`);
      return (await response.json()).available === true;
    },
    getMessage: () => 'Ta nazwa jest już zajęta.'
  }))
  accessor username = '';
}

const account = new AccountModel();
// Rejestracja i przypisanie nie uruchamiają asynchronicznego I/O.
account.username = 'anna';
const valid = await account.validateAsync();
account.dispose();
```

`@validateAsync(input, callback?)` przyjmuje instancję, fabrykę lub tablicę
obu rodzajów. Fabryka wykonuje się raz na deklarację accessora w każdej instancji
modelu. Dekorator zapewnia reaktywność i współpracuje z `@validate`,
`@propertyChange` oraz `@propertyAlias` w obu kolejnościach. Przy aliasie do
`validatePropertyAsync` przekazuj nazwę zarejestrowaną. Dekorowana redeklaracja
w klasie pochodnej zastępuje reguły tej samej właściwości; odziedziczony accessor
zachowuje reguły. Opcjonalny callback to nazwa metody o semantyce zapisu jak
w `@validate`, a nie callback zakończenia walidacji async.

## API i cykl życia

### Dostępne komunikaty pola

```html
<label for="username">Nazwa użytkownika</label>
<input id="username" aria-describedby="username-help"
       data-bind="{value: username, mode: twoWay, triggerType: input}"
       data-validate-error="{aria: username, messageId: username-error}">
<small id="username-help">Wpisz co najmniej trzy znaki.</small>
<span id="username-error" data-validate-error="{message: username}"></span>
```

Opcjonalny binding `aria` działa z wynikami sync i async. Błąd danych ustawia
`aria-invalid="true"` i dodaje `messageId` do `aria-describedby` oraz
`aria-errormessage`. Poprawny wynik ustawia `aria-invalid="false"` i usuwa własne
powiązania błędu. Reset przywraca pierwotne atrybuty poprawności. Istniejące
odwołania do tekstów pomocniczych pozostają. Bez `messageId` binding pokazuje
sam stan. Stosuj jeden binding ARIA na pole i unikalne ID komunikatów w całym
dokumencie, również w powtarzanych szablonach. Binding nie tworzy ani nie ukrywa
elementu z komunikatem.

Jeśli kontekst udostępnia opcjonalne metody stanu async, pole otrzymuje także
`aria-busy`, również przy montowaniu nowego widoku podczas oczekiwania.
Oczekiwanie i błąd wykonania zachowują ostatni zakończony wynik poprawności.
Zwolnienie widoku przywraca własne atrybuty skalarne, o ile nie zmienił ich
zewnętrzny kod, i usuwa tylko dodane przez binding tokeny opisu. Nie steruj
jednocześnie tymi samymi atrybutami skalarnymi innym bindingiem. Konteksty
kolekcji bez metod async nie przekazują automatycznie stanu oczekiwania.

Etykiety, widoczne komunikaty i ogłoszenia pozostają po stronie aplikacji.
Demo ma osobny obszar `role="status"`; binding nie przenosi fokusu i nie dodaje
automatycznie alertów. Kontrakt opiera się na
[semantyce komunikatów WAI-ARIA](https://www.w3.org/TR/wai-aria-1.2/#aria-errormessage).
Aplikację należy sprawdzić z docelowymi technologiami asystującymi.

### Metody

| Element | Zachowanie |
| --- | --- |
| `registerPropertyAsyncValidator(name, rules)` | Łączy reguły w kolejności rejestracji, deduplikuje po tożsamości. Nie uruchamia walidacji. |
| `unregisterPropertyAsyncValidator(name)` | Usuwa reguły async, anuluje pracę i resetuje zapisany wynik. Reguły synchroniczne pozostają. |
| `hasPropertyAsyncValidator(name)` | Mówi, czy pole ma reguły async. View pomija wtedy walidację synchroniczną na zapisie i na fokusie. |
| `validatePropertyAsync(name): Promise<boolean>` | Sprawdza przechwyconą wartość: najpierw reguły sync, potem kolejno async. Pierwsza niepoprawna reguła kończy sprawdzanie pola. Brak zarejestrowanej właściwości odrzuca Promise. |
| `validateAsync(): Promise<boolean>` | Sprawdza równolegle pola z regułami sync lub async, czeka na wszystkie. Pusty aktywny model zwraca true. |
| `isValidating` | True, gdy model ma trwające sprawdzanie dowolnego pola. |
| `getPropertyAsyncValidationState(name)` | Zwraca niezależną migawkę: `status`, `isValidating`, opcjonalnie `error`. |
| `subscribeAsyncValidationState(callback)` | Zwraca funkcję wypisującą. Callback dostaje CustomEvent z `detail.propertyName`, `status`, `isValidating`, `error`. |

Statusy: `idle`, `pending`, `valid`, `invalid`, `error`. Dotychczasowe
`getPropertyValidationState()` i `isPropertyValid()` opisują ostatni zakończony
wynik. **Nie rozstrzygają o możliwości zapisu podczas oczekiwania ani po błędzie
wykonania** — używaj wyniku `await validateAsync()`.

Niepoprawna wartość zwraca false i publikuje komunikat reguły. Błąd wykonania
(także z `getMessage`) ustawia status `error`, zachowuje poprzedni wynik i
odrzuca Promise oryginalną rzuconą wartością. Walidacja formularza czeka na
wszystkie pola, po czym rzuca `AsyncValidationError` z listą błędów wykonania
w `errors`.

Nowe sprawdzanie pola zastępuje poprzednie. Zapis (także cichy i dekorowany),
usunięcie/ponowna rejestracja property, zmiana reguł, ręczny stan walidacji,
reset i dispose unieważniają odpowiednią pracę. Anulowane wywołanie szybko
zwraca false, nawet jeśli walidator ignoruje AbortSignal. Spóźniony wynik lub
błąd nie nadpisze nowszego stanu. Dispose anuluje sygnały, usuwa subskrypcje
postępu i blokuje późniejsze publikacje. Wywołanie walidacji async po dispose
zwraca false; rejestracja reguł async po dispose rzuca błąd.

Formularz zwraca false, jeśli sprawdzone pole zmieni się albo rozpocznie nową
walidację podczas oczekiwania na inne pole, lub zmieni się zestaw pól z
regułami. Aktualizacja niezależnego pola interfejsu, np. `checking`, nie
unieważnia formularza. Wartości obiektowe są przechwytywane przez referencję;
mutacja wnętrza obiektu bez zapisu przez model nie jest wykrywana. Zależności
reguł od innych pól wymagają jawnej ponownej walidacji przez aplikację.

Anulowanie i niepoprawne dane zwracają false; rozróżnisz je po statusie async.
Biblioteka nie zapisuje formularza, nie ponawia żądań ani nie blokuje pól.
Za te działania i obsługę odrzuconych Promise odpowiada aplikacja.
