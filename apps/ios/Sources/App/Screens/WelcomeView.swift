import AuthenticationServices
import Core
import Feedback
import SwiftUI

/// The way in: sign in, accept an invitation or make a first workspace, over the chosen theme's scene. Swiping changes the theme.
/// It has no words of its own, like the web's: only an invitation names its workspace, and only a problem explains itself.
struct WelcomeView: View {
    let account: Account
    @AppStorage(Theme.storageKey) private var themeID = Theme.all[0].id
    @State private var workspace = ""
    @State private var name = ""
    @State private var isCreating = false
    @Environment(\.theme) private var theme
    @Environment(\.webAuthenticationSession) private var browser

    /// The invitation to accept, once it is known who accepts it.
    private var joining: Space? { account.session?.user == nil || account.invite == nil ? nil : account.session?.invite }

    var body: some View {
        ZStack {
            scenes
            VStack(spacing: 14) {
                Image("Mark").resizable().scaledToFit().frame(width: 48, height: 48).accessibilityLabel("SpeakEasy")
                    .frame(maxWidth: .infinity)
                    .overlay(alignment: .leading) { back }
                Spacer()
                if let problem = account.problem {
                    ErrorText(text: problem).padding(.horizontal, 16).padding(.vertical, 10).glassEffect(.regular, in: .rect(cornerRadius: 16))
                }
                content
            }
            .frame(maxWidth: 440)
            .padding(.horizontal, 24)
            .padding(.top, 10)
            .padding(.bottom, 28)
            // On iPhone Duo the bar at the side would push everything off the middle of the picture.
            .ignoresSafeArea(.container, edges: .horizontal)
            .animation(Motion.settle, value: account.problem)
            .animation(Motion.settle, value: account.session?.user?.id)
        }
        .feedback(self)
    }

    private var scenes: some View {
        ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                ForEach(Theme.all) { item in
                    Color.clear
                        .overlay { Image(item.scene).resizable().scaledToFill() }
                        .overlay {
                            // Only the invitation has words to read over the picture.
                            if joining != nil {
                                LinearGradient(stops: [.init(color: item.surface.opacity(0), location: 0.3), .init(color: item.surface.opacity(0.86), location: 0.66), .init(color: item.surface, location: 0.92)],
                                               startPoint: .top, endPoint: .bottom)
                            }
                        }
                        .clipped()
                        .containerRelativeFrame([.horizontal, .vertical])
                        .accessibilityElement().accessibilityLabel("\(item.name) theme, \(item.detail)")
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: Binding { themeID } set: { if let next = $0, next != themeID { withAnimation(Motion.settle) { themeID = next } } })
        .scrollIndicators(.hidden)
        .ignoresSafeArea()
        .feedback("Scenes", data: themeID)
    }

    @ViewBuilder private var content: some View {
        if let space = joining, let user = account.session?.user {
            VStack(spacing: 6) {
                Text(space.name).font(theme.title(28)).accessibilityAddTraits(.isHeader)
                Text("Join as \(user.name)\(account.session?.local == nil ? " (\(user.email))" : "").").foregroundStyle(theme.dim)
            }
            .multilineTextAlignment(.center)
            WelcomeAction(label: "Join workspace", isBusy: account.isBusy) { Task { await account.join() } }
        } else if account.session?.user != nil, account.invite != nil {
            // Still asking whose invitation it is, or that failed, such as without a connection.
            WelcomeAction(label: "Try again", isBusy: account.problem == nil) {
                account.problem = nil
                Task { await account.refresh() }
            }
        } else if account.session?.user != nil {
            WelcomeAction(label: "Create workspace", field: .init(label: "Workspace name", symbol: "building.2", text: $workspace), isBusy: isCreating, action: create)
        } else if account.session?.local != nil {
            // The development server has no accounts, only names.
            WelcomeAction(label: "Sign in", field: .init(label: "Your name", symbol: "person", text: $name), isBusy: account.isBusy) { Task { await account.signIn(as: name) } }
        } else {
            WelcomeAction(label: "Sign in", isBusy: account.isBusy) { Task { await account.signIn(with: browser) } }
        }
    }

    /// Declines the invitation, or leaves an account that has no workspace.
    @ViewBuilder private var back: some View {
        if account.session?.user != nil {
            Button { if account.invite != nil { account.dismissInvite() } else { Task { await account.signOut() } } } label: {
                Image(systemName: "chevron.left").font(.body.weight(.semibold)).frame(width: 44, height: 44).glassEffect(.regular.interactive(), in: .circle)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(account.invite != nil ? "Not now" : "Sign out")
            .transition(.opacity)
        }
    }

    private func create() {
        guard !isCreating else { return }
        isCreating = true
        Task {
            defer { isCreating = false }
            do { try await account.create(workspace) } catch { account.problem = error.text }
        }
    }
}

/// The one thing to do here: an arrow, after the field it needs filled in, if any.
private struct WelcomeAction: View {
    struct Field {
        let label: String
        let symbol: String
        let text: Binding<String>
    }
    let label: String
    var field: Field?
    let isBusy: Bool
    let action: () -> Void
    @Environment(\.theme) private var theme

    private var isReady: Bool { field.map { !$0.text.wrappedValue.trimmingCharacters(in: .whitespaces).isEmpty } ?? true }

    var body: some View {
        HStack(spacing: 12) {
            if let field {
                Image(systemName: field.symbol).foregroundStyle(theme.dim).padding(.leading, 20).accessibilityHidden(true)
                TextField("", text: field.text).font(.title3).frame(minHeight: 56).textInputAutocapitalization(.words).autocorrectionDisabled()
                    .submitLabel(.go).onSubmit { if isReady { action() } }.accessibilityLabel(field.label)
            }
            Button(action: action) {
                Group {
                    if isBusy { ProgressView().tint(theme.accent) } else { Image(systemName: "arrow.right").font(.title2.weight(.medium)) }
                }
                .foregroundStyle(isReady ? theme.accent : theme.muted)
                .frame(width: 56, height: 56).contentShape(.circle)
            }
            .buttonStyle(.pressable).disabled(!isReady).accessibilityLabel(label)
        }
        .disabled(isBusy)
        .glassEffect(.regular.interactive(), in: .capsule)
        .animation(Motion.quick, value: isReady)
        .feedback(self)
    }
}

/// A text field that is only a line to write on.
struct FieldStyle: ViewModifier {
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        content.font(.title3).frame(minHeight: 50).overlay(alignment: .bottom) { Rectangle().fill(theme.edge).frame(height: 1) }
    }
}
