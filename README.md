# ABYSS

Interaktywne zejście sondą. Jedna scena, sonar, który odczytuje geometrię, i trzy odkrycia: wrak, pole hydrofonów, dno.

## Uruchomienie

```bash
npm install
npm run dev
```

## Publikacja

`base` w Vite jest względne (`./`), więc ten sam build działa w katalogu głównym i w podkatalogu, na przykład `https://adupepe.github.io/abyss/`.

Workflow `.github/workflows/deploy.yml` buduje projekt i wgrywa `dist` na GitHub Pages przy każdym pushu do `main`.

```bash
npm run build
```
