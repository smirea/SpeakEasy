import AVFoundation
import Core
import Feedback
import QuickLook
import SwiftUI

/// Files on a message. Pictures run edge to edge, sound plays in place, and anything opens in Quick Look.
struct Attachments: View {
    let message: Message
    let files: [Attachment]
    let room: Room
    @State private var opened: URL?
    @Environment(\.theme) private var theme
    @Environment(\.pageMargin) private var margin

    private var shown: [FileRef] { message.html != nil ? message.files.filter { $0.inline != true } : message.files }
    private var isRecording: Bool {
        shown.count > 1 && shown.allSatisfy { !$0.key.isEmpty && $0.isAudio && $0.name.hasPrefix("Huddle-") }
    }
    private var pictures: [FileRef] { shown.filter(\.isImage) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if isRecording { AudioPlayerRow(files: shown, room: room) } else {
                if pictures.count == 1 {
                    Photo(file: pictures[0], local: local(pictures[0]), room: room) { open(pictures[0]) }
                        .padding(.horizontal, -margin)
                } else if !pictures.isEmpty {
                    ScrollView(.horizontal) {
                        HStack(spacing: 4) {
                            ForEach(pictures, id: \.self) { file in
                                Photo(file: file, local: local(file), room: room, height: 230) { open(file) }
                            }
                        }
                        .padding(.horizontal, margin)
                    }
                    .scrollIndicators(.hidden)
                    // Ends with the pane, not beneath Duo's side bar.
                    .clipped()
                    .padding(.horizontal, -margin)
                }
                ForEach(shown.filter { !$0.isImage }, id: \.self) { file in
                    if file.isAudio && !file.key.isEmpty { AudioPlayerRow(files: [file], room: room) } else { row(file) }
                }
            }
        }
        .quickLookPreview($opened)
        .feedback("Attachments", data: shown)
    }

    private func local(_ file: FileRef) -> URL? { files.first { $0.ref == file }?.url }
    private func open(_ file: FileRef) {
        if let url = local(file) { return opened = url }
        Task {
            do { opened = try await FileCache.named(file.name, path: room.filePath(file.key), api: room.api) } catch { room.report(error) }
        }
    }
    private func row(_ file: FileRef) -> some View {
        Button { open(file) } label: {
            HStack(spacing: 12) {
                Image(systemName: "doc").font(.title3).foregroundStyle(theme.accent).frame(width: 28).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.name).lineLimit(1).truncationMode(.middle)
                    Text(Format.size(file.size)).font(.footnote).foregroundStyle(theme.muted)
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .accessibilityElement(children: .combine)
        .feedback("File", data: file)
    }
}

private struct Photo: View {
    let file: FileRef
    let local: URL?
    let room: Room
    /// Fixed in a strip of several. Alone, a photo takes the full width.
    var height: CGFloat?
    let open: () -> Void
    @State private var ratio: Double?
    @Environment(\.theme) private var theme

    var body: some View {
        let shape = ratio ?? Sizes.ratio(file.key) ?? 4 / 3
        Button(action: open) {
            Group {
                if let local {
                    Image(uiImage: FileCache.thumbnail(local, pixels: 1400) ?? UIImage()).resizable()
                        .onAppear { if let size = FileCache.thumbnail(local, pixels: 100)?.size { ratio = size.width / size.height } }
                } else {
                    RemoteImage(path: room.filePath(file.key), room: room, points: 700) { size in
                        let next = size.width / size.height
                        Sizes.remember(next, for: file.key)
                        if ratio != next { ratio = next }
                    } placeholder: { failed in
                        theme.soft.overlay { if failed { Image(systemName: "photo.badge.exclamationmark").foregroundStyle(theme.muted) } }
                    }
                }
            }
            .aspectRatio(shape, contentMode: .fit)
            .frame(maxWidth: height == nil ? .infinity : nil, maxHeight: height ?? 520, alignment: .leading)
            .frame(height: height)
        }
        .buttonStyle(.pressable)
        .accessibilityLabel(file.name)
        .accessibilityAddTraits(.isImage)
        .feedback("Photo", data: file.name)
    }
}

