# Contributing to Fuinnosho

Read the [code of conduct](CODE_OF_CONDUCT.md) before contributing. Search [existing issues](https://github.com/yomete/fuinnosho/issues) before reporting a bug or proposing a feature. Use fictional data in examples, logs and screenshots.

## Set up a branch

Fork the repository and clone your fork. Create a branch from `main` for one change. Follow the [setup guide](docs/SETUP.md) for prerequisites and configuration. You can run unit tests without a Supabase project.

## Check your change

Run these commands from the repository root. The web build needs the public Supabase settings from `.env.local`.

```sh
pnpm lint
pnpm exec tsc --noEmit
pnpm test --run
pnpm build
```

Use `pnpm test` for interactive watch mode. Add a regression test for a bug or a test for the behavior a new feature promises.

- For browser changes, follow the [Playwright setup](docs/SETUP.md#local-checks). Use a disposable project and check for skipped tests.
- For inventory changes, check the [shared MCP tools](src/lib/mcp) and [iOS app](ios/README.md) for the same behavior. Run `pnpm build:mcp` and [check the connection](README-MCP.md#check-the-connection) after MCP changes.
- For database changes, add `YYYYMMDDHHMMSS_description.sql` under [supabase/migrations](supabase/migrations). Update the types and [database guide](docs/DATABASE.md). Leave migration execution to the maintainer.

## Open a pull request

Explain the problem and how to check the result. Link related issues and note any tests you could not run. Include before and after screenshots for visible changes. Describe any database changes and the order in which to apply them.

Contributions use the [MIT license](LICENSE).
