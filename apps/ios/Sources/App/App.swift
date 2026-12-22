import SwiftUI

@main
struct SpeakEasyApp: App {
    var body: some Scene {
        WindowGroup {
            WelcomeView()
        }
    }
}

struct WelcomeView: View {
    var body: some View {
        VStack(spacing: 20) {
            Image("Mark")
                .resizable()
                .scaledToFit()
                .frame(width: 112)
                .accessibilityHidden(true)
            Text("SpeakEasy")
                .font(.largeTitle.weight(.semibold))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
