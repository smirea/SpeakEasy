import Core
import Feedback
import PhotosUI
import SwiftUI

/// Settings and profiles. Rows inside push onto the same sheet instead of stacking another.
struct SheetRoot: View {
    let root: Navigator.Sheet
    let account: Account
    let room: Room
    let navigator: Navigator
    /// Whether the side bar behind the sheet has the workspaces already.
    let barListsWorkspaces: Bool
    @State private var hasSideBar = false
    var body: some View {
        NavigationStack {
            page(root).navigationDestination(for: Navigator.Sheet.self) { page($0) }
        }
        .modifier(SecondLook(room: room, isShown: true))
        .environment(\.pageMargin, 24)
        // A sheet over iPhone Duo's inner screen has bars of its own, even though the screen behind it has a side bar.
        .readsSideBar { hasSideBar = $0 }
        .environment(\.hasSideBar, hasSideBar)
        .overlay(alignment: .top) { MessageBanner(room: room, navigator: navigator) }
        .themed()
        .feedback(self)
    }
    @ViewBuilder private func page(_ sheet: Navigator.Sheet) -> some View {
        switch sheet {
        case .settings: SettingsSheet(account: account, room: room, navigator: navigator, listsWorkspaces: !barListsWorkspaces)
        case .member(let id):
            if room.member(id).isAgent { AgentSheet(agent: id, account: account, room: room, navigator: navigator) } else {
                PersonSheet(member: room.member(id), account: account, room: room, navigator: navigator)
            }
        case .newAgent: AgentSheet(agent: nil, account: account, room: room, navigator: navigator)
        case .newChannel, .newWorkspace, .newEmoji: CreateSheet(kind: sheet, account: account, room: room, navigator: navigator)
        case .invite: InviteSheet(room: room, navigator: navigator)
        case .notifications: NotificationSheet(account: account, room: room, navigator: navigator)
        case .details(let id): ChannelSheet(channel: room.channel(id), room: room, navigator: navigator)
        case .plan(let item, let plan, let date): PlanSheet(itemID: item, planID: plan, date: date, room: room, navigator: navigator)
        case .manageWorkspaces: ManageSheet(account: account, room: room, navigator: navigator)
        }
    }
}

/// What VoiceOver and the back menu call a screen. Nothing on the screen itself says it.
struct SpokenTitle: ViewModifier {
    let title: String
    init(_ title: String) { self.title = title }
    func body(content: Content) -> some View { content.navigationTitle(title).navigationBarTitleDisplayMode(.inline).toolbar(removing: .title) }
}

/// One page of a sheet: rows and text straight on the background.
struct SheetPage<Content: View>: View {
    let title: String
    /// Whether the title is the name of what the page is about, which shows above it.
    var isNamed = false
    let navigator: Navigator
    @ViewBuilder let content: Content
    @Environment(\.theme) private var theme
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if isNamed {
                    Text(title).font(theme.title(32, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader).modifier(PagePadding()).padding(.bottom, 18)
                }
                content
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 4).padding(.bottom, 40)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(theme.surface)
        .modifier(SpokenTitle(title))
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Close", systemImage: "xmark") { navigator.sheet = nil } } }
    }
}

private struct SettingRow: View {
    let title: String
    let symbol: String
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: symbol).foregroundStyle(theme.accent).frame(width: 24).accessibilityHidden(true)
            Text(title)
            Spacer(minLength: 0)
        }
        .frame(minHeight: 54)
    }
}

private struct SettingToggle: View {
    let title: String
    let isOn: Bool
    let change: (Bool) -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        Toggle(title, isOn: Binding { isOn } set: { change($0) })
        .padding(.vertical, 8).frame(minHeight: 58).modifier(PagePadding())
        .feedback(self)
    }
}

// MARK: Settings

/// The person, the workspace and everyone in it, in one place.
private struct SettingsSheet: View {
    let account: Account
    let room: Room
    let navigator: Navigator
    let listsWorkspaces: Bool
    @AppStorage(Theme.storageKey) private var themeID = Theme.all[0].id
    /// Answers the tap until the workspace shows the change itself.
    @State private var planned: Bool?
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL

