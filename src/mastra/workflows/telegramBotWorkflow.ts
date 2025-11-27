import { createStep, createWorkflow } from "../inngest";
import { z } from "zod";
import { lifeAdvisorAgent } from "../agents/lifeAdvisorAgent";

const processWithAgentStep = createStep({
  id: "process-with-agent",
  description:
    "Processes the user's Telegram message using the Life Advisor AI agent to generate a personalized response",

  inputSchema: z.object({
    userName: z.string().describe("Telegram username of the sender"),
    message: z.string().describe("The message text from the user"),
    chatId: z.number().describe("Telegram chat ID for sending responses"),
  }),

  outputSchema: z.object({
    agentResponse: z.string(),
    userName: z.string(),
    chatId: z.number(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("🤖 [processWithAgentStep] Starting agent processing...", {
      userName: inputData.userName,
      messagePreview: inputData.message.substring(0, 100),
    });

    try {
      const response = await lifeAdvisorAgent.generateLegacy(
        [
          {
            role: "user",
            content: `[User: ${inputData.userName}]\n\n${inputData.message}`,
          },
        ],
        {
          resourceId: inputData.userName,
          threadId: `telegram-${inputData.userName}`,
          maxSteps: 10,
        }
      );

      logger?.info("✅ [processWithAgentStep] Agent response generated", {
        responseLength: response.text?.length || 0,
      });

      return {
        agentResponse: response.text || "I apologize, but I couldn't generate a response. Please try again.",
        userName: inputData.userName,
        chatId: inputData.chatId,
      };
    } catch (error) {
      logger?.error("❌ [processWithAgentStep] Error generating response:", error);
      return {
        agentResponse: "I encountered an error while processing your request. Please try again later.",
        userName: inputData.userName,
        chatId: inputData.chatId,
      };
    }
  },
});

const sendTelegramResponseStep = createStep({
  id: "send-telegram-response",
  description: "Sends the generated response back to the user via Telegram",

  inputSchema: z.object({
    agentResponse: z.string().describe("The AI-generated response to send"),
    userName: z.string().describe("Telegram username"),
    chatId: z.number().describe("Telegram chat ID"),
  }),

  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),

  execute: async ({ inputData, mastra }) => {
    const logger = mastra?.getLogger();
    logger?.info("📤 [sendTelegramResponseStep] Sending response to Telegram...", {
      chatId: inputData.chatId,
      responseLength: inputData.agentResponse.length,
    });

    try {
      const botToken = process.env.TELEGRAM_BOT_TOKEN;
      if (!botToken) {
        throw new Error("TELEGRAM_BOT_TOKEN is not configured");
      }

      const telegramApiUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;

      const response = await fetch(telegramApiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          chat_id: inputData.chatId,
          text: inputData.agentResponse,
          parse_mode: "Markdown",
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger?.error("❌ [sendTelegramResponseStep] Telegram API error:", errorText);

        const retryResponse = await fetch(telegramApiUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            chat_id: inputData.chatId,
            text: inputData.agentResponse,
          }),
        });

        if (!retryResponse.ok) {
          throw new Error(`Telegram API error: ${await retryResponse.text()}`);
        }
      }

      logger?.info("✅ [sendTelegramResponseStep] Response sent successfully");

      return {
        success: true,
        message: "Response sent to Telegram successfully",
      };
    } catch (error) {
      logger?.error("❌ [sendTelegramResponseStep] Error sending to Telegram:", error);
      return {
        success: false,
        message: `Failed to send response: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  },
});

export const telegramBotWorkflow = createWorkflow({
  id: "telegram-life-advisor-workflow",

  inputSchema: z.object({
    userName: z.string().describe("Telegram username of the sender"),
    message: z.string().describe("The message text from the user"),
    chatId: z.number().describe("Telegram chat ID for sending responses"),
  }) as any,

  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
})
  .then(processWithAgentStep as any)
  .then(sendTelegramResponseStep as any)
  .commit();
