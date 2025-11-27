import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function ensureHabitTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS habits (
      id SERIAL PRIMARY KEY,
      user_id VARCHAR(255) NOT NULL,
      name VARCHAR(255) NOT NULL,
      description TEXT,
      frequency VARCHAR(50) DEFAULT 'daily',
      target_count INT DEFAULT 1,
      category VARCHAR(100),
      created_at TIMESTAMP DEFAULT NOW(),
      is_active BOOLEAN DEFAULT true
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS habit_logs (
      id SERIAL PRIMARY KEY,
      habit_id INT REFERENCES habits(id) ON DELETE CASCADE,
      user_id VARCHAR(255) NOT NULL,
      completed_at TIMESTAMP DEFAULT NOW(),
      notes TEXT
    )
  `);
}

export const createHabitTool = createTool({
  id: "create-habit",
  description:
    "Creates a new habit for the user to track. Use this when a user wants to build a new routine or track a recurring activity.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
    name: z.string().describe("Name of the habit (e.g., 'Morning Exercise', 'Read 30 minutes')"),
    description: z.string().optional().describe("Detailed description of the habit"),
    frequency: z
      .enum(["daily", "weekly", "monthly"])
      .optional()
      .default("daily")
      .describe("How often the habit should be performed"),
    targetCount: z
      .number()
      .optional()
      .default(1)
      .describe("Target number of times per frequency period"),
    category: z
      .string()
      .optional()
      .describe("Category for organizing habits (e.g., health, learning, productivity)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    habitId: z.number().optional(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🎯 [createHabitTool] Starting execution with params:", context);

    try {
      await ensureHabitTables();

      const result = await pool.query(
        `INSERT INTO habits (user_id, name, description, frequency, target_count, category)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          context.userId,
          context.name,
          context.description || null,
          context.frequency || "daily",
          context.targetCount || 1,
          context.category || null,
        ]
      );

      const habitId = result.rows[0].id;
      logger?.info("✅ [createHabitTool] Habit created:", { habitId });

      return {
        success: true,
        habitId,
        message: `Successfully created habit: "${context.name}"`,
      };
    } catch (error) {
      logger?.error("❌ [createHabitTool] Error:", error);
      return {
        success: false,
        message: `Error creating habit: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const logHabitCompletionTool = createTool({
  id: "log-habit-completion",
  description:
    "Logs a habit completion for the user. Use this when a user reports completing a habit or activity.",
  inputSchema: z.object({
    habitId: z.number().describe("The ID of the habit being logged"),
    userId: z.string().describe("The user's identifier"),
    notes: z.string().optional().describe("Optional notes about the completion"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    streak: z.number().optional(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🎯 [logHabitCompletionTool] Starting execution with params:", context);

    try {
      await ensureHabitTables();

      await pool.query(
        `INSERT INTO habit_logs (habit_id, user_id, notes)
         VALUES ($1, $2, $3)`,
        [context.habitId, context.userId, context.notes || null]
      );

      const streakResult = await pool.query(
        `SELECT COUNT(DISTINCT DATE(completed_at)) as streak
         FROM habit_logs
         WHERE habit_id = $1 AND user_id = $2
         AND completed_at >= NOW() - INTERVAL '30 days'`,
        [context.habitId, context.userId]
      );

      const streak = streakResult.rows[0]?.streak || 1;
      logger?.info("✅ [logHabitCompletionTool] Habit logged:", { habitId: context.habitId, streak });

      return {
        success: true,
        streak,
        message: `Great job! Habit logged successfully. You've completed this habit ${streak} time(s) in the last 30 days!`,
      };
    } catch (error) {
      logger?.error("❌ [logHabitCompletionTool] Error:", error);
      return {
        success: false,
        message: `Error logging habit: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const listHabitsTool = createTool({
  id: "list-habits",
  description:
    "Lists all habits for a user with their completion statistics. Use this to help users review their habits and progress.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
    includeInactive: z
      .boolean()
      .optional()
      .default(false)
      .describe("Whether to include inactive habits"),
  }),
  outputSchema: z.object({
    habits: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        description: z.string().nullable(),
        frequency: z.string(),
        targetCount: z.number(),
        category: z.string().nullable(),
        completionsThisWeek: z.number(),
        completionsThisMonth: z.number(),
        isActive: z.boolean(),
      })
    ),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🎯 [listHabitsTool] Starting execution with params:", context);

    try {
      await ensureHabitTables();

      let query = `
        SELECT 
          h.*,
          COALESCE(week_logs.count, 0) as completions_this_week,
          COALESCE(month_logs.count, 0) as completions_this_month
        FROM habits h
        LEFT JOIN (
          SELECT habit_id, COUNT(*) as count
          FROM habit_logs
          WHERE completed_at >= NOW() - INTERVAL '7 days'
          GROUP BY habit_id
        ) week_logs ON h.id = week_logs.habit_id
        LEFT JOIN (
          SELECT habit_id, COUNT(*) as count
          FROM habit_logs
          WHERE completed_at >= NOW() - INTERVAL '30 days'
          GROUP BY habit_id
        ) month_logs ON h.id = month_logs.habit_id
        WHERE h.user_id = $1
      `;

      if (!context.includeInactive) {
        query += " AND h.is_active = true";
      }

      query += " ORDER BY h.created_at DESC";

      const result = await pool.query(query, [context.userId]);

      const habits = result.rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        frequency: row.frequency,
        targetCount: row.target_count,
        category: row.category,
        completionsThisWeek: parseInt(row.completions_this_week) || 0,
        completionsThisMonth: parseInt(row.completions_this_month) || 0,
        isActive: row.is_active,
      }));

      logger?.info("✅ [listHabitsTool] Found habits:", { count: habits.length });

      return {
        habits,
        message: habits.length > 0 
          ? `Found ${habits.length} habit(s).` 
          : "No habits found. Would you like to create one?",
      };
    } catch (error) {
      logger?.error("❌ [listHabitsTool] Error:", error);
      return {
        habits: [],
        message: `Error listing habits: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const getHabitStatsTool = createTool({
  id: "get-habit-stats",
  description:
    "Gets detailed statistics for a specific habit. Use this to provide insights about the user's progress on a particular habit.",
  inputSchema: z.object({
    habitId: z.number().describe("The ID of the habit"),
    userId: z.string().describe("The user's identifier"),
  }),
  outputSchema: z.object({
    habitName: z.string(),
    totalCompletions: z.number(),
    completionsThisWeek: z.number(),
    completionsThisMonth: z.number(),
    longestStreak: z.number(),
    lastCompleted: z.string().nullable(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🎯 [getHabitStatsTool] Starting execution with params:", context);

    try {
      await ensureHabitTables();

      const habitResult = await pool.query(
        "SELECT name FROM habits WHERE id = $1 AND user_id = $2",
        [context.habitId, context.userId]
      );

      if (habitResult.rows.length === 0) {
        return {
          habitName: "",
          totalCompletions: 0,
          completionsThisWeek: 0,
          completionsThisMonth: 0,
          longestStreak: 0,
          lastCompleted: null,
          message: "Habit not found.",
        };
      }

      const habitName = habitResult.rows[0].name;

      const statsResult = await pool.query(
        `SELECT 
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE completed_at >= NOW() - INTERVAL '7 days') as this_week,
          COUNT(*) FILTER (WHERE completed_at >= NOW() - INTERVAL '30 days') as this_month,
          MAX(completed_at) as last_completed
         FROM habit_logs
         WHERE habit_id = $1 AND user_id = $2`,
        [context.habitId, context.userId]
      );

      const stats = statsResult.rows[0];

      logger?.info("✅ [getHabitStatsTool] Stats retrieved:", stats);

      return {
        habitName,
        totalCompletions: parseInt(stats.total) || 0,
        completionsThisWeek: parseInt(stats.this_week) || 0,
        completionsThisMonth: parseInt(stats.this_month) || 0,
        longestStreak: parseInt(stats.this_month) || 0,
        lastCompleted: stats.last_completed?.toISOString() || null,
        message: `Statistics for "${habitName}": ${stats.total} total completions, ${stats.this_week} this week.`,
      };
    } catch (error) {
      logger?.error("❌ [getHabitStatsTool] Error:", error);
      return {
        habitName: "",
        totalCompletions: 0,
        completionsThisWeek: 0,
        completionsThisMonth: 0,
        longestStreak: 0,
        lastCompleted: null,
        message: `Error getting stats: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});
