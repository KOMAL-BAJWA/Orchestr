import React, { useState, useEffect, useRef } from 'react';
import EventJourney from '../components/participant/EventJourney';
import { participantsApi, teamsApi, aiApi } from '../api';
import ParticipantSidebar from '../components/participant/ParticipantSidebar';
import ParticipantHeader from '../components/participant/ParticipantHeader';
import WelcomeHero from '../components/participant/WelcomeHero';
import TimelineTracker from '../components/participant/TimelineTracker';
import TeamAndResources from '../components/participant/TeamAndResources';

// ── Email login gate ─────────────────────────────────────────────────────────
function EmailGate({ onFound }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLookup = async () => {
    if (!email.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `http://localhost:8000/participants/by-email/${encodeURIComponent(email.trim())}`
      );
      const data = await res.json();
      if (data.found) {
        onFound(data.participant.id);
      } else {
        setError('No participant found with that email. Check with your event organizer.');
      }
    } catch {
      setError('Could not connect to the server. Make sure the backend is running.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#eafdff] flex items-center justify-center px-4">
      <div className="bg-white rounded-2xl shadow-xl border border-[#c1c8c2]/30 p-10 w-full max-w-md">
        <div className="w-12 h-12 rounded-xl bg-[#012d1d] flex items-center justify-center mb-6">
          <span className="material-symbols-outlined text-[#c1ecd4] text-[22px]">badge</span>
        </div>
        <h1 className="text-2xl font-bold text-[#012d1d] mb-1">Participant Portal</h1>
        <p className="text-sm text-[#414844] mb-8">Enter your registered email to access your event dashboard.</p>

        <label className="text-xs font-bold uppercase tracking-widest text-[#414844] block mb-2">Email Address</label>
        <input
          type="email"
          value={email}
          onChange={e => setEmail(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleLookup()}
          placeholder="you@example.com"
          className="w-full border border-[#c1c8c2] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-[#012d1d] mb-3"
        />
        {error && <p className="text-xs text-red-600 mb-3">{error}</p>}

        <button
          onClick={handleLookup}
          disabled={loading || !email.trim()}
          className="w-full bg-[#012d1d] hover:bg-[#023d29] disabled:opacity-40 text-white font-bold py-3 rounded-xl transition-all flex items-center justify-center gap-2"
        >
          {loading
            ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            : <span className="material-symbols-outlined text-[18px]">login</span>}
          {loading ? 'Looking up...' : 'Access My Dashboard'}
        </button>

        <p className="text-xs text-[#414844]/60 text-center mt-4">
          Your email must be in the participant roster. Contact your organizer if you have trouble.
        </p>
      </div>
    </div>
  );
}

// ── Main dashboard ───────────────────────────────────────────────────────────
export default function ParticipantDashboard({ eventConfig }) {
  const [participantId, setParticipantId] = useState(null);
  const [activeSection, setActiveSection] = useState('dashboard');
  const [countdown, setCountdown] = useState({ hours: 28, minutes: 44, seconds: 12 });
  const [participant, setParticipant] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [team, setTeam] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);

  const scrollContainerRef = useRef(null);
  const sectionRefs = {
    dashboard: useRef(null),
    timeline: useRef(null),
    teams: useRef(null),
  };

  // Countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown(prev => {
        let { hours, minutes, seconds } = prev;
        seconds--;
        if (seconds < 0) { seconds = 59; minutes--; }
        if (minutes < 0) { minutes = 59; hours--; }
        if (hours < 0) { clearInterval(timer); return { hours: 0, minutes: 0, seconds: 0 }; }
        return { hours, minutes, seconds };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Load dashboard once we have a participant ID
  useEffect(() => {
    if (!participantId) return;
    setLoading(true);

    async function load() {
      try {
        const res = await participantsApi.getById(participantId);
        setParticipant(res.participant);
        setTimeline(res.timeline);
        setNotifications(res.notifications || []);

        const teamsRes = await teamsApi.getAll(eventId);
        const teams = teamsRes.teams || [];
        const myTeam = teams.find(t =>
          t.members?.some(m => m.id === res.participant.id)
        );

        if (myTeam) {
          try {
            const compat = await aiApi.compatibilitySummary({
              team_name: myTeam.name,
              members: myTeam.members,
            });
            myTeam.compatibility = compat.summary;
          } catch {}
        }

        setTeam(myTeam || null);
      } catch (err) {
        console.error('Dashboard load failed:', err);
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [participantId]);

  // Scroll spy
  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const scrollTop = container.scrollTop;
    const timelineTop = sectionRefs.timeline.current?.offsetTop - 120 || Infinity;
    const teamsTop = sectionRefs.teams.current?.offsetTop - 120 || Infinity;
    if (scrollTop >= teamsTop) setActiveSection('teams');
    else if (scrollTop >= timelineTop) setActiveSection('timeline');
    else setActiveSection('dashboard');
  };

  const handleNavClick = (e, id) => {
    e.preventDefault();
    const el = sectionRefs[id]?.current;
    if (el && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: el.offsetTop - 30, behavior: 'smooth' });
    }
  };

  // Show email gate if no participant selected
  if (!participantId) {
    return <EmailGate onFound={setParticipantId} />;
  }

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#eafdff]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[#012d1d] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-[#414844]">Loading your dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#eafdff] h-screen overflow-hidden flex font-sans antialiased text-[#031f22]">
      <ParticipantSidebar activeSection={activeSection} onNavClick={handleNavClick} eventConfig={eventConfig} />

      <main ref={scrollContainerRef} onScroll={handleScroll}
        className="flex-1 ml-64 overflow-y-auto scroll-smooth">
        <ParticipantHeader participant={participant} onLogout={() => setParticipantId(null)} />

        <div className="px-16 py-2 space-y-12 pb-24">
          <div ref={sectionRefs.dashboard} id="dashboard" className="pt-4">
            <WelcomeHero participant={participant} notifications={notifications} eventConfig={eventConfig} />
          </div>

          <div ref={sectionRefs.timeline} id="timeline" className="scroll-mt-6 space-y-10">
            <TimelineTracker countdown={countdown} timeline={timeline} eventConfig={eventConfig} />
            <EventJourney participant={participant} eventConfig={eventConfig} />
          </div>

          <div ref={sectionRefs.teams} id="teams" className="scroll-mt-6">
            <TeamAndResources team={team} eventConfig={eventConfig} />
          </div>
        </div>
      </main>
    </div>
  );
}