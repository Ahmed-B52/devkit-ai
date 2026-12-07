# Contributing

Devkit is a small desk. Changes should keep the fair copy useful without a model key, and should not teach the server to fetch arbitrary URLs or to run contract source.

## Setup

Node.js 22 or newer.

```bash
npm install
npm test
npm run lint
npm run typecheck
npm run build
```

`npm run dev` serves the site and the API together.

## Expectations

- Validate new request fields with Zod. Do not trust the client copy of a contract on the mock route without `acceptContract`.
- Do not add `eval`, `new Function`, or `dangerouslySetInnerHTML`.
- Do not log provider keys, authorization headers, or request bodies from `/api/ai/complete`.
- New outbound hosts belong on an allowlist, or they must pass `blockedHostnameReason` and `assertPublicAddresses`, with `redirect: "manual"` and a timeout.
- Generated code is a string. Tests should show it is escaped in the UI and that hostile strings cannot break out of the emitted source.
- Do not commit `.env` files or real keys. `.env.example` stays empty.

## Tests that should stay

`tests/security.test.ts` covers headers, redaction, rate limits, SSRF classification, JSON depth, and a source scan. `tests/services.test.ts` covers the domain, chain, and AI paths with fake network. If you change a limit, change the test on purpose.

## Commits

Describe the behavior you changed. A review that only restyles the desk is welcome; say so in the message.
