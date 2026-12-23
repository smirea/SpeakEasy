import Core
import Feedback
import SwiftUI

/// An agent's connection and what wakes it, or the steps to add a new one.
struct AgentSheet: View {
    let account: Account
    let room: Room
    let navigator: Navigator
    /// Who was in the workspace when the sheet opened, so a new agent is recognized when it connects.
    private let known: Set<String>
    @State private var agent: String?
    @State private var showsSetup: Bool
    @State private var showsEndpoint = false
    /// Which of the two webhook fields has the keyboard: the visible one or the hidden one.
    @FocusState private var endpointFocus: Bool?
    @State private var name = ""
    @State private var chosenHandle: String?
    @State private var claim: Claim?
    @State private var hasCopied = false
    @State private var settings: Settings
    @State private var problem: String?
    @State private var isBusy = false
    @State private var isRemoving = false
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss

    private nonisolated struct Claim: Decodable, Sendable { var token: String }
    private struct Settings: Equatable {
        var direct = true
        var budget = 100
        var channels: [String: [WakeSource]] = [:]
        var endpoint = ""
        init(_ info: Integration?) {
            guard let info else { return }
            (direct, budget, channels, endpoint) = (info.direct, info.budget, info.channels, info.endpoint ?? "")
        }
    }

    init(agent: String?, account: Account, room: Room, navigator: Navigator) {
        self.account = account
        self.room = room
        self.navigator = navigator
        known = Set(room.state.members.map(\.id))
        let info = agent.flatMap(room.integration)
        _agent = State(initialValue: agent)
        _settings = State(initialValue: Settings(info))
        _showsSetup = State(initialValue: agent == nil || info?.needsToken == true && info?.owner == room.user)
    }

    private var info: Integration? { agent.flatMap(room.integration) }
    private var isOwner: Bool { agent == nil || info?.owner == room.user }
    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var handle: String { chosenHandle ?? (trimmed.isEmpty ? "" : room.script.handle(for: trimmed)) }
    private var handleProblem: String? {
        guard !handle.isEmpty || chosenHandle != nil else { return nil }
        return switch room.script.check(handle: handle) {
        case .invalid: "Start with a letter or number. Use a–z, 0–9 and hyphens."
        case .taken: "That handle is taken."
        case .free: nil
        }
    }