    var body: some View {
        SheetPage(title: "Settings", navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                // The name, picture and email live in Auth. The development server has none.
                if let link = account.session?.editUrl.flatMap(URL.init) {
                    Button { openURL(link) } label: { me }.accessibilityHint("Opens your profile to edit")
                } else { NavigationLink(value: Navigator.Sheet.member(room.user)) { me } }
                workspaces
                SectionTitle("Theme").padding(.top, 14)
                themes
                VStack(alignment: .leading, spacing: 0) {
                    Menu { UnitChoices(room: room) } label: { SettingRow(title: "Currency and units", symbol: "ruler") }
                    NavigationLink(value: Navigator.Sheet.notifications) { SettingRow(title: "Notifications", symbol: room.state.preferences.notify.level == .never ? "bell.slash" : "bell") }
                }
                .padding(.top, 18)
                SectionTitle(room.space.name).padding(.top, 14)
                if room.space.isCreator == true {
                    PhotoButton(room: room) { try await account.setIcon($0, of: room.space) } label: { isBusy in
                        HStack(spacing: 14) {
                            SpaceIcon(space: room.space, room: room, side: 32).opacity(isBusy ? 0.5 : 1)
                            Text("Workspace icon")
                            Spacer(minLength: 0)
                            if isBusy { ProgressView() }
                        }
                        .frame(minHeight: 54)
                    }
                    .feedback("WorkspaceIcon", data: room.space.icon != nil)
                }
                SettingToggle(title: "Trip planning", isOn: planned ?? (room.trip != nil), change: planTrips)
                    .onChange(of: room.trip != nil) { planned = nil }
                members
                Button { navigator.sheet = nil; Task { await account.signOut() } } label: {
                    SettingRow(title: account.session?.local == nil ? "Sign out" : "Switch person", symbol: "rectangle.portrait.and.arrow.right")
                }
                .padding(.top, 14)
            }
            .buttonStyle(RowStyle())
        }
        // Shows what changed in Auth on the way back.
        .onChange(of: phase) { if $1 == .active { Task { await account.refresh() } } }
        .feedback(self)
    }
    private var me: some View {
        HStack(spacing: 16) {
            AvatarView(member: room.me, room: room, size: 64)
            VStack(alignment: .leading, spacing: 2) {
                Text(room.me.name).font(theme.title(26))
                Text(account.session?.local == nil ? account.session?.user?.email ?? "" : "Local development").font(.subheadline).foregroundStyle(theme.muted)
            }
        }
        .padding(.bottom, 10)
    }
    private var workspaces: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle("Workspaces").padding(.top, 10)
            if listsWorkspaces {
                ForEach(account.session?.spaces ?? []) { space in
                    Button { navigator.sheet = nil; account.open(space) } label: {
                        HStack(spacing: 12) {
                            SpaceTile(space: space, room: room, size: 40)
                            Text(space.name).lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .frame(minHeight: 50)
                    }
                    .accessibilityAddTraits(space.id == room.space.id ? .isSelected : [])
                    .feedback("WorkspaceChoice", data: space.slug)
                }
            }
            NavigationLink(value: Navigator.Sheet.newWorkspace) { SettingRow(title: "New workspace", symbol: "plus") }
            if account.session?.isOwner == true { NavigationLink(value: Navigator.Sheet.manageWorkspaces) { SettingRow(title: "Manage workspaces", symbol: "building.2") } }
        }
    }
    private var themes: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 4) {
                ForEach(Theme.all) { item in
                    let isChosen = item.id == themeID
                    Button { withAnimation(Motion.settle) { themeID = item.id } } label: {
                        Image(item.scene).resizable().scaledToFill().frame(width: 150, height: 190).clipped()
                            .overlay(alignment: .bottom) { if isChosen { Rectangle().fill(theme.accent).frame(height: 5).transition(.move(edge: .bottom).combined(with: .opacity)) } }
                            .clipped().contentShape(.rect)
                    }
                    .buttonStyle(.pressable).accessibilityLabel(item.name).accessibilityAddTraits(isChosen ? .isSelected : [])
                    .feedback("ThemeChoice", data: item.id)
                }
            }
            .padding(.horizontal, margin)
        }
        .scrollIndicators(.hidden)
        .sensoryFeedback(.selection, trigger: themeID)
    }
    private var members: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle("Members").padding(.top, 14)
            ForEach(room.members.filter { !$0.isAgent } + room.members.filter(\.isAgent)) { member in
                NavigationLink(value: Navigator.Sheet.member(member.id)) { MemberLabel(member: member, room: room) }.accessibilityElement(children: .combine)
            }
            NavigationLink(value: Navigator.Sheet.invite) { SettingRow(title: "Invite someone", symbol: "person.badge.plus") }
            NavigationLink(value: Navigator.Sheet.newAgent) { SettingRow(title: "Add an agent", symbol: "sparkle") }
        }
        .feedback("Members", data: room.members.count)
    }
    private func planTrips(_ next: Bool) {
        planned = next
        Task {
            do { let _: Empty = try await room.call("features", ["trip": .bool(next)]) } catch { planned = nil; room.report(error) }
        }
    }
}

