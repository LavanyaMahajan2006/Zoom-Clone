"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API = "https://zoom-clone-ida7.onrender.com";

interface Meeting {
  meeting_id: string;
  title: string;
  description?: string;
  host_name?: string;
  invite_link?: string;
  scheduled_time?: string | null;
  created_at?: string;
  duration?: number;
  is_active?: boolean;
}

export default function Home() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [meetingId, setMeetingId] = useState("");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [duration, setDuration] = useState("40");

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [history, setHistory] = useState<Meeting[]>([]);

  const [activeTab, setActiveTab] = useState("home");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const [createdMeeting, setCreatedMeeting] =
    useState<Meeting | null>(null);

  // LOAD UPCOMING MEETINGS

  const loadMeetings = async () => {
    try {
      const response = await fetch(
        `${API}/meetings/upcoming`,
        { cache: "no-store" }
      );

      if (!response.ok) {
        throw new Error("Unable to load meetings");
      }

      const data = await response.json();

      const list = Array.isArray(data)
        ? data
        : data.meetings || data.upcoming_meetings || [];

      setMeetings(list);
    } catch (error) {
      console.error("Upcoming meetings error:", error);
    }
  };

  // LOAD MEETING HISTORY

  const loadHistory = async () => {
    try {
      const response = await fetch(
        `${API}/meetings/history`,
        { cache: "no-store" }
      );

      if (!response.ok) {
        throw new Error("Unable to load meeting history");
      }

      const data = await response.json();

      const historyData = Array.isArray(data)
        ? data
        : data.meeting_history ||
          data.history ||
          [];

      setHistory(historyData);
    } catch (error) {
      console.error("Meeting history error:", error);
    }
  };

  // INITIAL LOAD AND AUTO REFRESH

  useEffect(() => {
    loadMeetings();
    loadHistory();

    const interval = setInterval(() => {
      loadMeetings();
      loadHistory();
    }, 10000);

    const handleFocus = () => {
      loadMeetings();
      loadHistory();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  // CREATE MEETING

  const createMeeting = async () => {
    if (!name.trim()) {
      setMessage("Please enter your name first.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const payload = {
        title: title.trim() || "Instant Meeting",
        description,
        host_name: name,
        scheduled_time: date || null,
        duration: Number(duration),
      };

      const response = await fetch(`${API}/meetings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Meeting creation failed");
      }

      localStorage.setItem(
        `meeting_${data.meeting_id}_participant`,
        String(data.participant_id)
      );

      localStorage.setItem(
        `meeting_${data.meeting_id}_host`,
        data.host_token
      );

      setCreatedMeeting(data);

      setTitle("");
      setDescription("");
      setDate("");

      setMessage("Meeting created successfully!");

      await loadMeetings();
      await loadHistory();

    } catch (error: any) {
      setMessage(error.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  // JOIN MEETING

  const joinMeeting = async () => {
    if (!name.trim()) {
      setMessage("Please enter your name first.");
      return;
    }

    if (!meetingId.trim()) {
      setMessage("Please enter a Meeting ID or link.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      let id = meetingId.trim();

      if (id.includes("/")) {
        id = id.split("/").filter(Boolean).pop() || id;
      }

      const response = await fetch(`${API}/meetings/join`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          meeting_id: id,
          display_name: name,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Unable to join meeting");
      }

      localStorage.setItem(
        `meeting_${id}_participant`,
        String(data.participant_id)
      );

      router.push(`/meeting/${id}`);

    } catch (error: any) {
      setMessage(error.message || "Unable to join meeting.");
    } finally {
      setLoading(false);
    }
  };

  // START CREATED MEETING

  const startCreatedMeeting = () => {
    if (!createdMeeting) return;

    router.push(`/meeting/${createdMeeting.meeting_id}`);
  };

  // COPY INVITATION LINK

  const copyLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Invitation link copied!");
    } catch {
      setMessage("Unable to copy invitation link.");
    }
  };

  // FORMAT DATE

  const formatDate = (value?: string | null) => {
    if (!value) return "Instant meeting";

    const parsed = new Date(value);

    if (Number.isNaN(parsed.getTime())) {
      return value;
    }

    return parsed.toLocaleString();
  };

  // DASHBOARD UI

  return (
    <main className="dashboard">

      {/* SIDEBAR */}

      <aside className="sidebar">

        <div className="logo">
          <span className="logo-icon">M</span>
          <span>MeetSpace</span>
        </div>

        <div className="side-label">WORKSPACE</div>

        <button
          className={activeTab === "home" ? "nav active" : "nav"}
          onClick={() => setActiveTab("home")}
        >
          <span className="nav-icon">⌂</span>
          <span>Home</span>
        </button>

        <button
          className={activeTab === "meetings" ? "nav active" : "nav"}
          onClick={() => setActiveTab("meetings")}
        >
          <span className="nav-icon">▣</span>
          <span>Meetings</span>
        </button>

        <button
          className={activeTab === "history" ? "nav active" : "nav"}
          onClick={() => {
            setActiveTab("history");
            loadHistory();
          }}
        >
          <span className="nav-icon">◷</span>
          <span>History</span>
        </button>

        <div className="sidebar-bottom">

          <div className="profile">

            <div className="avatar">
              {name ? name.charAt(0).toUpperCase() : "U"}
            </div>

            <div>
              <strong>{name || "Guest User"}</strong>
              <small>MeetSpace User</small>
            </div>

          </div>

        </div>

      </aside>

      {/* MAIN CONTENT */}

      <section className="main">

        <header className="topbar">

          <div>
            <span className="breadcrumb">Workspace / </span>

            <strong>
              {activeTab === "home"
                ? "Home"
                : activeTab === "history"
                ? "Meeting History"
                : "Meetings"}
            </strong>
          </div>

          <div className="top-right">
            <span className="online-dot"></span>
            <span>System Online</span>
            <div className="top-avatar">
              {name ? name.charAt(0).toUpperCase() : "U"}
            </div>
          </div>

        </header>

        <div className="content">

          {/* HOME PAGE */}

          {activeTab === "home" && (
            <>

              <section className="welcome">

                <div className="welcome-content">

                  <span className="welcome-tag">
                    YOUR VIDEO CONFERENCING SPACE
                  </span>

                  <h1>
                    Connect with anyone, <br />
                    <span>anywhere.</span>
                  </h1>

                  <p>
                    Bring your team together with seamless video meetings.
                    Collaborate, communicate and get things done.
                  </p>

                  <div className="name-input">
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your display name"
                    />
                  </div>

                </div>

                <div className="welcome-art">

                  <div className="art-circle">
                    <div className="video-icon">▣</div>
                  </div>

                  <div className="art-small">✦</div>
                  <div className="art-small second">✧</div>

                </div>

              </section>

              {message && (
                <div className="message">
                  <span>ℹ</span>
                  {message}
                </div>
              )}

              {/* QUICK ACTIONS */}

              <div className="section-heading main-heading">

                <div>
                  <h2 className="section-title">Quick Actions</h2>
                  <p>Everything you need to get started.</p>
                </div>

              </div>

              <div className="action-grid">

                {/* NEW MEETING */}

                <div className="action-card">

                  <div className="action-icon blue">
                    <span>＋</span>
                  </div>

                  <h3>New Meeting</h3>

                  <p>
                    Start an instant video meeting and invite people
                    to join you.
                  </p>

                  <button
                    className="primary-btn full-btn"
                    disabled={loading}
                    onClick={() => {
                      setDate("");
                      createMeeting();
                    }}
                  >
                    {loading ? "Creating..." : "Start Meeting →"}
                  </button>

                </div>

                {/* JOIN MEETING */}

                <div className="action-card">

                  <div className="action-icon green">
                    <span>↗</span>
                  </div>

                  <h3>Join Meeting</h3>

                  <p>
                    Join an existing meeting using its ID or
                    invitation link.
                  </p>

                  <input
                    className="field"
                    value={meetingId}
                    onChange={(e) => setMeetingId(e.target.value)}
                    placeholder="Meeting ID or invitation link"
                  />

                  <button
                    className="secondary-btn full-btn"
                    disabled={loading}
                    onClick={joinMeeting}
                  >
                    Join Meeting →
                  </button>

                </div>

                {/* SCHEDULE MEETING */}

                <div className="action-card">

                  <div className="action-icon orange">
                    <span>▦</span>
                  </div>

                  <h3>Schedule Meeting</h3>

                  <p>
                    Plan your next meeting and choose a convenient
                    time for everyone.
                  </p>

                  <input
                    className="field"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Meeting title"
                  />

                  <input
                    className="field"
                    type="datetime-local"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />

                  <select
                    className="field"
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                  >
                    <option value="30">30 minutes</option>
                    <option value="40">40 minutes</option>
                    <option value="60">60 minutes</option>
                    <option value="90">90 minutes</option>
                  </select>

                  <button
                    className="secondary-btn full-btn"
                    disabled={loading}
                    onClick={createMeeting}
                  >
                    {loading ? "Creating..." : "Schedule Meeting →"}
                  </button>

                </div>

              </div>

              {/* CREATED MEETING */}

              {createdMeeting && (

                <section className="created-box">

                  <div>

                    <span className="created-tag">
                      ✓ MEETING CREATED SUCCESSFULLY
                    </span>

                    <h3>{createdMeeting.title}</h3>

                    <p>
                      Meeting ID:{" "}
                      <strong>{createdMeeting.meeting_id}</strong>
                    </p>

                    <p className="invite">
                      {createdMeeting.invite_link}
                    </p>

                  </div>

                  <div className="created-actions">

                    <button
                      className="secondary-btn"
                      onClick={() =>
                        copyLink(createdMeeting.invite_link || "")
                      }
                    >
                      Copy Link
                    </button>

                    <button
                      className="primary-btn"
                      onClick={startCreatedMeeting}
                    >
                      Join Now →
                    </button>

                  </div>

                </section>

              )}

              {/* UPCOMING MEETINGS */}

              <div className="section-heading">

                <div>
                  <h2 className="section-title">
                    Upcoming Meetings
                  </h2>

                  <p>Your active meetings</p>
                </div>

                <button
                  className="text-btn"
                  onClick={loadMeetings}
                >
                  ↻ Refresh
                </button>

              </div>

              <MeetingGrid
                meetings={meetings}
                formatDate={formatDate}
                copyLink={copyLink}
                router={router}
              />

              {/* RECENT HISTORY */}

              <div className="section-heading history-heading">

                <div>
                  <h2 className="section-title">
                    Recent History
                  </h2>

                  <p>Your completed meetings</p>
                </div>

                <button
                  className="text-btn"
                  onClick={() => {
                    setActiveTab("history");
                    loadHistory();
                  }}
                >
                  View All →
                </button>

              </div>

              <MeetingGrid
                meetings={history.slice(0, 3)}
                formatDate={formatDate}
                copyLink={copyLink}
                router={router}
                history
              />

            </>
          )}

          {/* MEETINGS PAGE */}

          {activeTab === "meetings" && (
            <>

              <div className="page-banner">
                <div>
                  <h1 className="page-title">Your Meetings</h1>
                  <p className="page-description">
                    Manage and join all your active meetings.
                  </p>
                </div>

                <button
                  className="primary-btn"
                  onClick={loadMeetings}
                >
                  ↻ Refresh Meetings
                </button>

              </div>

              <MeetingGrid
                meetings={meetings}
                formatDate={formatDate}
                copyLink={copyLink}
                router={router}
              />

            </>
          )}

          {/* HISTORY PAGE */}

          {activeTab === "history" && (
            <>

              <div className="history-header">

                <div>
                  <h1 className="page-title">Meeting History</h1>

                  <p className="page-description">
                    Review your previously completed meetings.
                  </p>
                </div>

                <button
                  className="primary-btn"
                  onClick={loadHistory}
                >
                  ↻ Refresh History
                </button>

              </div>

              <div className="stats-card">

                <div>
                  <span className="stats-icon">◷</span>

                  <div>
                    <h2>{history.length}</h2>
                    <p>Completed Meetings</p>
                  </div>
                </div>

              </div>

              <MeetingGrid
                meetings={history}
                formatDate={formatDate}
                copyLink={copyLink}
                router={router}
                history
              />

            </>
          )}

        </div>

        <footer>
          © 2026 MeetSpace. Connect without limits.
        </footer>

      </section>

      {/* STYLING */}

      <style jsx global>{`

        * {
          box-sizing: border-box;
        }

        body {
          margin: 0;
          background: #f7f8fa;
          font-family: Arial, Helvetica, sans-serif;
          color: #232333;
        }

        button, input, select {
          font: inherit;
        }

        button {
          cursor: pointer;
          transition: all .2s ease;
        }

        button:disabled {
          opacity: .6;
          cursor: not-allowed;
        }

        .dashboard {
          min-height: 100vh;
          display: flex;
        }

        /* SIDEBAR */

        .sidebar {
          width: 245px;
          background: white;
          border-right: 1px solid #e8ebf0;
          padding: 28px 18px;
          display: flex;
          flex-direction: column;
          position: fixed;
          height: 100vh;
          left: 0;
          top: 0;
          z-index: 5;
        }

        .logo {
          display: flex;
          align-items: center;
          gap: 11px;
          font-size: 22px;
          font-weight: 800;
          margin-bottom: 55px;
          padding-left: 8px;
          color: #232333;
        }

        .logo-icon {
          width: 39px;
          height: 39px;
          background: #0e71eb;
          color: white;
          border-radius: 11px;
          display: grid;
          place-items: center;
        }

        .side-label {
          font-size: 10px;
          color: #9298a5;
          font-weight: bold;
          letter-spacing: 1.5px;
          margin: 0 0 15px 12px;
        }

        .nav {
          border: none;
          background: transparent;
          padding: 14px;
          text-align: left;
          border-radius: 9px;
          color: #626879;
          display: flex;
          align-items: center;
          gap: 13px;
          margin-bottom: 7px;
          font-size: 14px;
          font-weight: 600;
          width: 100%;
        }

        .nav:hover {
          background: #f0f5ff;
          color: #0e71eb;
        }

        .nav.active {
          background: #eaf2ff;
          color: #0e71eb;
        }

        .nav-icon {
          font-size: 19px;
          width: 23px;
          text-align: center;
        }

        .sidebar-bottom {
          margin-top: auto;
        }

        .profile {
          display: flex;
          align-items: center;
          gap: 11px;
          padding: 15px 5px;
          border-top: 1px solid #edf0f4;
        }

        .avatar {
          width: 39px;
          height: 39px;
          border-radius: 50%;
          background: #e4efff;
          color: #0e71eb;
          display: grid;
          place-items: center;
          font-weight: bold;
        }

        .profile strong {
          display: block;
          font-size: 13px;
        }

        .profile small {
          color: #9298a5;
          font-size: 11px;
        }

        /* MAIN */

        .main {
          width: calc(100% - 245px);
          margin-left: 245px;
          min-height: 100vh;
        }

        .topbar {
          height: 75px;
          background: white;
          border-bottom: 1px solid #e8ebf0;
          padding: 0 45px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .breadcrumb {
          color: #9298a5;
          font-size: 13px;
        }

        .topbar strong {
          font-size: 14px;
        }

        .top-right {
          display: flex;
          align-items: center;
          gap: 9px;
          font-size: 12px;
          color: #626879;
        }

        .online-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #20b779;
        }

        .top-avatar {
          width: 33px;
          height: 33px;
          border-radius: 50%;
          background: #eaf2ff;
          color: #0e71eb;
          display: grid;
          place-items: center;
          margin-left: 10px;
          font-weight: bold;
        }

        .content {
          max-width: 1300px;
          margin: auto;
          padding: 35px 45px;
          min-height: calc(100vh - 130px);
        }

        /* WELCOME */

        .welcome {
          background: linear-gradient(115deg, #0755bd, #1685ed);
          border-radius: 16px;
          color: white;
          padding: 38px 45px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          min-height: 245px;
          overflow: hidden;
          box-shadow: 0 8px 25px #0e71eb20;
        }

        .welcome-tag {
          font-size: 10px;
          letter-spacing: 2px;
          opacity: .85;
          font-weight: bold;
        }

        .welcome h1 {
          font-size: 35px;
          line-height: 1.25;
          margin: 17px 0 10px;
        }

        .welcome h1 span {
          color: #cce5ff;
        }

        .welcome p {
          font-size: 14px;
          line-height: 1.6;
          opacity: .9;
          max-width: 520px;
          margin-bottom: 22px;
        }

        .name-input input {
          border: none;
          border-radius: 8px;
          padding: 13px 15px;
          width: 280px;
          outline: none;
          color: #252642;
        }

        .welcome-art {
          position: relative;
          margin-right: 55px;
        }

        .art-circle {
          width: 135px;
          height: 135px;
          border-radius: 50%;
          background: #ffffff25;
          border: 1px solid #ffffff55;
          display: grid;
          place-items: center;
        }

        .video-icon {
          font-size: 65px;
          color: white;
        }

        .art-small {
          position: absolute;
          right: -30px;
          top: -15px;
          font-size: 35px;
        }

        .art-small.second {
          right: auto;
          left: -35px;
          top: auto;
          bottom: -20px;
        }

        /* MESSAGE */

        .message {
          background: #eaf3ff;
          color: #0755bd;
          padding: 14px 18px;
          border-radius: 9px;
          margin-top: 18px;
          font-size: 13px;
          border: 1px solid #d5e7ff;
          display: flex;
          align-items: center;
          gap: 10px;
        }

        /* SECTION HEADINGS */

        .section-title {
          font-size: 20px;
          margin: 32px 0 8px;
          font-weight: 700;
        }

        .section-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-top: 20px;
        }

        .section-heading .section-title {
          margin-bottom: 5px;
        }

        .section-heading p {
          color: #9298a5;
          font-size: 12px;
          margin: 0 0 17px;
        }

        .main-heading {
          margin-top: 30px;
        }

        /* ACTION CARDS */

        .action-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 18px;
        }

        .action-card {
          background: white;
          border: 1px solid #e7eaf0;
          border-radius: 13px;
          padding: 23px;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          transition: transform .2s, box-shadow .2s;
        }

        .action-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 8px 25px #172b4d12;
        }

        .action-icon {
          width: 45px;
          height: 45px;
          border-radius: 12px;
          display: grid;
          place-items: center;
          font-size: 25px;
          font-weight: bold;
        }

        .blue {
          color: #0e71eb;
          background: #eaf2ff;
        }

        .green {
          color: #169b70;
          background: #e6f8f0;
        }

        .orange {
          color: #c17b25;
          background: #fff3e4;
        }

        .action-card h3 {
          font-size: 16px;
          margin: 17px 0 7px;
        }

        .action-card p {
          font-size: 12px;
          color: #858b99;
          line-height: 1.7;
          min-height: 38px;
          margin: 0 0 14px;
        }

        /* INPUTS */

        .field {
          width: 100%;
          padding: 12px;
          border: 1px solid #dfe3eb;
          border-radius: 7px;
          margin-bottom: 10px;
          outline: none;
          background: white;
          color: #333;
          font-size: 12px;
        }

        .field:focus {
          border-color: #0e71eb;
          box-shadow: 0 0 0 2px #0e71eb15;
        }

        /* BUTTONS */

        .primary-btn, .secondary-btn {
          padding: 11px 17px;
          border-radius: 7px;
          border: none;
          font-size: 12px;
          font-weight: bold;
          margin-top: 8px;
        }

        .primary-btn {
          color: white;
          background: #0e71eb;
        }

        .primary-btn:hover {
          background: #0755bd;
          box-shadow: 0 4px 12px #0e71eb30;
        }

        .secondary-btn {
          color: #0e71eb;
          background: #eaf2ff;
        }

        .secondary-btn:hover {
          background: #d9e9ff;
        }

        .full-btn {
          width: 100%;
          margin-top: auto;
        }

        /* CREATED MEETING */

        .created-box {
          background: white;
          border: 1px solid #d6e5fa;
          border-left: 4px solid #0e71eb;
          border-radius: 12px;
          padding: 22px;
          margin-top: 22px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          box-shadow: 0 4px 15px #172b4d08;
        }

        .created-tag {
          color: #159b68;
          font-size: 10px;
          font-weight: bold;
          letter-spacing: 1px;
        }

        .created-box h3 {
          margin: 10px 0;
        }

        .created-box p {
          font-size: 12px;
          color: #777f8f;
          overflow-wrap: anywhere;
        }

        .invite {
          color: #0e71eb !important;
        }

        .created-actions {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
        }

        /* MEETING CARDS */

        .text-btn {
          border: none;
          background: transparent;
          color: #0e71eb;
          font-size: 12px;
          font-weight: bold;
        }

        .text-btn:hover {
          color: #0755bd;
        }

        .meeting-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 15px;
        }

        .meeting-card {
          background: white;
          border: 1px solid #e7eaf0;
          padding: 20px;
          border-radius: 12px;
          transition: all .2s ease;
        }

        .meeting-card:hover {
          border-color: #c5dcfa;
          box-shadow: 0 7px 20px #172b4d10;
          transform: translateY(-2px);
        }

        .meeting-status {
          color: #159b68;
          background: #e6f8f0;
          border-radius: 20px;
          display: inline-block;
          padding: 5px 10px;
          font-size: 10px;
          font-weight: bold;
        }

        .meeting-status.ended {
          color: #777f8f;
          background: #edf0f4;
        }

        .meeting-card h3 {
          font-size: 15px;
          margin: 15px 0 12px;
        }

        .meeting-card p {
          color: #858b99;
          font-size: 11px;
          margin: 8px 0;
          overflow-wrap: anywhere;
        }

        .meeting-card .meeting-id {
          color: #0e71eb;
          font-weight: bold;
        }

        .meeting-card-actions {
          display: flex;
          gap: 8px;
          margin-top: 15px;
          flex-wrap: wrap;
        }

        .meeting-card-actions button {
          padding: 9px 12px;
          border-radius: 6px;
          font-size: 11px;
          border: none;
          font-weight: bold;
        }

        .join-small {
          color: white;
          background: #0e71eb;
        }

        .join-small:hover {
          background: #0755bd;
        }

        .copy-small {
          background: #eaf2ff;
          color: #0e71eb;
        }

        .copy-small:hover {
          background: #d9e9ff;
        }

        .history-heading {
          margin-top: 38px;
        }

        .empty {
          background: white;
          border: 1px dashed #cfd5df;
          border-radius: 12px;
          padding: 35px;
          text-align: center;
          color: #9298a5;
          font-size: 13px;
          grid-column: 1 / -1;
        }

        /* OTHER PAGES */

        .page-banner {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          margin-bottom: 25px;
        }

        .page-title {
          font-size: 27px;
          margin: 10px 0;
        }

        .page-description {
          color: #9298a5;
          font-size: 13px;
          margin-bottom: 25px;
        }

        .refresh-btn {
          margin-bottom: 20px;
        }

        .history-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
        }

        /* STATS */

        .stats-card {
          background: white;
          border: 1px solid #e7eaf0;
          border-radius: 13px;
          padding: 20px;
          width: 260px;
          margin: 20px 0 25px;
          box-shadow: 0 3px 12px #172b4d06;
        }

        .stats-card > div {
          display: flex;
          align-items: center;
          gap: 15px;
        }

        .stats-icon {
          font-size: 28px;
          background: #eaf2ff;
          color: #0e71eb;
          padding: 12px;
          border-radius: 12px;
        }

        .stats-card h2 {
          margin: 0;
          font-size: 24px;
        }

        .stats-card p {
          margin: 5px 0 0;
          font-size: 11px;
          color: #9298a5;
        }

        /* FOOTER */

        footer {
          text-align: center;
          padding: 20px;
          color: #9298a5;
          font-size: 11px;
          border-top: 1px solid #e8ebf0;
          background: white;
        }

        /* RESPONSIVE */

        @media(max-width: 1100px) {
          .action-grid,
          .meeting-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .content {
            padding: 25px;
          }
        }

        @media(max-width: 800px) {
          .sidebar {
            width: 75px;
            padding: 20px 8px;
          }

          .logo {
            font-size: 0;
            padding: 0;
            justify-content: center;
          }

          .logo-icon {
            font-size: 20px;
          }

          .side-label,
          .nav span:not(.nav-icon),
          .profile > div:last-child {
            display: none;
          }

          .nav {
            justify-content: center;
            padding: 13px 5px;
          }

          .profile {
            justify-content: center;
          }

          .main {
            width: calc(100% - 75px);
            margin-left: 75px;
          }

          .topbar {
            padding: 0 20px;
          }

          .content {
            padding: 22px 18px;
          }

          .welcome {
            padding: 28px 25px;
          }

          .welcome h1 {
            font-size: 29px;
          }

          .welcome-art {
            margin-right: 15px;
          }
        }

        @media(max-width: 600px) {
          .action-grid,
          .meeting-grid {
            grid-template-columns: 1fr;
          }

          .welcome {
            padding: 25px 20px;
          }

          .welcome h1 {
            font-size: 25px;
          }

          .welcome-art {
            display: none;
          }

          .name-input input {
            width: 100%;
          }

          .created-box {
            flex-direction: column;
            align-items: flex-start;
          }

          .created-actions {
            width: 100%;
          }

          .history-header,
          .page-banner {
            align-items: flex-start;
            flex-direction: column;
          }

          .topbar {
            padding: 0 12px;
          }

          .top-right {
            font-size: 10px;
          }

          .content {
            padding: 18px 13px;
          }

          .stats-card {
            width: 100%;
          }
        }

      `}</style>

    </main>
  );
}


// MEETING CARD COMPONENT

function MeetingGrid({
  meetings,
  formatDate,
  copyLink,
  router,
  history = false,
}: {
  meetings: Meeting[];
  formatDate: (value?: string | null) => string;
  copyLink: (link: string) => void;
  router: ReturnType<typeof useRouter>;
  history?: boolean;
}) {

  if (!meetings || meetings.length === 0) {
    return (
      <div className="meeting-grid">
        <div className="empty">
          {history
            ? "No completed meetings found yet."
            : "No upcoming meetings found."}
        </div>
      </div>
    );
  }

  return (
    <div className="meeting-grid">

      {meetings.map((meeting) => (

        <div className="meeting-card" key={meeting.meeting_id}>

          <span className={history ? "meeting-status ended" : "meeting-status"}>
            {history ? "COMPLETED" : "ACTIVE"}
          </span>

          <h3>{meeting.title}</h3>

          <p>
            Host: {meeting.host_name || "Unknown"}
          </p>

          <p>
            {formatDate(
              meeting.scheduled_time || meeting.created_at
            )}
          </p>

          <p>
            Duration: {meeting.duration || 40} minutes
          </p>

          <p className="meeting-id">
            ID: {meeting.meeting_id}
          </p>

          <div className="meeting-card-actions">

            {!history && (
              <button
                className="join-small"
                onClick={() =>
                  router.push(`/meeting/${meeting.meeting_id}`)
                }
              >
                Join Meeting
              </button>
            )}

            <button
              className="copy-small"
              onClick={() =>
                copyLink(
                  meeting.invite_link ||
                  `${window.location.origin}/meeting/${meeting.meeting_id}`
                )
              }
            >
              Copy Link
            </button>

          </div>

        </div>

      ))}

    </div>
  );
}