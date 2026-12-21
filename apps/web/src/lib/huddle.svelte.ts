import { SvelteSet } from "svelte/reactivity";
import { huddleReconnectMs, maxFile, type Huddle, type HuddleRequest, type Joined, type Signal } from "@repo/shared";
import type { Room } from "./room.svelte.ts";

type ActiveCall = { id: string; peer: string; saving: boolean };
const reloadKey = "speakeasy:huddle";

type Peer = { close: () => void; signal: (data: Signal["data"]) => void; resumePlayback: () => void };

export class Voice {
  channel = $state("");
  peer = $state("");
  muted = $state(false);
  leaving = $state(false);
  needsAudioResume = $state(false);
  speaking = new SvelteSet<string>();
  failed = new SvelteSet<string>();
  connected = new SvelteSet<string>();
  private peers = new Map<string, Peer>();
  private request = 0;
  private call?: ActiveCall;
  private audio?: AudioContext;
  private mix?: MediaStreamAudioDestinationNode;
  private mic?: MediaStream;
  private recorder?: MediaRecorder;
  private stopping?: Promise<void>;
  private localMeter?: () => void;
  private deadline = 0;
  private timeout?: ReturnType<typeof setTimeout>;

  constructor(private room: Room) {}

  saveForReload() {
    if (!this.call || this.leaving) return;
    try {
      sessionStorage.setItem(reloadKey, JSON.stringify({
        user: this.room.user, space: this.room.space.id, channel: this.channel, call: this.call, muted: this.muted,
        deadline: this.deadline || Date.now() + huddleReconnectMs,
      }));
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }

  restore() {
    try {
      const raw = sessionStorage.getItem(reloadKey);
      sessionStorage.removeItem(reloadKey);
      // Pagehide also fires on navigation. Only a refresh should reopen the microphone.
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      if (!raw || navigation?.type !== "reload") return;
      const { user, space, channel, call, muted, deadline } = JSON.parse(raw);
      const remaining = deadline - Date.now();
      if (user !== this.room.user || space !== this.room.space.id || !(remaining > 0 && remaining <= huddleReconnectMs))
        return;
      if (!call?.id || !call.peer || !channel || typeof muted !== "boolean") return;
      this.channel = channel;
      this.call = call;
      this.muted = muted;
      this.waitForReconnect(deadline);
    } catch {
      // A missing or unreadable snapshot should never prevent the workspace from opening.
    }
  }

  private send(message: HuddleRequest) {
    this.room.sendVoice(JSON.stringify(message));
  }

  join(channel: string) {
    if (this.channel || !this.room.connected) return;
    this.channel = channel;
    void this.openMic();
  }

  private async openMic() {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection || !window.AudioContext) {
      this.reset();
      return this.room.toast("Huddles need a secure connection and a browser with microphone support.");
    }
    const request = this.request;
    try {
      this.audio = new AudioContext();
      this.audio.onstatechange = () => {
        if (this.audio?.state === "running") this.needsAudioResume = false;
      };
      void this.audio.resume().then(
        () => { if (this.audio) this.needsAudioResume = this.audio.state !== "running"; },
        () => { this.needsAudioResume = true; },
      );
      this.mix = this.audio.createMediaStreamDestination();
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (request !== this.request) {
        mic.getTracks().forEach(t => t.stop());
        return;
      }
      this.mic = mic;
      mic.getAudioTracks()[0].enabled = false;
      mic.getAudioTracks()[0].onended = () => {
        this.room.toast("Microphone disconnected.");
        void this.leave();
      };
      if (this.room.connected) {
        this.requestJoin();
        this.room.resume();
      }
    } catch {
      if (request !== this.request) return;
      this.room.toast("Allow microphone access and check your input device to join a huddle.");
      this.reset();
    }
  }

  private requestJoin() {
    if (this.deadline && Date.now() >= this.deadline) return this.reset();
    this.send({
      type: "join", request: ++this.request, channel: this.channel, muted: this.muted,
      resume: this.call?.id, previousPeer: this.call?.peer,
    });
  }

  joined(message: Joined) {
    if (message.request !== this.request || !this.mic) return;
    if (!message.peer || (this.deadline && Date.now() > this.deadline)) {
      this.room.toast("Couldn’t rejoin the huddle.");
      void this.leave();
      return;
    }
    clearTimeout(this.timeout);
    this.deadline = 0;
    this.peer = message.peer;
    this.mic.getAudioTracks()[0].enabled = !this.muted;
    this.localMeter = this.monitor(this.peer, this.mic);
  }

