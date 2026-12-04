"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Circle,
  FileText,
  Hand,
  LayoutGrid,
  Loader2,
  Maximize,
  MessageCircle,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  PanelRightOpen,
  PhoneOff,
  Presentation,
  RefreshCw,
  ShieldAlert,
  SmilePlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import type { MeetDto } from "./MeetView";
import { CtrlButton, DeviceSection, MicLevelIcon, PersonBubble, Popover, SplitControl, VideoTile, cx } from "./MeetUi";
import { MeetFileGrid } from "./MeetFiles";
import { MeetChat } from "./MeetChat";
import {
  buildGumConstraints,
  classifyMediaError,
  groupDevices,
  levelFromTimeDomain,
  loadDevicePrefs,
  mapPermissionState,
  mediaErrorInfo,
  saveDevicePrefs,
  type DeviceLists,
  type DevicePrefs,
  type MediaErrorKind,
  type PermissionFlag,
} from "@/lib/meet-devices";
import {
  MEET_REACTIONS,
  crmHttpsUrl,
  formatCallTime,
  gridLayout,
  parseUiState,
  pickSpeakers,
  type CrmUrls,
  type MeetUiState,
} from "@/lib/meet-layout";

type PeerInfo = { id: string; fullName: string; photoFileId: string; audioOn: boolean; videoOn: boolean; screenOn: boolean };

const STUN: RTCConfiguration = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
const EMPTY_DEVICES: DeviceLists = { audioInputs: [], videoInputs: [], audioOutputs: [] };

function recMime() {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  try {
    return MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
  } catch {
    return "audio/webm";
  }
}

function findTransceiver(pc: RTCPeerConnection, kind: "audio" | "video") {
  return (
    pc.getTransceivers().find((t) => (t.sender.track?.kind || t.receiver.track?.kind) === kind) ||
    null
  );
}

type Panel = "chat" | "people" | "files";

/** Уровни звука потоков для подсветки говорящего. Только чтение аудио, в WebRTC не вмешивается. */
function useSpeaking(streams: Record<string, MediaStream | null>, enabled: boolean): Set<string> {
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
  const streamsRef = useRef(streams);
  useEffect(() => {
    streamsRef.current = streams;
  });
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const nodes = new Map<string, { key: string; src: MediaStreamAudioSourceNode; an: AnalyserNode; buf: Uint8Array<ArrayBuffer> }>();
    const loud = new Map<string, number>();
    let last = "";
    const t = window.setInterval(() => {
      void ctx.resume().catch(() => {});
      const cur = streamsRef.current;
      for (const [id, n] of nodes) {
        const tr = cur[id]?.getAudioTracks()[0];
        if (!tr || n.key !== tr.id) {
          try {
            n.src.disconnect();
          } catch {
            /* ignore */
          }
          nodes.delete(id);
        }
      }
      const levels: Record<string, number> = {};
      for (const [id, st] of Object.entries(cur)) {
        const tr = st?.getAudioTracks()[0];
        if (!tr || tr.readyState !== "live") continue;
        let n = nodes.get(id);
        if (!n) {
          try {
            const src = ctx.createMediaStreamSource(new MediaStream([tr]));
            const an = ctx.createAnalyser();
            an.fftSize = 512;
            src.connect(an);
            n = { key: tr.id, src, an, buf: new Uint8Array(new ArrayBuffer(an.fftSize)) };
            nodes.set(id, n);
          } catch {
            continue;
          }
        }
        n.an.getByteTimeDomainData(n.buf);
        levels[id] = tr.enabled ? levelFromTimeDomain(n.buf) : 0;
      }
      const now = Date.now();
      for (const id of pickSpeakers(levels, 6)) loud.set(id, now);
      const on = [...loud.entries()].filter(([, at]) => now - at < 700).map(([id]) => id).sort();
      const sig = on.join(",");
      if (sig !== last) {
        last = sig;
        setSpeaking(new Set(on));
      }
    }, 150);
    return () => {
      window.clearInterval(t);
      nodes.forEach((n) => {
        try {
          n.src.disconnect();
        } catch {
          /* ignore */
        }
      });
      void ctx.close().catch(() => {});
    };
  }, [enabled]);
  return speaking;
}

