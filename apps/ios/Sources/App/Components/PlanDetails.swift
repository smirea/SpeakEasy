import Core
import Feedback
import SwiftUI

/// One time something is on the itinerary: when, by the clock there, whether it is booked and what to know.
struct PlanDetails: View {
    let plan: ItemView.Planned
    let item: ListItem
    let room: Room
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if plan.ends.count == 2 {
                HStack(alignment: .center, spacing: 14) {
                    end(plan.ends[0])
                    Image(systemName: "arrow.right").foregroundStyle(theme.muted).accessibilityHidden(true)
                    end(plan.ends[1])
                    Spacer(minLength: 0)
                }
            } else {
                Text([plan.day, plan.time].filter { !$0.isEmpty }.joined(separator: "  ")).font(.title3.weight(.semibold)).monospacedDigit()
            }
            if let note = plan.note { Text(note).font(.subheadline).foregroundStyle(theme.muted) }
            if !plan.warnings.isEmpty {
                HStack(spacing: 4) {
                    Text(plan.warnings.joined(separator: "\n")).foregroundStyle(theme.warn)
                    Button("Fine, hide this", systemImage: "checkmark") { withAnimation(Motion.quick) { room.allow(item.id, plan: plan.plan, plan.unsure) } }.labelStyle(.iconOnly).fontWeight(.semibold).foregroundStyle(theme.accent).frame(width: 38, height: 36).contentShape(.rect).buttonStyle(.pressable)
                }
                .font(.subheadline)
            }
            state
            if let info = plan.info { RichText(blocks: info, room: room, scope: plan.plan) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .modifier(PagePadding())
        .feedback("PlanDetails", data: (text: plan.text, confirmed: plan.confirmed))
    }
    private func end(_ end: ItemView.End) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            if !end.label.isEmpty { Text(end.label).font(.footnote).foregroundStyle(theme.muted) }
            Text("\(end.time ?? end.date)\(Text(end.time != nil ? end.zone.map { " \($0)" } ?? "" : "").font(.footnote).foregroundStyle(theme.muted))").font(.title3.weight(.semibold)).monospacedDigit()
            if end.time != nil { Text(end.date).font(.subheadline).foregroundStyle(theme.dim) }
        }
    }
    private var state: some View {
        HStack(spacing: 16) {
            if plan.confirmed { Label("Booked", systemImage: "checkmark").labelStyle(.titleAndIcon).fontWeight(.medium).foregroundStyle(theme.accent).fixedSize() } else {
                Button { room.updateLists(["op": "edit-plan", "plan": .string(plan.plan), "confirmed": true]) } label: {
                    Text("Planned  \(Text("Mark as booked").fontWeight(.semibold).foregroundStyle(theme.accent))").foregroundStyle(theme.muted).fixedSize().frame(minHeight: 40).contentShape(.rect)
                }
            }
            if let ref = plan.ref { BookingNumber(ref: ref, room: room) }
            Spacer(minLength: 0)
            NavigationLink(value: Navigator.Sheet.plan(item: item.id, plan: plan.plan, date: nil)) {
                Label("Change", systemImage: "pencil").labelStyle(.titleAndIcon).foregroundStyle(theme.dim).fixedSize().frame(minHeight: 40).contentShape(.rect)
            }
        }
        .font(.subheadline).buttonStyle(.pressable)
        .sensoryFeedback(.success, trigger: plan.confirmed) { $1 }
    }
}

/// The number to show at the door. Tapping it copies it.
struct BookingNumber: View {
    let ref: String
    let room: Room
    @Environment(\.theme) private var theme
    var body: some View {
        Button { UIPasteboard.general.string = ref; room.say("Copied the booking number") } label: {
            HStack(spacing: 6) {
                Text(ref).fontWeight(.semibold).monospacedDigit().lineLimit(1).truncationMode(.middle)
                Image(systemName: "doc.on.doc").font(.caption).foregroundStyle(theme.muted).accessibilityHidden(true)
            }
            .foregroundStyle(theme.ink).frame(minHeight: 40).contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("Booking \(ref)")
        .feedback(self)
    }
}

/// Which time zone something starts or ends in. The place decides until someone picks one.
struct ZoneField: View {
    let title: String
    @Binding var zone: String?
    /// The zone it has by itself.
    let own: String?
    let day: Date
    @Environment(\.theme) private var theme
    var body: some View {
        NavigationLink { ZoneList(zone: $zone, own: own, day: day) } label: {
            HStack(spacing: 6) {
                Text(title).foregroundStyle(theme.ink)
                Spacer(minLength: 0)
                Text((zone ?? own).map { "\(ZoneList.city($0)) time" } ?? "Local time").foregroundStyle(zone == nil ? theme.muted : theme.accent)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).accessibilityHidden(true)
            }
            .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }.contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .feedback("ZoneField", data: zone)
    }
}
private struct ZoneList: View {
    @Binding var zone: String?
    let own: String?
    let day: Date
    @State private var search = ""
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    private static let all = TimeZone.knownTimeZoneIdentifiers.sorted { city($0) < city($1) }
    static func city(_ zone: String) -> String { (zone.split(separator: "/").last.map(String.init) ?? zone).replacing("_", with: " ") }
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                if search.isEmpty { row(own.map { "\(Self.city($0)) time, from its place" } ?? "Local time", nil) }
                ForEach(Self.all.filter { search.isEmpty || $0.replacing("_", with: " ").localizedCaseInsensitiveContains(search) }, id: \.self) { row(Self.city($0), $0) }
            }
        }
        .searchable(text: $search, prompt: "City")
        .background(theme.surface)
        .modifier(SpokenTitle("Time zone"))
        .feedback(self)
    }
    private func row(_ title: String, _ value: String?) -> some View {
        Button { zone = value; dismiss() } label: {
            HStack {
                Text(title).foregroundStyle(theme.ink)
                Spacer(minLength: 0)
                if let value { Text(TimeZone(identifier: value)?.abbreviation(for: day) ?? "").font(.subheadline).foregroundStyle(theme.muted).monospacedDigit() }
                if zone == value { Image(systemName: "checkmark").foregroundStyle(theme.accent) }
            }
        }
        .buttonStyle(RowStyle())
    }
}
