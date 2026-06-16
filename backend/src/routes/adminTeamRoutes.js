import express from "express";

import prisma from "../config/prisma.js";

const router = express.Router();

const DEFAULT_RETRY_LIMIT = 80;

const FE_SKILLS = ["frontend", "frontend developer", "front end", "fe", "ui"];
const BE_SKILLS = ["backend", "backend developer", "back end", "be", "api"];
const DESIGN_SKILLS = ["designer", "design", "ui/ux", "ux", "ui ux"];

function normalizeCollege(college) {
  return String(college || "Unknown").trim();
}

function normalizeSkill(skill) {
  const value = String(skill || "").trim().toLowerCase();

  if (FE_SKILLS.includes(value)) return "Frontend";
  if (BE_SKILLS.includes(value)) return "Backend";
  if (DESIGN_SKILLS.includes(value)) return "Designer";

  if (value.includes("front")) return "Frontend";
  if (value.includes("back")) return "Backend";
  if (value.includes("design") || value.includes("ux") || value.includes("ui")) return "Designer";

  return null;
}

function teamPenalty(team) {
  const colleges = team.map((member) => member.college);
  return colleges.length - new Set(colleges).size;
}

function tryImproveDiversity(teams) {
  let bestMove = null;

  for (let teamAIdx = 0; teamAIdx < teams.length; teamAIdx += 1) {
    for (let teamBIdx = teamAIdx + 1; teamBIdx < teams.length; teamBIdx += 1) {
      const teamA = teams[teamAIdx];
      const teamB = teams[teamBIdx];

      const beforePenalty = teamPenalty(teamA) + teamPenalty(teamB);

      for (let roleIdx = 0; roleIdx < 3; roleIdx += 1) {
        const memberA = teamA[roleIdx];
        const memberB = teamB[roleIdx];

        if (memberA.college === memberB.college) continue;

        const swappedA = [...teamA];
        const swappedB = [...teamB];

        swappedA[roleIdx] = memberB;
        swappedB[roleIdx] = memberA;

        const afterPenalty = teamPenalty(swappedA) + teamPenalty(swappedB);
        const improvement = beforePenalty - afterPenalty;

        if (improvement > 0) {
          if (!bestMove || improvement > bestMove.improvement) {
            bestMove = {
              teamAIdx,
              teamBIdx,
              roleIdx,
              improvement,
            };
          }
        }
      }
    }
  }

  if (!bestMove) return null;

  const { teamAIdx, teamBIdx, roleIdx } = bestMove;
  const memberA = teams[teamAIdx][roleIdx];
  const memberB = teams[teamBIdx][roleIdx];

  teams[teamAIdx][roleIdx] = memberB;
  teams[teamBIdx][roleIdx] = memberA;

  return bestMove;
}

function toParticipantView(member) {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    college: member.college,
    skill: member.skill,
  };
}

function buildTeams(participants, retryLimit) {
  const pools = {
    Frontend: [],
    Backend: [],
    Designer: [],
  };

  const unsupportedParticipants = [];

  for (const participant of participants) {
    const normalizedRole = normalizeSkill(participant.skill);
    const normalized = {
      id: participant.id,
      name: participant.name,
      email: participant.email,
      college: normalizeCollege(participant.college),
      skill: normalizedRole,
      rawSkill: participant.skill,
    };

    if (!normalizedRole) {
      unsupportedParticipants.push(normalized);
      continue;
    }

    pools[normalizedRole].push(normalized);
  }

  const maxTeams = Math.min(
    pools.Frontend.length,
    pools.Backend.length,
    pools.Designer.length,
  );

  const teams = [];

  for (let i = 0; i < maxTeams; i += 1) {
    teams.push([
      pools.Frontend[i],
      pools.Backend[i],
      pools.Designer[i],
    ]);
  }

  const overflowParticipants = [
    ...pools.Frontend.slice(maxTeams),
    ...pools.Backend.slice(maxTeams),
    ...pools.Designer.slice(maxTeams),
    ...unsupportedParticipants,
  ];

  let successfulSwaps = 0;
  let deadlockAttempts = 0;
  let relaxedDiversityConstraint = false;

  for (let attempt = 0; attempt < retryLimit; attempt += 1) {
    const duplicateCount = teams.reduce((sum, team) => sum + teamPenalty(team), 0);

    if (duplicateCount === 0) break;

    const move = tryImproveDiversity(teams);

    if (!move) {
      deadlockAttempts += 1;

      if (deadlockAttempts >= retryLimit) {
        relaxedDiversityConstraint = true;
        break;
      }

      continue;
    }

    successfulSwaps += 1;
  }

  return {
    teams,
    overflowParticipants,
    maxTeams,
    successfulSwaps,
    relaxedDiversityConstraint,
    attemptedDiversityRetries: retryLimit,
  };
}

