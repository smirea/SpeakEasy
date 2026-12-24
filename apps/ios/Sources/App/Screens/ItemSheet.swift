import Core
import Feedback
import SwiftUI

/// What a list says about something, to change: its name, link, prices, place, description and note.
struct ItemSheet: View {
    let item: ListItem
    let room: Room
    let navigator: Navigator
    private struct Draft: Equatable {
        var list = "", name = "", href = "", price = "", perPerson = "", currency = "", place = "", compactDescription = "", summary = "", note = ""
    }
    // The fields start from what is saved and then belong to the person typing. Only what they changed since is sent.
    @State private var start: Draft
    @State private var draft: Draft
    @State private var isBusy = false
    @State private var isMerging = false
    @State private var mergeTarget = ""
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme

    init(item: ListItem, room: Room, navigator: Navigator) {
        (self.item, self.room, self.navigator) = (item, room, navigator)
        let preferred = room.preferred(.currency)
        let currentList = room.trip?.item(item.id)?.list?.id ?? ""
        let start = Draft(list: currentList, name: item.name, href: item.href ?? "", price: Self.text(item.price), perPerson: Self.text(item.pricePerPerson),
                      currency: item.currency ?? (preferred.isEmpty ? "USD" : preferred), place: item.place ?? "",
                      compactDescription: item.compactDescription ?? "", summary: item.summary ?? "", note: item.note ?? "")
        (_start, _draft) = (State(initialValue: start), State(initialValue: start))
    }
    private static func text(_ price: Double?) -> String { price?.formatted(.number.grouping(.never)) ?? "" }
    private static func number(_ text: String) -> Double? { try? Double(text, format: .number) }
    private var isValid: Bool {
        !draft.name.trimmingCharacters(in: .whitespaces).isEmpty && [draft.price, draft.perPerson].allSatisfy { $0.isEmpty || Self.number($0).map { $0 >= 0 } == true }
    }
    private var mergeChoices: [(id: String, label: String)] {
        let lists = room.trip?.lists ?? []
        let same = lists.filter { $0.id == start.list }.flatMap { $0.items.filter { $0.id != item.id }.map { ($0.id, $0.name) } }
        let other = lists.filter { $0.id != start.list }.flatMap { list in list.items.filter { $0.id != item.id }.map { ($0.id, "\(list.name) · \($0.name)") } }
        return same + other
    }

