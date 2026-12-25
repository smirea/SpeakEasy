# Stack

- Language: Swift
- Package Manager: Swift Package Manager
- Minimum target: iOS 27, on iPhone, iPhone Duo and iPad. There is no macOS app; `Core` also builds for the Mac so its tests run there
- Keep dependencies rare and intentional

# Development

- Run `./scripts/run` to build, install, and launch the app, with automatic rebuild and relaunch after saving. Requires Bun and Xcode. Stop with Ctrl-C, or use `--no-watch` for one launch.
- Use `./scripts/run --targets` to list devices and simulators; `*` marks the effective default. Select with `-t simulator`, or `-t "iPhone 17"` (also accepts a `--targets` index or an identifier). It opens Device Hub on Xcode 27 or Simulator.app on earlier Xcode versions.
- Selection precedence is `-t` / `--target`, then `SWIFT_RUN_DEFAULT_TARGET`, then a connected iOS device, booted simulator, or available simulator. Duplicate simulator names prefer a booted instance, then the newest runtime; use an identifier to select exactly. Add simulator runtimes in Xcode's settings.
- Agents run simulators headless: `./scripts/run -t "$(agent-simulator udid)" --headless` builds, installs, and launches without opening Simulator.app or Device Hub, booting the simulator during the build if needed. `agent-simulator udid` creates and claims the worktree's own simulator, named after the worktree directory (`udid 2` for a second one). It boots a never-used simulator once so T3 Code can discover it. Never pick or create one with `xcrun simctl create`.
- When the launcher targets a simulator it runs `agent-simulator claim`, and before a headless boot `agent-simulator wait`, which holds the boot while the Mac is busy. Exit code 3 means rerun the same command. Both are skipped where `~/bin/agent-simulator` is missing.
- Drive the simulator only with the command T3 Code's `device_open` returns, tapping by label (`press 'label="Save"' --settle`), and look at it with `device_screenshot`. Never write a wrapper around `simctl` or `idb` for taps or screenshots.
- Settling the thread, or merging its PR, stops and deletes the worktree's simulators. `agent-simulator stop` shuts them down earlier.
- The launcher builds the shared `App` scheme and installs everything the app embeds: app extensions such as widgets, and a watch app with its own extensions. It reads the project on every build, so a target added later is picked up without changing the launcher. When the project has a watch app, a simulator run pairs the simulator with a watch (the newest model on the newest watchOS, reusing an existing pair), boots both while the app builds, and installs and launches the watch app; `--phone-only` skips the watch. An app or extension target that `App` doesn't embed gets a warning, because nothing builds it. `./scripts/run -t <udid> --delete` (a udid only, never a name) shuts down and deletes the simulator and its paired watches; `simctl delete` of the phone alone leaves the watch behind.
- `./scripts/run` grants every `simctl privacy` service on a first install, so simulators start on the default, granted path. It skips later installs because the grant also resets HealthKit access. To test a denied state, run `xcrun simctl privacy <udid> revoke <service> <bundle id>` first. HealthKit has no `simctl` service.
- Physical devices need Xcode pairing, Developer Mode, and an unlocked screen. Configure automatic signing in Xcode, pass `--team`, or set `SWIFT_RUN_DEVELOPMENT_TEAM`.
- Edit SwiftUI code and resources in `Sources/App`; Xcode picks up new files automatically. Open `App.xcodeproj` and use the shared `App` scheme for debugging.
- Build errors leave the watcher running; fix the error and save again. Build output is in `DerivedData/device/build.log` or `DerivedData/simulator/build.log`.
- Use the Xcode project for simulator builds and bundled resources.

# Targets

- `App` (`Sources/App`) is the iOS app and links `Core` (`Sources/Core`). Each target has one synchronized source folder, so new files need no project edit.
- To add a widget, watch app or extension, copy `setup-new-app --swift-targets` output or use Xcode's File > New > Target, embed it in `App`, and give it `Sources/<Target>` and `Config/<Target>-Info.plist`. Bundle ids extend `com.stefan.speakeasy`.
- `Widgets` (`Sources/Widgets`) draws today's plans on the Lock Screen and in the Dynamic Island. `DayActivities` in the app starts and updates it while the app is open and hands over the whole rest of the day, so it needs no App Group. What both targets compile is in `Sources/Activity`. A Home Screen widget would have to read what the app stored, which does need an App Group.

# Design

- Screens are flat and full width: hairlines and space separate things, and pictures run edge to edge. No rounded cards, pills, chips or bubbles around content. The system's own bars and buttons keep their shape, and avatars are nearly square (`AvatarShape`).
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the user's request, for the iOS app. They asked for "fewer cards, more full bleed" and called rounded bordered containers ugly and "AI slop". -->
- Screens have no visible title. `SpokenTitle` names them for the back menu. A sheet about one named thing, such as a channel or a plan, may show that name (`SheetPage(isNamed:)`).
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the user's request, for the iOS app. After having the titles of the lists and channels removed one by one they asked to "in general remove titles from pages they are never needed". -->
- On iPhone Duo a screen's main actions go in the system side bar, not over the content: write, add, pages, settings and the workspaces (`WorkspaceButtons`; `SettingsSheet` lists them under the profile wherever that bar is missing). Put them in the toolbar (`.primaryAction` for the top, `.bottomBar` for the bottom) and read `hasSideBar` where a screen would otherwise draw the same button itself. The bar is there on the cover and on the inner display held wide, at the rightmost pane, but not on the inner display held upright.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the user's request, for iPhone Duo. They asked for the profile, configuration, chat, pages and send buttons to use the side area, since those are the primary actions. Later they had the profile and members moved into the one settings screen, and the workspaces moved out of the title into this bar, or into the settings on a normal phone. -->
- The side bar only takes image labels; a custom view stays in the top bar. When the composer opens, move Add into the input row and keep Send or Save there. Even with the pane buttons hidden, the system can fold both actions into “…” beside the keyboard. While focused, `Writing` sets `FillsSideBar` to leave room for Hide keyboard.
  <!-- Recorded by codex/gpt-6-3-astra (medium) for Duo channel and thread composers. The reported cover layout hid Send while typing with a PDF attached. -->
