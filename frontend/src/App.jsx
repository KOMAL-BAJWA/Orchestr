import React, { useState, useEffect } from 'react';
import LandingPage from './pages/LandingPage';
import OrganizerLogin from './pages/OrganizerLogin';
import EventSelector from './pages/EventSelector';
import EventsetupPage from './pages/EventsetupPage';
import AdminDashboard from './pages/AdminDashboard';
import JudgeDashboard from './pages/JudgeDashboard';
import ParticipantDashboard from './pages/ParticipantDashboard';

// Views: landing → login → events → event-setup → admin
//                                               → judge (public)
//                                               → participant (public, email gate)

function App() {
  const [view, setView] = useState('landing');
  const [organizer, setOrganizer] = useState(null);
  const [currentEvent, setCurrentEvent] = useState(null); // { id, config }

  // Restore session on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('organizer');
      if (saved) setOrganizer(JSON.parse(saved));
      const savedEvent = localStorage.getItem('current_event');
      if (savedEvent) setCurrentEvent(JSON.parse(savedEvent));
    } catch {}
  }, []);

  // Persist current event
  useEffect(() => {
    if (currentEvent) localStorage.setItem('current_event', JSON.stringify(currentEvent));
    else localStorage.removeItem('current_event');
  }, [currentEvent]);

  const handleLandingNavigate = (role) => {
    if (role === 'admin') {
      if (organizer) {
        setView(currentEvent ? 'admin' : 'events');
      } else {
        setView('login');
      }
    } else {
      setView(role); // judge or participant — no auth needed
    }
  };

  const handleLogin = (org) => {
    setOrganizer(org);
    setView('events');
  };

  const handleLogout = () => {
    setOrganizer(null);
    setCurrentEvent(null);
    localStorage.removeItem('organizer');
    localStorage.removeItem('current_event');
    setView('landing');
  };

  const handleSelectEvent = (event) => {
    // event.config is already parsed JSON from the API
    const cfg = typeof event.config === 'string' ? JSON.parse(event.config) : event.config;
    setCurrentEvent({ id: event.id, config: cfg });
    setView('admin');
  };

  const handleNewEvent = () => {
    setCurrentEvent(null);
    setView('event-setup');
  };

  const handleEventConfigured = async (config) => {
    // Save the new event to DB and open its dashboard
    try {
      const res = await fetch('http://localhost:8000/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizer_id: organizer.id, config }),
      });
      const data = await res.json();
      if (data.success) {
        setCurrentEvent({ id: data.event_id, config });
        setView('admin');
      }
    } catch {
      // Fallback: open without saving (offline mode)
      setCurrentEvent({ id: null, config });
      setView('admin');
    }
  };

  const eventConfig = currentEvent?.config || null;
  const eventId = currentEvent?.id || 1;

  switch (view) {
    case 'login':
      return <OrganizerLogin onLogin={handleLogin} />;

    case 'events':
      return (
        <EventSelector
          organizer={organizer}
          onSelectEvent={handleSelectEvent}
          onNewEvent={handleNewEvent}
          onLogout={handleLogout}
        />
      );

    case 'event-setup':
      return (
        <EventsetupPage
          onComplete={handleEventConfigured}
          onBack={() => setView(organizer ? 'events' : 'landing')}
        />
      );

    case 'admin':
      return (
        <AdminDashboard
          eventConfig={eventConfig}
          eventId={eventId}
          organizer={organizer}
          onBack={() => setView('events')}
          onLogout={handleLogout}
        />
      );

    case 'judge':
      return (
        <JudgeDashboard
          eventConfig={eventConfig}
          eventId={eventId}
          onBack={() => setView('landing')}
        />
      );

    case 'participant':
      return (
        <ParticipantDashboard
          eventConfig={eventConfig}
          eventId={eventId}
          onBack={() => setView('landing')}
        />
      );

    case 'landing':
    default:
      return <LandingPage onNavigate={handleLandingNavigate} organizer={organizer} />;
  }
}

export default App;