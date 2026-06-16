import React, { useState, useEffect, useRef } from 'react';

import JudgeSidebar from '../components/judge/JudgeSidebar';
import EvaluationHero from '../components/judge/EvaluationHero';
import EvaluationQueue from '../components/judge/EvaluationQueue';
import JudgeResources from '../components/judge/JudgeResources';
import ActivityAndMentors from '../components/judge/ActivityAndMentors';

import { judgeApi } from '../api';

export default function JudgeDashboard({ judgeName, judgeToken, onBack, onEvaluateTeam }) {
  const [activeSection, setActiveSection] = useState('dashboard');
  const [countdown, setCountdown] = useState({ hours: 2, minutes: 48, seconds: 12 });

  const [teams, setTeams] = useState([]);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [teamScores, setTeamScores] = useState({});
  const [progress, setProgress] = useState({
    evaluated: 0,
    total: 0,
    percent: 0,
    nextTeam: null
  });

  const sectionRefs = {
    dashboard: useRef(null),
    evaluation: useRef(null),
    resources: useRef(null),
    activity: useRef(null),
  };

  // countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        let { hours, minutes, seconds } = prev;
        seconds--;
        if (seconds < 0) { seconds = 59; minutes--; }
        if (minutes < 0) { minutes = 59; hours--; }
        if (hours < 0) return { hours: 0, minutes: 0, seconds: 0 };
        return { hours, minutes, seconds };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // load teams
  useEffect(() => {
    const load = async () => {
      try {
        const res = await judgeApi.getTeams(judgeToken);
        setTeams(res.teams || []);
      } catch (e) {
        console.error("Failed to load judge teams:", e);
      }
    };
    load();
  }, []);

  // compute scores + progress whenever teams change
  useEffect(() => {
    if (!teams.length) return;
    computeScores(teams);
  }, [teams]);

  // shared helper — maps backend data (which already has scores attached) to progress
  const computeScores = async (teamList) => {
    let evaluated = 0;
    const scoreMap = {};

    for (const t of teamList) {
      const scores = t.submittedScores ? [t.submittedScores] : [];
      scoreMap[t.id] = scores;
      if (scores.length > 0) evaluated++;
    }

    const total = teamList.length;
    const percent = total ? Math.round((evaluated / total) * 100) : 0;
    const nextTeam = teamList.find(t => !scoreMap[t.id]?.length);

    setTeamScores(scoreMap);
    setProgress({ evaluated, total, percent, nextTeam: nextTeam?.name || null });
  };

  // select team
  const openTeamScoring = (team) => {
    setSelectedTeam(team);
  };

  // submit score
  const submitScore = async (judgeName, score) => {
    if (!selectedTeam) return;

    try {
      await judgeApi.submitEvaluation({
        teamId: selectedTeam.id,
        scoreCode: Number(score), // simplified for now to match UI slider
        scoreInnovation: Number(score),
        scorePresentation: Number(score),
        comment: "Score submitted via quick evaluate"
      }, judgeToken);

      // Reload teams to get updated scores
      const res = await judgeApi.getTeams(judgeToken);
      const newTeams = res.teams || [];
      setTeams(newTeams);
    } catch (e) {
      console.error("Failed to submit score:", e);
      alert("Failed to submit score. " + e.message);
    }
  };

  return (
    <div className="bg-[#F5F3F0] min-h-screen text-[#031f22] font-sans antialiased">

      <JudgeSidebar />

      <main className="ml-64 min-h-screen px-16 py-12 flex flex-col gap-20">

        <section ref={sectionRefs.dashboard} id="dashboard">
          <EvaluationHero countdown={countdown} progress={progress} judgeName={judgeName} />
        </section>

        <section ref={sectionRefs.evaluation} id="evaluation">
          <EvaluationQueue
            teams={teams}
            teamScores={teamScores}
            onSelectTeam={(team) => onEvaluateTeam(team.id)}
          />
        </section>

        <section ref={sectionRefs.resources} id="resources">
          <JudgeResources />
        </section>

        <section ref={sectionRefs.activity} id="activity">
          <ActivityAndMentors />
        </section>

      </main>
    </div>
  );
}
