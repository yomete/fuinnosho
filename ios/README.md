# Fuinnosho iOS

Use the SwiftUI app to check loaded cameras, manage film and gear, and plan trips. Sign in with the same Supabase account you use on the web.

<img src="../docs/screenshots/ios.webp" width="236" alt="Two loaded cameras and an empty Canon AE-1 in the Now tab">

## Setup

1. On macOS, install Xcode with Swift 6 support and XcodeGen (`brew install xcodegen`). The app targets iOS 17 and later. Follow the [web setup](../docs/SETUP.md) to prepare a test project and account. Run the following commands from `ios/`.
2. Create the local config file and add the same public Supabase values used by the web app:

   ```bash
   cp Fuinnosho/Configuration/Secrets.example.xcconfig Fuinnosho/Configuration/Secrets.xcconfig
   ```

   Git ignores `Secrets.xcconfig`. The app embeds these values, so never use a service role key here.

   In `Secrets.xcconfig`, write the Supabase URL with the xcconfig-safe slash escape:

   ```xcconfig
   SUPABASE_URL = https:/$()/your-project.supabase.co
   SUPABASE_ANON_KEY = your-anon-key
   ```

   A plain `https://...` URL is parsed as `https:` because `//` starts a comment in xcconfig files.

3. Regenerate the project after adding or moving Swift files:

   ```bash
   xcodegen generate
   ```

   `Fuinnosho.xcodeproj` is generated from `project.yml`. Keep local Xcode
   user state and `Secrets.xcconfig` out of git.

4. Build from this directory:

   ```bash
   xcodebuild -project Fuinnosho.xcodeproj -scheme Fuinnosho -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
   ```

   Or run the no-launch helper:

   ```bash
   ./verify.sh build
   ./verify.sh test-build
   ```

## What you can do

- See what's loaded in each camera, set the exposure index and finish rolls in Now.
- Check expiration dates, review usage notes, adjust stock and record bulk film spooling in Films.
- Track equipment condition, serial numbers and purchases in Gear.
- Reserve film, pack gear and mark trips complete in Trips.

The app reads and writes Supabase directly. The public demo, MCP server and inventory API run in the web project.

## Verify the app

Use only a disposable Supabase project. Run the following commands from the repository root. The probe and temporary account scripts need `SUPABASE_SERVICE_ROLE_KEY` in the root `.env.local`. The fixture and write checks create and delete records.

Run the read-only Supabase contract probe from the repo root:

```bash
MOBILE_PROBE_EMAIL=user@example.com pnpm probe:mobile
```

Set `MOBILE_SMOKE_EMAIL` and `MOBILE_SMOKE_PASSWORD` in your private environment for a test account. Run the authenticated read check:

```bash
pnpm smoke:mobile:reads
```

For manual simulator acceptance without using a real account, create a temporary
confirmed Supabase user:

```bash
pnpm fixture:mobile:ui create
```

Use the printed credentials in the simulator, then verify and clean up from the
repo root:

```bash
MOBILE_UI_EXPECT_FILM="UI Smoke Film" pnpm fixture:mobile:ui verify
pnpm fixture:mobile:ui cleanup
```

For repeatable DEBUG simulator launch checks, pass the fixture credentials as
launch arguments:

```bash
-MobileSmokeEmail <fixture-email> -MobileSmokePassword <fixture-password>
```

These launch arguments are only consumed by DEBUG builds.

Optionally run the write smoke against the same account:

```bash
MOBILE_WRITE_SMOKE=1 pnpm smoke:mobile:writes
```

Or create a temporary auth user for the write smoke:

```bash
MOBILE_WRITE_SMOKE=1 MOBILE_SMOKE_CREATE_USER=1 pnpm smoke:mobile:writes
```

To run the repeatable no-launch mobile verification bundle:

```bash
MOBILE_PROBE_USER_ID="your-test-user-uuid" \
MOBILE_WRITE_SMOKE=1 \
MOBILE_SMOKE_CREATE_USER=1 \
pnpm verify:mobile
```

Without the optional env vars, `pnpm verify:mobile` still lints the mobile smoke
scripts and runs the iOS test build.

Use the [simulator checklist](SMOKE_TEST.md) to verify that changes also appear on the web. The build alone does not test sign-in or database permissions.