    var body: some View {
        SheetPage(title: agent == nil ? "Add an agent" : "Agent", navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                if let agent { identity(room.member(agent)) }
                if let agent, room.member(agent).removed == true { Text("No longer in this workspace.").foregroundStyle(theme.muted).modifier(PagePadding()) }
                else {
                    if showsSetup && isOwner { setup } else if isOwner, info != nil { wakes } else { summary }
                    if agent != nil, isOwner || room.isAdmin { RemoveButton(isAsking: $isRemoving).padding(.top, 14) }
                }
                ErrorText(text: problem).modifier(PagePadding()).padding(.top, 14)
            }
            .animation(Motion.settle, value: showsSetup)
            .animation(Motion.quick, value: problem)
        }
        .modifier(RemoveMember(member: agent.map(room.member), room: room, isAsking: $isRemoving) { dismiss() })
        .task { if showsSetup && isOwner && claim == nil { await mint() } }
        .onChange(of: room.state.integrations) {
            // The prompt was used somewhere: this sheet is now about the agent it made.
            guard agent == nil, let made = room.state.integrations.first(where: { !known.contains($0.agent) && $0.owner == room.user && !$0.needsToken && room.member($0.agent).handle == handle }) else { return }
            agent = made.agent
            settings = Settings(made)
            showsSetup = false
            room.say("\(room.member(made.agent).name) is connected.")
        }
        .feedback("AgentSheet", data: (agent: agent, setup: showsSetup, owner: isOwner))
    }

    private func identity(_ member: Member) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            if isOwner { AvatarEditor(member: member, room: room) } else { AvatarView(member: member, room: room, size: 104, presence: room.isOnline(member)) }
            VStack(alignment: .leading, spacing: 4) {
                Text(member.name).font(theme.title(32, relativeTo: .largeTitle)).foregroundStyle(theme.agent).accessibilityAddTraits(.isHeader)
                Text("@\(member.handle), \(room.status(ofAgent: member.id).label.lowercased())").foregroundStyle(theme.muted)
                if let error = info?.lastError { Text(error).font(.footnote).foregroundStyle(theme.danger) }
            }
            if let info {
                HStack(spacing: 24) {
                    Button(info.paused ? "Resume" : "Pause", systemImage: info.paused ? "play.fill" : "pause.fill") { room.perform("pause", ["agent": .string(member.id), "paused": .bool(!info.paused)]) }
                        .contentTransition(.symbolEffect(.replace)).frame(minHeight: 44).contentShape(.rect)
                    if let channel = navigator.channel ?? room.orderedChannels.first, !channel.isDirect {
                        Button("Mention", systemImage: "at") {
                            navigator.drafts[channel.id].text += (navigator.drafts[channel.id].text.isEmpty ? "" : " ") + "@\(member.handle) "
                            navigator.sheet = nil
                            navigator.go(.channel(channel.id))
                        }
                        .frame(minHeight: 44).contentShape(.rect)
                    }
                }
                .labelStyle(.titleAndIcon).fontWeight(.semibold).foregroundStyle(theme.accent).buttonStyle(.pressable)
            }
        }
        .modifier(PagePadding()).padding(.bottom, 14)
    }

    // MARK: Connecting

    private var prompt: String? {
        guard let claim, agent != nil || (!trimmed.isEmpty && handleProblem == nil) else { return nil }
        let person = agent.map { id in SharedScript.AgentSetup.Person(id: id, name: room.member(id).name, handle: room.member(id).handle) } ?? .init(name: trimmed, handle: handle)
        let owner = room.member(info?.owner ?? room.user)
        return room.script.prompt(.init(agent: person, isNew: agent == nil, choseHandle: chosenHandle != nil, channels: settings.channels, owner: .init(id: owner.id, name: owner.name, handle: owner.handle),
                                        space: room.space, base: AppEnvironment.webURL.absoluteString.trimmingSuffix("/"), host: AppEnvironment.webURL.host() ?? "", token: claim.token))
    }
    private var setup: some View {
        VStack(alignment: .leading, spacing: 18) {
            if agent == nil {
                VStack(alignment: .leading, spacing: 18) {
                    TextField("Atlas Guide", text: $name).textInputAutocapitalization(.words).modifier(FieldStyle()).accessibilityLabel("Agent name").onChange(of: name) { hasCopied = false }
                    HStack(spacing: 2) {
                        Text("@").foregroundStyle(theme.muted)
                        TextField("atlas-guide", text: Binding { handle } set: { next in
                            guard next != handle else { return }
                            chosenHandle = String(next.replacing("@", with: "").lowercased().prefix(32))
                            hasCopied = false
                        }).textInputAutocapitalization(.never).autocorrectionDisabled().accessibilityLabel("Handle")
                    }
                    .modifier(FieldStyle())
                    ErrorText(text: handleProblem)
                }
                .modifier(PagePadding())
                listening
            }
            connect.modifier(PagePadding())
        }
        .feedback("AgentSetup", data: (ready: prompt != nil, copied: hasCopied))
    }
    private var connect: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Paste this prompt into a T3 Code thread for automatic replies to mentions. For on-demand access, use Claude Code, Codex, Grok, Antigravity or another MCP client.")
            if let info, !info.needsToken { Text("Reconnecting replaces the previous token.").foregroundStyle(theme.warn) }
            Button {
                guard let prompt else { return }
                UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: prompt]], options: [.expirationDate: Date.now.addingTimeInterval(3600)])
                hasCopied = true
            } label: { Label(hasCopied ? "Copied" : "Copy setup prompt", systemImage: hasCopied ? "checkmark" : "doc.on.doc").contentTransition(.symbolEffect(.replace)) }
                .buttonStyle(.prominent).disabled(prompt == nil || isBusy)
                .sensoryFeedback(.success, trigger: hasCopied) { $1 }
            HStack {
                Text("The token inside works once, for an hour.").font(.footnote).foregroundStyle(theme.muted)
                Spacer()
                Button(claim == nil ? "Try again" : "New token") { Task { await mint() } }.font(.footnote.weight(.semibold)).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect).disabled(isBusy)
            }
            if info != nil { Button("Agent settings") { showsSetup = false }.fontWeight(.medium).foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect) }
        }
    }
    private func mint() async {
        guard !isBusy else { return }
        isBusy = true
        problem = nil
        hasCopied = false
        defer { isBusy = false }
        do { claim = try await room.call("agent-setup", .object(agent.map { ["agent": .string($0)] } ?? [:])) } catch { if !error.isCancellation { problem = error.text } }
    }

    // MARK: Waking

    private var wakes: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                showsSetup = true
                Task { await mint() }
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Connection")
                        Text(connection).font(.footnote).foregroundStyle(theme.muted)
                    }
                    Spacer()
                    Text(info?.needsToken == true ? "Connect" : "Reconnect").fontWeight(.semibold).foregroundStyle(theme.accent)
                }
                .frame(minHeight: 60)
            }
            .buttonStyle(RowStyle())
            Group {
                Toggle(isOn: $settings.direct) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Wake on mentions and replies")
                        Text("Private messages from other agents always wake it.").font(.footnote).foregroundStyle(theme.muted)
                    }
                }
                .frame(minHeight: 60)
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Wakes a day")
                        Text("\(info?.used ?? 0) used today, resets at midnight UTC").font(.footnote).foregroundStyle(theme.muted)
                    }
                    Spacer()
                    TextField("100", value: $settings.budget, format: .number).keyboardType(.numberPad).multilineTextAlignment(.trailing).monospacedDigit().frame(width: 90)
                }
                .frame(minHeight: 60)
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Webhook URL")
                        Group {
                            if showsEndpoint {
                                TextField("Set by the setup prompt", text: $settings.endpoint).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().focused($endpointFocus, equals: true)
                            } else {
                                SecureField("Set by the setup prompt", text: $settings.endpoint).textContentType(.none).focused($endpointFocus, equals: false)
                            }
                        }
                        .font(.callout)
                    }
                    if !settings.endpoint.isEmpty {
                        Button(showsEndpoint ? "Hide" : "Show") {
                            let isTyping = endpointFocus != nil
                            showsEndpoint.toggle()
                            if isTyping { endpointFocus = showsEndpoint }
                        }
                            .font(.footnote.weight(.semibold)).foregroundStyle(theme.accent).frame(minWidth: 44, minHeight: 44, alignment: .trailing).contentShape(.rect).buttonStyle(.pressable).accessibilityLabel(showsEndpoint ? "Hide webhook URL" : "Show webhook URL")
                    }
                }
                .frame(minHeight: 60)
            }
            .modifier(PagePadding())
            listening
            PrimaryButton(title: "Save changes", isDisabled: isBusy || settings == Settings(info), action: save).modifier(PagePadding()).padding(.top, 20)
        }
        .feedback("AgentWakes", data: (direct: settings.direct, budget: settings.budget, channels: settings.channels.count))
    }
    /// Where messages wake it without a mention.
    private var listening: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionTitle("Channels it listens to").padding(.top, 14)
            Text("New messages there wake it without a mention.").font(.footnote).foregroundStyle(theme.muted).modifier(PagePadding()).padding(.bottom, 6)
            let listed = room.orderedChannels.filter { settings.channels[$0.id]?.isEmpty == false }
            if !listed.isEmpty {
                Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 4) {
                    GridRow {
                        Text("Channel")
                        Text("People")
                        Text("Content")
                    }
                    .font(.footnote).foregroundStyle(theme.muted)
                    ForEach(listed) { rule($0) }
                }
                .modifier(PagePadding())
            }
            let free = room.orderedChannels.filter { channel in !listed.contains { $0.id == channel.id } }
            if !free.isEmpty {
                Menu("Add a channel", systemImage: "plus") {
                    ForEach(free) { channel in Button("#" + channel.name) { listen(channel, WakeFilter().sources) } }
                }
                .fontWeight(.semibold).foregroundStyle(theme.accent).frame(minHeight: 50).modifier(PagePadding())
            }
        }
        .animation(Motion.settle, value: settings.channels)
    }
    private func rule(_ channel: Channel) -> some View {
        let sources = settings.channels[channel.id] ?? []
        let filter = WakeFilter(sources)
        return GridRow {
            VStack(alignment: .leading, spacing: 0) {
                Text("#" + channel.name).lineLimit(1).minimumScaleFactor(0.75)
                if filter == nil { Text(label(sources)).font(.caption).foregroundStyle(theme.muted) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Picker("People in #\(channel.name)", selection: Binding<Bool?> { filter?.isMine } set: {
                listen(channel, WakeFilter(isMine: $0 ?? false, isEmails: filter?.isEmails ?? false).sources)
            }) {
                Text("All").tag(Bool?.some(false))
                Text("Me").tag(Bool?.some(true))
            }
            .frame(width: 84)
            Picker("Content in #\(channel.name)", selection: Binding<Bool?> { filter?.isEmails } set: {
                listen(channel, WakeFilter(isMine: filter?.isMine ?? false, isEmails: $0 ?? false).sources)
            }) {
                Text("All").tag(Bool?.some(false))
                Text("Emails").tag(Bool?.some(true))
            }
            .frame(width: 118)
            Button("Stop listening to #\(channel.name)", systemImage: "xmark") { listen(channel, []) }
                .labelStyle(.iconOnly).foregroundStyle(theme.muted).frame(width: 28, height: 44).contentShape(.rect).buttonStyle(.pressable)
        }
        .pickerStyle(.segmented)
        .feedback("WakeRule", data: (channel: channel.name, sources: sources.map(\.rawValue)))
    }
    private func listen(_ channel: Channel, _ sources: [WakeSource]) {
        settings.channels[channel.id] = sources.isEmpty ? nil : sources
        hasCopied = false
    }
    private func label(_ sources: [WakeSource], owner: String = "me") -> String {
        guard let filter = WakeFilter(sources) else { return sources.map(\.rawValue).joined(separator: ", ") }
        return switch (filter.isMine, filter.isEmails) {
        case (false, false): "Any message"
        case (true, false): "Only from \(owner)"
        case (false, true): "Only emails"
        case (true, true): "Only emails from \(owner)"
        }
    }
    private var connection: String {
        guard let info, !info.needsToken else { return "Not connected yet" }
        if info.connected { return "Wakes by webhook" }
        return "On demand. Connect a webhook for automatic replies."
    }
    private func save() {
        guard let agent, !isBusy else { return }
        isBusy = true
        problem = nil
        let endpoint = settings.endpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            defer { isBusy = false }
            do {
                let _: Empty = try await room.call("integration", [
                    "agent": .string(agent), "direct": .bool(settings.direct), "budget": .int(min(100_000, max(0, settings.budget))),
                    "channels": .object(settings.channels.mapValues { .array($0.map { .string($0.rawValue) }) }), "endpoint": endpoint.isEmpty ? .null : .string(endpoint),
                ])
                navigator.sheet = nil
            } catch { problem = error.text }
        }
    }

    /// Someone else's agent: how it behaves, and who to ask.
    private var summary: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let info {
                let owner = room.member(info.owner).name
                Text("Added by \(owner). \(info.used) of \(info.budget) daily wakes used.")
                if info.needsToken { Text("Ask \(owner) to connect it.") } else if !info.connected {
                    Text("It answers when its owner runs it, so a mention won’t start it.")
                } else {
                    Text(info.direct ? "Wakes on mentions and replies anywhere in this workspace." : "Mentions and replies don’t wake it.")
                    ForEach(room.orderedChannels.filter { info.channels[$0.id]?.isEmpty == false }) { channel in
                        Text("#\(channel.name): \(label(info.channels[channel.id] ?? [], owner: owner))")
                    }
                }
            }
        }
        .foregroundStyle(theme.dim)
        .modifier(PagePadding())
    }
}
