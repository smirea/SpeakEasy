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
- When the launcher targets a simulator it runs `agent-simulator claim`, and before a headless boot `agent-simulator wait`, which holds the boot while the Mac is busy. Exit code 3 means rerun the same command. Both are skipped where `~/bin/agent-simulator` is missing, as in CI.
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

# Logic and tests

- `Sources/Core` is a library with no UI or device framework imports (SwiftUI, UIKit, HealthKit, WidgetKit, ActivityKit). Logic with rules worth testing lives there, with `public` on what the app uses, and `Sources/App` reads it through `import Core`. A logic type that needs a color, an icon, or a view gets it from an extension in `Sources/App`.
- Tests in `Tests/CoreTests` cover `Core` only and run with `swift test` on the Mac in about a second, with no simulator. The app target has no test target, so don't add one. Read the `tests` skill for what earns a test.
- CI runs `swift test` as the `package` job and builds the Xcode project as the `app` job.

# Environment

- This directory is an env-manager target of the root `.env`. Edit local values only in the root `.env.local` and run `env-manager gen --local` from either directory.
- Generated `Config/LocalSecrets.xcconfig` is ignored. `Config/Base.xcconfig` includes it when it exists, for Debug and Release; `Config/Info.plist` makes `API_URL` available to `AppEnvironment.apiURL`.
- `Config/check-env.sh` is generated and committed. It runs as the App target's first build phase and fails the build, naming each setting, when a required one is missing or malformed, so a broken configuration never reaches a simulator or TestFlight. CI builds with no xcconfig at all: xcodebuild resolves `$(API_URL)` from the workflow's `env:`.
- Saving generated configuration also triggers the launcher watcher. Native settings are bundled into the app, so keep server credentials out of the Swift target.
