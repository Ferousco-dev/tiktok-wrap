<img src="./assets/logo.svg" alt="scrollback logo" title="scrollback" align="right" width="150" height="150" />

# Scrollback
[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)](./tsconfig.json)
[![Runs in your browser](https://img.shields.io/badge/data-stays%20local-ff4d2e.svg)](#privacy)

Scrollback turns your TikTok data export into a year in review: story slides about when you
scroll, what you search, what kept you watching, and a card to share at the end.

It runs in your browser. Your archive is never uploaded.

_Not affiliated with TikTok._

## Contents

- [Get your data](#get-your-data)
- [Setup](#setup)
- [How it works](#how-it-works)
- [The slides](#the-slides)
- [Privacy](#privacy)
- [Development](#development)
- [License](#license)

## Get your data

1. In TikTok, go to Profile → Settings and privacy → Account → **Download your data**.
2. Pick **All data** and **JSON**, then request it.
3. When it's ready, download the ZIP and drop it into Scrollback.

## Setup

You need Node.js 22 or newer.

```shell
$ npm install
$ cp .env.example .env
$ npm run dev
```

Add your Gemini key to `.env` to turn on the AI writing. Without it, every slide still gets
plain text and the four AI slides are skipped. Each setting is explained in
[`.env.example`](./.env.example).

## How it works

<p align="center"><img src="./assets/how-it-works.svg" alt="The archive is parsed and analysed in the browser. Only short text goes to Gemini, and a guard drops any AI text with numbers the analytics didn't produce." width="100%" /></p>

The code counts everything. Gemini only sorts your interests and writes the words around the
numbers, in two calls that are cached. If it writes a number the code didn't produce, that
text is thrown away.

## The slides

<p align="center"><img src="./assets/slides.svg" alt="The 15 Scrollback slides fanned out like playing cards" width="100%" /></p>

Up to 15 slides. A slide only shows when your data can back it.

## Privacy

- Your archive stays in your browser.
- Direct messages, login history, IP addresses, devices, purchases, ads data and contacts are
  skipped without being read.
- Gemini only sees search terms, video titles, hashtags and totals. Never your messages, links or the raw file.

## Development

```shell
$ npm test
$ npm run typecheck
$ npm run build
```

The app talks to one object, `getSession()` (or the `useScrollback()` hook in React), from
[`src/app`](./src/app). Categories and personalities live in
[`src/config/wrapped.ts`](./src/config/wrapped.ts).

## License

[MIT](./LICENSE) © 2026 Scrollback contributors
