# Overview

This is a Mastra-based agentic automation system built for Replit, designed to create durable, event-driven workflows using AI agents. The application enables users to build automations triggered by time-based schedules (cron) or webhooks (Slack, Telegram, etc.) that execute complex multi-step workflows with LLM-powered agents.

The system uses Mastra as the core framework for agents, tools, and workflows, with Inngest providing durable execution and step-by-step orchestration. This ensures workflows can recover from failures and resume from checkpoints without losing state.

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Core Framework: Mastra

The application is built on Mastra, an all-in-one TypeScript framework for AI-powered applications. Key architectural decisions:

- **Agent-based architecture**: Uses Mastra's `Agent` class for LLM-powered reasoning and decision-making
- **Workflow orchestration**: Employs `createWorkflow` and `createStep` for deterministic, multi-step processes
- **Tool system**: Extends agent capabilities through `createTool` for API calls, database queries, and custom functions
- **Memory management**: Implements conversation history, semantic recall, and working memory for stateful interactions

**Rationale**: Mastra provides a batteries-included framework that handles the complexity of AI agent orchestration, memory management, and tool execution patterns, reducing boilerplate and improving developer productivity.

## Durability Layer: Inngest Integration

The application uses a custom Inngest integration for durable workflow execution:

- **Location**: `src/mastra/inngest/` directory contains custom Inngest configuration
- **Purpose**: Provides automatic retries, step memoization, and workflow resumption on failure
- **Integration**: Inngest functions wrap Mastra workflows, converting them into durable, event-driven processes
- **Event routing**: Uses Inngest's publish-subscribe system for webhook and cron triggers

**Rationale**: Production workflows need fault tolerance and the ability to resume from checkpoints. Inngest provides this without requiring custom state management code. This is critical for long-running automations that may fail mid-execution.

## Trigger System

The application supports two trigger types, implemented in `src/triggers/`:

### 1. Time-based Triggers (Cron)
- **Implementation**: `src/triggers/cronTriggers.ts`
- **Pattern**: Uses `registerCronTrigger` to schedule workflows with cron expressions
- **Registration**: Called directly in `src/mastra/index.ts` before Mastra initialization
- **Use case**: Scheduled automations (daily reports, periodic data syncing)

### 2. Webhook Triggers (Connectors)
- **Implementation**: Multiple files like `src/triggers/telegramTriggers.ts`, `src/triggers/slackTriggers.ts`
- **Pattern**: Uses `registerApiRoute` to create HTTP endpoints that receive webhook payloads
- **Registration**: Spread into `apiRoutes` array in `src/mastra/index.ts`
- **Flow**: Webhook → Inngest event → Forwarding function → Workflow execution
- **Use case**: Event-driven automations (new Slack message, Telegram bot command)

**Rationale**: Separating trigger logic from workflow logic maintains clean separation of concerns. Time-based triggers don't need HTTP endpoints, while webhook triggers do. This dual approach covers the vast majority of automation use cases.

## Data Flow Architecture

**Webhook Flow**:
1. External service sends webhook to `/webhooks/{provider}/action`
2. Trigger handler validates payload
3. Handler fires Inngest event (`event/api.webhooks.{provider}.action`)
4. Inngest routes to workflow
5. Workflow executes step-by-step with Mastra agents/tools
6. Each step's result is memoized by Inngest

**Cron Flow**:
1. Inngest evaluates cron expression
2. Fires `replit/cron.trigger` event
3. Cron function starts workflow with empty input
4. Workflow executes step-by-step
5. Each step's result is memoized

**Rationale**: Event-driven architecture decouples trigger sources from workflow execution, enabling easier testing, better observability, and simpler scaling.

## Memory and State Management

The application uses a two-tier memory system:

- **Thread-scoped memory**: Isolated per conversation (default)
- **Resource-scoped memory**: Persistent across all threads for the same user
- **Storage adapters**: Supports LibSQL, PostgreSQL, and Upstash for persistence
- **Memory types**: Conversation history, semantic recall (RAG-based), and working memory (structured state)

**Current implementation**: Uses `sharedPostgresStorage` from `src/mastra/storage` for persistence.

**Rationale**: AI agents need context to provide coherent responses across multi-turn conversations. Thread and resource scoping provides flexibility for both short-term chat and long-term user preferences.

## Agent Architecture

Agents are configured with:

- **Instructions**: System-level behavior and personality
- **Model**: LLM provider (OpenAI, Anthropic, etc.) via AI SDK
- **Tools**: Available functions the agent can call
- **Memory**: Optional memory configuration for stateful interactions
- **Processors**: Input/output guardrails for content moderation and security

