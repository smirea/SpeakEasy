import Core
import Feedback
import SwiftUI

/// Markdown as the web app shows it, in a message or as a whole page.
struct RichText: View {
    let text: String
    let room: Room
    var isArticle = false
    var body: some View {
        Blocks(blocks: room.markdown(text, article: isArticle).blocks, room: room, isArticle: isArticle)
    }
}

private struct Blocks: View {
    let blocks: [Core.Block]
    let room: Room
    var isArticle = false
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
            Blocks(blocks: block.blocks ?? [], room: room)
                .foregroundStyle(theme.dim)
                .padding(.leading, 15)
                .overlay(alignment: .leading) { Capsule().fill(theme.accent.opacity(0.7)).frame(width: 3) }
        case .list:
            VStack(alignment: .leading, spacing: isArticle ? 9 : 6) {
                ForEach(Array((block.items ?? []).enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        marker(item, number: block.start.map { $0 + index })
                        Blocks(blocks: item.blocks, room: room)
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