private struct PersonSheet: View {
    let member: Member
    let account: Account
    let room: Room
    let navigator: Navigator
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    var body: some View {
        let isMe = member.id == room.user
        SheetPage(title: member.name, navigator: navigator) {
            VStack(alignment: .leading, spacing: 14) {
                if isMe && account.session?.local != nil { AvatarEditor(member: member, room: room) } else { AvatarView(member: member, room: room, size: 104) }
                VStack(alignment: .leading, spacing: 4) {
                    Text(member.name).font(theme.title(32, relativeTo: .largeTitle)).accessibilityAddTraits(.isHeader)
                    Text("@\(member.handle)").foregroundStyle(theme.muted)
                    if isMe, let email = account.session?.user?.email { Text(email).font(.subheadline).foregroundStyle(theme.muted) }
                }
            }
            .modifier(PagePadding()).padding(.bottom, 18)
            VStack(alignment: .leading, spacing: 0) {
                if isMe {
                    if let link = account.session?.editUrl.flatMap(URL.init) { Button { openURL(link) } label: { SettingRow(title: "Edit profile", symbol: "arrow.up.forward.square") } }
                    NavigationLink(value: Navigator.Sheet.notifications) { SettingRow(title: "Notifications", symbol: "bell") }
                } else { MentionButton(member: member, room: room, navigator: navigator) }
            }
            .buttonStyle(RowStyle())
        }
        .feedback(self)
    }
}

/// Starts a message to someone in the open channel.
private struct MentionButton: View {
    let member: Member
    let room: Room
    let navigator: Navigator
    var body: some View {
        if let channel = navigator.channel ?? room.orderedChannels.first, !channel.isDirect {
            Button {
                let text = navigator.drafts[channel.id].text
                navigator.drafts[channel.id].text = text + (text.isEmpty || text.hasSuffix(" ") ? "" : " ") + "@\(member.handle) "
                navigator.sheet = nil
                navigator.go(.channel(channel.id))
            } label: { SettingRow(title: "Mention in #\(channel.name)", symbol: "at") }
        }
    }
}

/// A picture for someone this person manages.
struct AvatarEditor: View {
    let member: Member
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        PhotoButton(room: room) { png in
            let _: Empty = try await room.call("profile", ["member": .string(member.id), "avatarBase64": .string(png.base64EncodedString()), "avatarMimeType": "image/png"], method: "PATCH")
        } label: { isBusy in
            AvatarView(member: member, room: room, size: 104)
                .opacity(isBusy ? 0.5 : 1)
                .overlay(alignment: .bottomTrailing) {
                    Group { if isBusy { ProgressView().controlSize(.small) } else { Image(systemName: "camera.fill").font(.footnote) } }
                        .foregroundStyle(theme.accentInk).frame(width: 34, height: 34).background(theme.accent)
                }
        }
        .buttonStyle(.pressable)
        .accessibilityLabel(member.avatar == nil ? "Add a photo" : "Replace photo")
        .feedback("AvatarEditor", data: member.avatar != nil)
    }
}

