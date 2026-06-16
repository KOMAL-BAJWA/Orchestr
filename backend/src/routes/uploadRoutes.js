import express from "express";
import multer from "multer";
import fs from "fs";
import csv from "csv-parser";

import prisma from "../config/prisma.js";

const router = express.Router();

const FE_SKILLS = ["frontend", "frontend developer", "front end", "fe", "ui", "dev"];
const BE_SKILLS = ["backend", "backend developer", "back end", "be", "api"];
const DESIGN_SKILLS = ["designer", "design", "ui/ux", "ux", "ui ux"];

function normalizeSkill(skill) {
  const value = String(skill || "").trim().toLowerCase();

  if (FE_SKILLS.includes(value) || value.includes("front")) return "Frontend";
  if (BE_SKILLS.includes(value) || value.includes("back")) return "Backend";
  if (DESIGN_SKILLS.includes(value) || value.includes("design") || value.includes("ux")) return "Designer";

  return null;
}

const upload = multer({
  dest: "uploads/",
});

router.post(
  "/upload-roster",
  upload.single("file"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: "No file uploaded" });
      }

      const results = [];

      // Wrap the stream in a promise so errors can be safely caught by the try/catch block
      await new Promise((resolve, reject) => {
        fs.createReadStream(req.file.path)
          .pipe(csv())
          .on("data", (data) => results.push(data))
          .on("end", resolve)
          .on("error", reject);
      });

      // Process rows cleanly out of the stream callbacks
      for (const row of results) {
        // Skip empty rows or rows missing an email
        if (!row.email) continue; 

        // Use upsert to prevent unique constraint crashes
        await prisma.participant.upsert({
          where: { email: row.email.trim() },
          update: {
            name: row.name ? row.name.trim() : undefined,
            college: row.college ? row.college.trim() : undefined,
            skill: row.skill ? row.skill.trim() : undefined,
          },
          create: {
            name: row.name ? row.name.trim() : "",
            email: row.email.trim(),
            college: row.college ? row.college.trim() : "",
            skill: row.skill ? row.skill.trim() : "",
          },
        });
      }

      // Safely delete the temporary file after processing to save disk space
      try {
        fs.unlinkSync(req.file.path);
      } catch (unlinkError) {
        console.error("Failed to delete temp file:", unlinkError);
      }

      return res.json({
        success: true,
        message: "CSV Processed and Uploaded Successfully",
        count: results.length,
      });

    } catch (error) {
      console.error("Upload error caught:", error);

      // Clean up the uploaded file if a failure happened midway
      if (req.file && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }

      return res.status(500).json({
        success: false,
        message: "Upload Failed",
        error: error.message,
      });
    }
  }
);
// GET: Fetch all live database participants
router.get(
  "/participants",
  async (req, res) => {
    try {
      const participants = await prisma.participant.findMany({
        include: {
          teamEntry: {
            include: {
              team: true,
            },
          },
        },
        orderBy: {
          name: "asc", // Sorts alphabetically
        },
      });

      return res.json({
        success: true,
        data: participants.map((participant) => ({
          id: participant.id,
          name: participant.name,
          email: participant.email,
          college: participant.college,
          skill: participant.skill,
          createdAt: participant.createdAt,
          teamName: participant.teamEntry?.team?.name || null,
          teamStatus: participant.teamEntry?.team?.status || null,
        })),
      });
    } catch (error) {
      console.error("Database fetch error:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to retrieve directory records",
        error: error.message,
      });
    }
  }
);

router.get("/participants/:id", async (req, res) => {
  try {
    const participantId = String(req.params.id || "").trim();

    const participant = await prisma.participant.findUnique({
      where: {
        id: participantId,
      },
      include: {
        teamEntry: {
          include: {
            team: true,
          },
        },
      },
    });

    if (!participant) {
      return res.status(404).json({
        success: false,
        message: "Participant not found",
      });
    }

    return res.json({
      success: true,
      participant: {
        id: participant.id,
        name: participant.name,
        email: participant.email,
        college: participant.college,
        skill: participant.skill,
        createdAt: participant.createdAt,
        teamName: participant.teamEntry?.team?.name || null,
        teamStatus: participant.teamEntry?.team?.status || null,
      },
      timeline: [],
      notifications: [],
    });
  } catch (error) {
    console.error("Participant fetch error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve participant",
      error: error.message,
    });
  }
});

router.post("/participants", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim();
    const inputSkill = String(req.body?.skill || "").trim();
    const college = String(req.body?.college || req.body?.institution || "").trim();
    const skill = normalizeSkill(inputSkill);

    if (!name || !email || !inputSkill || !college) {
      return res.status(400).json({
        success: false,
        message: "name, email, skill and college/institution are required",
      });
    }

    if (!skill) {
      return res.status(400).json({
        success: false,
        message: "Invalid skill. Use Frontend, Backend, or Designer.",
      });
    }

    const participant = await prisma.participant.create({
      data: {
        name,
        email,
        skill,
        college,
      },
    });

    return res.json({
      success: true,
      message: "Participant added successfully",
      data: participant,
    });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "This email already exists. Use a different email.",
      });
    }

    console.error("Add participant error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to save participant",
      error: error.message,
    });
  }
});

router.delete("/participants/:id", async (req, res) => {
  try {
    const participantId = String(req.params.id || "").trim();

    if (!participantId) {
      return res.status(400).json({
        success: false,
        message: "Participant id is required",
      });
    }

    await prisma.participant.delete({
      where: {
        id: participantId,
      },
    });

    return res.json({
      success: true,
      message: "Participant deleted successfully",
    });
  } catch (error) {
    console.error("Delete participant error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to delete participant",
      error: error.message,
    });
  }
});

export default router;