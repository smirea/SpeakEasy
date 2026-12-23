import Core
import Feedback
import SwiftUI

/// The words of a message or page, as the web app shows them.
struct RichText: View {
    let blocks: [Core.Block]
    let room: Room
    var isArticle = false
    /// What remembers its folded notes: the page or message this is part of.
    var scope = ""
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: isArticle ? 16 : 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { index, block in
                view(block, isFirst: index == 0)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func view(_ block: Core.Block, isFirst: Bool) -> some View {
        switch block.kind {
        case .paragraph where pictures(block) != nil:
            ForEach(pictures(block) ?? [], id: \.self) { url in
                MarkdownImage(url: url, label: block.inline?.first { $0.kind == .image }?.text ?? "Image")
            }
        case .paragraph:
            InlineText(items: block.inline ?? [], room: room).lineSpacing(isArticle ? 5 : 3)
        case .heading:
            let level = block.level ?? 3
            InlineText(items: block.inline ?? [], room: room, font: heading(level), weight: .bold)
                .padding(.top, isFirst ? 0 : isArticle ? 14 : 4)
                .accessibilityAddTraits(.isHeader)
        case .code:
            CodeBlock(text: block.text ?? "")
        case .quote:
            RichText(blocks: block.blocks ?? [], room: room, scope: scope)
                .foregroundStyle(theme.dim)
                .padding(.leading, 15)
                .overlay(alignment: .leading) { Rectangle().fill(theme.accent.opacity(0.7)).frame(width: 2) }
        case .callout: Callout(block: block, room: room, isArticle: isArticle, scope: scope)
        case .numbers: KeyNumbers(numbers: block.numbers ?? [], room: room)
        case .list:
            VStack(alignment: .leading, spacing: isArticle ? 9 : 6) {
                ForEach(Array((block.items ?? []).enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        marker(item, number: block.start.map { $0 + index })
                        RichText(blocks: item.blocks, room: room, scope: scope)
                    }
                }
            }
        case .table:
            table(block)
        case .rule:
            Rectangle().fill(theme.line).frame(height: 1).padding(.vertical, isArticle ? 10 : 4).accessibilityHidden(true)
        }
    }
    /// The pictures of a paragraph that holds nothing else.
    private func pictures(_ block: Core.Block) -> [URL]? {
        let items = (block.inline ?? []).filter { $0.kind != .text || !$0.text.allSatisfy(\.isWhitespace) }
        guard !items.isEmpty, items.allSatisfy({ $0.kind == .image }) else { return nil }
        let urls = items.compactMap { $0.href.flatMap(URL.init) }.filter { $0.scheme == "https" }
        return urls.isEmpty ? nil : urls
    }
    private func heading(_ level: Int) -> UIFont.TextStyle {
        if isArticle { return level == 1 ? .title1 : level == 2 ? .title2 : level == 3 ? .title3 : .headline }
        return level == 1 ? .title3 : .headline
    }

    @ViewBuilder private func marker(_ item: Core.Block.Item, number: Int?) -> some View {
        if let checked = item.checked {
            Image(systemName: checked ? "checkmark.circle.fill" : "circle").font(.subheadline)
                .foregroundStyle(checked ? theme.accent : theme.muted).accessibilityLabel(checked ? "Done" : "Not done")
        } else if let number {
            Text("\(number).").monospacedDigit().foregroundStyle(theme.muted)
        } else {
            Text("•").foregroundStyle(theme.accent).accessibilityHidden(true)
        }
    }

    private func table(_ block: Core.Block) -> some View {
        ScrollView(.horizontal) {
            Grid(alignment: .topLeading, horizontalSpacing: 22, verticalSpacing: 0) {
                ForEach(Array((block.rows ?? []).enumerated()), id: \.offset) { index, row in
                    GridRow {
                        ForEach(Array(row.enumerated()), id: \.offset) { column, cell in
                            InlineText(items: cell, room: room, font: .subheadline, weight: index == 0 ? .semibold : nil)
                                .foregroundStyle(index == 0 ? theme.dim : theme.ink)
                                .frame(maxWidth: 260, alignment: alignment(block.align, column))
                                .fixedSize(horizontal: false, vertical: true)
                                .gridColumnAlignment(alignment(block.align, column).horizontal)
                                .padding(.vertical, 9)
                        }
                    }
                    if index < (block.rows?.count ?? 0) - 1 { Rectangle().fill(theme.line).frame(height: 1).gridCellUnsizedAxes(.horizontal) }
                }
            }
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .feedback("Table", data: block.rows?.count)
    }
    private func alignment(_ align: [String?]?, _ column: Int) -> Alignment {
        guard let align, column < align.count else { return .leading }
        return align[column] == "right" ? .trailing : align[column] == "center" ? .center : .leading
    }
}

/// Something that stands out from the text around it. One that folds stays the way the person left it.
private struct Callout: View {
    let block: Core.Block
    let room: Room
    let isArticle: Bool
    let scope: String
    @Environment(\.theme) private var theme

    private var isUrgent: Bool { ["important", "warning", "caution"].contains(block.tone) }
    private var key: String { "\(scope):\(block.title ?? "")" }
    private var isOpen: Bool { block.folds != true || room.isNoteOpen(key, default: block.open == true) }

    var body: some View {
        let inside = block.blocks ?? []
        VStack(alignment: .leading, spacing: 6) {
            if block.folds == true {
                Button { withAnimation(Motion.settle) { room.toggleNote(key, default: block.open == true) } } label: {
                    HStack(spacing: 12) {
                        title
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(theme.muted).rotationEffect(.degrees(isOpen ? 180 : 0)).accessibilityHidden(true)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .accessibilityValue(isOpen ? "Open" : "Folded")
            } else if block.inline?.isEmpty == false { title }
            if isOpen, !inside.isEmpty { RichText(blocks: inside, room: room, isArticle: isArticle, scope: scope).transition(.opacity) }
        }
        .padding(.leading, isUrgent ? 14 : 0).padding(.vertical, isUrgent ? 3 : 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .leading) { if isUrgent { Rectangle().fill(theme.warn).frame(width: 2) } }
        .overlay(alignment: .top) { if !isUrgent { Hairline() } }
        .overlay(alignment: .bottom) { if !isUrgent { Hairline() } }
        .feedback("Callout", data: block.title)
    }
    private var title: some View {
        InlineText(items: block.inline ?? [], room: room, weight: .semibold).foregroundStyle(isUrgent ? theme.warn : theme.ink)
    }
}

/// One row of facts, large over what each one is.
private struct KeyNumbers: View {
    let numbers: [Core.Block.Number]
    let room: Room
    @Environment(\.theme) private var theme

    var body: some View {
        // All side by side where they fit, or else in even rows.
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 0) { ForEach(numbers.indices, id: \.self) { number($0, isFirst: $0 == 0).fixedSize().frame(maxWidth: .infinity, alignment: .leading) } }
            let columns = numbers.count == 4 ? 2 : 3
            Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 16) {
                ForEach(Array(stride(from: 0, to: numbers.count, by: columns)), id: \.self) { from in
                    GridRow { ForEach(from..<min(from + columns, numbers.count), id: \.self) { number($0, isFirst: $0 == from).frame(maxWidth: .infinity, alignment: .leading) } }
                }
            }
        }
        .padding(.vertical, 4)
        .feedback("KeyNumbers", data: numbers.count)
    }
    private func number(_ index: Int, isFirst: Bool) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            InlineText(items: numbers[index].value, room: room, font: .title2, weight: .semibold).monospacedDigit()
            InlineText(items: numbers[index].label, room: room, font: .footnote).foregroundStyle(theme.muted)
        }
        .padding(.leading, isFirst ? 0 : 16).padding(.trailing, 16)
        .overlay(alignment: .leading) { if !isFirst { Rectangle().fill(theme.line).frame(width: 1) } }
    }
}

