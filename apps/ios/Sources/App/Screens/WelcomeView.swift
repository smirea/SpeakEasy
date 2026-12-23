import AuthenticationServices
import Core
import Feedback
import SwiftUI

/// The way in: sign in, accept an invitation or make a first workspace, over the chosen theme's scene. Swiping changes the theme.
struct WelcomeView: View {
    let account: Account
    @AppStorage(Theme.storageKey) private var themeID = Theme.all[0].id
    @State private var workspace = ""
    @State private var name = ""
    @State private var plansTrip = false
    @State private var isCreating = false
    @Environment(\.theme) private var theme
    @Environment(\.webAuthenticationSession) private var browser

    var body: some View {
        ZStack(alignment: .bottom) {
            scenes
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    Image("Mark").resizable().scaledToFit().frame(width: 40).accessibilityHidden(true)
                    Text("SpeakEasy").font(theme.title(24)).contentTransition(.opacity)
                }
                content
                ErrorText(text: account.problem)
            }
            .frame(maxWidth: 440, alignment: .leading)
            .padding(.horizontal, 28)
            .padding(.bottom, 28)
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
                            LinearGradient(stops: [.init(color: item.surface.opacity(0), location: 0.3), .init(color: item.surface.opacity(0.86), location: 0.66), .init(color: item.surface, location: 0.92)],
                                           startPoint: .top, endPoint: .bottom)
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
        if let session = account.session, let user = session.user {
            if let space = session.invite, account.invite != nil {
                title("Join \(space.name)", detail: "You’re signed in as \(user.name)\(session.local == nil ? ", \(user.email)" : "").")
                Button("Join workspace") { Task { await account.join() } }.buttonStyle(.prominent).disabled(account.isBusy)
                quiet("Not now") { account.dismissInvite() }
            } else if account.invite != nil {
                title("Opening invitation", detail: account.problem == nil ? "Checking the link…" : "Couldn’t check this invitation.")
                if account.problem != nil {
                    Button("Try again") { Task { await account.refresh() } }.buttonStyle(.prominent).disabled(account.isBusy)
                }
                quiet("Not now") { account.dismissInvite() }
            } else {
                title("Name your workspace", detail: "Invite people and add agents once it’s ready.")
                TextField("North Studio", text: $workspace, prompt: Text("North Studio").foregroundStyle(theme.muted)).submitLabel(.go).onSubmit(create).modifier(FieldStyle()).accessibilityLabel("Workspace name")
                TripChoice(isOn: $plansTrip)
                Button("Create workspace", action: create).buttonStyle(.prominent)
                    .disabled(isCreating || workspace.trimmingCharacters(in: .whitespaces).isEmpty)
                quiet("Sign out") { Task { await account.signOut() } }
            }
        } else {
            if let space = account.session?.invite { title("Join \(space.name)", detail: "Sign in or create an account to accept the invitation.") } else {
                title("Your people and your agents, in one room", detail: nil)
            }
            if let local = account.session?.local { people(local) } else {
                Button { Task { await account.signIn(with: browser) } } label: {
                    if account.isBusy { ProgressView().tint(theme.accentInk) } else { Text("Sign in") }
                }
                .buttonStyle(.prominent).disabled(account.isBusy)
            }
        }
    }
    private func title(_ text: String, detail: String?) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(text).font(theme.title(34, relativeTo: .largeTitle)).lineHeight(.tight).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            if let detail { Text(detail).foregroundStyle(theme.dim) }
        }
    }
    private func quiet(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action).fontWeight(.medium).foregroundStyle(theme.dim).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect).buttonStyle(.pressable)
    }

    /// The development server has no accounts, only names.
    private func people(_ local: Session.Local) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            FlowLayout(spacing: 26) {
                ForEach(local.people, id: \.self) { person in
                    Button(person) { Task { await account.signIn(as: person) } }
                        .font(.title3.weight(.semibold)).foregroundStyle(theme.accent).frame(height: 44).contentShape(.rect).buttonStyle(.pressable)
                }
            }
            TextField("Or someone new", text: $name, prompt: Text("Or someone new").foregroundStyle(theme.muted)).submitLabel(.go).onSubmit { Task { await account.signIn(as: name) } }.modifier(FieldStyle())
        }
        .disabled(account.isBusy)
    }
    private func create() {
        guard !isCreating else { return }
        isCreating = true
        Task {
            defer { isCreating = false }
            do { try await account.create(workspace, plansTrip: plansTrip) } catch { account.problem = error.text }
        }
    }
}

/// A text field that is only a line to write on.
struct FieldStyle: ViewModifier {
    @Environment(\.theme) private var theme
    func body(content: Content) -> some View {
        content.font(.title3).frame(minHeight: 50).overlay(alignment: .bottom) { Rectangle().fill(theme.edge).frame(height: 1) }
    }
}