/// Picks a photo and saves it as a small square PNG. Cropping here keeps large photos and their location on the phone.
private struct PhotoButton<Label: View>: View {
    let room: Room
    let save: (Data) async throws -> Void
    @ViewBuilder let label: (_ isBusy: Bool) -> Label
    @State private var item: PhotosPickerItem?
    @State private var isBusy = false
    @State private var isPicking = false
    var body: some View {
        Button { isPicking = true } label: { label(isBusy) }
            .photosPicker(isPresented: $isPicking, selection: $item, matching: .images).disabled(isBusy)
            .onChange(of: item) { if let item { save(item) } }
    }
    private func save(_ picked: PhotosPickerItem) {
        item = nil
        isBusy = true
        Task {
            defer { isBusy = false }
            guard let data = try? await picked.loadTransferable(type: Data.self), let png = Self.thumbnail(data) else { return room.say("Couldn’t read that image. Try a JPEG or PNG.") }
            do { try await save(png) } catch { room.report(error) }
        }
    }
    private static func thumbnail(_ data: Data) -> Data? {
        guard let image = UIImage(data: data) else { return nil }
        let side = min(image.size.width, image.size.height), size = min(side, 256), scale = size / side
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: size, height: size), format: format).pngData { _ in
            image.draw(in: CGRect(x: (size - image.size.width * scale) / 2, y: (size - image.size.height * scale) / 2, width: image.size.width * scale, height: image.size.height * scale))
        }
    }
}

// MARK: Workspace

private struct InviteSheet: View {
    let room: Room
    let navigator: Navigator
    @State private var link: URL?
    @State private var problem: String?
    @State private var isBusy = false
    @Environment(\.theme) private var theme
    var body: some View {
        SheetPage(title: "Invite someone", navigator: navigator) {
            VStack(alignment: .leading, spacing: 20) {
                Text("A link for one person to join \(room.space.name). It works once and expires in seven days.")
                Text("Members can read every channel and all agent conversations.").foregroundStyle(theme.muted)
                if let link {
                    ShareLink(item: link) { Label("Share invitation", systemImage: "square.and.arrow.up") }.buttonStyle(.prominent)
                } else {
                    Button { Task { await make() } } label: { if isBusy { ProgressView().tint(theme.accentInk) } else { Text("Try again") } }.buttonStyle(.prominent).disabled(isBusy)
                }
                if link != nil {
                    Button("Make another link") { Task { await make() } }.fontWeight(.medium).foregroundStyle(theme.accent).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect).disabled(isBusy)
                }
                ErrorText(text: problem)
            }
            .modifier(PagePadding())
        }
        .task { if link == nil { await make() } }
        .feedback(self)
    }
    private func make() async {
        nonisolated struct Invitation: Decodable, Sendable { var token: String }
        isBusy = true
        defer { isBusy = false }
        do {
            let next: Invitation = try await room.call("invite", [:])
            link = URL(string: AppEnvironment.webURL.absoluteString.trimmingSuffix("/") + "/#invite=\(next.token)")
            problem = nil
        } catch { problem = error.isCancellation ? nil : error.text }
    }
}

private struct CreateSheet: View {
    let kind: Navigator.Sheet
    let account: Account
    let room: Room
    let navigator: Navigator
    @State private var name = ""
    @State private var detail = ""
    @State private var picked: PhotosPickerItem?
    @State private var image: Attachment?
    @State private var isPicking = false
    @State private var problem: String?
    @State private var isBusy = false
    @FocusState private var isFocused: Bool
    @Environment(\.theme) private var theme

