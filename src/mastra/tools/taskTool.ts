import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import pg from "pg";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function ensureTasksTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tasks (
      id SERIAL PRIMARY KEY,
      user_id VARCHAR(255) NOT NULL,
      title VARCHAR(500) NOT NULL,
      description TEXT,
      due_date TIMESTAMP,
      reminder_time TIMESTAMP,
      priority VARCHAR(20) DEFAULT 'medium',
      status VARCHAR(20) DEFAULT 'pending',
      category VARCHAR(100),
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
}

export const createTaskTool = createTool({
  id: "create-task",
  description:
    "Creates a new task or reminder for the user. Use this to help users track to-dos, set reminders, or manage their personal tasks.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier (e.g., Telegram username)"),
    title: z.string().describe("Title of the task"),
    description: z.string().optional().describe("Detailed description of the task"),
    dueDate: z.string().optional().describe("Due date in ISO 8601 format"),
    reminderTime: z.string().optional().describe("When to send a reminder in ISO 8601 format"),
    priority: z
      .enum(["low", "medium", "high", "urgent"])
      .optional()
      .default("medium")
      .describe("Priority level of the task"),
    category: z.string().optional().describe("Category for organizing tasks (e.g., work, personal, health)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    taskId: z.number().optional(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📝 [createTaskTool] Starting execution with params:", context);

    try {
      await ensureTasksTable();
      
      const result = await pool.query(
        `INSERT INTO tasks (user_id, title, description, due_date, reminder_time, priority, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          context.userId,
          context.title,
          context.description || null,
          context.dueDate || null,
          context.reminderTime || null,
          context.priority || "medium",
          context.category || null,
        ]
      );

      const taskId = result.rows[0].id;
      logger?.info("✅ [createTaskTool] Task created:", { taskId });

      return {
        success: true,
        taskId,
        message: `Successfully created task: "${context.title}"`,
      };
    } catch (error) {
      logger?.error("❌ [createTaskTool] Error:", error);
      return {
        success: false,
        message: `Error creating task: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const listTasksTool = createTool({
  id: "list-tasks",
  description:
    "Lists all tasks for a user, optionally filtered by status, priority, or category. Use this to help users review their to-do list.",
  inputSchema: z.object({
    userId: z.string().describe("The user's identifier"),
    status: z
      .enum(["pending", "in_progress", "completed", "cancelled"])
      .optional()
      .describe("Filter by task status"),
    priority: z
      .enum(["low", "medium", "high", "urgent"])
      .optional()
      .describe("Filter by priority"),
    category: z.string().optional().describe("Filter by category"),
    limit: z.number().optional().default(20).describe("Maximum number of tasks to return"),
  }),
  outputSchema: z.object({
    tasks: z.array(
      z.object({
        id: z.number(),
        title: z.string(),
        description: z.string().nullable(),
        dueDate: z.string().nullable(),
        priority: z.string(),
        status: z.string(),
        category: z.string().nullable(),
      })
    ),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📝 [listTasksTool] Starting execution with params:", context);

    try {
      await ensureTasksTable();

      let query = "SELECT * FROM tasks WHERE user_id = $1";
      const params: any[] = [context.userId];
      let paramIndex = 2;

      if (context.status) {
        query += ` AND status = $${paramIndex++}`;
        params.push(context.status);
      }
      if (context.priority) {
        query += ` AND priority = $${paramIndex++}`;
        params.push(context.priority);
      }
      if (context.category) {
        query += ` AND category = $${paramIndex++}`;
        params.push(context.category);
      }

      query += ` ORDER BY 
        CASE priority 
          WHEN 'urgent' THEN 1 
          WHEN 'high' THEN 2 
          WHEN 'medium' THEN 3 
          WHEN 'low' THEN 4 
        END,
        due_date ASC NULLS LAST
        LIMIT $${paramIndex}`;
      params.push(context.limit || 20);

      const result = await pool.query(query, params);

      const tasks = result.rows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        dueDate: row.due_date?.toISOString() || null,
        priority: row.priority,
        status: row.status,
        category: row.category,
      }));

      logger?.info("✅ [listTasksTool] Found tasks:", { count: tasks.length });

      return {
        tasks,
        message: tasks.length > 0 
          ? `Found ${tasks.length} task(s).` 
          : "No tasks found matching the criteria.",
      };
    } catch (error) {
      logger?.error("❌ [listTasksTool] Error:", error);
      return {
        tasks: [],
        message: `Error listing tasks: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const updateTaskTool = createTool({
  id: "update-task",
  description:
    "Updates an existing task. Use this to mark tasks as complete, change priority, update due dates, or modify task details.",
  inputSchema: z.object({
    taskId: z.number().describe("The ID of the task to update"),
    userId: z.string().describe("The user's identifier for verification"),
    title: z.string().optional().describe("New title for the task"),
    description: z.string().optional().describe("New description"),
    dueDate: z.string().optional().describe("New due date in ISO 8601 format"),
    priority: z.enum(["low", "medium", "high", "urgent"]).optional().describe("New priority"),
    status: z
      .enum(["pending", "in_progress", "completed", "cancelled"])
      .optional()
      .describe("New status"),
    category: z.string().optional().describe("New category"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📝 [updateTaskTool] Starting execution with params:", context);

    try {
      await ensureTasksTable();

      const updates: string[] = [];
      const params: any[] = [];
      let paramIndex = 1;

      if (context.title !== undefined) {
        updates.push(`title = $${paramIndex++}`);
        params.push(context.title);
      }
      if (context.description !== undefined) {
        updates.push(`description = $${paramIndex++}`);
        params.push(context.description);
      }
      if (context.dueDate !== undefined) {
        updates.push(`due_date = $${paramIndex++}`);
        params.push(context.dueDate);
      }
      if (context.priority !== undefined) {
        updates.push(`priority = $${paramIndex++}`);
        params.push(context.priority);
      }
      if (context.status !== undefined) {
        updates.push(`status = $${paramIndex++}`);
        params.push(context.status);
      }
      if (context.category !== undefined) {
        updates.push(`category = $${paramIndex++}`);
        params.push(context.category);
      }

      if (updates.length === 0) {
        return {
          success: false,
          message: "No updates provided.",
        };
      }

      updates.push(`updated_at = NOW()`);

      const query = `
        UPDATE tasks 
        SET ${updates.join(", ")}
        WHERE id = $${paramIndex++} AND user_id = $${paramIndex}
      `;
      params.push(context.taskId, context.userId);

      const result = await pool.query(query, params);

      if (result.rowCount === 0) {
        return {
          success: false,
          message: "Task not found or you don't have permission to update it.",
        };
      }

      logger?.info("✅ [updateTaskTool] Task updated:", { taskId: context.taskId });

      return {
        success: true,
        message: `Successfully updated task #${context.taskId}`,
      };
    } catch (error) {
      logger?.error("❌ [updateTaskTool] Error:", error);
      return {
        success: false,
        message: `Error updating task: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const deleteTaskTool = createTool({
  id: "delete-task",
  description:
    "Deletes a task from the user's task list. Use this when a user wants to remove a task entirely.",
  inputSchema: z.object({
    taskId: z.number().describe("The ID of the task to delete"),
    userId: z.string().describe("The user's identifier for verification"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📝 [deleteTaskTool] Starting execution with params:", context);

    try {
      await ensureTasksTable();

      const result = await pool.query(
        "DELETE FROM tasks WHERE id = $1 AND user_id = $2",
        [context.taskId, context.userId]
      );

      if (result.rowCount === 0) {
        return {
          success: false,
          message: "Task not found or you don't have permission to delete it.",
        };
      }

      logger?.info("✅ [deleteTaskTool] Task deleted:", { taskId: context.taskId });

      return {
        success: true,
        message: `Successfully deleted task #${context.taskId}`,
      };
    } catch (error) {
      logger?.error("❌ [deleteTaskTool] Error:", error);
      return {
        success: false,
        message: `Error deleting task: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});