async function fetchUnassignedParticipants() {
  const lockedParticipantIds = await prisma.teamMember.findMany({
    where: {
      team: {
        status: "PUBLISHED",
      },
    },
    select: {
      participantId: true,
    },
  });

  const lockedSet = lockedParticipantIds.map((entry) => entry.participantId);

  const participants = await prisma.participant.findMany({
    where: {
      id: {
        notIn: lockedSet,
      },
    },
    orderBy: {
      name: "asc",
    },
  });

  return {
    participants,
    lockedCount: lockedSet.length,
  };
}

function mapTeamResponse(team) {
  return {
    id: team.id,
    name: team.name,
    status: team.status,
    createdAt: team.createdAt,
    members: team.members.map((entry) => ({
      id: entry.participant.id,
      name: entry.participant.name,
      email: entry.participant.email,
      college: entry.participant.college,
      skill: entry.role,
    })),
  };
}

router.get("/teams", async (req, res) => {
  try {
    const status = String(req.query.status || "").trim().toUpperCase();

    const teams = await prisma.team.findMany({
      where: status ? { status } : undefined,
      include: {
        members: {
          include: {
            participant: true,
          },
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return res.json({
      success: true,
      teams: teams.map(mapTeamResponse),
    });
  } catch (error) {
    console.error("Failed to fetch teams:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch teams",
      error: error.message,
    });
  }
});

router.post("/generate-teams", async (req, res) => {
  try {
    const retryLimit = Number.isFinite(Number(req.body?.retryLimit))
      ? Math.max(1, Number(req.body.retryLimit))
      : DEFAULT_RETRY_LIMIT;

    const { participants, lockedCount } = await fetchUnassignedParticipants();

    if (!participants.length) {
      return res.status(400).json({
        success: false,
        message: `No unassigned participants found. ${lockedCount} participant(s) are already in published teams. Add new participants or view PUBLISHED teams.`,
      });
    }

    const generated = buildTeams(participants, retryLimit);

    const availableSkillCounts = {
      Frontend: 0,
      Backend: 0,
      Designer: 0,
    };

    for (const participant of participants) {
      const normalizedRole = normalizeSkill(participant.skill);
      if (normalizedRole && availableSkillCounts[normalizedRole] !== undefined) {
        availableSkillCounts[normalizedRole] += 1;
      }
    }

    if (generated.maxTeams === 0) {
      return res.status(400).json({
        success: false,
        message: "Insufficient unassigned skill coverage to create a balanced team. You need at least one Frontend, one Backend, and one Designer in the unassigned pool.",
        details: {
          requiredSkills: ["Frontend", "Backend", "Designer"],
          availableSkillCounts,
          publishedLockedParticipants: lockedCount,
        },
      });
    }

    const persistedTeams = await prisma.$transaction(async (tx) => {
      await tx.teamMember.deleteMany({
        where: {
          team: {
            status: "DRAFT",
          },
        },
      });

      await tx.team.deleteMany({
        where: {
          status: "DRAFT",
        },
      });

      for (let idx = 0; idx < generated.teams.length; idx += 1) {
        const teamMembers = generated.teams[idx];

        await tx.team.create({
          data: {
            name: `Team ${String(idx + 1).padStart(2, "0")}`,
            status: "DRAFT",
            members: {
              create: teamMembers.map((member) => ({
                participantId: member.id,
                role: member.skill,
              })),
            },
          },
        });
      }

      return tx.team.findMany({
        where: {
          status: "DRAFT",
        },
        include: {
          members: {
            include: {
              participant: true,
            },
          },
        },
        orderBy: {
          createdAt: "asc",
        },
      });
    });

    return res.json({
      success: true,
      message: "Draft teams generated successfully",
      teams: persistedTeams.map(mapTeamResponse),
      meta: {
        retryLimit,
        successfulSwaps: generated.successfulSwaps,
        relaxedDiversityConstraint: generated.relaxedDiversityConstraint,
        unassignedParticipants: generated.overflowParticipants.map(toParticipantView),
      },
    });
  } catch (error) {
    console.error("Team generation failed:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate teams",
      error: error.message,
    });
  }
});

router.post("/approve-publish-teams", async (_req, res) => {
  try {
    const updated = await prisma.team.updateMany({
      where: {
        status: "DRAFT",
      },
      data: {
        status: "PUBLISHED",
      },
    });

    return res.json({
      success: true,
      message: "Draft teams approved and published",
      publishedCount: updated.count,
    });
  } catch (error) {
    console.error("Publish failed:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to publish draft teams",
      error: error.message,
    });
  }
});

export default router;