    private var words: (title: String, field: String, hint: String, action: String, limit: Int) {
        switch kind {
        case .newChannel: ("New channel", "trip-planning", "Everyone in \(room.space.name) can read and post here.", "Create channel", 48)
        case .newEmoji: ("New emoji", "party_parrot", "An image up to 512 KB. Everyone can use it in messages and reactions.", "Add emoji", 32)
        default: ("New workspace", "North Studio", "Invite people and add agents once it’s ready.", "Create workspace", 60)
        }
    }
    var body: some View {
        SheetPage(title: words.title, navigator: navigator) {
            VStack(alignment: .leading, spacing: 20) {
                if kind == .newEmoji {
                    let preview = Group {
                        if let image, let picture = UIImage(contentsOfFile: image.url.path) { Image(uiImage: picture).resizable().scaledToFit() } else {
                            Image(systemName: "photo.badge.plus").font(.largeTitle).foregroundStyle(theme.accent).frame(maxWidth: .infinity, maxHeight: .infinity).background(theme.soft)
                        }
                    }
                    .frame(width: 104, height: 104).clipped()
                    Button { isPicking = true } label: { preview }.buttonStyle(.pressable).photosPicker(isPresented: $isPicking, selection: $picked, matching: .images)
                    .accessibilityLabel("Choose an image")
                }
                TextField(words.field, text: $name).focused($isFocused).submitLabel(kind == .newChannel ? .next : .go).modifier(FieldStyle()).accessibilityLabel("Name")
                    .textInputAutocapitalization(kind == .newWorkspace ? .words : .never).autocorrectionDisabled(kind != .newWorkspace)
                    .onChange(of: name) { if name.count > words.limit { name = String(name.prefix(words.limit)) } }
                if kind == .newChannel { TextField("What’s it for? (optional)", text: $detail).submitLabel(.go).onSubmit(save).modifier(FieldStyle()) }
                Text(words.hint).font(.subheadline).foregroundStyle(theme.muted)
                PrimaryButton(title: words.action, isDisabled: isBusy || name.trimmingCharacters(in: .whitespaces).isEmpty || (kind == .newEmoji && image == nil), action: save)
                ErrorText(text: problem)
            }
            .modifier(PagePadding())
            .animation(Motion.quick, value: problem)
        }
        .onAppear { isFocused = kind != .newEmoji }
        .onChange(of: picked) {
            guard let picked else { return }
            Task {
                guard let type = picked.supportedContentTypes.first, let data = try? await picked.loadTransferable(type: Data.self) else { return }
                image = Attachment(picture: data, name: "emoji.\(type.preferredFilenameExtension ?? "png")", type: type)
            }
        }
        .feedback(self)
    }
    private func save() {
        guard !isBusy else { return }
        isBusy = true
        problem = nil
        Task {
            defer { isBusy = false }
            let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
            do {
                switch kind {
                case .newChannel:
                    let channel: Channel = try await room.call("channels", ["name": .string(name), "description": .string(String(detail.prefix(200)))])
                    room.add(channel)
                    navigator.sheet = nil
                    navigator.go(.channel(channel.id))
                case .newEmoji:
                    guard let image else { return }
                    guard image.size <= 512 * 1024 else { return problem = "That image is \(Format.size(image.size)). Choose one up to 512 KB." }
                    let _: Empty = try await room.api.upload(room.path("emoji"), fields: ["name": name], files: [image])
                    room.say("Added :\(name.lowercased()):")
                    navigator.sheet = nil
                default:
                    try await account.create(name)
                    navigator.sheet = nil
                }
            } catch { problem = error.text }
        }
    }
}

