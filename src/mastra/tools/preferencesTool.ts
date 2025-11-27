import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function ensurePreferencesTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_preferences (
      id SERIAL PRIMARY KEY,
      user_id VARCHAR(255) UNIQUE NOT NULL,
      timezone VARCHAR(100) DEFAULT 'America/New_York',
      preferred_reminder_time VARCHAR(10) DEFAULT '09:00',
      notification_frequency VARCHAR(50) DEFAULT 'normal',
      interests TEXT[],
      goals TEXT[],
      work_hours_start VARCHAR(10) DEFAULT '09:00',
      work_hours_end VARCHAR(10) DEFAULT '17:00',
      preferred_language VARCHAR(50) DEFAULT 'en',
      custom_preferences JSONB DEFAULT '{}',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
}

export const getUserPreferencesTool = createTool({
  id: "get-user-preferences",
  description:
    "Retrieves the user's preferences and settings. Use this to personalize responses and recommendations based on the user's saved preferences.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
  }),
  outputSchema: z.object({
    preferences: z.object({
      timezone: z.string(),
      preferredReminderTime: z.string(),
      notificationFrequency: z.string(),
      interests: z.array(z.string()),
      goals: z.array(z.string()),
      workHoursStart: z.string(),
      workHoursEnd: z.string(),
      preferredLanguage: z.string(),
      customPreferences: z.record(z.any()),
    }).nullable(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("⚙️ [getUserPreferencesTool] Starting execution with params:", context);

    try {
      await ensurePreferencesTable();

      const result = await pool.query(
        "SELECT * FROM user_preferences WHERE user_id = $1",
        [context.userId]
      );

      if (result.rows.length === 0) {
        logger?.info("⚙️ [getUserPreferencesTool] No preferences found, returning defaults");
        return {
          preferences: null,
          message: "No preferences found for this user. Using defaults.",
        };
      }

      const row = result.rows[0];
      const preferences = {
        timezone: row.timezone,
        preferredReminderTime: row.preferred_reminder_time,
        notificationFrequency: row.notification_frequency,
        interests: row.interests || [],
        goals: row.goals || [],
        workHoursStart: row.work_hours_start,
        workHoursEnd: row.work_hours_end,
        preferredLanguage: row.preferred_language,
        customPreferences: row.custom_preferences || {},
      };

      logger?.info("✅ [getUserPreferencesTool] Preferences retrieved:", preferences);

      return {
        preferences,
        message: "Successfully retrieved user preferences.",
      };
    } catch (error) {
      logger?.error("❌ [getUserPreferencesTool] Error:", error);
      return {
        preferences: null,
        message: `Error retrieving preferences: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const updateUserPreferencesTool = createTool({
  id: "update-user-preferences",
  description:
    "Updates the user's preferences. Use this when users want to change their settings, timezone, interests, goals, or other preferences.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
    timezone: z.string().optional().describe("User's timezone (e.g., 'America/New_York')"),
    preferredReminderTime: z
      .string()
      .optional()
      .describe("Preferred time for reminders in HH:MM format"),
    notificationFrequency: z
      .enum(["minimal", "normal", "frequent"])
      .optional()
      .describe("How often to send notifications"),
    interests: z
      .array(z.string())
      .optional()
      .describe("User's interests for personalized recommendations"),
    goals: z
      .array(z.string())
      .optional()
      .describe("User's goals for tracking and motivation"),
    workHoursStart: z.string().optional().describe("Work hours start time in HH:MM format"),
    workHoursEnd: z.string().optional().describe("Work hours end time in HH:MM format"),
    preferredLanguage: z.string().optional().describe("Preferred language code (e.g., 'en', 'es')"),
    customPreferences: z
      .record(z.any())
      .optional()
      .describe("Additional custom preferences as key-value pairs"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("⚙️ [updateUserPreferencesTool] Starting execution with params:", context);

    try {
      await ensurePreferencesTable();

      const existingResult = await pool.query(
        "SELECT id FROM user_preferences WHERE user_id = $1",
        [context.userId]
      );

      if (existingResult.rows.length === 0) {
        await pool.query(
          `INSERT INTO user_preferences (
            user_id, timezone, preferred_reminder_time, notification_frequency,
            interests, goals, work_hours_start, work_hours_end, 
            preferred_language, custom_preferences
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            context.userId,
            context.timezone || "America/New_York",
            context.preferredReminderTime || "09:00",
            context.notificationFrequency || "normal",
            context.interests || [],
            context.goals || [],
            context.workHoursStart || "09:00",
            context.workHoursEnd || "17:00",
            context.preferredLanguage || "en",
            JSON.stringify(context.customPreferences || {}),
          ]
        );

        logger?.info("✅ [updateUserPreferencesTool] Preferences created");
        return {
          success: true,
          message: "Successfully created user preferences.",
        };
      }

      const updates: string[] = [];
      const params: any[] = [];
      let paramIndex = 1;

      if (context.timezone !== undefined) {
        updates.push(`timezone = $${paramIndex++}`);
        params.push(context.timezone);
      }
      if (context.preferredReminderTime !== undefined) {
        updates.push(`preferred_reminder_time = $${paramIndex++}`);
        params.push(context.preferredReminderTime);
      }
      if (context.notificationFrequency !== undefined) {
        updates.push(`notification_frequency = $${paramIndex++}`);
        params.push(context.notificationFrequency);
      }
      if (context.interests !== undefined) {
        updates.push(`interests = $${paramIndex++}`);
        params.push(context.interests);
      }
      if (context.goals !== undefined) {
        updates.push(`goals = $${paramIndex++}`);
        params.push(context.goals);
      }
      if (context.workHoursStart !== undefined) {
        updates.push(`work_hours_start = $${paramIndex++}`);
        params.push(context.workHoursStart);
      }
      if (context.workHoursEnd !== undefined) {
        updates.push(`work_hours_end = $${paramIndex++}`);
        params.push(context.workHoursEnd);
      }
      if (context.preferredLanguage !== undefined) {
        updates.push(`preferred_language = $${paramIndex++}`);
        params.push(context.preferredLanguage);
      }
      if (context.customPreferences !== undefined) {
        updates.push(`custom_preferences = $${paramIndex++}`);
        params.push(JSON.stringify(context.customPreferences));
      }

      if (updates.length === 0) {
        return {
          success: false,
          message: "No updates provided.",
        };
      }

      updates.push(`updated_at = NOW()`);

      const query = `
        UPDATE user_preferences 
        SET ${updates.join(", ")}
        WHERE user_id = $${paramIndex}
      `;
      params.push(context.userId);

      await pool.query(query, params);

      logger?.info("✅ [updateUserPreferencesTool] Preferences updated");

      return {
        success: true,
        message: "Successfully updated user preferences.",
      };
    } catch (error) {
      logger?.error("❌ [updateUserPreferencesTool] Error:", error);
      return {
        success: false,
        message: `Error updating preferences: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const addUserGoalTool = createTool({
  id: "add-user-goal",
  description:
    "Adds a new goal to the user's goal list. Use this when users express a new objective they want to achieve.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
    goal: z.string().describe("The goal to add"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    goals: z.array(z.string()),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("⚙️ [addUserGoalTool] Starting execution with params:", context);

    try {
      await ensurePreferencesTable();

      await pool.query(
        `INSERT INTO user_preferences (user_id, goals)
         VALUES ($1, ARRAY[$2])
         ON CONFLICT (user_id) 
         DO UPDATE SET goals = array_append(
           COALESCE(user_preferences.goals, ARRAY[]::text[]), 
           $2
         ),
         updated_at = NOW()`,
        [context.userId, context.goal]
      );

      const result = await pool.query(
        "SELECT goals FROM user_preferences WHERE user_id = $1",
        [context.userId]
      );

      const goals = result.rows[0]?.goals || [context.goal];
      logger?.info("✅ [addUserGoalTool] Goal added:", { goals });

      return {
        success: true,
        goals,
        message: `Successfully added goal: "${context.goal}"`,
      };
    } catch (error) {
      logger?.error("❌ [addUserGoalTool] Error:", error);
      return {
        success: false,
        goals: [],
        message: `Error adding goal: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const addUserInterestTool = createTool({
  id: "add-user-interest",
  description:
    "Adds a new interest to the user's interest list. Use this when users mention topics they're interested in.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
    interest: z.string().describe("The interest to add"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    interests: z.array(z.string()),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("⚙️ [addUserInterestTool] Starting execution with params:", context);

    try {
      await ensurePreferencesTable();

      await pool.query(
        `INSERT INTO user_preferences (user_id, interests)
         VALUES ($1, ARRAY[$2])
         ON CONFLICT (user_id) 
         DO UPDATE SET interests = array_append(
           COALESCE(user_preferences.interests, ARRAY[]::text[]), 
           $2
         ),
         updated_at = NOW()`,
        [context.userId, context.interest]
      );

      const result = await pool.query(
        "SELECT interests FROM user_preferences WHERE user_id = $1",
        [context.userId]
      );

      const interests = result.rows[0]?.interests || [context.interest];
      logger?.info("✅ [addUserInterestTool] Interest added:", { interests });

      return {
        success: true,
        interests,
        message: `Successfully added interest: "${context.interest}"`,
      };
    } catch (error) {
      logger?.error("❌ [addUserInterestTool] Error:", error);
      return {
        success: false,
        interests: [],
        message: `Error adding interest: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});