**Example**: `src/mastra/agents/lifeAdvisorAgent` demonstrates a full agent implementation with tools and memory.

**Rationale**: Declarative agent configuration makes it easy to understand and modify agent behavior without touching execution code.

## Workflow Pattern

Workflows follow a graph-based execution model:

- **Steps**: Defined with `createStep`, including input/output schemas and execute logic
- **Composition**: Chained with `.then()` for sequential, `.parallel()` for concurrent
- **Control flow**: Supports branching (`.choose()`), conditionals, and loops (`.dountil()`)
- **Suspend/Resume**: Can pause at any step, persist state, and resume later
- **Error handling**: Built-in retry mechanism with configurable attempts and delays

**Rationale**: Graph-based workflows provide explicit control over execution order, making complex automations easier to reason about than pure LLM-based agents. The suspend/resume capability enables human-in-the-loop patterns essential for approval workflows.

## TypeScript Configuration

- **Module system**: ES2022 with bundler resolution
- **Strict mode**: Enabled for type safety
- **Output**: No emit (type checking only)
- **Source**: All code in `src/**/*`

**Rationale**: Modern ES modules with strict typing reduces runtime errors and improves IDE support.

# External Dependencies

## AI & LLM Providers

- **@ai-sdk/openai** (^1.3.24): OpenAI model integration via Vercel AI SDK
- **@openrouter/ai-sdk-provider** (^0.4.6): OpenRouter for multi-model access
- **ai** (^4.3.16): Vercel AI SDK core for standardized LLM interface

**Purpose**: Provides model-agnostic interface for calling various LLM providers (OpenAI GPT-4, Anthropic Claude, etc.)

## Mastra Framework

- **@mastra/core** (^0.20.0): Core agent, workflow, and tool primitives
- **@mastra/inngest** (^0.16.0): Inngest integration for durable execution
- **@mastra/memory** (^0.15.5): Memory management system
- **@mastra/loggers** (^0.10.15): Logging utilities
- **@mastra/mcp** (^0.13.3): Model Context Protocol support
- **@mastra/libsql** (^0.15.1): LibSQL storage adapter
- **@mastra/pg** (^0.17.1): PostgreSQL storage adapter

**Purpose**: Provides the complete framework for building AI agents, workflows, and managing state.

## Workflow Orchestration

- **inngest** (^3.40.2): Durable workflow execution engine
- **@inngest/realtime** (^0.3.1): Real-time workflow monitoring
- **inngest-cli** (^1.11.5): Development server for local testing

**Purpose**: Enables fault-tolerant, resumable workflows with step-by-step execution and monitoring.

## Database & Storage

- **pg** (^8.16.3): PostgreSQL client library
- **@types/pg** (^8.15.6): TypeScript types for PostgreSQL

**Purpose**: Primary database for storing workflow state, agent memory, and conversation history. Supports pgvector extension for semantic recall.

## External Integrations

- **@slack/web-api** (^7.9.3): Slack API client for bot interactions
- **googleapis** (^148.0.0): Google APIs client library
- **exa-js** (^1.8.17): Exa search API integration

**Purpose**: Enables integrations with third-party services for webhook triggers and tool capabilities.

## Utilities

- **dotenv** (^17.2.0): Environment variable management
- **pino** (^9.9.4): High-performance JSON logger
- **zod** (^3.25.76): Schema validation for type-safe data structures
- **tsx** (^4.20.3): TypeScript execution for development and testing

**Purpose**: Standard utilities for configuration, logging, validation, and development workflow.

## Development Tools

- **typescript** (^5.9.3): TypeScript compiler
- **prettier** (^3.6.2): Code formatting
- **ts-node** (^10.9.1): TypeScript execution
- **mastra** (^0.14.0): Mastra CLI for development server
- **@types/node** (^24.6.2): Node.js type definitions

**Purpose**: Development tooling for type checking, formatting, and running the Mastra development server.

## Key Design Decisions

1. **PostgreSQL as primary storage**: Chosen for pgvector support (semantic recall) and production-grade reliability. Alternative LibSQL considered for simpler deployments but PostgreSQL preferred for scalability.

2. **Inngest for durability**: Selected over custom state management for automatic retries, step memoization, and workflow observability. Trade-off is additional complexity but gains production-grade fault tolerance.

3. **Trigger-based architecture**: Time-based and webhook triggers cover 99% of automation use cases while keeping the system simple. Manual triggers available for testing but not primary pattern.

4. **Memory separation**: Thread vs resource scoping provides flexibility for both ephemeral chat sessions and long-term user state without requiring separate storage systems.

5. **Type-safe schemas**: Zod schemas for all inputs/outputs ensures runtime validation matches compile-time types, reducing bugs in production.