private struct ChannelSheet: View {
    let channel: Channel?
    let room: Room
    let navigator: Navigator
    @State private var copied: String?
    @Environment(\.theme) private var theme
    var body: some View {
        if let channel {
            SheetPage(title: channel.isDirect ? room.title(channel) : "#" + channel.name, isNamed: true, navigator: navigator) {
                VStack(alignment: .leading, spacing: 0) {
                    if !channel.description.isEmpty { Text(channel.description).foregroundStyle(theme.dim).modifier(PagePadding()).padding(.bottom, 16) }
                    SectionTitle("Notifications")
                    NotifyRows(room: room, channel: channel.id)
                    let pages = room.pages(channel.id)
                    if !pages.isEmpty {
                        SectionTitle("Pages").padding(.top, 14)
                        ForEach(pages) { page in
                            Button { navigator.sheet = nil; navigator.openPage(page) } label: { SettingRow(title: page.title, symbol: page.isHTML ? "macwindow" : "doc.text") }
                        }
                    }
                    SectionTitle("Workspace").padding(.top, 14)
                    NavigationLink(value: Navigator.Sheet.notifications) { SettingRow(title: "Notifications", symbol: "bell") }
                    NavigationLink(value: Navigator.Sheet.settings) { SettingRow(title: "Settings", symbol: "gearshape") }
                    if !channel.isDirect {
                        SectionTitle("Email this channel").padding(.top, 14)
                        ForEach(room.script.emails(channel: channel.name), id: \.self) { address in
                            Button {
                                UIPasteboard.general.string = address
                                copied = address
                            } label: {
                                HStack(spacing: 14) {
                                    Text(address).font(.callout).monospaced().lineLimit(1).truncationMode(.middle)
                                    Spacer(minLength: 0)
                                    Image(systemName: copied == address ? "checkmark" : "doc.on.doc").foregroundStyle(theme.accent).contentTransition(.symbolEffect(.replace))
                                }
                                .frame(minHeight: 50).contentShape(.rect)
                            }
                            .accessibilityLabel(copied == address ? "Copied \(address)" : "Copy \(address)")
                        }
                        Text("The shorter one works while no other workspace of yours has a channel with this name.").font(.footnote).foregroundStyle(theme.muted).modifier(PagePadding()).padding(.top, 6)
                    }
                }
                .buttonStyle(RowStyle())
            }
            .sensoryFeedback(.success, trigger: copied) { $1 != nil }
            .feedback(self)
        }
    }
}

private struct ManageSheet: View {
    let account: Account
    let room: Room
    let navigator: Navigator
    @State private var spaces: [Space]?
    @State private var problem: String?
    @State private var chosen: Space?
    @State private var isBusy = false
    @Environment(\.theme) private var theme
    var body: some View {
        SheetPage(title: "Workspaces", navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(spaces ?? []) { space in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(space.name).fontWeight(.medium)
                            Text("/\(space.slug)").font(.footnote).foregroundStyle(theme.muted)
                        }
                        Spacer()
                        Button("Delete") { chosen = space }.foregroundStyle(theme.danger).frame(minHeight: 44).contentShape(.rect).accessibilityLabel("Delete \(space.name)").disabled(isBusy)
                    }
                    .frame(minHeight: 60).modifier(PagePadding())
                    .feedback("WorkspaceRow", data: space.slug)
                }
                if spaces == nil && problem == nil { ProgressView().frame(maxWidth: .infinity).padding(40) }
                if problem != nil {
                    ErrorText(text: problem).modifier(PagePadding())
                    Button("Try again") { Task { await load() } }.foregroundStyle(theme.accent).buttonStyle(RowStyle())
                }
            }
        }
        .task { await load() }
        .alert("Delete \(chosen?.name ?? "")?", isPresented: Binding { chosen != nil } set: { if !$0 { chosen = nil } }, presenting: chosen) { space in
            Button("Cancel", role: .cancel) {}
            Button("Delete permanently", role: .destructive) { remove(space) }
        } message: { Text("This deletes /\($0.slug) for everyone, with all its messages, files and pages. It can’t be undone.") }
        .feedback(self)
    }
    private func load() async {
        problem = nil
        do { spaces = try await account.api.call("account/manage-workspaces", JSON.object([:])) } catch { if !error.isCancellation { problem = error.text } }
    }
    private func remove(_ space: Space) {
        isBusy = true
        Task {
            defer { isBusy = false }
            do {
                spaces = try await account.api.call("account/delete-workspace", ["id": .string(space.id), "slug": .string(space.slug)] as JSON)
                if space.id == room.space.id { navigator.sheet = nil }
                await account.deleted(space)
            } catch { problem = error.text }
        }
    }
}