private struct CodeBlock: View {
    let text: String
    @Environment(\.theme) private var theme
    @State private var copied = false
    var body: some View {
        ScrollView(.horizontal) {
            Text(text).font(.system(.footnote, design: .monospaced)).lineSpacing(3).padding(14).padding(.trailing, 30)
        }
        .scrollIndicators(.hidden)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.soft)
        .overlay(alignment: .topTrailing) {
            Button("Copy code", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = text
                copied = true
            }
            .labelStyle(.iconOnly).font(.footnote).foregroundStyle(theme.muted).frame(width: 40, height: 40).contentShape(.rect)
            .contentTransition(.symbolEffect(.replace))
            .buttonStyle(.plain)
        }
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(1.6))
            copied = false
        }
        .feedback(self)
    }
}

/// An external Markdown image that only fetches while its row is in view and remembers its aspect ratio when scrolled away.
private struct MarkdownImage: View {
    let url: URL
    let label: String
    @State private var ratio: Double?
    @Environment(\.theme) private var theme
    @Environment(\.isInViewport) private var isInViewport

    private var key: String { "img:" + url.absoluteString }

    var body: some View {
        Group {
            if isInViewport {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFit()
                        .onGeometryChange(for: CGSize.self) { $0.size } action: { size in
                            guard size.width > 0, size.height > 0 else { return }
                            let next = size.width / size.height
                            Sizes.remember(next, for: key)
                            if ratio != next { ratio = next }
                        }
                } placeholder: { placeholder }
            } else {
                placeholder
            }
        }
        .accessibilityLabel(label)
    }

    @ViewBuilder private var placeholder: some View {
        if let ratio = ratio ?? Sizes.ratio(key) {
            theme.soft.aspectRatio(ratio, contentMode: .fit)
        } else {
            theme.soft.frame(height: 160)
        }
    }
}
