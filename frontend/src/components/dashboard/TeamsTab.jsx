import React, { useEffect, useMemo, useState } from "react";
import { adminTeamsApi } from "../../api";

function getInitials(name) {
  return String(name || "")
    .split(" ")
    .filter(Boolean)
    .map((token) => token[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function statusClass(status) {
  if (status === "PUBLISHED") {
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300";
  }

  return "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300";
}

export default function TeamsTab() {
  const [teams, setTeams] = useState([]);
  const [statusFilter, setStatusFilter] = useState("DRAFT");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [meta, setMeta] = useState(null);

  const draftTeams = useMemo(
    () => teams.filter((team) => team.status === "DRAFT"),
    [teams],
  );

  const loadTeams = async (targetStatus = statusFilter) => {
    setLoading(true);
    setError("");

    try {
      const response = await adminTeamsApi.getAll(targetStatus === "ALL" ? "" : targetStatus);
      setTeams(response.teams || []);
    } catch (fetchError) {
      setError(fetchError.message || "Failed to load teams");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeams(statusFilter);
  }, [statusFilter]);

  const generateTeams = async () => {
    setActionLoading(true);
    setError("");

    try {
      const response = await adminTeamsApi.generate(80);
      setStatusFilter("DRAFT");
      setTeams(response.teams || []);
      setMeta(response.meta || null);
    } catch (generateError) {
      const message = generateError.message || "Failed to generate teams";

      if (message.includes("No unassigned participants")) {
        setStatusFilter("PUBLISHED");
      }

      setError(message);
    } finally {
      setActionLoading(false);
    }
  };

  const approveTeams = async () => {
    setActionLoading(true);
    setError("");

    try {
      await adminTeamsApi.approveAndPublish();
      setStatusFilter("PUBLISHED");
      setMeta(null);
    } catch (approveError) {
      setError(approveError.message || "Failed to publish teams");
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-lg font-semibold">Loading draft teams...</div>;
  }

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto text-stone-800 dark:text-stone-200">
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-3xl font-bold tracking-tight text-stone-900 dark:text-white">
            Draft Team Builder
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Generate skill-balanced teams and review before publishing.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => loadTeams(statusFilter)}
            disabled={actionLoading}
            className="h-11 px-4 rounded-xl bg-stone-200 hover:bg-stone-300/80 dark:bg-stone-800 dark:hover:bg-stone-700 font-semibold text-sm transition-colors disabled:opacity-60"
          >
            Refresh
          </button>

          <button
            onClick={generateTeams}
            disabled={actionLoading}
            className="h-11 px-5 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-white dark:hover:bg-stone-100 text-white dark:text-stone-900 font-semibold text-sm shadow-sm transition-colors disabled:opacity-60"
          >
            {actionLoading ? "Working..." : "Generate Draft Teams"}
          </button>

          <button
            onClick={approveTeams}
            disabled={actionLoading || draftTeams.length === 0}
            className="h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-sm transition-colors disabled:opacity-50"
          >
            Approve & Publish Teams
          </button>
        </div>
      </section>

      {error && (
        <section className="rounded-2xl border border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900 px-4 py-3 text-red-700 dark:text-red-300 text-sm font-semibold">
          {error}
        </section>
      )}

      <section className="flex flex-wrap gap-2">
        {["DRAFT", "PUBLISHED", "ALL"].map((status) => (
          <button
            key={status}
            onClick={() => setStatusFilter(status)}
            className={`h-9 px-4 rounded-lg text-xs font-bold tracking-wide transition-colors ${
              statusFilter === status
                ? "bg-stone-900 text-white dark:bg-white dark:text-stone-900"
                : "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300"
            }`}
          >
            {status}
          </button>
        ))}
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <article className="bg-white dark:bg-stone-900 p-5 rounded-2xl border border-stone-200/60 dark:border-stone-800/80">
          <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Draft Teams</p>
          <h3 className="text-2xl font-bold text-stone-900 dark:text-white mt-1">{draftTeams.length}</h3>
        </article>

        <article className="bg-white dark:bg-stone-900 p-5 rounded-2xl border border-stone-200/60 dark:border-stone-800/80">
          <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Retry Limit</p>
          <h3 className="text-2xl font-bold text-stone-900 dark:text-white mt-1">{meta?.retryLimit || 80}</h3>
        </article>

        <article className="bg-white dark:bg-stone-900 p-5 rounded-2xl border border-stone-200/60 dark:border-stone-800/80">
          <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Successful Swaps</p>
          <h3 className="text-2xl font-bold text-stone-900 dark:text-white mt-1">{meta?.successfulSwaps || 0}</h3>
        </article>

        <article className="bg-white dark:bg-stone-900 p-5 rounded-2xl border border-stone-200/60 dark:border-stone-800/80">
          <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Fallback Triggered</p>
          <h3 className="text-2xl font-bold text-stone-900 dark:text-white mt-1">
            {meta?.relaxedDiversityConstraint ? "Yes" : "No"}
          </h3>
        </article>
      </section>

      {meta?.unassignedParticipants?.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/15 dark:border-amber-900 px-4 py-3">
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
            {meta.unassignedParticipants.length} participants could not be assigned to a fully balanced team.
          </p>
        </section>
      )}

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {teams.map((team) => (
          <article
            key={team.id}
            className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/60 dark:border-stone-800/80 p-5 space-y-4"
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold tracking-wider text-stone-400 uppercase">{team.name}</p>
                <h3 className="text-lg font-bold text-stone-900 dark:text-white">Team Review Card</h3>
              </div>

              <span className={`px-2 py-1 rounded-full text-xs font-bold ${statusClass(team.status)}`}>
                {team.status}
              </span>
            </header>

            <div className="space-y-3">
              {team.members.map((member) => (
                <div
                  key={member.id}
                  className="rounded-xl border border-stone-200/80 dark:border-stone-800 px-3 py-2 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-stone-200 dark:bg-stone-800 flex items-center justify-center text-xs font-bold text-stone-700 dark:text-stone-300 shrink-0">
                      {getInitials(member.name)}
                    </div>

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-stone-900 dark:text-white truncate">{member.name}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400 truncate">{member.college}</p>
                    </div>
                  </div>

                  <span className="px-2 py-1 rounded-md bg-stone-100 dark:bg-stone-800 text-xs font-semibold text-stone-700 dark:text-stone-300 shrink-0">
                    {member.skill}
                  </span>
                </div>
              ))}
            </div>
          </article>
        ))}
      </section>

      {teams.length === 0 && (
        <section className="rounded-2xl border-2 border-dashed border-stone-300/80 dark:border-stone-700 p-8 text-center">
          <h3 className="text-base font-bold text-stone-900 dark:text-white">No teams found</h3>
          <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
            Try a different filter or generate draft teams for review.
          </p>
        </section>
      )}
    </div>
  );
}
