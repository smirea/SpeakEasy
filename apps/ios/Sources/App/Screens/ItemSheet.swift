import Core
import Feedback
import SwiftUI

/// What a list says about something: its name, link, prices, place and note.
struct ItemSheet: View {
    let item: ListItem
    let room: Room
    let navigator: Navigator
    private struct Draft: Equatable {
        var name = "", href = "", price = "", perPerson = "", currency = "", place = "", note = ""
    }
    // The fields start from what is saved and then belong to the person typing.
    private let start: Draft
    @State private var draft: Draft
    @State private var isBusy = false
    @Environment(\.theme) private var theme

    init(item: ListItem, room: Room, navigator: Navigator) {
        (self.item, self.room, self.navigator) = (item, room, navigator)
        let preferred = room.preferred(.currency)
        start = Draft(name: item.name, href: item.href ?? "", price: Self.text(item.price), perPerson: Self.text(item.pricePerPerson),
                      currency: item.currency ?? (preferred.isEmpty ? "USD" : preferred), place: item.place ?? "", note: item.note ?? "")
        _draft = State(initialValue: start)
    }
    private static func text(_ price: Double?) -> String { price?.formatted(.number.grouping(.never)) ?? "" }
    private static func number(_ text: String) -> Double? { try? Double(text, format: .number) }
    private var isValid: Bool {
        !draft.name.trimmingCharacters(in: .whitespaces).isEmpty && [draft.price, draft.perPerson].allSatisfy { $0.isEmpty || Self.number($0).map { $0 >= 0 } == true }
    }

    var body: some View {
        SheetPage(title: "Edit \(item.name)", navigator: navigator) {
            VStack(alignment: .leading, spacing: 0) {
                field("Name", $draft.name, limit: 120)
                field("Link", $draft.href, limit: 4096, hint: "https://").keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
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
                TextField("Note", text: $draft.note, axis: .vertical).lineLimit(2...8).padding(.vertical, 16).overlay(alignment: .bottom) { Hairline() }
                    .onChange(of: draft.note) { if draft.note.count > 2000 { draft.note = String(draft.note.prefix(2000)) } }
                PrimaryButton(title: "Save", isDisabled: isBusy || !isValid || draft == start, action: save).padding(.top, 24)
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
        put("note", \.note)
        // A price has to say what it is in, and a new place leaves the old pin behind.
        if draft.currency != start.currency || patch["price"] != nil || patch["pricePerPerson"] != nil { patch["currency"] = .string(draft.currency) }
        if patch["place"] != nil { patch.merge(["mapsUrl": .null, "lat": .null, "lng": .null]) { $1 } }
        isBusy = true
        Task {
            if await room.updateLists(patch.merging(["op": "edit-item", "item": .string(item.id)]) { $1 }).value { navigator.sheet = nil }
            isBusy = false
        }
    }
}
