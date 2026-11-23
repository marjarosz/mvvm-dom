# Publikowanie wersji

Wersja to jeden commit na `main`, jeden tag `vX.Y.Z`, jeden GitHub Release i jedna
wersja na npm. Paczka nazywa się `mvvm-dom`; konto w rejestrze i repozytorium
GitHuba to `marjarosz`.

Przykłady poleceń używają symboli: `X.Y.Z` to publikowana wersja, a `vPREV` to
poprzednia wersja. Podstaw własne numery, na przykład `v1.2.0` publikowana po
`v1.0.2`. Numery wersji są liczbami, nie tekstem: `1.10.0` następuje po `1.9.0`,
a `1.0.10` po `1.0.9`.

## Wersja i pliki do aktualizacji

Wersję wybieraj zgodnie z semantic versioning:

- **patch** - poprawki bez zmiany publicznego API i bez zmiany udokumentowanych
  kontraktów;
- **minor** - przyrostowe publiczne API, dotychczasowe zachowanie bez zmian;
- **major** - łamiąca zmiana publicznego API albo zmiana udokumentowanego
  zachowania, na które liczy istniejący kod. Obsługa wartości pustych przez
  `radio` zmieniła się w wersji patch 1.0.1; właśnie takie zmiany trzeba wyraźnie
  opisać w CHANGELOG, a jeśli mogą zepsuć istniejące strony - wydać jako minor
  albo major.

W jednym commicie zaktualizuj:

1. `package.json` - pole `version`;
2. `package-lock.json` - root `"version"` oraz `packages[""].version` muszą być
   równe wersji z manifestu;
3. `CHANGELOG.md` - nagłówek sekcji w dokładnej postaci
   `## X.Y.Z - RRRR-MM-DD`. Workflow publikujący dopasowuje tę linię
   zakotwiczonym wyrażeniem regularnym, więc dodatkowy tekst w tej linii oznacza
   błąd publikacji.

## Sprawdzenia przed otagowaniem

Wykonaj na commicie, który ma zostać wersją, przy czystym drzewie pracy:

```sh
git switch main
git pull
npm run check
```

`check` uruchamia kontrolę typów, testy jednostkowe, build, testy przeglądarkowe
i test paczki. Potrzebuje Chromium i wolnego portu `127.0.0.1:4179`. Zielone
testy nic nie mówią o kodzie, który został usunięty, dlatego sprawdź jeszcze
niezamierzone usunięcia:

```sh
git diff --stat vPREV..HEAD
```

Przeczytaj kolumnę usunięć. Jeśli znikają pliki źródłowe albo testów, których ta
wersja nie miała usuwać, zatrzymaj się i sprawdź historię. Żeby to potwierdzić,
uruchom testy z poprzedniego taga na obecnych źródłach:

```sh
git worktree add ../rel-check HEAD
cd ../rel-check
git checkout vPREV -- tests/
npx vitest run
```

Nieudany test w zestawie, którego nie zamierzałeś zmieniać, to regresja ze
scalenia, a nie zepsuty test. Potem usuń worktree: `git worktree remove ../rel-check`.

Tag twórz i wypychaj dopiero po tych sprawdzeniach:

```sh
git tag vX.Y.Z
git push origin main vX.Y.Z
```

Nazwa taga musi być dokładnie `v` plus wersja z manifestu, a otagowany commit musi
być przodkiem `origin/main`. Workflow sprawdza obie rzeczy.

## Publikacja przez GitHub Actions

To ścieżka zalecana, bo wersja dostaje provenance na npm.

1. Raz skonfiguruj stronę npm: na npmjs.com otwórz paczkę, następnie
   **Publishing → Trusted Publishing** i dodaj wydawcę GitHub Actions dla
   właściciela `marjarosz`, repozytorium `mvvm-dom`, nazwy workflow
   `Publish npm package`, środowiska `npm` i gałęzi `main`.
2. Na GitHubie utwórz release z istniejącego taga `vX.Y.Z`, cel `main`, **bez**
   zaznaczania prerelease: zadanie publikujące pomija wersje prerelease.
3. Zadanie działa w środowisku `npm`. Jeśli środowisko ma wymaganych
   recenzentów, przebieg czeka na zatwierdzenie wdrożenia.
4. Workflow waliduje manifest, plik lock, nazwę taga i nagłówek CHANGELOG,
   instaluje zależności i przeglądarki, uruchamia `npm run test:demo`, a potem
   `npm publish --access public --tag latest`. `npm publish` wywołuje
   `prepublishOnly`, więc cały `npm run check` wykonuje się jeszcze raz przed
   wysyłką.

Zdarzenie release uruchamia tylko ten plik workflow, który istnieje na gałęzi
domyślnej. Jeśli release opublikowano, gdy `.github/workflows/publish-npm.yml`
nie było na `main`, nic się nie wykona i wersja nie trafi na npm. Usunięcie i
ponowne utworzenie release (tag zostaje) uruchamia przebieg ponownie.

## Publikacja z maszyny programisty

Stosuj tylko, gdy workflow jest niedostępny; wersja nie będzie mieć provenance.

```sh
npm whoami
npm publish --access public --tag latest
```

`npm whoami` musi zwrócić konto właściciela. `401 Unauthorized` oznacza wygasły
albo unieważniony token: utwórz Granular Access Token z uprawnieniami **Read and
Write** dla `mvvm-dom` albo zaloguj się ponownie przez `npm login`. Na
istniejącej paczce npm odpowiada `404 Not Found - PUT
https://registry.npmjs.org/mvvm-dom`, gdy token nie ma prawa zapisu - wygląda to
jak brak paczki, a jest brakiem autoryzacji. Komendę uruchom na otagowanym
commicie; `prepublishOnly` ponownie wykona `npm run check`. Na Windows, gdy
PowerShell blokuje `npm.ps1`, używaj `npm.cmd` i `npx.cmd`.

## Po publikacji

```sh
npm view mvvm-dom version
npm view mvvm-dom dist-tags
```

Zweryfikuj potem opublikowany artefakt, a nie drzewo pracy:

```sh
mkdir rel-verify && cd rel-verify
npm pack mvvm-dom@X.Y.Z
tar -xzf mvvm-dom-X.Y.Z.tgz
```

Sprawdź `package/package.json`, liczbę plików i kilka reprezentatywnych plików w
`package/dist/`. Na koniec scal `main` z gałęzią, na której trwa dalsza praca, żeby
commit wersji był bazą dla nowych zmian.

Tag można jeszcze przesunąć, dopóki wersja nie jest na npm:

```sh
git tag -f vX.Y.Z
git push -f origin vX.Y.Z
```

Gdy wersja jest już na npm, jest niemutowalna. Poprawia ją kolejna wersja, a złą
oznacz przez `npm deprecate mvvm-dom@X.Y.Z "powod"` zamiast `npm unpublish`.

## Zabezpieczenia w historii gałęzi

`git revert` na commicie scalenia nie usuwa scalenia. Tworzy zwykły commit, który
kasuje wszystko, co to scalenie wniosło, i ten commit zostaje na gałęzi.
Późniejsze scalenie tej gałęzi z `main` przenosi te usunięcia, więc poprawki z
wersji i nawet pliki workflow znikają bez konfliktu i bez ostrzeżenia. Zamiast
cofać scalenie, lepiej zrobić rebase albo reset własnej gałęzi.

Te same usunięcia zabierają też testy, dlatego `npm run check` pozostaje zielony.
Właśnie dlatego diff usunięć i przebieg testów z poprzedniego taga są częścią
procedury wydania.

Polecenia budowania i testów opisuje [przewodnik programisty](testing.md).