/// Dims settings that have no effect right now.
private struct Available: ViewModifier {
    let isAvailable: Bool
    init(_ isAvailable: Bool) { self.isAvailable = isAvailable }
    func body(content: Content) -> some View {
        content.disabled(!isAvailable).opacity(isAvailable ? 1 : 0.5).animation(Motion.quick, value: isAvailable)
    }
}

/// What notifies, in the whole workspace or in one channel that can differ from it.
private struct NotifyRows: View {
    let room: Room
    var channel: String?
    var body: some View {
        let preferences = room.state.preferences, workspace = preferences.notify
        let rule = channel.map { preferences.channelNotify[$0] ?? NotifyRule() } ?? NotifyRule(level: workspace.level, agents: workspace.agents)
        VStack(alignment: .leading, spacing: 0) {
            NotifyChoice(title: "Messages", detail: "Mentions include replies to you.", options: NotifyLevel.all, label: \.label,
                         fallback: channel == nil ? nil : workspace.level, value: rule.level) { save(NotifyRule(level: $0, agents: rule.agents)) }
            NotifyChoice(title: "Agents", detail: "For me means mentions and answers to you.", options: AgentNotify.all, label: \.label,
                         fallback: channel == nil ? nil : workspace.agents, value: rule.agents) { save(NotifyRule(level: rule.level, agents: $0)) }
                .modifier(Available(rule.level ?? workspace.level != .never))
        }
        .feedback(self)
    }
    private func save(_ rule: NotifyRule) {
        room.setNotify { preferences in
            if let channel { preferences.channelNotify[channel] = rule == NotifyRule() ? nil : rule } else {
                preferences.notify.level = rule.level ?? preferences.notify.level
                preferences.notify.agents = rule.agents ?? preferences.notify.agents
            }
        }
    }
}
private struct NotifyChoice<Value: Hashable>: View {
    let title: String
    let detail: String
    let options: [Value]
    let label: (Value) -> String
    /// What the workspace does, where following it is a choice.
    let fallback: Value?
    let value: Value?
    let choose: (Value?) -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                Text(detail).font(.footnote).foregroundStyle(theme.muted)
            }
            Spacer(minLength: 12)
            Picker(title, selection: Binding { value } set: { choose($0) }) {
                if let fallback { Text("Default (\(label(fallback)))").tag(Value?.none) }
                ForEach(options, id: \.self) { Text(label($0)).tag(Value?.some($0)) }
            }
            // The menu button insets its label. The row's own margin is enough.
            .labelsHidden().fixedSize().padding(.trailing, -12)
        }
        .padding(.vertical, 8).frame(minHeight: 58).modifier(PagePadding())
        .feedback("NotifyChoice", data: title)
    }
}

private struct NotificationSheet: View {
    let account: Account
    let room: Room
    let navigator: Navigator
    @State private var isBusy = false
    @Environment(\.theme) private var theme
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    var body: some View {
        SheetPage(title: "Notifications", navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                NotifyRows(room: room)
                SettingToggle(title: "Sound", isOn: room.state.preferences.notify.sound) { value in room.setNotify { $0.notify.sound = value } }
                SettingToggle(title: "On this \(UIDevice.current.localizedModel)", isOn: account.push.isOn, change: setDevice)
                    .disabled(isBusy)
            }
        }
        // Permission can change in Settings while the app waits behind it.
        .task(id: phase) { await account.push.refresh() }
        .feedback(self)
    }
    private func setDevice(_ next: Bool) {
        isBusy = true
        Task {
            defer { isBusy = false }
            guard next else { return account.push.turnOff() }
            let isAllowed = await account.push.turnOn(account.session?.spaces ?? [], api: account.api)
            // iOS asks only once. After a no, only its own settings can turn them on.
            if !isAllowed, let settings = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(settings) }
        }
    }
}
