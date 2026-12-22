import SwiftUI

/// Dates and times travel as the text they are at the place itself, `YYYY-MM-DD` and `HH:mm`. Pickers want a `Date`, which
/// stands for that day or time in this device's own time zone and goes no further than the picker.
extension Date {
    private static let calendar = Calendar(identifier: .gregorian)

    /// Noon, so no change of clocks moves it to another day.
    init?(day: String) {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let date = Self.calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12)) else { return nil }
        self = date
    }
    var day: String {
        let parts = Self.calendar.dateComponents([.year, .month, .day], from: self)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
    init?(time: String) {
        let parts = time.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2, let date = Self.calendar.date(bySettingHour: parts[0], minute: parts[1], second: 0, of: .now) else { return nil }
        self = date
    }
    var time: String {
        let parts = Self.calendar.dateComponents([.hour, .minute], from: self)
        return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }
    func adding(days: Int) -> Date { Self.calendar.date(byAdding: .day, value: days, to: self) ?? self }
}

struct DayField: View {
    let title: String
    @Binding var day: String
    var earliest: String?
    var body: some View {
        let value = Binding { Date(day: day) ?? .now } set: { day = $0.day }
        Group {
            if let earliest = earliest.flatMap(Date.init(day:)) { DatePicker(title, selection: value, in: earliest..., displayedComponents: .date) }
            else { DatePicker(title, selection: value, displayedComponents: .date) }
        }
        .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }
    }
}

/// A time that may be left open.
struct TimeField: View {
    let title: String
    @Binding var time: String?
    /// What the picker starts from.
    let suggestion: String
    @Environment(\.theme) private var theme
    var body: some View {
        HStack(spacing: 4) {
            if let time {
                DatePicker(title, selection: Binding { Date(time: time) ?? .now } set: { self.time = $0.time }, displayedComponents: .hourAndMinute)
                Button("Clear \(title)", systemImage: "xmark") { self.time = nil }
                    .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).frame(width: 44, height: 44, alignment: .trailing).contentShape(.rect)
            } else {
                Text(title).accessibilityHidden(true)
                Spacer(minLength: 0)
                Button("Add time") { time = suggestion }.foregroundStyle(theme.accent).frame(minHeight: 44).contentShape(.rect).accessibilityLabel("Add time, \(title)")
            }
        }
        .buttonStyle(.pressable)
        .frame(minHeight: 54).overlay(alignment: .bottom) { Hairline() }
        .animation(Motion.quick, value: time == nil)
    }
}