- What a person folds or picks in place, such as an email or the open list, survives a relaunch through `Store`. The web does the same with `room.folds`.
- The itinerary opens beside a conversation or the lists like a page does (`Navigator.Companion`), and is pushed over them on a phone. It has no screen of its own.
  <!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner's request. A screen of its own made people go back and forth between the chat and the plan. -->
- Check a layout change on Duo's cover and inner display, each upright and sideways (`agent-device fold`, `orientation`), and on an iPhone and an iPad. `WorkspaceView` picks one, two or three panes from the width.

# Blocks and pages

- Messages and pages are a `LiveDocument` that `Shared/native.ts` makes with the rules in `packages/shared/src/views.ts`. Views in `Sources/App/Blocks` only draw it: what a row says, its order, its pin and its price come from there. The Lists and Itinerary screens show the same rows.
- Lay out by `paneWidth`, never by device. `MeasuredPane` sets it for a pane, and a view that gives part of its width away sets it again for what is inside. `pageMargin` is for text. On a phone pictures and strips run to both edges. In a pane of 560 points or more, blocks line up with the text, and only what scrolls sideways passes through the margins (`bleed`).
- A page's cover and what a table is about come from `layoutPage` and `tableLook` in `packages/shared/src/pageLayout.ts`. `CoverBlock` and `Tables.swift` draw them.
- Use `Columns` where things of different heights stand side by side, so nothing leaves a hole.
- What changes by the minute (what is next, what is left today) comes from `Room.moment()` and nothing else.
- Hand over to the system: photos open in Quick Look, a place opens in Apple Maps as a place, and files, plans and pages use the share sheet. Maps in the app are Apple's with our own pins: a number and the place's rating.

# Shared with the web

- `Shared/*.ts` and `packages/shared` hold what the app runs in a web view or JavaScriptCore: Markdown, units, cards and huddles. A build phase bundles them with Bun, so Xcode builds need `bun install` first. Change the rule there, never in Swift, so both clients keep behaving the same.
- A few seconds after a sync, `Room.preload` saves replies, the latest pages and recent cards to read without a connection. It loads through `api.ahead`, which iOS refuses in Low Data Mode. A saved HTML page or card (`SavedPages`) runs as one document from `standalonePage`, the same way the web opens its copy.

# Sign-in, links and push

- Sign-in opens `/api/account/native` in a system browser sheet and trades the one-time code for a session with a PKCE verifier. The session lives only in the device keychain. Keep codes and tokens out of logs.
- `https://speakeasy.stf.lol` links, invitations included, open the app. `apps/web/static/.well-known/apple-app-site-association` lists the paths and `Config/App.entitlements` the domain. Exclude a new path there if only the browser can handle it. The simulator follows such a link only once production serves the file; until then use `com.stefan.speakeasy://open#invite=<token>`.
- Notifications need `APNS_KEY_ID` and `APNS_PRIVATE_KEY_B64` on the server. Without them the server refuses the device's token and the app only shows previews while it is open.
- Apple only accepts HTTP/2, which local Wrangler doesn't speak, so a notification can't be sent from a development server. Run `sendApple` with `wrangler dev --remote`, where Apple answers `BadDeviceToken` to a made-up token once the signature is right. Bun and Node also accept signing calls that Workers refuse.

# Logic and tests

- `Sources/Core` is a library with no UI or device framework imports (SwiftUI, UIKit, HealthKit, WidgetKit, ActivityKit). Logic with rules worth testing lives there, with `public` on what the app uses, and `Sources/App` reads it through `import Core`. A logic type that needs a color, an icon, or a view gets it from an extension in `Sources/App`.
- Tests in `Tests/CoreTests` cover `Core` only and run with `./scripts/test` on the Mac in seconds, with no simulator. The script bundles the shared JavaScript first, so plain `swift test` fails in a fresh checkout. The app target has no test target, so don't add one. Read the `tests` skill for what earns a test.
- The pre-commit hook runs `./scripts/test`. CI has no job that needs a Mac, so build the app before you push: the first CI compile is the TestFlight upload after the merge.

# Environment

- This directory is an env-manager target of the root `.env`. Edit local values only in the root `.env.local` and run `env-manager gen --local` from either directory.
- Generated `Config/LocalSecrets.xcconfig` is ignored. `Config/Base.xcconfig` includes it when it exists, for Debug and Release; `Config/Info.plist` makes `API_URL` available to `AppEnvironment.apiURL`.
- `Config/check-env.sh` is generated and committed. It runs as the App target's first build phase and fails the build, naming each setting, when a required one is missing or malformed, so a broken configuration never reaches a simulator or TestFlight. The TestFlight workflow builds with no xcconfig at all: xcodebuild resolves `$(API_URL)` from the workflow's `env:`.
- Saving generated configuration also triggers the launcher watcher. Native settings are bundled into the app, so keep server credentials out of the Swift target.