    var body: some View {
        SheetPage(title: "Edit \(item.name)", navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                field("Name", $draft.name, limit: 120)
                if let lists = room.trip?.lists, lists.count > 1 || (start.list.isEmpty && !lists.isEmpty) {
                    HStack {
                        Text("List").foregroundStyle(theme.muted).accessibilityHidden(true)
                        Spacer(minLength: 0)
                        Picker("List", selection: $draft.list) {
                            if start.list.isEmpty { Text("Itinerary only").tag("") }
                            ForEach(lists) { Text($0.name).tag($0.id) }
                        }
                        .padding(.trailing, -12)
                    }
                    .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }
                }
                field("Link", $draft.href, limit: 2048, hint: "https://").keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                field("Total price", $draft.price, limit: 14).keyboardType(.decimalPad)
                field("Per person", $draft.perPerson, limit: 14).keyboardType(.decimalPad)
                HStack {
                    Text("Currency").foregroundStyle(theme.muted).accessibilityHidden(true)
                    Spacer(minLength: 0)
                    Picker("Currency", selection: $draft.currency) {
                        let codes = room.lists?.currencies ?? []
                        ForEach(codes.contains(start.currency) ? codes : [start.currency] + codes, id: \.self) { Text($0).tag($0) }
                    }
                    .padding(.trailing, -12)
                }
                .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }
                field("Place", $draft.place, limit: 120, hint: "Neighborhood or address")
                field("Short line for cards", $draft.compactDescription, limit: 120, hint: "One short line")
                words("Description", $draft.summary, limit: 400)
                words("Note", $draft.note, limit: 500)
                PrimaryButton(title: "Save", isDisabled: isBusy || !isValid || draft == start, action: save).padding(.top, 24)
                let choices = mergeChoices
                if !choices.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Button { withAnimation(Motion.settle) { isMerging.toggle() } } label: {
                            HStack(spacing: 8) {
                                Image(systemName: "arrow.triangle.merge").font(.footnote).foregroundStyle(theme.muted).accessibilityHidden(true)
                                Text("Merge duplicate into another item…").font(.subheadline).foregroundStyle(theme.muted)
                                Spacer(minLength: 0)
                            }
                            .frame(minHeight: 44).contentShape(.rect)
                        }
                        .buttonStyle(.pressable)
                        if isMerging {
                            HStack(spacing: 12) {
                                Picker("Surviving item", selection: $mergeTarget) {
                                    Text("Choose item…").tag("")
                                    ForEach(choices, id: \.id) { Text($0.label).tag($0.id) }
                                }
                                .labelsHidden()
                                Spacer(minLength: 0)
                                Button("Merge", action: merge).font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent)
                                    .disabled(isBusy || mergeTarget.isEmpty)
                            }
                            .padding(.bottom, 6)
                        }
                    }
                    .padding(.top, 16)
                }
            }
            .modifier(PagePadding())
            ItemHistory(item: item, room: room).padding(.top, 24)
        }
        .feedback(self)
    }
    private func field(_ title: String, _ text: Binding<String>, limit: Int, hint: String = "") -> some View {
        HStack(spacing: 14) {
            Text(title).foregroundStyle(theme.muted).accessibilityHidden(true)
            TextField(title, text: text, prompt: Text(hint)).multilineTextAlignment(.trailing).frame(maxHeight: .infinity)
                .onChange(of: text.wrappedValue) { if text.wrappedValue.count > limit { text.wrappedValue = String(text.wrappedValue.prefix(limit)) } }
        }
        .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }
    }
    private func words(_ title: String, _ text: Binding<String>, limit: Int) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).foregroundStyle(theme.muted).accessibilityHidden(true)
            TextField(title, text: text, prompt: Text(""), axis: .vertical).lineLimit(1...8)
                .onChange(of: text.wrappedValue) { if text.wrappedValue.count > limit { text.wrappedValue = String(text.wrappedValue.prefix(limit)) } }
        }
        .padding(.vertical, 16).overlay(alignment: .bottom) { Hairline() }
    }
    private func save() {
        guard !isBusy else { return }
        var patch: [String: JSON] = [:]
        func put(_ name: String, _ field: KeyPath<Draft, String>, _ value: (String) -> JSON = JSON.string) {
            let text = draft[keyPath: field].trimmingCharacters(in: .whitespacesAndNewlines)
            if text != start[keyPath: field] { patch[name] = text.isEmpty ? .null : value(text) }
        }
        put("name", \.name)
        put("href", \.href)
        put("price", \.price) { Self.number($0).map(JSON.double) ?? .null }
        put("pricePerPerson", \.perPerson) { Self.number($0).map(JSON.double) ?? .null }
        put("place", \.place)
        put("compactDescription", \.compactDescription)
        put("summary", \.summary)
        put("note", \.note)
        // A price has to say what it is in, and a new place leaves the old pin behind.
        if draft.currency != start.currency || patch["price"] != nil || patch["pricePerPerson"] != nil { patch["currency"] = .string(draft.currency) }
        if patch["place"] != nil { patch.merge(["mapsUrl": .null, "lat": .null, "lng": .null]) { $1 } }
        var ops: [[String: JSON]] = []
        if !patch.isEmpty { ops.append(patch.merging(["op": "edit-item", "item": .string(item.id)]) { $1 }) }
        if !draft.list.isEmpty, draft.list != start.list { ops.append(["op": "move-item", "item": .string(item.id), "list": .string(draft.list)]) }
        guard !ops.isEmpty else { return dismiss() }
        isBusy = true
        Task {
            if await room.updateLists(ops).value { dismiss() }
            isBusy = false
        }
    }
    private func merge() {
        guard !isBusy, !mergeTarget.isEmpty else { return }
        isBusy = true
        Task {
            if await room.updateLists(["op": "merge-items", "from": .string(item.id), "into": .string(mergeTarget)]).value { navigator.sheet = nil }
            isBusy = false
        }
    }
}
