import { useEffect, useRef, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { io } from "socket.io-client";
import VideoContainer from "../components/VideoContainer";
import ControlsBar from "../components/ControlsBar";
import Loader from "../../../shared/components/Loader";
import api from "../../../shared/utils/api";
import toast from "react-hot-toast";
import { Video, Copy, LogIn } from "lucide-react";

const BACKEND_URL = import.meta.env.VITE_WS_URL || "http://localhost:5001";
// 1:1 calls only (peers[0]). Add a TURN server here for calls across networks.
const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

const VideoConsultation = () => {
  const [searchParams] = useSearchParams();
  const appointmentId = searchParams.get("appointmentId");
  const roomIdFromUrl = searchParams.get("roomId");

  const [phase, setPhase] = useState("lobby"); // lobby | connecting | call
  const [roomIdInput, setRoomIdInput] = useState(roomIdFromUrl || "");
  const [roomId, setRoomId] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [peerConnected, setPeerConnected] = useState(false);

  const socketRef = useRef(null);
  const pcRef = useRef(null);
  const streamRef = useRef(null);
  const runRef = useRef(0); // guards against stale async setup (React StrictMode, fast navigation)

  const createPeerConnection = useCallback((stream, socket) => {
    const pc = new RTCPeerConnection(ICE_SERVERS);
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.ontrack = (e) => { setRemoteStream(e.streams[0]); setPeerConnected(true); };
    pc.onicecandidate = (e) => {
      if (e.candidate && pc._targetPeerId) {
        socket.emit("ice-candidate", { to: pc._targetPeerId, candidate: e.candidate });
      }
    };
    pc.onconnectionstatechange = () => {
      if (["disconnected", "failed"].includes(pc.connectionState)) {
        setPeerConnected(false);
        toast.error("Peer disconnected");
      }
    };
    return pc;
  }, []);

  const teardown = useCallback(() => {
    runRef.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    socketRef.current?.disconnect();
    socketRef.current = null;
  }, []);

  const backToLobby = useCallback(() => {
    teardown();
    setLocalStream(null);
    setRemoteStream(null);
    setPeerConnected(false);
    setRoomId(null);
    setPhase("lobby");
  }, [teardown]);

  // Start a call. Either pass an appointmentId (room is created/reused server-side)
  // or a roomId that the user typed/pasted.
  const startCall = useCallback(async ({ appointmentId: apptId, roomId: typedRoomId }) => {
    const myRun = ++runRef.current;
    const stale = () => runRef.current !== myRun;
    setPhase("connecting");

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch {
      toast.error("Camera/microphone access denied");
      if (!stale()) setPhase("lobby");
      return;
    }
    if (stale()) { stream.getTracks().forEach((t) => t.stop()); return; }
    streamRef.current = stream;
    setLocalStream(stream);

    let finalRoomId = typedRoomId;
    if (apptId) {
      try {
        const { data } = await api.post("/video/create-room", { appointmentId: apptId });
        finalRoomId = data.roomId;
      } catch (err) {
        toast.error(err?.response?.data?.message || "Could not open the video room");
        if (!stale()) backToLobby();
        return;
      }
      if (stale()) return;
    }
    setRoomId(finalRoomId);

    const token = localStorage.getItem("medassist_token");
    const socket = io(BACKEND_URL, { transports: ["websocket"], auth: { token } });
    socketRef.current = socket;

    socket.on("connect", () => socket.emit("join-room", finalRoomId));
    socket.on("connect_error", () => { toast.error("Could not reach the server"); backToLobby(); });
    // Server rejects wrong / unauthorized room IDs with an "error" event
    socket.on("error", ({ message }) => { toast.error(message || "Could not join room"); backToLobby(); });
    socket.on("room-full", ({ message }) => { toast.error(message || "Room is full"); backToLobby(); });

    socket.on("room-peers", async (peers) => {
      setPhase("call");
      if (!peers.length) return; // first one in waits; the second user sends the offer
      const peerId = peers[0];
      const pc = createPeerConnection(stream, socket);
      pc._targetPeerId = peerId;
      pcRef.current = pc;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("offer", { to: peerId, offer });
    });
    socket.on("peer-joined", () => toast("Participant joined"));
    socket.on("offer", async ({ from, offer }) => {
      const pc = createPeerConnection(stream, socket);
      pc._targetPeerId = from;
      pcRef.current = pc;
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit("answer", { to: from, answer });
    });
    socket.on("answer", async ({ answer }) => {
      await pcRef.current?.setRemoteDescription(new RTCSessionDescription(answer));
    });
    socket.on("ice-candidate", async ({ candidate }) => {
      try { await pcRef.current?.addIceCandidate(new RTCIceCandidate(candidate)); } catch { /* ignore */ }
    });
    socket.on("peer-left", () => {
      setPeerConnected(false);
      setRemoteStream(null);
      toast.error("The other participant left");
    });
  }, [createPeerConnection, backToLobby]);

  // Auto-start when opened from an appointment (or a shared ?roomId= link)
  useEffect(() => {
    if (appointmentId) startCall({ appointmentId });
    else if (roomIdFromUrl) startCall({ roomId: roomIdFromUrl.trim() });
    return teardown;
  }, [appointmentId, roomIdFromUrl, startCall, teardown]);

  const handleJoinById = (e) => {
    e.preventDefault();
    const id = roomIdInput.trim();
    if (!id) { toast.error("Enter a Room ID"); return; }
    startCall({ roomId: id });
  };

  const handleToggleMute = () => {
    if (!localStream) return;
    localStream.getAudioTracks().forEach((t) => { t.enabled = muted; });
    setMuted((m) => !m);
  };
  const handleToggleVideo = () => {
    if (!localStream) return;
    localStream.getVideoTracks().forEach((t) => { t.enabled = videoOff; });
    setVideoOff((v) => !v);
  };
  const handleHangUp = () => { teardown(); window.history.back(); };

  if (phase === "connecting") return <Loader label="Connecting to video room..." />;

  // Lobby: place to enter a Room ID
  if (phase === "lobby") {
    return (
      <div style={{ maxWidth: "460px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "1.25rem" }}>
          <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: "#ecfdf5", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Video size={18} color="#059669" />
          </div>
          <h1 className="page-title">Video Consultation</h1>
        </div>

        <form onSubmit={handleJoinById}>
          <label style={{ fontSize: "13px", fontWeight: 600 }}>Join with Room ID</label>
          <input
            className="input-ui mt-1"
            placeholder="Paste the Room ID here"
            value={roomIdInput}
            onChange={(e) => setRoomIdInput(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn-primary" style={{ marginTop: "0.75rem", display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <LogIn size={15} /> Join call
          </button>
        </form>

        <p style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "1rem" }}>
          You can only join rooms for your own appointments. You can also start a call
          from the Join button on an appointment.
        </p>
      </div>
    );
  }

  // In call
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "1.25rem" }}>
        <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: "#ecfdf5", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Video size={18} color="#059669" />
        </div>
        <div>
          <h1 className="page-title">Video Consultation</h1>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: peerConnected ? "#22c55e" : "#94a3b8", display: "inline-block" }} />
            <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>{peerConnected ? "Connected" : "Waiting for participant..."}</span>
            {roomId && (
              <button
                onClick={() => { navigator.clipboard.writeText(roomId); toast.success("Room ID copied"); }}
                style={{ marginLeft: "6px", display: "flex", alignItems: "center", gap: "4px", padding: "2px 8px", borderRadius: "6px", background: "var(--surface)", border: "1px solid var(--border)", fontSize: "11px", color: "var(--text-muted)", cursor: "pointer" }}
              >
                <Copy size={11} /> {roomId}
              </button>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", marginBottom: "1rem", height: "calc(100vh - 20rem)" }}>
        <VideoContainer stream={localStream} label="You" muted />
        {remoteStream ? (
          <VideoContainer stream={remoteStream} label="Participant" />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "0.75rem", borderRadius: "14px", background: "#0f172a", color: "rgba(255,255,255,0.4)" }}>
            <div style={{ width: "40px", height: "40px", borderRadius: "50%", border: "3px solid rgba(255,255,255,0.15)", borderTopColor: "rgba(255,255,255,0.5)", animation: "spin 1s linear infinite" }} />
            <p style={{ margin: 0, fontSize: "13px" }}>Waiting for participant...</p>
          </div>
        )}
      </div>

      <ControlsBar muted={muted} videoOff={videoOff} onToggleMute={handleToggleMute} onToggleVideo={handleToggleVideo} onHangUp={handleHangUp} />
    </div>
  );
};

export default VideoConsultation;