/// A voice clip, or a huddle's recording in several parts that play as one.
private struct AudioPlayerRow: View {
    let files: [FileRef]
    let room: Room
    @State private var player = Player()
    @State private var shared: SharedFiles?
    @Environment(\.theme) private var theme

    private struct SharedFiles: Identifiable {
        let id = UUID()
        var urls: [URL]
    }

    var body: some View {
        HStack(spacing: 14) {
            Button(player.isPlaying ? "Pause" : "Play", systemImage: player.isPlaying ? "pause.fill" : "play.fill") {
                Task { do { try await player.toggle(files, room: room) } catch { room.report(error) } }
            }
            .labelStyle(.iconOnly).font(.title).foregroundStyle(theme.accent)
            .contentTransition(.symbolEffect(.replace))
            .frame(width: 44, height: 46, alignment: .leading).contentShape(.rect)
            .buttonStyle(.pressable)
            VStack(alignment: .leading, spacing: 4) {
                Slider(value: Binding { player.progress } set: { player.seek($0) }) { Text("Position") }
                    .controlSize(.mini).disabled(player.duration == 0)
                HStack {
                    Text(files.count > 1 ? "Huddle, part \(player.part + 1) of \(files.count)" : files[0].name).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    Text(Format.elapsed(milliseconds: (player.duration > 0 ? player.time : 0) * 1000)).monospacedDigit()
                }
                .font(.footnote).foregroundStyle(theme.muted)
            }
            Button("Share audio", systemImage: "square.and.arrow.up") {
                Task {
                    do {
                        var urls: [URL] = []
                        for file in files { urls.append(try await FileCache.named(file.name, path: room.filePath(file.key), api: room.api)) }
                        shared = SharedFiles(urls: urls)
                    } catch { room.report(error) }
                }
            }
            .labelStyle(.iconOnly).foregroundStyle(theme.muted).frame(width: 36, height: 44).contentShape(.rect).buttonStyle(.pressable)
        }
        .onDisappear { player.stop() }
        .sheet(item: $shared) { ShareSheet(items: $0.urls).presentationDetents([.medium, .large]) }
        .feedback(self)
    }
}

@Observable private final class Player {
    private(set) var isPlaying = false
    private(set) var part = 0
    private(set) var time = 0.0
    private(set) var duration = 0.0
    var progress: Double { duration > 0 ? min(1, time / duration) : 0 }
    @ObservationIgnored private var player: AVPlayer?
    @ObservationIgnored private var urls: [URL] = []
    @ObservationIgnored private var observers: [Any] = []

    func toggle(_ files: [FileRef], room: Room) async throws {
        if let player {
            if isPlaying { player.pause() } else { player.play() }
            isPlaying.toggle()
            return
        }
        for file in files { urls.append(try await FileCache.named(file.name, path: room.filePath(file.key), api: room.api)) }
        guard try await AVURLAsset(url: urls[0]).load(.isPlayable) else {
            urls = []
            throw Failure(message: "This recording’s format can’t play here. Share it to another app.", status: 0)
        }
        if !room.huddle.isJoined {
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            try? AVAudioSession.sharedInstance().setActive(true)
        }
        play(0)
    }
    private func play(_ index: Int) {
        stop()
        part = index
        let player = AVPlayer(url: urls[index])
        self.player = player
        let time = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 5), queue: .main) { [weak self] now in
            MainActor.assumeIsolated {
                self?.time = now.seconds
                if let length = self?.player?.currentItem?.duration.seconds, length.isFinite { self?.duration = length }
            }
        }
        let end = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: player.currentItem, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                if self.part + 1 < self.urls.count { self.play(self.part + 1) } else {
                    self.isPlaying = false
                    self.player?.seek(to: .zero)
                }
            }
        }
        observers = [time, end]
        player.play()
        isPlaying = true
    }
    func seek(_ progress: Double) {
        time = progress * duration
        player?.seek(to: CMTime(seconds: time, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    }
    func stop() {
        if observers.count == 2 {
            player?.removeTimeObserver(observers[0])
            NotificationCenter.default.removeObserver(observers[1])
        }
        observers = []
        player?.pause()
        player = nil
        isPlaying = false
        time = 0
    }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: items, applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
