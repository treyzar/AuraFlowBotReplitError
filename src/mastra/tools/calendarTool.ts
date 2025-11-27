import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { getUncachableGoogleCalendarClient } from "./googleCalendarClient";

export const listCalendarEventsTool = createTool({
  id: "list-calendar-events",
  description:
    "Lists upcoming events from the user's Google Calendar. Use this to check what's scheduled, find available time slots, or help the user understand their schedule.",
  inputSchema: z.object({
    maxResults: z
      .number()
      .optional()
      .default(10)
      .describe("Maximum number of events to return (default: 10)"),
    timeMin: z
      .string()
      .optional()
      .describe("Start time for event search in ISO 8601 format. Defaults to now."),
    timeMax: z
      .string()
      .optional()
      .describe("End time for event search in ISO 8601 format"),
  }),
  outputSchema: z.object({
    events: z.array(
      z.object({
        id: z.string().optional(),
        summary: z.string().optional(),
        description: z.string().optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        location: z.string().optional(),
      })
    ),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📅 [listCalendarEventsTool] Starting execution with params:", context);

    try {
      const calendar = await getUncachableGoogleCalendarClient();
      logger?.info("📅 [listCalendarEventsTool] Got calendar client");

      const response = await calendar.events.list({
        calendarId: "primary",
        timeMin: context.timeMin || new Date().toISOString(),
        timeMax: context.timeMax,
        maxResults: context.maxResults || 10,
        singleEvents: true,
        orderBy: "startTime",
      });

      const events = response.data.items?.map((event) => ({
        id: event.id || undefined,
        summary: event.summary || undefined,
        description: event.description || undefined,
        start: event.start?.dateTime || event.start?.date || undefined,
        end: event.end?.dateTime || event.end?.date || undefined,
        location: event.location || undefined,
      })) || [];

      logger?.info("✅ [listCalendarEventsTool] Found events:", { count: events.length });

      return {
        events,
        message: events.length > 0 
          ? `Found ${events.length} upcoming events.` 
          : "No upcoming events found.",
      };
    } catch (error) {
      logger?.error("❌ [listCalendarEventsTool] Error:", error);
      return {
        events: [],
        message: `Error fetching calendar events: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const createCalendarEventTool = createTool({
  id: "create-calendar-event",
  description:
    "Creates a new event in the user's Google Calendar. Use this to schedule meetings, reminders, appointments, or any time-based activities.",
  inputSchema: z.object({
    summary: z.string().describe("Title of the event"),
    description: z.string().optional().describe("Description or notes for the event"),
    startDateTime: z
      .string()
      .describe("Start date and time in ISO 8601 format (e.g., 2024-12-01T10:00:00-05:00)"),
    endDateTime: z
      .string()
      .describe("End date and time in ISO 8601 format"),
    location: z.string().optional().describe("Location of the event"),
    timeZone: z
      .string()
      .optional()
      .default("America/New_York")
      .describe("Timezone for the event (default: America/New_York)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    eventId: z.string().optional(),
    eventLink: z.string().optional(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📅 [createCalendarEventTool] Starting execution with params:", context);

    try {
      const calendar = await getUncachableGoogleCalendarClient();
      logger?.info("📅 [createCalendarEventTool] Got calendar client");

      const event = {
        summary: context.summary,
        description: context.description,
        location: context.location,
        start: {
          dateTime: context.startDateTime,
          timeZone: context.timeZone || "America/New_York",
        },
        end: {
          dateTime: context.endDateTime,
          timeZone: context.timeZone || "America/New_York",
        },
      };

      const response = await calendar.events.insert({
        calendarId: "primary",
        requestBody: event,
      });

      logger?.info("✅ [createCalendarEventTool] Event created:", { eventId: response.data.id });

      return {
        success: true,
        eventId: response.data.id || undefined,
        eventLink: response.data.htmlLink || undefined,
        message: `Successfully created event: ${context.summary}`,
      };
    } catch (error) {
      logger?.error("❌ [createCalendarEventTool] Error:", error);
      return {
        success: false,
        message: `Error creating event: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const deleteCalendarEventTool = createTool({
  id: "delete-calendar-event",
  description:
    "Deletes an event from the user's Google Calendar. Use this when the user wants to cancel or remove a scheduled event.",
  inputSchema: z.object({
    eventId: z.string().describe("The ID of the event to delete"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
  execute: async ({ context, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📅 [deleteCalendarEventTool] Starting execution with params:", context);

    try {
      const calendar = await getUncachableGoogleCalendarClient();
      
      await calendar.events.delete({
        calendarId: "primary",
        eventId: context.eventId,
      });

      logger?.info("✅ [deleteCalendarEventTool] Event deleted:", { eventId: context.eventId });

      return {
        success: true,
        message: `Successfully deleted event with ID: ${context.eventId}`,
      };
    } catch (error) {
      logger?.error("❌ [deleteCalendarEventTool] Error:", error);
      return {
        success: false,
        message: `Error deleting event: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});
