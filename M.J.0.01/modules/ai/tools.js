/**
 * JARVIS AI OS — Tool Registry & Executor
 * Defines available tools for Gemini function calling and routes executions.
 *
 * Architecture:
 *   AI Brain → Tool Router → Tool Manager → APIs / Internal Functions
 */

import * as State from "../state.js";

// ─── Tool Registry ───

const toolDefinitions = [];
const toolHandlers = new Map();

/**
 * Register a tool with its declaration and handler.
 * @param {object} definition - Gemini function declaration
 * @param {function} handler - Async function to execute the tool
 */
export function registerTool(definition, handler) {
  toolDefinitions.push(definition);
  toolHandlers.set(definition.name, handler);
}

/**
 * Get all tool definitions for Gemini function calling.
 * @returns {Array}
 */
export function getToolDefinitions() {
  return [...toolDefinitions];
}

/**
 * Execute a tool by name with given arguments.
 * @param {string} name - Tool name
 * @param {object} args - Tool arguments
 * @returns {Promise<object>} - Tool result
 */
export async function executeTool(name, args = {}) {
  const handler = toolHandlers.get(name);
  if (!handler) {
    return { error: `Unknown tool: ${name}` };
  }
  try {
    const result = await handler(args);
    return result;
  } catch (err) {
    return { error: `Tool "${name}" failed: ${err.message}` };
  }
}

// ─── Built-in Tools ───

// 1. Get Time
registerTool(
  {
    name: "get_time",
    description: "Get the current time and date",
    parameters: {
      type: "object",
      properties: {
        timezone: {
          type: "string",
          description: "Timezone name (e.g., 'Asia/Kolkata'). Defaults to local timezone.",
        },
      },
    },
  },
  async ({ timezone }) => {
    const now = new Date();
    const options = {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    };
    if (timezone) options.timeZone = timezone;
    return {
      time: now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", ...(timezone ? { timeZone: timezone } : {}) }),
      date: now.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric", ...(timezone ? { timeZone: timezone } : {}) }),
      iso: now.toISOString(),
      timestamp: Date.now(),
    };
  }
);

// 2. Calculate
registerTool(
  {
    name: "calculate",
    description: "Evaluate a mathematical expression. Supports basic arithmetic, powers, square roots, trigonometry.",
    parameters: {
      type: "object",
      properties: {
        expression: {
          type: "string",
          description: "The math expression to evaluate (e.g., '247 * 89', 'sqrt(144)', '2^10')",
        },
      },
      required: ["expression"],
    },
  },
  async ({ expression }) => {
    try {
      // Safe math evaluation using Function constructor (limited scope)
      const sanitized = expression
        .replace(/\^/g, "**")
        .replace(/sqrt/gi, "Math.sqrt")
        .replace(/sin/gi, "Math.sin")
        .replace(/cos/gi, "Math.cos")
        .replace(/tan/gi, "Math.tan")
        .replace(/log/gi, "Math.log10")
        .replace(/ln/gi, "Math.log")
        .replace(/pi/gi, "Math.PI")
        .replace(/abs/gi, "Math.abs")
        .replace(/round/gi, "Math.round")
        .replace(/floor/gi, "Math.floor")
        .replace(/ceil/gi, "Math.ceil");

      // Only allow math characters
      if (/[^0-9+\-*/().,%\s\w]/.test(sanitized.replace(/Math\.\w+/g, ""))) {
        return { error: "Invalid expression" };
      }

      const result = new Function(`"use strict"; return (${sanitized})`)();
      return { expression, result: Number(result), formatted: Number(result).toLocaleString() };
    } catch (err) {
      return { error: `Could not evaluate: ${err.message}` };
    }
  }
);

// 3. Get Weather
registerTool(
  {
    name: "get_weather",
    description: "Get current weather information",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  async () => {
    const weather = State.get("weather");
    return {
      temperature: weather.temp,
      unit: "celsius",
      condition: weather.condition,
      humidity: weather.humidity,
      wind_speed: weather.wind,
      wind_unit: "km/h",
    };
  }
);

// 4. Get Tasks
registerTool(
  {
    name: "get_tasks",
    description: "Get the user's current task list",
    parameters: {
      type: "object",
      properties: {
        filter: {
          type: "string",
          enum: ["all", "pending", "completed"],
          description: "Filter tasks by status. Default: 'all'",
        },
      },
    },
  },
  async ({ filter = "all" }) => {
    const goals = State.get("goals") || [];
    return {
      goals: goals.map((g) => ({
        label: g.label,
        current: g.current,
        target: g.target,
        unit: g.unit,
        progress: Math.round((g.current / g.target) * 100) + "%",
      })),
      total: goals.length,
    };
  }
);

// 5. Add Task (now adds to goals)
registerTool(
  {
    name: "add_task",
    description: "Add a new daily goal for the user",
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "The goal label/name" },
        target: { type: "number", description: "Target value to achieve" },
        unit: { type: "string", description: "Unit of measurement (e.g., 'hrs', 'tasks')" },
      },
      required: ["label"],
    },
  },
  async ({ label, target = 1, unit = "" }) => {
    const goals = State.get("goals") || [];
    const newGoal = {
      id: "g" + Date.now(),
      label,
      current: 0,
      target,
      unit,
    };
    State.set("goals", [...goals, newGoal]);
    return { success: true, goal: newGoal, message: `Goal "${label}" added` };
  }
);