  update(call?: Huddle) {
    if (!this.peer || this.leaving) return;
    if (!call?.participants.some(p => p.peer === this.peer)) {
      this.reset();
      this.room.toast("You’re no longer in this huddle.");
      return;
    }
    if (this.call?.saving && !call.saving) {
      this.click();
      const actor = call.stoppedBy ? this.room.member(call.stoppedBy).name : "";
      this.room.toast(actor ? `${actor} disabled huddle recording.` : "Huddle recording disabled.");
    }
    this.call = { id: call.id, peer: this.peer, saving: call.saving };
    for (const [id, peer] of this.peers) {
      if (!call.participants.some(p => p.peer === id)) {
        peer.close();
        this.peers.delete(id);
      }
    }
    for (const { peer } of call.participants) {
      if (peer !== this.peer && !this.peers.has(peer)) this.peers.set(peer, this.connect(peer));
    }
    if (call.recorder === this.peer) {
      if (!this.recorder) this.record();
    } else this.discardRecorder();
  }

  signal(message: Signal) {
    if (message.to === this.peer) this.peers.get(message.from)?.signal(message.data);
  }

  private connect(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
    const from = this.peer;
    const offerer = from < id;
    const player = new Audio();
    let stopMeter: (() => void) | undefined;
    let closed = false;
    let retried = false;
    let playbackFailed = false;
    let remoteReady = false;
    const pendingCandidates: RTCIceCandidateInit[] = [];
    const send = (data: Signal["data"]) => {
      if (!closed) this.send({ type: "signal", from, to: id, data });
    };
    const fail = () => {
      if (!closed) this.failed.add(id);
    };
    const playRemote = () => {
      if (!player.srcObject || closed) return;
      void player.play().then(
        () => {
          playbackFailed = false;
          if (!closed && pc.connectionState === "connected") this.failed.delete(id);
        },
        error => {
          playbackFailed = true;
          if (error instanceof DOMException && error.name === "NotAllowedError") this.needsAudioResume = true;
          fail();
        },
      );
    };
    const timer = setTimeout(fail, 20000);
    const describe = async (type: "offer" | "answer") => {
      await pc.setLocalDescription(type === "offer" ? await pc.createOffer() : await pc.createAnswer());
      send({ type, sdp: pc.localDescription!.sdp });
    };
    pc.ontrack = ({ track }) => {
      if (closed || track.kind !== "audio") return;
      const stream = new MediaStream([track]);
      player.srcObject = stream;
      playRemote();
      stopMeter?.();
      stopMeter = this.monitor(id, stream);
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      const { candidate: value, sdpMid, sdpMLineIndex, usernameFragment } = candidate;
      send({ candidate: value, sdpMid, sdpMLineIndex, usernameFragment });
    };
    pc.onconnectionstatechange = () => {
      if (closed) return;
      if (pc.connectionState === "connected") {
        clearTimeout(timer);
        if (!playbackFailed) this.failed.delete(id);
        this.connected.add(id);
      } else if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.connected.delete(id);
        fail();
        if (pc.connectionState === "failed" && offerer && !retried) {
          retried = true;
          ready = ready.then(async () => {
            if (closed) return;
            remoteReady = false;
            pc.restartIce();
            await describe("offer");
          }).catch(fail);
        }
      }
    };
    pc.addTrack(this.mic!.getAudioTracks()[0], this.mic!);
    // Only one end offers. Buffer trickled ICE until the corresponding remote description is applied.
    let ready = offerer ? describe("offer").catch(fail) : Promise.resolve();
    return {
      signal: data => {
        ready = ready.then(async () => {
          if (closed) return;
          if ("candidate" in data) {
            if (!remoteReady) pendingCandidates.push(data);
            else await pc.addIceCandidate(data);
          } else if ((data.type === "answer") === offerer) {
            await pc.setRemoteDescription(data);
            remoteReady = true;
            for (const candidate of pendingCandidates.splice(0)) await pc.addIceCandidate(candidate);
            if (!offerer) await describe("answer");
          }
        }).catch(fail);
      },
      resumePlayback: playRemote,
      close: () => {
        closed = true;
        clearTimeout(timer);
        stopMeter?.();
        player.srcObject = null;
        pc.close();
        this.failed.delete(id);
        this.connected.delete(id);
      },
    };
  }

  private monitor(id: string, stream: MediaStream) {
    const source = this.audio!.createMediaStreamSource(stream);
    source.connect(this.mix!);
    const analyser = this.audio!.createAnalyser();
    source.connect(analyser);
    analyser.fftSize = 2048;
    const samples = new Float32Array(analyser.fftSize);
    let last = -Infinity;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let power = 0;
      for (const v of samples) power += v * v;
      const now = performance.now();
      if (power / samples.length > 0.0004) last = now;
      if (now - last < 350) this.speaking.add(id);
      else this.speaking.delete(id);
    }, 90);
    return () => {
      clearInterval(timer);
      source.disconnect();
      this.speaking.delete(id);
    };
  }

  async resumeAudio() {
    for (const peer of this.peers.values()) peer.resumePlayback();
    if (this.audio && this.audio.state !== "running") await this.audio.resume().catch(() => {});
    this.needsAudioResume = !!this.audio && this.audio.state !== "running";
  }

  toggleMute() {
    if (!this.mic) return;
    this.muted = !this.muted;
    this.mic.getAudioTracks()[0].enabled = !this.muted;
    this.send({ type: "mute", muted: this.muted });
  }

  stopSaving() {
    this.send({ type: "stop-saving" });
    this.discardRecorder();
  }

  private click() {
    const audio = this.audio!;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 950;
    gain.gain.setValueAtTime(0.2, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.06);
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.06);
  }

  private record() {
    const failed = () => {
      this.discardRecorder();
      this.send({ type: "recorder-failed" });
      this.room.toast("This browser couldn’t record audio. Earlier audio is still saved.");
    };
    try {
      const format = MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : null;
      if (!format) return failed();
      const recorder = new MediaRecorder(this.mix!.stream, { mimeType: format, audioBitsPerSecond: 48000 });
      this.recorder = recorder;
      let bytes = 0;
      recorder.ondataavailable = ({ data }) => {
        if (this.recorder !== recorder || !data.size) return;
        for (let offset = 0; offset < data.size; offset += 524288)
          this.room.sendVoice(data.slice(offset, offset + 524288));
        bytes += data.size;
        if (bytes >= maxFile * 0.85 && recorder.state === "recording") {
          const rotation = this.stopRecorder(recorder).then(() => {
            if (this.stopping === rotation) this.stopping = undefined;
            if (this.recorder === recorder && !this.leaving) this.record();
          });
          this.stopping = rotation;
        }
      };
      recorder.onerror = () => {
        if (this.recorder === recorder) failed();
      };
      recorder.start(5000);
      this.send({ type: "clip", format });
    } catch {
      failed();
    }
  }

  private stopRecorder(recorder: MediaRecorder) {
    return new Promise<void>(resolve => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 3000);
      recorder.addEventListener("stop", done, { once: true });
      recorder.addEventListener("error", done, { once: true });
      try {
        if (recorder.state === "recording") recorder.stop();
        else done();
      } catch {
        done();
      }
    });
  }

  private discardRecorder() {
    const recorder = this.recorder;
    this.recorder = undefined;
    this.stopping = undefined;
    if (recorder?.state === "recording") recorder.stop();
  }

  private disconnectPeers() {
    this.discardRecorder();
    this.localMeter?.();
    this.localMeter = undefined;
    for (const peer of this.peers.values()) peer.close();
    this.peers.clear();
    this.peer = "";
  }

  disconnected() {
    if (!this.channel) return;
    if (!this.call || this.leaving) return this.reset();
    this.disconnectPeers();
    if (this.mic) this.mic.getAudioTracks()[0].enabled = false;
    if (!this.deadline) this.waitForReconnect(Date.now() + huddleReconnectMs);
  }

  private waitForReconnect(deadline: number) {
    clearTimeout(this.timeout);
    this.deadline = deadline;
    this.timeout = setTimeout(() => void this.leave(), Math.max(0, deadline - Date.now()));
  }

  reconnect() {
    if (!this.deadline || !this.call || this.leaving) return;
    if (Date.now() >= this.deadline) return this.reset();
    if (this.mic) this.requestJoin();
    else if (!this.audio) void this.openMic();
  }

  async leave() {
    if (!this.channel || this.leaving) return;
    this.leaving = true;
    this.mic?.getTracks().forEach(t => t.stop());
    const request = ++this.request;
    if (this.stopping) await this.stopping;
    const recorder = this.recorder;
    if (recorder?.state === "recording") {
      // WebSocket sends are ordered. Flush the last slice before relinquishing the recorder.
      await this.stopRecorder(recorder);
    }
    if (request !== this.request) return;
    this.send({ type: "leave" });
    this.reset();
    this.room.resume();
  }

  reset() {
    this.request++;
    clearTimeout(this.timeout);
    this.deadline = 0;
    this.disconnectPeers();
    this.mic?.getTracks().forEach(t => t.stop());
    this.mic = undefined;
    this.mix = undefined;
    void this.audio?.close();
    this.audio = undefined;
    this.call = undefined;
    this.channel = "";
    this.muted = false;
    this.leaving = false;
    this.needsAudioResume = false;
  }
}
