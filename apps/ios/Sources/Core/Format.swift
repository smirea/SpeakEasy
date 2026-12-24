import Foundation

public enum Format {
    public static func day(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return "Today" }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) { return "Yesterday" }
        let sameYear = calendar.isDate(date, equalTo: now, toGranularity: .year)
        return date.formatted(sameYear ? .dateTime.month(.wide).day() : .dateTime.month(.wide).day().year())
    }

    public static func time(_ date: Date, format: String? = nil) -> String {
        switch format {
        case "24h":
            date.formatted(Date.VerbatimFormatStyle(
                format: "\(hour: .twoDigits(clock: .twentyFourHour, hourCycle: .zeroBased)):\(minute: .twoDigits)",
                timeZone: .current,
                calendar: .current
            ))
        case "12h":
            date.formatted(Date.VerbatimFormatStyle(
                format: "\(hour: .defaultDigits(clock: .twelveHour, hourCycle: .oneBased)):\(minute: .twoDigits) \(dayPeriod: .standard(.abbreviated))",
                locale: Locale(identifier: "en_US"),
                timeZone: .current,
                calendar: .current
            ))
        default:
            date.formatted(.dateTime.hour().minute())
        }
    }

    public static func dayTime(_ date: Date, format: String? = nil) -> String {
        switch format {
        case "24h", "12h": "\(date.formatted(.dateTime.month().day())), \(time(date, format: format))"
        default: date.formatted(.dateTime.month().day().hour().minute())
        }
    }

    public static func size(_ bytes: Int) -> String {
        Int64(bytes).formatted(.byteCount(style: .file))
    }

    /// `0:07`, `12:30` or `1:02:09`.
    public static func elapsed(milliseconds: Double) -> String {
        let seconds = max(0, Int(milliseconds / 1000))
        let pad = { (n: Int) in n < 10 ? "0\(n)" : "\(n)" }
        let minutes = seconds / 60
        return minutes >= 60 ? "\(minutes / 60):\(pad(minutes % 60)):\(pad(seconds % 60))" : "\(minutes):\(pad(seconds % 60))"
    }
}

extension String {
    /// Every time in it takes the room of a two-digit hour, so in a column the 9 of 9:31 stands under the 0 of 10:45. It needs `monospacedDigit`.
    public var alignedClocks: String { replacing(/\b\d:\d\d/) { "\u{2007}\($0.output)" } }
}