// 6. Complete Task
registerTool(
  {
    name: "complete_task",
    description: "Mark a daily goal as completed or update its progress",
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "The goal label to update" },
        progress: { type: "number", description: "New progress value" },
      },
      required: ["label"],
    },
  },
  async ({ label, progress }) => {
    const goals = State.get("goals") || [];
    const goal = goals.find((g) => g.label.toLowerCase().includes(label.toLowerCase()));
    if (!goal) return { error: `Goal "${label}" not found` };
    goal.current = progress ?? goal.target;
    State.set("goals", [...goals]);
    return { success: true, goal, message: `Goal "${goal.label}" updated to ${goal.current}/${goal.target}` };
  }
);

// 7. Start Focus Session
registerTool(
  {
    name: "start_focus",
    description: "Start a Pomodoro focus session",
    parameters: {
      type: "object",
      properties: {
        duration: { type: "number", description: "Duration in minutes. Default: 25" },
      },
    },
  },
  async ({ duration }) => {
    const pomodoro = State.get("pomodoro");
    if (pomodoro.active) return { error: "A focus session is already active" };
    const mins = duration || pomodoro.workDuration / 60;
    State.update("pomodoro", {
      active: true,
      paused: false,
      mode: "work",
      remaining: mins * 60,
      duration: mins * 60,
    });
    return { success: true, message: `Focus session started for ${mins} minutes` };
  }
);

// 8. Stop Focus Session
registerTool(
  {
    name: "stop_focus",
    description: "Stop the current focus session",
    parameters: { type: "object", properties: {} },
  },
  async () => {
    State.update("pomodoro", { active: false, paused: false });
    return { success: true, message: "Focus session stopped" };
  }
);

// 9. Set Timer
registerTool(
  {
    name: "set_timer",
    description: "Set a countdown timer for a specified duration",
    parameters: {
      type: "object",
      properties: {
        minutes: { type: "number", description: "Timer duration in minutes" },
        label: { type: "string", description: "Optional label for the timer" },
      },
      required: ["minutes"],
    },
  },
  async ({ minutes, label }) => {
    // Use pomodoro infrastructure for timer
    State.update("pomodoro", {
      active: true,
      paused: false,
      mode: "work",
      remaining: minutes * 60,
      duration: minutes * 60,
    });
    return { success: true, message: `Timer set for ${minutes} minute${minutes !== 1 ? "s" : ""}${label ? ": " + label : ""}` };
  }
);

// 10. Get Schedule
registerTool(
  {
    name: "get_schedule",
    description: "Get today's calendar events and schedule",
    parameters: { type: "object", properties: {} },
  },
  async () => {
    const events = State.get("events") || [];
    return {
      events: events.map((e) => ({
        title: e.title,
        time: e.time,
        duration: e.duration,
      })),
      count: events.length,
    };
  }
);

// 11. Search Memory
registerTool(
  {
    name: "search_memory",
    description: "Search the user's stored memories and personal information",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query to find relevant memories" },
      },
      required: ["query"],
    },
  },
  async ({ query }) => {
    // Memory search — will be enhanced when memory.js is integrated
    const memories = State.get("memories") || [];
    const lower = query.toLowerCase();
    const results = memories.filter(
      (m) =>
        m.content.toLowerCase().includes(lower) ||
        (m.tags && m.tags.some((t) => t.toLowerCase().includes(lower)))
    );
    return {
      results: results.map((m) => ({ type: m.type, content: m.content, importance: m.importance })),
      count: results.length,
    };
  }
);

// 12. Save Memory
registerTool(
  {
    name: "save_memory",
    description: "Save important information about the user to persistent memory. Use this when the user shares personal preferences, facts, goals, or important details.",
    parameters: {
      type: "object",
      properties: {
        content: { type: "string", description: "The memory content to save" },
        type: {
          type: "string",
          enum: ["preference", "fact", "project", "goal", "habit", "interest", "skill"],
          description: "Type of memory",
        },
        importance: {
          type: "number",
          description: "Importance level from 1-10",
        },
      },
      required: ["content", "type"],
    },
  },
  async ({ content, type, importance = 5 }) => {
    const memories = State.get("memories") || [];
    const newMemory = {
      id: "m" + Date.now(),
      type,
      content,
      context: "voice conversation",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      importance,
      tags: content.toLowerCase().split(/\s+/).filter((w) => w.length > 3),
    };
    State.set("memories", [...memories, newMemory]);

    // Also persist to IndexedDB if available
    if (window._jarvisMemoryEngine) {
      await window._jarvisMemoryEngine.saveMemory(newMemory);
    }

    return { success: true, message: `Memory saved: "${content}"`, id: newMemory.id };
  }
);

// 13. Get System Stats
registerTool(
  {
    name: "get_system_stats",
    description: "Get current system performance metrics (CPU, RAM, battery)",
    parameters: { type: "object", properties: {} },
  },
  async () => {
    const sys = State.get("system");
    return {
      cpu_usage: Math.round(sys.cpu) + "%",
      ram_usage: Math.round(sys.ram) + "%",
      battery: Math.round(sys.battery) + "%",
      online: sys.online,
    };
  }
);