export function MeetRoom({ meet, meId, hangupHref, crmUrls }: { meet: MeetDto; meId: string; hangupHref?: string; crmUrls?: CrmUrls }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [consent, setConsent] = useState(!meet.recordConsent);
  const [mic, setMic] = useState(false);
  const [cam, setCam] = useState(false);
  const [screen, setScreen] = useState(false);
  const [large, setLarge] = useState(true);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [lobbyPeers, setLobbyPeers] = useState<PeerInfo[]>([]);
  const [canShare, setCanShare] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [callStartAt, setCallStartAt] = useState(0);
  const panelRef = useRef<Panel | null>(null);
  const [myHand, setMyHand] = useState(false);
  const [hands, setHands] = useState<Record<string, number>>({});
  const [reactions, setReactions] = useState<Record<string, { emoji: string; until: number }>>({});
  const [recRemoteUntil, setRecRemoteUntil] = useState(0);
  const [recDone, setRecDone] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [chatCount, setChatCount] = useState(-1);
  const [chatSeen, setChatSeen] = useState(-1);
  const [lanFail, setLanFail] = useState(false);
  const [iceReady, setIceReady] = useState(false);
  const [err, setErr] = useState("");
  const [errKind, setErrKind] = useState<MediaErrorKind | "">("");
  const [cameraFailed, setCameraFailed] = useState(false);
  const [listenOnly, setListenOnly] = useState(false);
  const [devices, setDevices] = useState<DeviceLists>(EMPTY_DEVICES);
  const [prefs, setPrefs] = useState<DevicePrefs>({});
  const [micLevel, setMicLevel] = useState(0);
  const [permMic, setPermMic] = useState<PermissionFlag>("unknown");
  const [permCam, setPermCam] = useState<PermissionFlag>("unknown");
  const [httpsHref, setHttpsHref] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [remote, setRemote] = useState<Record<string, MediaStream>>({});
  const localRef = useRef<MediaStream | null>(null);
  const camTrack = useRef<MediaStreamTrack | null>(null);
  const pcs = useRef(new Map<string, RTCPeerConnection>());
  const making = useRef(new Map<string, boolean>());
  const after = useRef("");
  const peerRev = useRef("");
  const wrap = useRef<HTMLDivElement>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isFull, setIsFull] = useState(false);
  // П.7: «писать звук» у организатора по умолчанию выключено, включается только явно.
  const [wantRec, setWantRec] = useState(false);
  const [recOn, setRecOn] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recFail, setRecFail] = useState("");
  const iceRef = useRef<RTCConfiguration>(STUN);
  const iceWait = useRef<Promise<void> | null>(null);
  const pendingIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const iceRestarted = useRef(new Set<string>());
  const flushLock = useRef(false);
  const recCtx = useRef<AudioContext | null>(null);
  const recDest = useRef<MediaStreamAudioDestinationNode | null>(null);
  const recOthers = useRef<GainNode | null>(null);
  const recMerger = useRef<ChannelMergerNode | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const recChunks = useRef<Blob[]>([]);
  const mixed = useRef(new Set<string>());
  const trackRecs = useRef(new Map<string, { name: string; mr: MediaRecorder; chunks: Blob[] }>());
  const wantRecRef = useRef(wantRec);
  wantRecRef.current = wantRec;
  const remoteRef = useRef(remote);
  remoteRef.current = remote;
  const peersRef = useRef(peers);
  peersRef.current = peers;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const speakingIds = useSpeaking({ ...remote, [meId]: localStream }, ready);

  function startTrackRec(id: string, stream: MediaStream, name: string) {
    if (!meet.canHost || !wantRecRef.current || trackRecs.current.has(id)) return;
    if (typeof MediaRecorder === "undefined") return;
    const aud = stream.getAudioTracks();
    if (!aud.length) return;
    try {
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(new MediaStream(aud), { mimeType: recMime() });
      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mr.start(3000);
      trackRecs.current.set(id, { name, mr, chunks });
    } catch {
      /* браузер не пишет этот поток */
    }
  }

  function mixStream(id: string, stream: MediaStream) {
    if (!meet.canHost || !recCtx.current || !recMerger.current) return;
    const tracks = stream.getAudioTracks();
    if (!tracks.length || mixed.current.has(id)) return;
    mixed.current.add(id);
    try {
      const src = recCtx.current.createMediaStreamSource(new MediaStream(tracks));
      if (id === "local") src.connect(recMerger.current, 0, 0);
      else if (recOthers.current) src.connect(recOthers.current);
    } catch {
      mixed.current.delete(id);
    }
  }

  function ensureAudioCtx() {
    if (!meet.canHost || typeof window === "undefined") return;
    if (recCtx.current) {
      void recCtx.current.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const merger = ctx.createChannelMerger(2);
    const others = ctx.createGain();
    const dest = ctx.createMediaStreamDestination();
    others.connect(merger, 0, 1);
    merger.connect(dest);
    recCtx.current = ctx;
    recDest.current = dest;
    recMerger.current = merger;
    recOthers.current = others;
    void ctx.resume();
  }

  function hookStreams() {
    if (localRef.current?.getAudioTracks().length) {
      mixStream("local", localRef.current);
      startTrackRec("local", localRef.current, meet.myName || "Организатор");
    }
    Object.entries(remoteRef.current).forEach(([id, s]) => {
      mixStream(id, s);
      const who = peersRef.current.find((p) => p.id === id)?.fullName || "Участник";
      startTrackRec(id, s, who);
    });
  }

  function startMixer() {
    if (!meet.canHost) return;
    ensureAudioCtx();
    hookStreams();
  }

  function startRec() {
    if (!meet.canHost || !wantRecRef.current || rec.current) return;
    if (typeof MediaRecorder === "undefined") {
      setRecFail("браузер не умеет писать звук");
      return;
    }
    startMixer();
    const dest = recDest.current;
    if (!dest) return;
    recChunks.current = [];
    const mr = new MediaRecorder(dest.stream, { mimeType: recMime() });
    mr.ondataavailable = (e) => {
      if (e.data.size) recChunks.current.push(e.data);
    };
    mr.start(3000);
    rec.current = mr;
    setRecOn(true);
  }

  async function flushRec(opts?: { keepalive?: boolean }) {
    if (flushLock.current) return;
    const mr = rec.current;
    rec.current = null;
    setRecOn(false);
    if (!mr && !trackRecs.current.size) {
      if (meet.canHost && wantRecRef.current) {
        setRecFail("запись пустая");
        setErr("Звук не записался. На карточке совещания можно загрузить файл вручную, тогда сводка соберётся.");
      }
      return;
    }
    flushLock.current = true;
    try {
      if (mr && mr.state !== "inactive") {
        await new Promise<void>((resolve) => {
          mr.onstop = () => resolve();
          try {
            mr.stop();
          } catch {
            resolve();
          }
        });
      }
      const blob = new Blob(recChunks.current, { type: mr?.mimeType || "audio/webm" });
      recChunks.current = [];
      const tracks: { name: string; blob: Blob }[] = [];
      for (const tr of trackRecs.current.values()) {
        if (tr.mr.state !== "inactive") {
          await new Promise<void>((resolve) => {
            tr.mr.onstop = () => resolve();
            try {
              tr.mr.stop();
            } catch {
              resolve();
            }
          });
        }
        const b = new Blob(tr.chunks, { type: recMime() });
        if (b.size >= 500) tracks.push({ name: tr.name, blob: b });
      }
      trackRecs.current.clear();
      if (blob.size < 2000 && !tracks.length) {
        setRecFail("запись пустая");
        setErr("Звук не записался. На карточке совещания можно загрузить файл вручную, тогда сводка соберётся.");
        return;
      }
      setUploading(true);
      setRecFail("");
      try {
        const fd = new FormData();
        if (blob.size >= 2000) {
          fd.set("file", blob, "meeting.webm");
          fd.set("stereo", tracks.length >= 2 ? "0" : "1");
        }
        for (const t of tracks) {
          fd.append("track", t.blob, `${t.name}.webm`);
          fd.append("trackName", t.name);
        }
        const res = await fetch(`/api/meet/${meet.id}/recording`, { method: "POST", body: fd, keepalive: Boolean(opts?.keepalive) });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          const msg = (data as { error?: string }).error || `запись не ушла (${res.status})`;
          setRecFail(msg);
          setErr(`${msg}. Загрузите файл на карточке совещания.`);
        }
      } catch {
        setRecFail("запись не ушла");
        setErr("Запись не отправилась. Загрузите файл на карточке совещания.");
      }
      setUploading(false);
    } finally {
      try {
        await recCtx.current?.close();
      } catch {
        /* ignore */
      }
      recCtx.current = null;
      recDest.current = null;
      recMerger.current = null;
      recOthers.current = null;
      mixed.current.clear();
      flushLock.current = false;
    }
  }

  const postSignal = useCallback(
    (kind: string, toUserId: string, payload: unknown) => {
      void fetch(`/api/meet/${meet.id}/signal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, toUserId, payload: typeof payload === "string" ? payload : JSON.stringify(payload) }),
      });
    },
    [meet.id],
  );

  const heartbeat = useCallback(
    (extra?: { leave?: boolean; audioOn?: boolean; videoOn?: boolean; screenOn?: boolean }) => {
      void fetch(`/api/meet/${meet.id}/peers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leave: extra?.leave,
          audioOn: extra?.audioOn ?? mic,
          videoOn: extra?.videoOn ?? cam,
          screenOn: extra?.screenOn ?? screen,
        }),
      });
    },
    [meet.id, mic, cam, screen],
  );

  const drainIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIce.current.get(peerId) || [];
    pendingIce.current.delete(peerId);
    for (const c of queued) await pc.addIceCandidate(c).catch(() => {});
  }, []);

  const restartIce = useCallback(
    async (peerId: string, pc: RTCPeerConnection) => {
      if (iceRestarted.current.has(peerId)) {
        setLanFail(true);
        return;
      }
      iceRestarted.current.add(peerId);
      try {
        if (pc.signalingState !== "stable") {
          setLanFail(true);
          return;
        }
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        postSignal("offer", peerId, pc.localDescription);
      } catch {
        setLanFail(true);
      }
    },
    [postSignal],
  );

  const ensurePc = useCallback(
    async (peerId: string) => {
      const hit = pcs.current.get(peerId);
      if (hit) return hit;
      const pc = new RTCPeerConnection(iceRef.current);
      const stream = localRef.current;
      const audio = stream?.getAudioTracks()[0];
      const video = stream?.getVideoTracks()[0];
      if (audio && stream) pc.addTrack(audio, stream);
      else pc.addTransceiver("audio", { direction: "recvonly" });
      if (video && stream) pc.addTrack(video, stream);
      else pc.addTransceiver("video", { direction: "recvonly" });
      pc.onicecandidate = (e) => {
        if (e.candidate) postSignal("ice", peerId, e.candidate);
      };
      pc.ontrack = (e) => {
        const incoming = e.streams[0] || new MediaStream([e.track]);
        setRemote((prev) => ({ ...prev, [peerId]: incoming }));
        mixStream(peerId, incoming);
        if (meet.canHost && wantRecRef.current) {
          const who = peersRef.current.find((p) => p.id === peerId)?.fullName || "Участник";
          startTrackRec(peerId, incoming, who);
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          iceRestarted.current.delete(peerId);
          setLanFail(false);
        } else if (pc.connectionState === "failed") {
          void restartIce(peerId, pc);
        }
      };
      pcs.current.set(peerId, pc);
      return pc;
    },
    [postSignal, restartIce],
  );

  const offerTo = useCallback(
    async (peerId: string) => {
      const pc = await ensurePc(peerId);
      if (pc.signalingState !== "stable") return;
      making.current.set(peerId, true);
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        postSignal("offer", peerId, pc.localDescription);
      } finally {
        making.current.set(peerId, false);
      }
    },
    [ensurePc, postSignal],
  );

  const applyLocalTrack = useCallback(
    async (track: MediaStreamTrack) => {
      if (!localRef.current) localRef.current = new MediaStream();
      const stream = localRef.current;
      stream.getTracks().filter((t) => t.kind === track.kind && t !== track).forEach((t) => {
        stream.removeTrack(t);
        t.stop();
      });
      if (!stream.getTracks().includes(track)) stream.addTrack(track);
      if (track.kind === "video") camTrack.current = track;
      setLocalStream(stream);
      const kind = track.kind as "audio" | "video";
      for (const [peerId, pc] of pcs.current) {
        const tr = findTransceiver(pc, kind);
        const hadSend = Boolean(tr?.sender.track);
        if (tr) {
          try {
            tr.direction = "sendrecv";
          } catch {
            /* ignore */
          }
          await tr.sender.replaceTrack(track);
        } else {
          pc.addTrack(track, stream);
        }
        if (!hadSend && pc.signalingState === "stable") await offerTo(peerId);
      }
    },
    [offerTo],
  );

  /** UI-состояние участников (запись, рука, реакции) идёт широковещательным сигналом kind "state". */
  const applyUiState = useCallback((from: string, payload: string) => {
    const st = parseUiState(payload);
    if (!st) return;
    const t = Date.now();
    if (st.rec === true) setRecRemoteUntil(t + 25_000);
    else if (st.rec === false) setRecRemoteUntil(0);
    if (st.hand !== undefined) {
      setHands((prev) => {
        const n = { ...prev };
        if (st.hand) n[from] = t + 25_000;
        else delete n[from];
        return n;
      });
    }
    if (st.react) setReactions((prev) => ({ ...prev, [from]: { emoji: st.react!, until: t + 4_000 } }));
  }, []);

  const dropUiState = useCallback((from: string) => {
    setHands((prev) => {
      if (!(from in prev)) return prev;
      const n = { ...prev };
      delete n[from];
      return n;
    });
  }, []);

  const sendUiState = useCallback((st: MeetUiState) => postSignal("state", "", st), [postSignal]);

  const hangup = useCallback(
    async (end = false) => {
      if (meet.canHost) await flushRec();
      heartbeat({ leave: true });
      if (end && meet.canHost) {
        await fetch(`/api/meet/${meet.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "done" }),
        });
      }
      pcs.current.forEach((pc) => pc.close());
      pcs.current.clear();
      localRef.current?.getTracks().forEach((t) => t.stop());
      router.push(hangupHref || `/meet/${meet.id}`);
    },
    // flushRec is stable enough via refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [heartbeat, hangupHref, meet.canHost, meet.id, router],
  );

  async function refreshDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(groupDevices(list));
    } catch {
      /* ignore */
    }
  }

  async function enableMedia(want: { audio: boolean; video: boolean } = { audio: true, video: true }) {
    setErr("");
    setErrKind("");
    const hasMediaDevices = Boolean(navigator.mediaDevices?.getUserMedia);
    const secure = typeof window !== "undefined" && window.isSecureContext;
    if (!hasMediaDevices || !secure) {
      setErrKind("insecure");
      setErr(mediaErrorInfo("insecure").title);
      return null;
    }
    const nextPrefs = loadDevicePrefs(window.localStorage);
    setPrefs(nextPrefs);
    const tryGum = async (audio: boolean, video: boolean) => {
      const constraints = buildGumConstraints(nextPrefs, { audio, video });
      if (!constraints) return null;
      return navigator.mediaDevices.getUserMedia(constraints);
    };
    try {
      const stream = await tryGum(want.audio, want.video);
      if (!stream) return null;
      adoptStream(stream, { cameraFailed: false });
      await refreshDevices();
      return stream;
    } catch (first) {
      if (want.audio && want.video) {
        try {
          const stream = await tryGum(true, false);
          if (!stream) return null;
          adoptStream(stream, { cameraFailed: true });
          await refreshDevices();
          return stream;
        } catch (second) {
          applyMediaError(second, { hasMediaDevices, isSecureContext: secure });
          return null;
        }
      }
      applyMediaError(first, { hasMediaDevices, isSecureContext: secure });
      return null;
    }
  }

  function adoptStream(stream: MediaStream, opts: { cameraFailed: boolean }) {
    localRef.current = stream;
    camTrack.current = stream.getVideoTracks()[0] || null;
    setLocalStream(stream);
    setMic(stream.getAudioTracks().length > 0);
    setCam(stream.getVideoTracks().length > 0);
    setCameraFailed(opts.cameraFailed);
    setListenOnly(false);
    stream.getAudioTracks().forEach((t) => {
      t.enabled = true;
    });
  }

  function applyMediaError(err: unknown, ctx: { hasMediaDevices: boolean; isSecureContext: boolean }) {
    const kind = classifyMediaError(err, ctx);
    setErrKind(kind);
    setErr(mediaErrorInfo(kind).title);
  }

  async function join(asListener = false) {
    if (meet.recordConsent && !consent) {
      setErr("Нужно согласие на запись");
      return;
    }
    if (asListener) {
      setListenOnly(true);
      setMic(false);
      setCam(false);
    }
    if (!localRef.current && !asListener && !listenOnly) {
      setErr("Включите микрофон и камеру или войдите в режиме «Только слушать и смотреть».");
      return;
    }
    if (meet.canHost && wantRecRef.current) ensureAudioCtx();
    const audioOn = !asListener && Boolean(localRef.current?.getAudioTracks().length && mic);
    const videoOn = !asListener && Boolean(localRef.current?.getVideoTracks().length && cam);
    const res = await fetch(`/api/meet/${meet.id}/peers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audioOn, videoOn, screenOn: false }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(data.error || "Нельзя войти");
      return;
    }
    if (iceWait.current) await iceWait.current;
    if (meet.canHost && meet.status === "scheduled") {
      await fetch(`/api/meet/${meet.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "live" }),
      });
    }
    setCallStartAt((v) => v || Date.now());
    setReady(true);
    if (meet.canHost && wantRecRef.current) {
      void recCtx.current?.resume();
      startRec();
    }
  }

  useEffect(() => {
    iceWait.current = (async () => {
      try {
        const r = await fetch("/api/meet/ice");
        const d = await r.json();
        if (Array.isArray(d.iceServers) && d.iceServers.length) iceRef.current = { iceServers: d.iceServers };
      } catch {
        /* STUN already in iceRef */
      }
      setIceReady(true);
    })();
    const t = window.setTimeout(() => setIceReady(true), 2500);
    const onFs = () => setIsFull(Boolean(document.fullscreenElement));
    const onHide = () => {
      if (meet.canHost) void flushRec({ keepalive: true });
    };
    const kickAudio = () => {
      void recCtx.current?.resume();
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pointerdown", kickAudio);
    setPrefs(loadDevicePrefs(window.localStorage));
    setHttpsHref(crmHttpsUrl(window.location.href, crmUrls));
    setCanShare(Boolean(navigator.mediaDevices?.getDisplayMedia));
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setErrKind("insecure");
      setErr(mediaErrorInfo("insecure").title);
    }
    const onDeviceChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", onDeviceChange);
    void refreshDevices();
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pointerdown", kickAudio);
      navigator.mediaDevices?.removeEventListener?.("devicechange", onDeviceChange);
      if (meet.canHost) void flushRec({ keepalive: true });
      localRef.current?.getTracks().forEach((tr) => tr.stop());
      pcs.current.forEach((pc) => pc.close());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const stops: Array<() => void> = [];
    async function watch(name: "microphone" | "camera", set: (s: PermissionFlag) => void) {
      try {
        if (!navigator.permissions?.query) {
          set("unknown");
          return;
        }
        const st = await navigator.permissions.query({ name } as PermissionDescriptor);
        set(mapPermissionState(st.state));
        const onChange = () => set(mapPermissionState(st.state));
        st.addEventListener("change", onChange);
        stops.push(() => st.removeEventListener("change", onChange));
      } catch {
        set("unknown");
      }
    }
    void watch("microphone", setPermMic);
    void watch("camera", setPermCam);
    return () => stops.forEach((fn) => fn());
  }, []);

  useEffect(() => {
    const track = localStream?.getAudioTracks()[0];
    if (!track) {
      setMicLevel(0);
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let raf = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      setMicLevel(Math.round(levelFromTimeDomain(data) / 4) * 4);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    void ctx.resume();
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
  }, [localStream]);

  useEffect(() => {
    for (const p of peers) {
      const tr = trackRecs.current.get(p.id);
      if (tr && p.fullName) tr.name = p.fullName;
    }
  }, [peers]);

  useEffect(() => {
    if (!meet.canHost || !wantRecRef.current || !recCtx.current) return;
    hookStreams();
  }, [remote, meet.canHost]);

  useEffect(() => {
    if (!ready) return;
    let stop = false;
    let inflight = false;
    async function tick() {
      if (stop || inflight) return;
      inflight = true;
      try {
      heartbeat();
      const pr = await fetch(`/api/meet/${meet.id}/peers?rev=${encodeURIComponent(peerRev.current)}`);
      const pd = await pr.json().catch(() => ({}));
      if (pd.rev) peerRev.current = String(pd.rev);
      let list: PeerInfo[] = [];
      if (!pd.unchanged) {
        list = (pd.peers || []).filter((p: PeerInfo) => p.id !== meId);
        setPeers(list);
      }
      if (pd.status === "done" || pd.status === "cancelled") {
        await hangup();
        return;
      }
      for (const p of list) {
        if (!pcs.current.has(p.id) && meId > p.id) void offerTo(p.id);
      }
      const qs = after.current ? `?after=${after.current}` : "";
      const sr = await fetch(`/api/meet/${meet.id}/signal${qs}`);
      const sd = await sr.json().catch(() => ({}));
      const sigs: { id: string; from: string; kind: string; payload: string }[] = sd.signals || [];
      for (const s of sigs) {
        after.current = s.id;
        if (s.kind === "state") {
          applyUiState(s.from, s.payload);
          continue;
        }
        if (s.kind === "bye" || s.kind === "leave") {
          dropUiState(s.from);
          pcs.current.get(s.from)?.close();
          pcs.current.delete(s.from);
          setRemote((prev) => {
            const n = { ...prev };
            delete n[s.from];
            return n;
          });
          continue;
        }
        let payload: RTCSessionDescriptionInit | RTCIceCandidateInit | null = null;
        try {
          payload = JSON.parse(s.payload);
        } catch {
          continue;
        }
        if (s.kind === "offer") {
          const pc = await ensurePc(s.from);
          const glare = making.current.get(s.from) || pc.signalingState !== "stable";
          if (glare) {
            if (meId > s.from) continue;
            try {
              await pc.setLocalDescription({ type: "rollback" });
            } catch {
              /* ignore */
            }
          }
          await pc.setRemoteDescription(payload as RTCSessionDescriptionInit);
          await drainIce(s.from, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          postSignal("answer", s.from, pc.localDescription);
        } else if (s.kind === "answer") {
          const pc = pcs.current.get(s.from);
          if (pc && pc.signalingState !== "stable") {
            await pc.setRemoteDescription(payload as RTCSessionDescriptionInit).catch(() => {});
            await drainIce(s.from, pc);
          }
        } else if (s.kind === "ice") {
          const pc = await ensurePc(s.from);
          const cand = payload as RTCIceCandidateInit;
          if (!pc.remoteDescription) {
            const q = pendingIce.current.get(s.from) || [];
            q.push(cand);
            pendingIce.current.set(s.from, q);
          } else {
            await pc.addIceCandidate(cand).catch(() => {});
          }
        }
      }
      } finally {
        inflight = false;
      }
    }
    let timer = 0;
    async function loop() {
      if (stop) return;
      await tick();
      const live = [...pcs.current.values()].some((pc) => pc.connectionState === "connected");
      timer = window.setTimeout(() => void loop(), live ? 2000 : 800);
    }
    void loop();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [ready, meet.id, meId, heartbeat, offerTo, ensurePc, postSignal, hangup, drainIce, applyUiState, dropUiState]);

  async function toggleMic() {
    const has = Boolean(localRef.current?.getAudioTracks().length);
    if (!has) {
      const stream = await enableMedia({ audio: true, video: false });
      const track = stream?.getAudioTracks()[0];
      if (!track) return;
      await applyLocalTrack(track);
      setMic(true);
      setListenOnly(false);
      heartbeat({ audioOn: true });
      return;
    }
    const next = !mic;
    setMic(next);
    localRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    heartbeat({ audioOn: next });
  }

  async function toggleCam() {
    const has = Boolean(localRef.current?.getVideoTracks().length);
    if (!has) {
      const stream = await enableMedia({ audio: false, video: true });
      const track = stream?.getVideoTracks()[0];
      if (!track) return;
      await applyLocalTrack(track);
      setCam(true);
      setCameraFailed(false);
      setListenOnly(false);
      heartbeat({ videoOn: true });
      return;
    }
    const next = !cam;
    setCam(next);
    localRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    heartbeat({ videoOn: next });
  }

  async function switchInput(kind: "audio" | "video", deviceId: string) {
    const next: DevicePrefs = { ...prefsRef.current, [kind === "audio" ? "audioInputId" : "videoInputId"]: deviceId };
    saveDevicePrefs(window.localStorage, next);
    setPrefs(next);
    prefsRef.current = next;
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(buildGumConstraints(next, { audio: kind === "audio", video: kind === "video" })!);
      const track = kind === "audio" ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      stream.getTracks().forEach((t) => {
        if (t !== track) t.stop();
      });
      if (!track) return;
      await applyLocalTrack(track);
      if (kind === "audio") setMic(true);
      else {
        setCam(true);
        setCameraFailed(false);
      }
      setListenOnly(false);
      heartbeat(kind === "audio" ? { audioOn: true } : { videoOn: true });
      await refreshDevices();
    } catch (e) {
      applyMediaError(e, { hasMediaDevices: true, isSecureContext: window.isSecureContext });
    }
  }

  function switchSpeaker(deviceId: string) {
    const next: DevicePrefs = { ...prefsRef.current, audioOutputId: deviceId };
    saveDevicePrefs(window.localStorage, next);
    setPrefs(next);
    prefsRef.current = next;
  }

  async function toggleScreen() {
    if (screen) {
      if (camTrack.current) {
        for (const pc of pcs.current.values()) {
          const tr = findTransceiver(pc, "video");
          if (tr) await tr.sender.replaceTrack(camTrack.current);
        }
        const v = localRef.current?.getVideoTracks()[0];
        if (v && camTrack.current && v !== camTrack.current) {
          localRef.current?.removeTrack(v);
          v.stop();
          localRef.current?.addTrack(camTrack.current);
        }
        setLocalStream(localRef.current);
      } else {
        for (const pc of pcs.current.values()) {
          const tr = findTransceiver(pc, "video");
          if (tr) await tr.sender.replaceTrack(null);
        }
        localRef.current?.getVideoTracks().forEach((t) => {
          localRef.current?.removeTrack(t);
          t.stop();
        });
        setLocalStream(localRef.current);
      }
      setScreen(false);
      heartbeat({ screenOn: false, videoOn: Boolean(camTrack.current && cam) });
      return;
    }
    try {
      const share = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = share.getVideoTracks()[0];
      if (!track) return;
      if (!localRef.current) localRef.current = new MediaStream();
      for (const [peerId, pc] of pcs.current) {
        const tr = findTransceiver(pc, "video");
        const hadSend = Boolean(tr?.sender.track);
        if (tr) {
          try {
            tr.direction = "sendrecv";
          } catch {
            /* ignore */
          }
          await tr.sender.replaceTrack(track);
        } else {
          pc.addTrack(track, localRef.current);
        }
        if (!hadSend && pc.signalingState === "stable") await offerTo(peerId);
      }
      localRef.current.getVideoTracks().forEach((t) => {
        if (t !== track) localRef.current?.removeTrack(t);
      });
      localRef.current.addTrack(track);
      setLocalStream(localRef.current);
      track.onended = () => void toggleScreen();
      setScreen(true);
      setLarge(true);
      heartbeat({ screenOn: true, videoOn: true });
    } catch {
      /* user cancel */
    }
  }

  async function full() {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await el.requestFullscreen().catch(() => {});
  }

  // --- UI: кто уже в звонке (лобби, только чтение) ---
  useEffect(() => {
    if (ready) return;
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(`/api/meet/${meet.id}/peers`);
        const d = await r.json().catch(() => ({}));
        if (!stop && Array.isArray(d.peers)) setLobbyPeers((d.peers as PeerInfo[]).filter((p) => p.id !== meId));
      } catch {
        /* ignore */
      }
    };
    void load();
    const t = window.setInterval(() => void load(), 4000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [ready, meet.id, meId]);

  // --- UI: таймер звонка и протухание реакций/рук ---
  useEffect(() => {
    if (!ready) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [ready]);

  // --- UI: своё состояние (запись у организатора, рука) — сразу и раз в 10 с, чтобы видели вошедшие позже ---
  useEffect(() => {
    if (!ready) return;
    const st: MeetUiState = { hand: myHand };
    if (meet.canHost) st.rec = recOn;
    sendUiState(st);
    if (!recOn && !myHand) return;
    const t = window.setInterval(() => sendUiState(st), 10_000);
    return () => window.clearInterval(t);
  }, [ready, recOn, myHand, meet.canHost, sendUiState]);

  // --- UI: счётчик непрочитанного чата ---
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(`/api/meet/${meet.id}/chat`);
        const d = await r.json().catch(() => ({}));
        if (!stop && r.ok) {
          const n = Array.isArray(d.messages) ? d.messages.length : 0;
          setChatCount(n);
          setChatSeen((seen) => (seen < 0 || panelRef.current === "chat" ? n : seen));
        }
      } catch {
        /* ignore */
      }
    };
    void load();
    const t = window.setInterval(() => void load(), 5000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [ready, meet.id]);
  useEffect(() => {
    panelRef.current = panel;
  }, [panel]);

  function react(emoji: string) {
    setReactOpen(false);
    setReactions((prev) => ({ ...prev, [meId]: { emoji, until: Date.now() + 4_000 } }));
    sendUiState({ react: emoji });
  }

  async function toggleRecord() {
    if (!meet.canHost || uploading) return;
    if (recOn) {
      await flushRec();
      wantRecRef.current = false;
      setWantRec(false);
      setRecDone(true);
      return;
    }
    if (recDone) return;
    wantRecRef.current = true;
    setWantRec(true);
    setRecFail("");
    ensureAudioCtx();
    startRec();
  }

  function openPanel(p: Panel | null) {
    if (p === "chat" && chatCount >= 0) setChatSeen(chatCount);
    setPanel(p);
  }

  function togglePanel(p: Panel) {
    openPanel(panel === p ? null : p);
  }

  const sharer = screen ? meId : peers.find((p) => p.screenOn)?.id || "";
  const presenter = large && sharer ? sharer : "";
  const errInfo = errKind ? mediaErrorInfo(errKind) : null;
  const permLabel = (s: PermissionFlag) => (s === "granted" ? "разрешён" : s === "denied" ? "запрещён" : s === "prompt" ? "ещё не спрашивали" : "неизвестно");
  const canJoin = iceReady && Boolean(localStream || listenOnly);
  const sinkId = prefs.audioOutputId;
  const myName = meet.myName || "Вы";
  const hasMic = Boolean(localStream?.getAudioTracks().length);
  const recVisible = recOn || recRemoteUntil > now;
  const unread = chatCount > 0 && chatSeen >= 0 && panel !== "chat" ? Math.max(0, chatCount - chatSeen) : 0;
  const activeReaction = (id: string) => {
    const r = reactions[id];
    return r && r.until > now ? r.emoji : undefined;
  };
  const handUp = (id: string) => (id === meId ? myHand : (hands[id] || 0) > now);

  return (
    <div ref={wrap} className="fixed inset-0 z-[60] flex flex-col bg-[#0b1724] text-white">
      {!ready ? (
        lobbyView()
      ) : (
        inCallView()
      )}
      {lanFail ? (
        <p className="pointer-events-none absolute left-1/2 top-14 z-[75] -translate-x-1/2 rounded-full bg-[#3a2a10] px-4 py-2 text-center text-xs text-gold-2 shadow-lg ring-1 ring-gold/40">
          Связь оборвалась, пробуем собрать снова. Если тишина больше нескольких секунд — выйдите и войдите ещё раз.
        </p>
      ) : null}
    </div>
  );

  // ---------- Экран входа ----------
  function lobbyView() {
    const others = lobbyPeers;
    const shown = others.slice(0, 5);
    const names = others.map((p) => p.fullName.split(/\s+/).slice(0, 2).join(" "));
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="meet-lobby">
        <header className="flex items-center justify-between px-4 py-3 md:px-8 md:py-4">
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2"
            onClick={() => void hangup()}
          >
            <ArrowLeft size={16} /> К карточке
          </button>
          <span className="text-xs uppercase tracking-[0.2em] text-white/35">Видеал · созвон</span>
        </header>
        <div className="mx-auto grid w-full max-w-6xl flex-1 content-center items-center gap-6 px-4 pb-10 md:grid-cols-[minmax(0,1fr)_340px] md:gap-10 md:px-8">
          <section className="min-w-0">
            <div className="relative aspect-video w-full overflow-hidden rounded-3xl bg-[#13263a] shadow-[0_30px_80px_rgba(0,0,0,0.45)] ring-1 ring-white/10">
              <video
                className={cx("absolute inset-0 h-full w-full -scale-x-100 object-cover", localStream && cam ? "" : "opacity-0")}
                autoPlay
                muted
                playsInline
                ref={(el) => {
                  if (el && el.srcObject !== localStream) el.srcObject = localStream;
                }}
              />
              {!localStream ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
                  <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-white/10">
                    <VideoOff size={28} className="text-white/70" />
                  </span>
                  <p className="max-w-sm text-sm text-white/70">
                    {iceReady ? "Камера и микрофон выключены. Браузер спросит разрешение после нажатия." : "Подключаем серверы связи…"}
                  </p>
                  <button
                    type="button"
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-[#16324f] shadow-lg transition hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#13263a]"
                    data-testid="meet-enable-media"
                    onClick={() => void enableMedia()}
                  >
                    <Mic size={16} /> Включить микрофон и камеру
                  </button>
                </div>
              ) : !cam ? (
                <div className="absolute inset-0 flex items-center justify-center">
                  <PersonBubble name={myName} size={112} />
                </div>
              ) : null}
              <span className="absolute left-3 top-3 rounded-lg bg-black/50 px-2.5 py-1 text-xs text-white/90 backdrop-blur-sm">{myName}</span>
              {localStream ? (
                <div className="absolute inset-x-0 bottom-4 flex items-center justify-center gap-3">
                  <CtrlButton label={mic ? "Выключить микрофон" : "Включить микрофон"} tone={mic ? "default" : "off"} onClick={() => void toggleMic()} className="bg-black/40 backdrop-blur">
                    {mic ? <Mic size={20} /> : <MicOff size={20} />}
                  </CtrlButton>
                  <CtrlButton label={cam ? "Выключить камеру" : "Включить камеру"} tone={cam ? "default" : "off"} onClick={() => void toggleCam()} className="bg-black/40 backdrop-blur">
                    {cam ? <Video size={20} /> : <VideoOff size={20} />}
                  </CtrlButton>
                </div>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2" data-testid="meet-device-picker">
              <DevicePill
                icon={
                  hasMic ? (
                    <span data-testid="meet-meter" aria-label="Уровень микрофона" className="inline-flex">
                      <MicLevelIcon level={micLevel} on={mic} size={18} />
                    </span>
                  ) : (
                    <Mic size={18} />
                  )
                }
                label="Микрофон"
                testId="meet-device-audio"
                items={devices.audioInputs}
                value={prefs.audioInputId}
                onPick={(id) => void switchInput("audio", id)}
              />
              <DevicePill
                icon={<Video size={18} />}
                label="Камера"
                testId="meet-device-video"
                items={devices.videoInputs}
                value={prefs.videoInputId}
                onPick={(id) => void switchInput("video", id)}
              />
              <DevicePill
                icon={<Volume2 size={18} />}
                label="Динамик"
                testId="meet-device-speaker"
                items={devices.audioOutputs}
                value={prefs.audioOutputId}
                onPick={(id) => switchSpeaker(id)}
              />
            </div>
            <p className="mt-2 text-center text-xs text-white/40" data-testid="meet-perm-state">
              Микрофон: {permLabel(permMic)}. Камера: {permLabel(permCam)}.
            </p>
            {cameraFailed ? (
              <p className="mx-auto mt-3 max-w-md rounded-xl bg-gold/15 px-4 py-2 text-center text-sm text-gold-2 ring-1 ring-gold/30" data-testid="meet-cam-failed">
                Камера недоступна, вы можете войти с микрофоном.
              </p>
            ) : null}
          </section>

          <aside className="flex min-w-0 flex-col gap-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">Совещание</p>
              <h1 className="mt-1 font-serif text-2xl leading-tight md:text-3xl">{meet.title}</h1>
              {meet.place ? <p className="mt-1 text-sm text-white/55">{meet.place}</p> : null}
            </div>
            <div className="flex items-center gap-3" data-testid="meet-lobby-peers">
              {shown.length ? (
                <div className="flex -space-x-2">
                  {shown.map((p) => (
                    <PersonBubble key={p.id} name={p.fullName} photoFileId={p.photoFileId} size={36} className="ring-2 ring-[#0b1724]" />
                  ))}
                  {others.length > shown.length ? (
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-xs font-semibold ring-2 ring-[#0b1724]">
                      +{others.length - shown.length}
                    </span>
                  ) : null}
                </div>
              ) : (
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
                  <Users size={16} className="text-white/60" />
                </span>
              )}
              <p className="min-w-0 text-sm text-white/70">
                {others.length
                  ? `В звонке: ${names.slice(0, 2).join(", ")}${others.length > 2 ? ` и ещё ${others.length - 2}` : ""}`
                  : "Пока никого нет — вы будете первым"}
              </p>
            </div>

            {err || errInfo ? (
              <div className="rounded-2xl bg-bad/15 p-4 text-sm ring-1 ring-bad/40" data-testid="meet-error" data-error-kind={errKind || ""}>
                <p className="flex items-start gap-2 font-semibold text-[#ffb4ab]">
                  <ShieldAlert size={18} className="mt-0.5 shrink-0" />
                  <span>{errInfo?.title || err}</span>
                </p>
                {errInfo ? <p className="mt-2 text-white/80">{errInfo.body}</p> : null}
                {err && errInfo && err !== errInfo.title ? <p className="mt-2 text-white/80">{err}</p> : null}
                {errInfo?.httpsHint ? (
                  httpsHref ? (
                    <p className="mt-2 text-white/80">
                      Откройте по{" "}
                      <a className="break-all font-medium text-gold-2 underline underline-offset-2 hover:text-white" href={httpsHref} data-testid="meet-https-link">
                        {httpsHref}
                      </a>
                    </p>
                  ) : (
                    <p className="mt-2 text-white/80" data-testid="meet-https-missing">
                      Откройте созвон по https://. Автоматическая ссылка недоступна: адрес не из http.
                    </p>
                  )
                ) : null}
                {errInfo?.retry ? (
                  <button
                    type="button"
                    className="mt-3 inline-flex h-9 items-center gap-2 rounded-full bg-white/15 px-4 text-white transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2"
                    data-testid="meet-retry"
                    onClick={() => void enableMedia()}
                  >
                    <RefreshCw size={14} /> Попробовать снова
                  </button>
                ) : null}
              </div>
            ) : null}

            {meet.recordConsent || meet.canHost ? (
              <div className="space-y-2">
                {meet.recordConsent ? (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm text-white/80 ring-1 ring-white/10 hover:bg-white/[0.07]" data-testid="meet-consent">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--gold-2)]" />
                    Согласен на запись этого совещания
                  </label>
                ) : null}
                {meet.canHost ? (
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm text-white/80 ring-1 ring-white/10 hover:bg-white/[0.07]" data-testid="meet-want-rec">
                    <input type="checkbox" checked={wantRec} onChange={(e) => setWantRec(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--gold-2)]" />
                    <span>
                      Писать звук и после звонка собрать сводку
                      <span className="block text-xs text-white/45">По умолчанию выключено. Запись можно включить и в звонке — участники увидят значок «Идёт запись».</span>
                    </span>
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] md:grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto]">
              <button
                type="button"
                className="inline-flex h-12 items-center justify-center rounded-full bg-gold-2 px-8 text-base font-semibold text-[#16324f] shadow-lg transition hover:bg-[color-mix(in_srgb,var(--gold-2)_85%,#fff)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b1724] disabled:cursor-not-allowed disabled:opacity-40"
                data-testid="meet-join"
                disabled={!canJoin}
                onClick={() => void join(false)}
              >
                Войти
              </button>
              <button
                type="button"
                title="Только слушать и смотреть"
                aria-label="Только слушать и смотреть"
                className="inline-flex h-12 items-center justify-center rounded-full bg-white/10 px-6 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2 disabled:opacity-40"
                data-testid="meet-listen-only"
                disabled={!iceReady}
                onClick={() => void join(true)}
              >
                Только слушать
              </button>
            </div>
            <p className="-mt-2 text-xs text-white/40">
              {iceReady
                ? localStream
                  ? "Устройства готовы. Микрофон и камеру можно переключить и в звонке."
                  : "«Только слушать» — без микрофона и камеры, включить их можно уже в звонке."
                : "Подключаем серверы связи…"}
            </p>
          </aside>
        </div>
      </div>
    );
  }

  // ---------- Звонок ----------
  function inCallView() {
    const meTile = {
      id: meId,
      name: "Вы",
      photo: "",
      stream: localStream,
      self: true,
      videoOn: cam || screen,
      micOff: !mic || !hasMic,
      sharing: screen,
    };
    const tiles = [
      meTile,
      ...peers.map((p) => ({
        id: p.id,
        name: p.fullName,
        photo: p.photoFileId,
        stream: remote[p.id] || null,
        self: false,
        videoOn: p.videoOn || p.screenOn,
        micOff: !p.audioOn,
        sharing: p.screenOn,
      })),
    ];
    const big = presenter ? tiles.find((t) => t.id === presenter) : undefined;
    const strip = big ? tiles.filter((t) => t.id !== big.id) : tiles;
    const elapsed = callStartAt ? now - callStartAt : 0;
    const status = listenOnly && !hasMic
      ? "Только слушаете и смотрите"
      : cameraFailed && !cam
        ? "Камера недоступна, вы в эфире с микрофоном"
        : "";
    return (
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-3 px-3 pb-1 pt-3 md:px-5">
            <p className="min-w-0 truncate font-serif text-base md:text-lg" title={meet.title}>
              {meet.title}
            </p>
            <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs tabular-nums text-white/75" data-testid="meet-timer">
              {formatCallTime(elapsed)}
            </span>
            {recVisible ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-bad/90 px-2.5 py-0.5 text-xs font-medium text-white" data-testid="meet-rec-badge">
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> Идёт запись
              </span>
            ) : null}
            {uploading ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-white/60">
                <Loader2 size={12} className="animate-spin" /> отправляем запись…
              </span>
            ) : null}
            {recFail ? <span className="hidden shrink-0 text-xs text-[#ffb4ab] md:inline">запись не ушла, загрузите файл на карточке</span> : null}
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs text-white/55">
              <Users size={14} /> {peers.length + 1}
            </span>
          </header>
          {status ? (
            <p
              className="mx-auto mt-1 rounded-full bg-gold/15 px-3 py-1 text-center text-xs text-gold-2 ring-1 ring-gold/30"
              data-testid={cameraFailed && !cam ? "meet-cam-failed" : "meet-listen-banner"}
            >
              {status === "Только слушаете и смотрите" ? "Режим «только слушать и смотреть». Микрофон и камеру можно включить кнопками ниже." : status}
            </p>
          ) : null}
          {err ? <p className="mx-auto mt-1 max-w-xl px-3 text-center text-xs text-[#ffb4ab]">{err}</p> : null}

          <div className="relative min-h-0 flex-1 px-2 pb-[76px] pt-2 md:px-4 md:pb-[88px]">
            {big ? (
              <div className="flex h-full min-h-0 flex-col gap-2 md:flex-row md:gap-3" data-testid="meet-presenter">
                <VideoTile
                  stream={big.stream}
                  name={big.name}
                  photoFileId={big.photo}
                  self={big.self}
                  videoOn
                  sharing
                  micOff={big.micOff}
                  fit="contain"
                  speaking={speakingIds.has(big.id)}
                  hand={handUp(big.id)}
                  reaction={activeReaction(big.id)}
                  sinkId={sinkId}
                  className="min-h-0 flex-1"
                />
                <div className="flex shrink-0 gap-2 overflow-x-auto md:w-56 md:flex-col md:overflow-y-auto md:overflow-x-hidden">
                  {strip.map((t) => (
                    <VideoTile
                      key={t.id}
                      stream={t.stream}
                      name={t.name}
                      photoFileId={t.photo}
                      self={t.self}
                      videoOn={t.videoOn}
                      micOff={t.micOff}
                      sharing={t.sharing}
                      speaking={speakingIds.has(t.id)}
                      hand={handUp(t.id)}
                      reaction={activeReaction(t.id)}
                      sinkId={sinkId}
                      className="aspect-video w-36 shrink-0 md:w-full"
                    />
                  ))}
                </div>
              </div>
            ) : (
              <TileGrid count={tiles.length}>
                {(style) =>
                  tiles.map((t) => (
                    <VideoTile
                      key={t.id}
                      testId="meet-tile"
                      stream={t.stream}
                      name={t.name}
                      photoFileId={t.photo}
                      self={t.self}
                      videoOn={t.videoOn}
                      micOff={t.micOff}
                      sharing={t.sharing}
                      speaking={speakingIds.has(t.id)}
                      hand={handUp(t.id)}
                      reaction={activeReaction(t.id)}
                      sinkId={sinkId}
                      style={style}
                    />
                  ))
                }
              </TileGrid>
            )}
          </div>

          {controlBarView()}
        </div>
        {panel ? sidePanelView() : null}
      </div>
    );
  }

  // ---------- Нижняя плавающая панель ----------
  function controlBarView() {
    const micMenu = (
      <>
        <DeviceSection title="Микрофон" items={devices.audioInputs} value={prefs.audioInputId} onPick={(id) => void switchInput("audio", id)} />
        <div className="my-1 h-px bg-white/10" />
        <DeviceSection
          title="Динамик"
          items={devices.audioOutputs}
          value={prefs.audioOutputId}
          onPick={(id) => switchSpeaker(id)}
          empty="Браузер не даёт выбрать динамик (так в Safari и Firefox)"
        />
      </>
    );
    const camMenu = <DeviceSection title="Камера" items={devices.videoInputs} value={prefs.videoInputId} onPick={(id) => void switchInput("video", id)} />;
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-[70] flex justify-center px-2 md:bottom-4">
        <div
          className="pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full bg-[#13263a]/95 px-2 py-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.5)] ring-1 ring-white/10 backdrop-blur md:gap-2 md:overflow-visible md:px-3 md:py-2"
          data-testid="meet-controls"
        >
          <SplitControl menu={micMenu} menuLabel="Выбрать микрофон и динамик" testId="meet-mic-menu">
            <CtrlButton label={mic && hasMic ? "Выключить микрофон" : "Включить микрофон"} tone={mic && hasMic ? "default" : "off"} onClick={() => void toggleMic()} testId="meet-btn-mic">
              {mic && hasMic ? <MicLevelIcon level={micLevel} /> : <MicOff size={20} />}
            </CtrlButton>
          </SplitControl>
          <SplitControl menu={camMenu} menuLabel="Выбрать камеру" testId="meet-cam-menu">
            <CtrlButton label={cam ? "Выключить камеру" : "Включить камеру"} tone={cam ? "default" : "off"} onClick={() => void toggleCam()} testId="meet-btn-cam">
              {cam ? <Video size={20} /> : <VideoOff size={20} />}
            </CtrlButton>
          </SplitControl>
          {canShare ? (
            <CtrlButton label="Показать экран" tone={screen ? "active" : "default"} pressed={screen} onClick={() => void toggleScreen()} testId="meet-btn-screen" showFrom="sm">
              <MonitorUp size={20} />
            </CtrlButton>
          ) : null}
          <div className="relative">
            <CtrlButton label="Реакции" pressed={reactOpen} onClick={() => setReactOpen((v) => !v)} testId="meet-btn-react">
              <SmilePlus size={20} />
            </CtrlButton>
            <Popover open={reactOpen} onClose={() => setReactOpen(false)}>
              <div className="flex gap-1">
                {MEET_REACTIONS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    className="h-11 w-11 rounded-xl text-2xl transition hover:scale-110 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2"
                    onClick={() => react(e)}
                    aria-label={`Реакция ${e}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2 sm:hidden"
                onClick={() => {
                  setReactOpen(false);
                  setMyHand((v) => !v);
                }}
              >
                <Hand size={16} /> {myHand ? "Опустить руку" : "Поднять руку"}
              </button>
            </Popover>
          </div>
          <CtrlButton label={myHand ? "Опустить руку" : "Поднять руку"} tone={myHand ? "active" : "default"} pressed={myHand} onClick={() => setMyHand((v) => !v)} testId="meet-btn-hand" showFrom="sm">
            <Hand size={20} />
          </CtrlButton>
          <span className="mx-0.5 hidden h-6 w-px bg-white/15 md:block" />
          <CtrlButton label="Чат" tone={panel === "chat" ? "active" : "default"} pressed={panel === "chat"} onClick={() => togglePanel("chat")} testId="meet-btn-chat" badge={unread || undefined}>
            <MessageCircle size={20} />
          </CtrlButton>
          <CtrlButton label="Участники" tone={panel === "people" ? "active" : "default"} pressed={panel === "people"} onClick={() => togglePanel("people")} testId="meet-btn-people" showFrom="sm">
            <Users size={20} />
          </CtrlButton>
          <CtrlButton label="Файлы совещания" tone={panel === "files" ? "active" : "default"} pressed={panel === "files"} onClick={() => togglePanel("files")} testId="meet-btn-files" showFrom="sm" badge={meet.files.length || undefined}>
            <FileText size={20} />
          </CtrlButton>
          <CtrlButton label="Панель: участники и файлы" onClick={() => togglePanel("people")} className="sm:hidden" testId="meet-btn-panel">
            <PanelRightOpen size={20} />
          </CtrlButton>
          {meet.canHost ? (
            <CtrlButton
              label={recOn ? "Остановить запись и отправить" : recDone ? "Запись уже отправлена" : "Начать запись звука"}
              tone={recOn ? "danger" : "default"}
              pressed={recOn}
              disabled={uploading || (recDone && !recOn)}
              onClick={() => void toggleRecord()}
              testId="meet-btn-rec"
            >
              {uploading ? <Loader2 size={20} className="animate-spin" /> : <Circle size={18} className={recOn ? "fill-white" : "fill-[#ff8a80] text-[#ff8a80]"} />}
            </CtrlButton>
          ) : null}
          {sharer ? (
            <CtrlButton label={large ? "Сетка" : "Режим докладчика"} onClick={() => setLarge((v) => !v)} showFrom="md" testId="meet-btn-layout">
              {large ? <LayoutGrid size={20} /> : <Presentation size={20} />}
            </CtrlButton>
          ) : null}
          <CtrlButton label="На весь экран" onClick={() => void full()} showFrom="md">
            {isFull ? <Minimize size={20} /> : <Maximize size={20} />}
          </CtrlButton>
          <div className="relative ml-1">
            <CtrlButton
              label={meet.canHost ? "Выйти или завершить созвон" : "Выйти"}
              tone="danger"
              wide
              onClick={() => (meet.canHost ? setLeaveOpen((v) => !v) : void hangup(false))}
              testId="meet-btn-leave"
            >
              <PhoneOff size={20} />
              <span className="hidden text-sm font-semibold lg:inline">Выйти</span>
            </CtrlButton>
            {meet.canHost ? (
              <Popover open={leaveOpen} onClose={() => setLeaveOpen(false)} align="right">
                <button type="button" className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-white/10" onClick={() => void hangup(false)}>
                  <PhoneOff size={16} /> Выйти из звонка
                </button>
                <button type="button" className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[#ffb4ab] hover:bg-bad/20" onClick={() => void hangup(true)}>
                  <X size={16} /> Завершить для всех
                </button>
              </Popover>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  // ---------- Боковая панель: чат / участники / файлы ----------
  function sidePanelView() {
    const tabs: { id: Panel; label: string }[] = [
      { id: "chat", label: "Чат" },
      { id: "people", label: `Участники · ${peers.length + 1}` },
      { id: "files", label: `Файлы · ${meet.files.length}` },
    ];
    return (
      <>
        <button type="button" aria-label="Закрыть панель" className="fixed inset-0 z-[71] bg-black/40 md:hidden" onClick={() => openPanel(null)} />
        <aside
          className="fixed inset-x-0 bottom-0 z-[72] flex h-[72dvh] flex-col rounded-t-3xl bg-[#13263a] shadow-2xl ring-1 ring-white/10 md:static md:z-auto md:my-3 md:mr-3 md:h-auto md:w-[360px] md:shrink-0 md:rounded-2xl"
          data-testid="meet-side-panel"
          data-panel={panel || ""}
        >
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/20 md:hidden" />
          <div className="flex items-center gap-1 border-b border-white/10 px-3 pb-2 pt-2 md:pt-3">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openPanel(t.id)}
                className={cx(
                  "rounded-full px-3 py-1.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2",
                  panel === t.id ? "bg-white/15 font-semibold text-white" : "text-white/60 hover:bg-white/10 hover:text-white",
                )}
              >
                {t.label}
              </button>
            ))}
            <button
              type="button"
              aria-label="Закрыть"
              className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-2"
              onClick={() => openPanel(null)}
            >
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden p-3">
            {panel === "chat" ? (
              <div className="h-full text-navy">
                <MeetChat meetingId={meet.id} live dark />
              </div>
            ) : panel === "people" ? (
              <ul className="h-full space-y-1 overflow-auto" data-testid="meet-people">
                <PersonRow name={`${myName} (вы)`} photo="" micOff={!mic || !hasMic} hand={myHand} speaking={speakingIds.has(meId)} />
                {peers.map((p) => (
                  <PersonRow key={p.id} name={p.fullName} photo={p.photoFileId} micOff={!p.audioOn} hand={handUp(p.id)} speaking={speakingIds.has(p.id)} screen={p.screenOn} />
                ))}
              </ul>
            ) : (
              <div className="h-full overflow-auto">
                {meet.files.length ? <MeetFileGrid files={meet.files} dark /> : <p className="text-sm text-white/55">К совещанию не приложено файлов. Добавить их можно на карточке совещания.</p>}
              </div>
            )}
          </div>
        </aside>
      </>
    );
  }
}

function PersonRow({ name, photo, micOff, hand, speaking, screen }: { name: string; photo: string; micOff: boolean; hand: boolean; speaking: boolean; screen?: boolean }) {
  return (
    <li className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5">
      <PersonBubble name={name} photoFileId={photo} size={32} className={speaking ? "ring-2 ring-gold-2" : ""} />
      <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
      {screen ? <MonitorUp size={16} className="text-gold-2" aria-label="Показывает экран" /> : null}
      {hand ? <Hand size={16} className="text-gold-2" aria-label="Подняла руку" /> : null}
      {micOff ? <MicOff size={16} className="text-[#ff8a80]" aria-label="Микрофон выключен" /> : <Mic size={16} className="text-white/50" aria-label="Микрофон включён" />}
    </li>
  );
}

/** Выпадающий список устройства в лобби: иконка + нативный select (доступно с клавиатуры). */
function DevicePill({
  icon,
  label,
  testId,
  items,
  value,
  onPick,
}: {
  icon: ReactNode;
  label: string;
  testId: string;
  items: { deviceId: string; label: string }[];
  value?: string;
  onPick: (id: string) => void;
}) {
  const disabled = !items.length;
  return (
    <label
      className={cx(
        "flex h-10 min-w-0 max-w-full items-center gap-2 rounded-full bg-white/[0.07] pl-3 pr-2 text-sm text-white/85 ring-1 ring-white/10 transition focus-within:ring-2 focus-within:ring-gold-2 hover:bg-white/[0.12] sm:max-w-[260px]",
        disabled && "opacity-60",
      )}
      title={label}
    >
      <span className="shrink-0 text-white">{icon}</span>
      <span className="sr-only">{label}</span>
      <select
        className="min-w-0 flex-1 cursor-pointer truncate bg-transparent py-1 pr-1 text-sm outline-none disabled:cursor-not-allowed [&>option]:bg-[#13263a]"
        data-testid={testId}
        disabled={disabled}
        value={value || items[0]?.deviceId || ""}
        onChange={(e) => onPick(e.target.value)}
      >
        {items.length ? (
          items.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))
        ) : (
          <option value="">{label}: после разрешения</option>
        )}
      </select>
    </label>
  );
}

/** Адаптивная сетка плиток 16:9: размер считает gridLayout по фактической области. */
function TileGrid({ count, children }: { count: number; children: (style: CSSProperties) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const g = gridLayout(count, size.w, size.h, { gap: 12 });
  const style: CSSProperties = g.tileW ? { width: g.tileW, height: g.tileH } : { width: "100%", aspectRatio: "16 / 9" };
  return (
    <div ref={ref} className="flex h-full w-full flex-wrap content-center items-center justify-center gap-3 overflow-hidden" data-testid="meet-grid" data-cols={g.cols}>
      {children(style)}
    </div>
  );
}
