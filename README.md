# Fuinnosho

[![CI](https://github.com/yomete/fuinnosho/actions/workflows/ci.yml/badge.svg)](https://github.com/yomete/fuinnosho/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Fuinnosho helps film photographers keep track of what’s in the fridge, what’s in each camera and what’s packed for the next trip.

**[Try the demo](https://fuinnosho.vercel.app/demo/films)** · [Setup](docs/SETUP.md) · [iOS](ios/README.md) · [MCP](README-MCP.md)

[![Film inventory in grid view with eight film stocks and counts for available and expiring rolls](docs/screenshots/films-inventory.webp)](docs/screenshots/films-inventory.webp)

The demo uses a shared inventory. Anyone can see changes, so use fictional data.

## From the fridge to a finished roll

1. Check which rolls expire first. If you load your own cassettes, record how much bulk film you spool.
2. Open **Now** to see which roll is in each camera, when you loaded it and the exposure index you chose.
3. Reserve rolls for a trip and pack cameras, lenses and accessories from **Gear**. The available count excludes loaded and reserved rolls.
4. Open a film stock to see its usage history, notes and trip reservations.

<details>
<summary>See loaded cameras, gear, trips and usage history</summary>

### Loaded cameras

![A Leica M6 loaded with Portra 400 at EI 320 and a Hasselblad loaded with Ektar 100](docs/screenshots/now.webp)

### Gear

![Cameras, lenses and accessories with condition, purchase date and price](docs/screenshots/gear.webp)

### Trips

![Upcoming and completed trips with dates and reserved roll counts](docs/screenshots/trips.webp)

### Usage history

![Portra 400 stock details, usage totals and dated notes for each shoot](docs/screenshots/usage.webp)

</details>

## Use the same inventory on the go

The [SwiftUI app](ios/README.md) connects to the same Supabase project as the web app. Sign in with the same account to check a camera or update your stock from your iPhone.

<img src="docs/screenshots/ios.webp" width="236" alt="Now on iOS showing two loaded cameras and one empty camera">

The [Model Context Protocol (MCP) server](README-MCP.md) lets a connected assistant answer questions like “Which 35mm rolls are available for my trip?” It can also change inventory. Review the [access requirements](README-MCP.md#server-environment-and-access) before connecting a client.

## Run the web app locally

Use Node.js 22.13 or newer, pnpm 10.11.0 and a separate Supabase development project.

```sh
git clone https://github.com/yomete/fuinnosho.git
cd fuinnosho
pnpm install --frozen-lockfile
cp .env.example .env.local
```

Follow the [database guide](docs/DATABASE.md) to apply the three SQL files in order. [Create a test account](docs/SETUP.md#prepare-a-development-project) and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`. Normal sign-in does not require a service role key.

Run `pnpm dev` and open [the login page](http://localhost:3000/login). For sample inventory, see [optional demo data](docs/SETUP.md#optional-demo-data).

## Find your way around the code

| Area | Start here |
| --- | --- |
| Web | [Next.js routes and server actions](src/app), [React components](src/components) |
| Inventory | [Film](src/lib/films), [loaded cameras](src/lib/loaded), [gear](src/lib/gear) and [trip](src/lib/trips) services |
| MCP | [Local server](mcp-server.ts), [HTTP endpoint](src/app/api/mcp), [shared tools](src/lib/mcp) |
| iOS | [SwiftUI source](ios/Fuinnosho) and [XcodeGen project](ios/project.yml) |
| Database | [Supabase migrations](supabase/migrations) and [sample inventory](src/lib/seed-data.ts) |

Run `pnpm test --run` for the unit tests. See [Contributing](CONTRIBUTING.md) for the other checks. Fuinnosho uses the [MIT license](LICENSE).

## Why Fuinnosho?

Fuinnosho (封印書) takes its name from the Scroll of Seals in *Naruto*. A roll of film looks a little like the scroll.
