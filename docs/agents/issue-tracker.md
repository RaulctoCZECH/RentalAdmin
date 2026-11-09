# Issue tracker: GitHub

Úkoly a specifikace žijí v GitHub Issues repozitáře
RaulctoCZECH/RentalAdmin. Operace prováděj pomocí gh CLI.

## Operace

- Před prvním vytvořením issue ověř cílový repozitář:
  `gh repo view --json nameWithOwner`.
- Čtení: `gh issue view <number> --json number,title,body,labels,comments`.
- Seznam: `gh issue list --state open`; podle potřeby filtruj štítky.
- Vytvoření: `gh issue create --title "..." --body-file <file>`.
- Komentář: `gh issue comment <number> --body-file <file>`.
- Štítky: `gh issue edit <number> --add-label "..."` nebo `--remove-label "..."`.
- Uzavření: nejprve přidej komentář s výsledkem, potom `gh issue close <number>`.
- Víceřádkové texty předávej přes soubor s přesným obsahem.

## Vazby úkolů

Používej nativní GitHub sub-issues a závislosti, pokud je dostupná
verze gh podporuje. Jinak uveď v těle potomka `Part of #<parent>`
a `Blocked by: #<blocker>`; rodič obsahuje seznam potomků.
Úkol je odblokovaný, když jsou všichni blokující předchůdci uzavření.

## Význam pokynů skills

„Publish to the issue tracker“ znamená vytvořit GitHub issue.
„Fetch the relevant ticket“ znamená přečíst příslušné GitHub issue.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Wayfinder

Mapa je issue se štítkem `wayfinder:map`. Potomci mají štítek
`wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`
nebo `wayfinder:task` a vazbu na mapu.

Další úkol vybírej v pořadí mapy mezi otevřenými potomky bez
otevřených blokátorů a bez řešitele. Převzetí znamená přiřazení
sobě. Výsledek zapiš komentářem, uzavři úkol a do mapy přidej
stručné rozhodnutí s odkazem.
