"use client";

import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import Peer from "simple-peer";

const API = "http://127.0.0.1:8000";

type Participant = {
  id: number;
  display_name?: string;
  name?: string;
  is_host?: boolean;
};

type OnlinePeer = {
  participantId: number;
  peerId: string;
  isHost: boolean;
};

type PeerConnection = {
  peer: any;
};

export default function MeetingRoom() {
  const params = useParams();
  const router = useRouter();
  const meetingId = params.meetingId as string;

  const [meeting, setMeeting] = useState<any>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [onlinePeers, setOnlinePeers] = useState<OnlinePeer[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<
    { peerId: string; stream: MediaStream }[]
  >([]);

  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [showParticipants, setShowParticipants] = useState(false);
  const [showMeetingInfo, setShowMeetingInfo] = useState(false);
  const [removingParticipant, setRemovingParticipant] =
    useState<number | null>(null);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Record<string, PeerConnection>>({});
  const peerIdRef = useRef("");
  const messageTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(false);

  const showMessage = (text: string) => {
    setMessage(text);

    if (messageTimerRef.current) {
      clearTimeout(messageTimerRef.current);
    }

    messageTimerRef.current = setTimeout(() => {
      setMessage("");
    }, 3000);
  };

  const getCurrentStream = () =>
    screenStreamRef.current || cameraStreamRef.current;

  const updateLocalVideo = () => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = getCurrentStream();
    }
  };

  const fetchMeeting = useCallback(async () => {
    try {
      const response = await fetch(`${API}/meetings/${meetingId}`);

      if (response.ok) {
        setMeeting(await response.json());
      }
    } catch (error) {
      console.error("Meeting fetch error:", error);
    }
  }, [meetingId]);

  const fetchParticipants = useCallback(async () => {
    try {
      const response = await fetch(
        `${API}/meetings/${meetingId}/participants`
      );

      if (response.ok) {
        const data = await response.json();
        setParticipants(
          Array.isArray(data) ? data : data.participants || []
        );
      }
    } catch (error) {
      console.error("Participant fetch error:", error);
    }
  }, [meetingId]);

  const removePeer = (targetPeerId: string) => {
    const connection = peersRef.current[targetPeerId];

    if (connection) {
      try {
        connection.peer.destroy();
      } catch (error) {
        console.error(error);
      }

      delete peersRef.current[targetPeerId];
    }

    setRemoteStreams((previous) =>
      previous.filter((item) => item.peerId !== targetPeerId)
    );

    setOnlinePeers((previous) =>
      previous.filter((item) => item.peerId !== targetPeerId)
    );
  };

  const createPeer = (
    targetPeerId: string,
    initiator: boolean
  ) => {
    if (peersRef.current[targetPeerId]) {
      return peersRef.current[targetPeerId].peer;
    }

    const stream = getCurrentStream();

    const peer = new Peer({
      initiator,
      trickle: true,
      stream: stream || undefined,
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      },
    });

    peersRef.current[targetPeerId] = { peer };

    peer.on("signal", (signal: any) => {
      if (socketRef.current?.readyState !== WebSocket.OPEN) return;

      socketRef.current.send(
        JSON.stringify({
          type: "signal",
          target: targetPeerId,
          to: targetPeerId,
          signal,
        })
      );
    });

    peer.on("stream", (remoteStream: MediaStream) => {
      setRemoteStreams((previous) => {
        if (previous.some((item) => item.peerId === targetPeerId)) {
          return previous.map((item) =>
            item.peerId === targetPeerId
              ? { peerId: targetPeerId, stream: remoteStream }
              : item
          );
        }

        return [
          ...previous,
          { peerId: targetPeerId, stream: remoteStream },
        ];
      });
    });

    peer.on("close", () => {
      removePeer(targetPeerId);
    });

    peer.on("error", (error: any) => {
      console.error("Peer error:", error);
    });

    return peer;
  };

  const startMedia = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      cameraStreamRef.current = stream;

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      return stream;
    } catch (error) {
      console.error("Media error:", error);
      showMessage("Please allow camera and microphone access.");
      return null;
    }
  };

  const connectSocket = () => {
    if (socketRef.current?.readyState === WebSocket.OPEN) return;

    const protocol =
      window.location.protocol === "https:" ? "wss:" : "ws:";

    const socket = new WebSocket(
      `${protocol}//127.0.0.1:8000/ws/${meetingId}`
    );

    socketRef.current = socket;

    socket.onopen = () => {
      const participantId = localStorage.getItem(
        `meeting_${meetingId}_participant`
      );

      const hostToken = localStorage.getItem(
        `meeting_${meetingId}_host`
      );

      peerIdRef.current = crypto.randomUUID();

      socket.send(
        JSON.stringify({
          type: "join",
          peerId: peerIdRef.current,
          participantId: participantId
            ? Number(participantId)
            : null,
          hostToken,
        })
      );
    };

    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);

      switch (data.type) {
        case "existing-peers": {
          const peers: string[] = data.peers || [];
          const details = data.peerDetails || [];

          const detailList = Array.isArray(details)
            ? details
            : Object.entries(details).map(([peerId, value]: any) => ({
                peerId,
                ...value,
              }));

          const mappedPeers: OnlinePeer[] = detailList
            .filter((item: any) => item.peerId && item.participantId)
            .map((item: any) => ({
              participantId: Number(item.participantId),
              peerId: item.peerId,
              isHost: Boolean(item.isHost),
            }));

          setOnlinePeers(mappedPeers);

          peers.forEach((peerId) => {
            if (!peersRef.current[peerId]) {
              createPeer(peerId, true);
            }
          });

          break;
        }

        case "peer-joined": {
          if (
            data.peerId &&
            data.peerId !== peerIdRef.current &&
            !peersRef.current[data.peerId]
          ) {
            createPeer(data.peerId, false);
          }

          if (data.peerId && data.participantId) {
            setOnlinePeers((previous) => {
              const filtered = previous.filter(
                (item) => item.peerId !== data.peerId
              );

              return [
                ...filtered,
                {
                  participantId: Number(data.participantId),
                  peerId: data.peerId,
                  isHost: Boolean(data.isHost),
                },
              ];
            });
          }

          fetchParticipants();
          break;
        }

        case "signal": {
          const peer = peersRef.current[data.from]?.peer;

          if (peer && data.signal) {
            try {
              peer.signal(data.signal);
            } catch (error) {
              console.error("Signal processing error:", error);
            }
          }

          break;
        }

        case "peer-left": {
          if (data.peerId) {
            removePeer(data.peerId);
          }

          fetchParticipants();
          break;
        }

        case "mute-all": {
          cameraStreamRef.current?.getAudioTracks().forEach((track) => {
            track.enabled = false;
          });

          setMuted(true);
          showMessage("The host muted all participants.");
          break;
        }

        case "removed": {
          showMessage("You have been removed from this meeting.");
          cleanupMeeting();

          setTimeout(() => {
            router.push("/");
          }, 1500);

          break;
        }

        case "meeting-ended": {
          showMessage("The host ended this meeting.");
          cleanupMeeting();

          setTimeout(() => {
            router.push("/");
          }, 1500);

          break;
        }

        case "chat-message": {
          window.dispatchEvent(
            new CustomEvent("meeting-chat-message", {
              detail: data,
            })
          );
          break;
        }

        default:
          break;
      }
    };

    socket.onerror = (error) => {
      console.error("WebSocket error:", error);
    };

    socket.onclose = () => {
      console.log("Meeting socket disconnected.");
    };
  };

  useEffect(() => {
    if (!meetingId || mountedRef.current) return;

    mountedRef.current = true;

    const hostToken = localStorage.getItem(
      `meeting_${meetingId}_host`
    );

    setIsHost(Boolean(hostToken));

    const initialize = async () => {
      await fetchMeeting();
      await fetchParticipants();
      await startMedia();

      connectSocket();
      setLoading(false);
    };

    initialize();

    const interval = setInterval(() => {
      fetchMeeting();
      fetchParticipants();
    }, 5000);

    return () => {
      clearInterval(interval);
      mountedRef.current = false;
      cleanupMeeting();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  // MICROPHONE: controls the audio you send to others.
  const toggleMute = () => {
    const stream = cameraStreamRef.current;
    if (!stream) return;

    const next = !muted;

    stream.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });

    setMuted(next);
  };

  // SPEAKER: controls the audio you receive from others.
  const toggleSpeaker = () => {
    setSpeakerMuted((previous) => !previous);
  };

  const toggleCamera = () => {
    const stream = cameraStreamRef.current;
    if (!stream) return;

    const next = !cameraOff;

    stream.getVideoTracks().forEach((track) => {
      track.enabled = !next;
    });

    setCameraOff(next);
  };

  const startScreenShare = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });

      screenStreamRef.current = stream;

      const screenTrack = stream.getVideoTracks()[0];

      Object.values(peersRef.current).forEach(({ peer }) => {
        const sender = peer._pc
          ?.getSenders()
          .find((item: RTCRtpSender) => item.track?.kind === "video");

        if (sender) {
          sender.replaceTrack(screenTrack).catch(console.error);
        }
      });

      updateLocalVideo();
      setSharingScreen(true);

      screenTrack.onended = stopScreenShare;
    } catch (error) {
      console.error("Screen share error:", error);
      showMessage("Unable to share screen.");
    }
  };

  const stopScreenShare = () => {
    screenStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    screenStreamRef.current = null;

    const cameraTrack =
      cameraStreamRef.current?.getVideoTracks()[0];

    Object.values(peersRef.current).forEach(({ peer }) => {
      const sender = peer._pc
        ?.getSenders()
        .find((item: RTCRtpSender) => item.track?.kind === "video");

      if (sender && cameraTrack) {
        sender.replaceTrack(cameraTrack).catch(console.error);
      }
    });

    updateLocalVideo();
    setSharingScreen(false);
  };

  const copyInvite = async () => {
    const link = `${window.location.origin}/meeting/${meetingId}`;

    try {
      await navigator.clipboard.writeText(link);
      showMessage("Meeting link copied!");
    } catch {
      showMessage("Unable to copy meeting link.");
    }
  };

  const removeParticipant = (participant: Participant) => {
    if (!isHost || participant.is_host) return;

    const onlineParticipant = onlinePeers.find(
      (item) =>
        item.participantId === participant.id && !item.isHost
    );

    if (!onlineParticipant) {
      showMessage("Participant is not online.");
      return;
    }

    const name =
      participant.display_name || participant.name || "Participant";

    if (!window.confirm(`Remove ${name} from this meeting?`)) return;

    if (socketRef.current?.readyState !== WebSocket.OPEN) {
      showMessage("Meeting connection unavailable.");
      return;
    }

    setRemovingParticipant(participant.id);

    socketRef.current.send(
      JSON.stringify({
        type: "remove-participant",
        peerId: onlineParticipant.peerId,
      })
    );

    showMessage(`Removing ${name}...`);

    setTimeout(() => {
      setRemovingParticipant(null);
      fetchParticipants();
    }, 2000);
  };

  const cleanupMeeting = () => {
    Object.values(peersRef.current).forEach(({ peer }) => {
      try {
        peer.destroy();
      } catch (error) {
        console.error(error);
      }
    });

    peersRef.current = {};

    cameraStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    screenStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    cameraStreamRef.current = null;
    screenStreamRef.current = null;

    if (socketRef.current) {
      const socket = socketRef.current;
      socketRef.current = null;

      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }

    setRemoteStreams([]);
    setOnlinePeers([]);
  };

  const leaveMeeting = () => {
    cleanupMeeting();
    router.push("/");
  };

  const endMeeting = async () => {
    if (!isHost) return;

    if (
      !window.confirm(
        "Are you sure you want to end this meeting for everyone?"
      )
    ) {
      return;
    }

    const hostToken = localStorage.getItem(
      `meeting_${meetingId}_host`
    );

    try {
      await fetch(`${API}/meetings/${meetingId}/end`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-host-token": hostToken || "",
        },
      });

      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(
          JSON.stringify({ type: "end-meeting" })
        );
      }

      cleanupMeeting();
      router.push("/");
    } catch (error) {
      console.error(error);
      showMessage("Unable to end meeting.");
    }
  };

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loader"></div>
        <h2>Joining your meeting...</h2>

        <style jsx>{`
          .loading-screen {
            min-height: 100vh;
            background: #111827;
            color: white;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 20px;
          }

          .loader {
            width: 45px;
            height: 45px;
            border: 4px solid #374151;
            border-top-color: #6366f1;
            border-radius: 50%;
            animation: spin 1s linear infinite;
          }

          @keyframes spin {
            to {
              transform: rotate(360deg);
            }
          }
        `}</style>
      </div>
    );
  }

  return (
    <main className="meeting-page">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">M</span>
          <span>MeetSpace</span>
        </div>

        <div className="meeting-title">
          {meeting?.title || "Video Meeting"}
        </div>

        <div className="top-actions">
          <button onClick={() => setShowMeetingInfo(!showMeetingInfo)}>
            Meeting info
          </button>

          <button onClick={copyInvite}>Copy invite</button>

          <button onClick={() => setShowParticipants(!showParticipants)}>
            Participants ({participants.length})
          </button>
        </div>
      </header>

      {showMeetingInfo && (
        <div className="info-popup">
          <h3>Meeting information</h3>
          <p>
            <strong>Meeting ID:</strong> {meetingId}
          </p>
          <button onClick={copyInvite}>Copy meeting link</button>
          <button onClick={() => setShowMeetingInfo(false)}>Close</button>
        </div>
      )}

      {message && <div className="toast">{message}</div>}

      <section className="meeting-content">
        <div className="video-area">
          <div className="video-grid">
            <div className="video-tile">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
              />

              {cameraOff && (
                <div className="camera-off">
                  <div className="avatar">You</div>
                  <span>Camera off</span>
                </div>
              )}

              <div className="video-label">
                You {isHost ? "(Host)" : ""}
                {muted ? " · Muted" : ""}
              </div>
            </div>

            {remoteStreams.map((item, index) => (
              <RemoteVideo
                key={item.peerId}
                stream={item.stream}
                name={`Participant ${index + 1}`}
                speakerMuted={speakerMuted}
              />
            ))}

            {remoteStreams.length === 0 && (
              <div className="empty-tile">
                <div className="empty-icon">👥</div>
                <h3>Waiting for others to join</h3>
                <p>Share your meeting link to invite participants.</p>
                <button onClick={copyInvite}>Copy invite link</button>
              </div>
            )}
          </div>
        </div>

        {showParticipants && (
          <aside className="participants-panel">
            <div className="panel-heading">
              <h3>Participants</h3>
              <button onClick={() => setShowParticipants(false)}>✕</button>
            </div>

            <div className="participant-list">
              {participants.map((participant) => {
                const name =
                  participant.display_name ||
                  participant.name ||
                  "Participant";

                const onlineParticipant = onlinePeers.find(
                  (item) =>
                    item.participantId === participant.id &&
                    !item.isHost
                );

                return (
                  <div className="participant-item" key={participant.id}>
                    <div className="participant-avatar">
                      {name.charAt(0).toUpperCase()}
                    </div>

                    <div className="participant-details">
                      <span>{name}</span>
                      <small>
                        {participant.is_host ? "Host" : "Participant"}
                        {onlineParticipant ? " · Online" : " · Offline"}
                      </small>
                    </div>

                    {isHost &&
                      !participant.is_host &&
                      onlineParticipant && (
                        <button
                          className="remove-button"
                          disabled={
                            removingParticipant === participant.id
                          }
                          onClick={() => removeParticipant(participant)}
                        >
                          {removingParticipant === participant.id
                            ? "Removing..."
                            : "Remove"}
                        </button>
                      )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </section>

      <footer className="toolbar">
        <div className="meeting-id">ID: {meetingId}</div>

        <div className="toolbar-controls">
          <button
            className={`control-button ${muted ? "disabled" : ""}`}
            onClick={toggleMute}
            title={muted ? "Turn microphone on" : "Turn microphone off"}
          >
            {muted ? "🔇 Unmute" : "🎤 Mute"}
          </button>

          <button
            className={`control-button ${speakerMuted ? "disabled" : ""}`}
            onClick={toggleSpeaker}
            title={speakerMuted ? "Turn speaker on" : "Turn speaker off"}
          >
            {speakerMuted ? "🔇 Speaker Off" : "🔊 Speaker On"}
          </button>

          <button
            className={`control-button ${cameraOff ? "disabled" : ""}`}
            onClick={toggleCamera}
          >
            {cameraOff ? "📷 Start camera" : "📹 Camera"}
          </button>

          <button
            className="control-button"
            onClick={sharingScreen ? stopScreenShare : startScreenShare}
          >
            {sharingScreen ? "Stop sharing" : "🖥 Share screen"}
          </button>

          <button
            className="control-button"
            onClick={() => setShowParticipants(!showParticipants)}
          >
            👥 Participants
          </button>

          {isHost && (
            <button className="control-button end-button" onClick={endMeeting}>
              End meeting
            </button>
          )}

          <button
            className="control-button leave-button"
            onClick={leaveMeeting}
          >
            Leave
          </button>
        </div>
      </footer>

      <style jsx>{`
        * {
          box-sizing: border-box;
        }

        .meeting-page {
          min-height: 100vh;
          background: #111827;
          color: white;
          display: flex;
          flex-direction: column;
          font-family: Arial, sans-serif;
        }

        .topbar {
          min-height: 70px;
          padding: 12px 25px;
          background: white;
          color: #111827;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 15px;
        }

        .brand {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 21px;
          font-weight: 800;
        }

        .brand-icon {
          background: #4f46e5;
          color: white;
          width: 35px;
          height: 35px;
          border-radius: 10px;
          display: grid;
          place-items: center;
        }

        .meeting-title {
          font-weight: 600;
        }

        .top-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
        }

        .top-actions button,
        .info-popup button {
          padding: 9px 13px;
          background: #f3f4f6;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          cursor: pointer;
          color: #111827;
        }

        .meeting-content {
          flex: 1;
          display: flex;
          min-height: 0;
          padding: 20px;
          gap: 18px;
        }

        .video-area {
          flex: 1;
          min-width: 0;
        }

        .video-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 15px;
          align-content: center;
          height: 100%;
        }

        .video-tile,
        .empty-tile {
          position: relative;
          min-height: 240px;
          background: #273449;
          border-radius: 15px;
          overflow: hidden;
        }

        .video-tile video {
          width: 100%;
          height: 100%;
          min-height: 240px;
          object-fit: cover;
          display: block;
        }

        .video-label {
          position: absolute;
          bottom: 12px;
          left: 12px;
          background: #0009;
          padding: 7px 12px;
          border-radius: 7px;
          font-size: 13px;
        }

        .camera-off {
          position: absolute;
          inset: 0;
          background: #273449;
          display: flex;
          flex-direction: column;
          justify-content: center;
          align-items: center;
          gap: 12px;
        }

        .avatar,
        .participant-avatar {
          display: grid;
          place-items: center;
          background: #6366f1;
          color: white;
          border-radius: 50%;
          font-weight: bold;
        }

        .avatar {
          height: 75px;
          width: 75px;
          font-size: 23px;
        }

        .empty-tile {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 20px;
        }

        .empty-icon {
          font-size: 40px;
          margin-bottom: 10px;
        }

        .empty-tile p {
          color: #cbd5e1;
          font-size: 14px;
        }

        .empty-tile button {
          margin-top: 10px;
          padding: 10px 16px;
          background: #4f46e5;
          color: white;
          border: 0;
          border-radius: 8px;
          cursor: pointer;
        }

        .participants-panel {
          width: 320px;
          flex-shrink: 0;
          background: white;
          color: #111827;
          border-radius: 12px;
          padding: 18px;
          overflow-y: auto;
        }

        .panel-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 18px;
        }

        .panel-heading h3 {
          margin: 0;
        }

        .panel-heading button {
          border: 0;
          background: transparent;
          cursor: pointer;
          font-size: 19px;
        }

        .participant-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .participant-item {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 0;
          border-bottom: 1px solid #e5e7eb;
        }

        .participant-avatar {
          height: 38px;
          width: 38px;
          flex-shrink: 0;
        }

        .participant-details {
          display: flex;
          flex-direction: column;
          gap: 4px;
          flex: 1;
          min-width: 0;
        }

        .participant-details span {
          font-size: 14px;
          font-weight: 600;
          overflow-wrap: anywhere;
        }

        .participant-details small {
          font-size: 11px;
          color: #64748b;
        }

        .remove-button {
          background: #fee2e2;
          color: #dc2626;
          border: 0;
          border-radius: 6px;
          padding: 7px 9px;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
        }

        .remove-button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .toolbar {
          min-height: 85px;
          padding: 15px 25px;
          background: #1f2937;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
        }

        .meeting-id {
          color: #cbd5e1;
          font-size: 13px;
        }

        .toolbar-controls {
          display: flex;
          justify-content: center;
          flex-wrap: wrap;
          gap: 10px;
        }

        .control-button {
          background: #374151;
          border: 1px solid #4b5563;
          color: white;
          border-radius: 9px;
          padding: 12px 15px;
          cursor: pointer;
          font-size: 13px;
        }

        .control-button:hover {
          background: #4b5563;
        }

        .control-button.disabled {
          background: #991b1b;
          border-color: #991b1b;
        }

        .leave-button,
        .end-button {
          background: #dc2626;
          border-color: #dc2626;
        }

        .leave-button:hover,
        .end-button:hover {
          background: #b91c1c;
        }

        .toast {
          position: fixed;
          top: 85px;
          left: 50%;
          transform: translateX(-50%);
          background: #4f46e5;
          color: white;
          padding: 12px 20px;
          border-radius: 9px;
          z-index: 100;
          box-shadow: 0 5px 20px #0004;
        }

        .info-popup {
          position: absolute;
          top: 80px;
          right: 20px;
          z-index: 50;
          width: 280px;
          background: white;
          color: #111827;
          padding: 18px;
          border-radius: 12px;
          box-shadow: 0 5px 25px #0003;
        }

        .info-popup h3 {
          margin-top: 0;
        }

        .info-popup button {
          margin-right: 5px;
          margin-top: 8px;
        }

        @media (max-width: 850px) {
          .topbar {
            height: auto;
            padding: 15px;
            flex-wrap: wrap;
          }

          .top-actions {
            width: 100%;
          }

          .meeting-content {
            flex-direction: column;
          }

          .participants-panel {
            width: 100%;
          }

          .toolbar {
            flex-direction: column;
          }

          .toolbar-controls {
            width: 100%;
          }
        }

        @media (max-width: 500px) {
          .video-grid {
            grid-template-columns: 1fr;
          }

          .control-button {
            padding: 10px;
            font-size: 12px;
          }

          .meeting-title {
            font-size: 13px;
          }
        }
      `}</style>
    </main>
  );
}

function RemoteVideo({
  stream,
  name,
  speakerMuted,
}: {
  stream: MediaStream;
  name: string;
  speakerMuted: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(console.error);
    }
  }, [stream]);

  return (
    <div className="remote-video-tile">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={speakerMuted}
      />

      <div className="remote-video-label">{name}</div>

      <style jsx>{`
        .remote-video-tile {
          position: relative;
          min-height: 240px;
          background: #273449;
          border-radius: 15px;
          overflow: hidden;
        }

        video {
          width: 100%;
          height: 100%;
          min-height: 240px;
          object-fit: cover;
        }

        .remote-video-label {
          position: absolute;
          bottom: 12px;
          left: 12px;
          background: #0009;
          color: white;
          padding: 7px 12px;
          border-radius: 7px;
          font-size: 13px;
        }
      `}</style>
    </div>
  );
}