// swift-tools-version: 6.4
import PackageDescription

// The app builds from App.xcodeproj. This package covers `Core`, so `swift test` runs on the Mac without a simulator.
let package = Package(
    name: "SpeakEasy",
    platforms: [.iOS(.v27), .macOS(.v27)],
    products: [.library(name: "Core", targets: ["Core"])],
    targets: [
        .target(name: "Core"),
        .testTarget(name: "CoreTests", dependencies: ["Core"]),
    ]
)
