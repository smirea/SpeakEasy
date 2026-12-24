import Charts
import Core
import Feedback
import SwiftUI

/// Numbers side by side as bars, or a change over time as lines. Series keep a fixed order of colors, and words stay in ink.
struct ChartBlock: View {
    let chart: LiveDocument.Chart
    @State private var near: Int?
    @Environment(\.theme) private var theme

    private struct Mark: Identifiable {
        var series: Int
        var label: Int
        var value: Double
        /// Starts again after a gap, so no line crosses one.
        var run: Int
        var id: String { "\(series) \(label)" }
    }
    private var marks: [Mark] {
        chart.series.enumerated().flatMap { series, one in
            var run = 0
            return one.values.enumerated().compactMap { label, value -> Mark? in
                guard let value else { run += 1; return nil }
                return Mark(series: series, label: label, value: value, run: run)
            }
        }
    }
    private func color(_ series: Int) -> Color { theme.series(series, of: chart.series.count) }
    private var range: ClosedRange<Double> {
        let low = chart.ticks.first?.value ?? 0, high = chart.ticks.last?.value ?? 1
        return low...max(high, low + .ulpOfOne)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            legend
            if !chart.labels.isEmpty { if chart.shape == "line" { lines } else { bars } }
        }
        .modifier(PagePadding())
        .feedback("Chart", data: (shape: chart.shape, labels: chart.labels.count, series: chart.series.map(\.name)))
    }

    /// Which color is what, from two series on. A single one is only named.
    @ViewBuilder private var legend: some View {
        if chart.series.count > 1 {
            FlowLayout(spacing: 16) {
                ForEach(chart.series.indices, id: \.self) { index in
                    HStack(spacing: 7) {
                        Rectangle().fill(color(index)).frame(width: 10, height: 10).accessibilityHidden(true)
                        Text(chart.series[index].name)
                    }
                }
            }
            .font(.subheadline).foregroundStyle(theme.dim)
        } else if let name = chart.series.first?.name, !name.isEmpty { Text(name).font(.subheadline).foregroundStyle(theme.dim) }
    }

    private var bars: some View {
        let count = chart.series.count, thickness = count > 1 ? 15.0 : 22.0
        return VStack(alignment: .leading, spacing: count > 1 ? 14 : 10) {
            ForEach(chart.labels.indices, id: \.self) { label in
                VStack(alignment: .leading, spacing: 4) {
                    Text(chart.labels[label]).font(.subheadline)
                    Chart {
                        ForEach(chart.series.indices, id: \.self) { series in
                            let value = chart.series[series].values[label], text = chart.series[series].texts[label]
                            BarMark(x: .value("Value", value ?? 0), y: .value("Series", "\(series)"), height: .fixed(thickness))
                                .foregroundStyle(color(series))
                                .cornerRadius(0)
                                .annotation(position: .trailing, alignment: .leading, spacing: 6, overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) {
                                    Text(text.isEmpty ? "–" : text).font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(theme.ink)
                                }
                                .accessibilityLabel(count > 1 ? "\(chart.labels[label]), \(chart.series[series].name)" : chart.labels[label])
                                .accessibilityValue(text.isEmpty ? "no value" : text)
                        }
                    }
                    // Leaves the longest bar room for its number.
                    .chartXScale(domain: range.lowerBound...(range.lowerBound + (range.upperBound - range.lowerBound) * 1.24))
                    .chartYScale(domain: chart.series.indices.map { "\($0)" })
                    .chartXAxis(.hidden).chartYAxis(.hidden).chartLegend(.hidden)
                    .frame(height: (thickness + 5) * Double(count))
                }
            }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Chart")
    }

    private var lines: some View {
        let marks = marks, last = max(0, chart.labels.count - 1)
        return Chart {
            ForEach(marks) { mark in
                LineMark(x: .value("Label", mark.label), y: .value("Value", mark.value), series: .value("Series", "\(mark.series) \(mark.run)"))
                    .foregroundStyle(color(mark.series)).lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                if chart.labels.count < 8 || near == mark.label {
                    PointMark(x: .value("Label", mark.label), y: .value("Value", mark.value)).foregroundStyle(color(mark.series)).symbolSize(near == mark.label ? 90 : 42)
                        .accessibilityLabel(chart.labels[mark.label]).accessibilityValue(chart.series[mark.series].texts[mark.label])
                }
            }
            if let near, near <= last {
                RuleMark(x: .value("Label", near)).foregroundStyle(theme.edge).lineStyle(StrokeStyle(lineWidth: 1)).zIndex(-1)
                    .annotation(position: .top, spacing: 4, overflowResolution: .init(x: .fit(to: .chart), y: .disabled)) { values(near) }
            }
        }
        .chartXScale(domain: 0...max(1, last), range: .plotDimension(startPadding: 8, endPadding: 12))
        .chartYScale(domain: range)
        .chartXAxis {
            AxisMarks(values: labels(last)) { value in
                AxisValueLabel(anchor: value.as(Int.self) == 0 ? .topLeading : value.as(Int.self) == last ? .topTrailing : .top) {
                    if let index = value.as(Int.self) { Text(chart.labels[index]).font(.caption).foregroundStyle(theme.muted) }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: chart.ticks.map(\.value)) { value in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 1)).foregroundStyle(theme.line)
                AxisValueLabel { if value.index < chart.ticks.count { Text(chart.ticks[value.index].text).font(.caption).monospacedDigit().foregroundStyle(theme.muted) } }
            }
        }
        .chartLegend(.hidden)
        .chartGesture { proxy in
            SpatialTapGesture().onEnded { tap in
                guard let at = proxy.value(atX: tap.location.x, as: Double.self) else { return }
                let next = min(last, max(0, Int(at.rounded())))
                withAnimation(Motion.quick) { near = near == next ? nil : next }
            }
        }
        // Room above the lines for what a tap shows.
        .padding(.top, 30)
        .frame(height: 268)
        .sensoryFeedback(.selection, trigger: near)
        .onChange(of: chart.labels) { near = nil }
        .accessibilityLabel("Chart")
    }
    /// Only as many labels as fit without touching.
    private func labels(_ last: Int) -> [Int] {
        let longest = Double(chart.labels.map(\.count).max() ?? 1), fits = max(2, Int(320 / (longest * 7 + 16)))
        let every = max(1, Int((Double(chart.labels.count) / Double(fits)).rounded(.up)))
        return Array(stride(from: 0, through: last, by: every))
    }
    private func values(_ label: Int) -> some View {
        HStack(spacing: 10) {
            Text(chart.labels[label]).foregroundStyle(theme.muted)
            ForEach(chart.series.indices, id: \.self) { series in
                HStack(spacing: 5) {
                    if chart.series.count > 1 { Rectangle().fill(color(series)).frame(width: 8, height: 8) }
                    Text(chart.series[series].texts[label].isEmpty ? "–" : chart.series[series].texts[label]).fontWeight(.semibold).monospacedDigit().foregroundStyle(theme.ink)
                }
            }
        }
        .font(.subheadline).lineLimit(1).fixedSize().padding(.vertical, 4).background(theme.surface, ignoresSafeAreaEdges: [])
    }
}
