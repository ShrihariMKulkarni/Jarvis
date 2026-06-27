/**
 * JARVIS AI OS — Dashboard Module
 * Real-time dashboard widgets: clock, weather, system stats, calendar, goals.
 * System stats now use real browser APIs where available.
 */

import { formatTime, formatDate, animateValue } from "./utils.js";
import * as State from "./state.js";

let clockInterval = null;
let statsInterval = null;

/**
 * Initialize all dashboard widgets.
 */
export function init() {
  initClock();
  initWeather();
  initSystemStats();
  initCalendar();
  initGoals();
  startLiveUpdates();
}

// ─── Clock ───

function initClock() {
  updateClock();
  clockInterval = setInterval(updateClock, 1000);
}

function updateClock() {
  const now = new Date();
  const timeEl = document.getElementById("hud-time");
  const dateEl = document.getElementById("hud-date");
  if (timeEl) timeEl.textContent = formatTime(now);
  if (dateEl) dateEl.textContent = formatDate(now);
}

// ─── Weather ───

function initWeather() {
  const weather = State.get("weather");
  updateWeatherDisplay(weather);

  State.subscribe("weather", (w) => updateWeatherDisplay(w));
}

function updateWeatherDisplay(w) {
  const el = document.getElementById("weather-panel");
  if (!el) return;
  el.querySelector(".weather-icon").textContent = w.icon;
  el.querySelector(".weather-temp").textContent = `${w.temp}°C`;
  el.querySelector(".weather-condition").textContent = w.condition;
  el.querySelector(".weather-details").innerHTML =
    `<span>💧 ${w.humidity}%</span><span>💨 ${w.wind} km/h</span>`;
}

// ─── Real System Stats ───

let batteryManager = null;
let cpuSamples = [];
let lastFrameTime = 0;

async function initSystemStats() {
  // 1. Real Battery API
  await initBattery();

  // 2. Real RAM via performance.memory (Chrome only)
  updateRAM();

  // 3. CPU estimation from frame timing
  initCPUMonitor();

  // Render initial stats
  updateSystemStatsDisplay();

  // Subscribe to state changes
  State.subscribe("system", () => updateSystemStatsDisplay());

  // Update stats periodically
  statsInterval = setInterval(() => {
    updateRAM();
    updateCPUFromSamples();
  }, 3000);
}

/**
 * Initialize Battery Status API for real battery readings.
 */
async function initBattery() {
  try {
    if ("getBattery" in navigator) {
      batteryManager = await navigator.getBattery();

      // Set initial battery level
      State.update("system", {
        battery: Math.round(batteryManager.level * 100),
      });

      // Listen for battery changes
      batteryManager.addEventListener("levelchange", () => {
        State.update("system", {
          battery: Math.round(batteryManager.level * 100),
        });
      });

      batteryManager.addEventListener("chargingchange", () => {
        // Could show charging indicator in the future
      });
    }
  } catch (e) {
    console.warn("[JARVIS Dashboard] Battery API not available:", e.message);
    // Fallback: show 100%
    State.update("system", { battery: 100 });
  }
}

/**
 * Read JavaScript heap memory as RAM proxy (Chrome only).
 */
function updateRAM() {
  if (performance.memory) {
    const used = performance.memory.usedJSHeapSize;
    const total = performance.memory.jsHeapSizeLimit;
    const pct = Math.round((used / total) * 100);
    State.update("system", { ram: pct });
  } else {
    // Fallback: estimate from performance entries
    const entries = performance.getEntriesByType("resource");
    const approximateKB = entries.reduce((sum, e) => sum + (e.transferSize || 0), 0) / 1024;
    // Scale to a reasonable percentage (0-100)
    const pct = Math.min(100, Math.round(approximateKB / 500 * 100));
    State.update("system", { ram: Math.max(5, pct) });
  }
}

/**
 * Monitor CPU usage by measuring frame render time variance.
 * Higher frame times = higher CPU usage (proxy metric).
 */
function initCPUMonitor() {
  function measureFrame(timestamp) {
    if (lastFrameTime > 0) {
      const delta = timestamp - lastFrameTime;
      // Ideal frame is 16.67ms (60fps). Deviation = "load"
      const load = Math.min(100, Math.max(0, ((delta - 16.67) / 16.67) * 100));
      cpuSamples.push(load);
      if (cpuSamples.length > 60) cpuSamples.shift();
    }
    lastFrameTime = timestamp;
    requestAnimationFrame(measureFrame);
  }
  requestAnimationFrame(measureFrame);
}

/**
 * Calculate CPU from frame timing samples.
 */
function updateCPUFromSamples() {
  if (cpuSamples.length === 0) return;
  const avg = cpuSamples.reduce((a, b) => a + b, 0) / cpuSamples.length;
  // Scale to a reasonable range (frame timing underestimates real CPU)
  const scaledCPU = Math.min(100, Math.max(1, Math.round(avg * 1.5 + 3)));
  State.update("system", { cpu: scaledCPU });
}

/**
 * Render the system stats display.
 */
function updateSystemStatsDisplay() {
  const sys = State.get("system");
  renderCircularProgress("stat-cpu", sys.cpu, "CPU");
  renderCircularProgress("stat-ram", sys.ram, "RAM");
  renderCircularProgress("stat-battery", sys.battery, "BAT");

  const onlineEl = document.getElementById("stat-online");
  if (onlineEl) {
    const isOnline = navigator.onLine;
    State.update("system", { online: isOnline });
    onlineEl.className = `online-indicator ${isOnline ? "online" : "offline"}`;
    onlineEl.textContent = isOnline ? "● ONLINE" : "○ OFFLINE";
  }
}

function renderCircularProgress(id, value, label) {
  const el = document.getElementById(id);
  if (!el) return;
  const pct = Math.round(value);
  const circumference = 2 * Math.PI * 28;
  const offset = circumference - (pct / 100) * circumference;
  const hue = pct > 80 ? 0 : pct > 60 ? 40 : 185;

  el.innerHTML = `
    <svg viewBox="0 0 64 64" class="stat-ring">
      <circle cx="32" cy="32" r="28" class="stat-ring-bg"/>
      <circle cx="32" cy="32" r="28" class="stat-ring-fill"
        style="stroke-dasharray:${circumference};stroke-dashoffset:${offset};stroke:hsl(${hue},100%,65%)"
        transform="rotate(-90 32 32)"/>
    </svg>
    <div class="stat-value">${pct}%</div>
    <div class="stat-label">${label}</div>
  `;
}

// ─── Calendar ───

function initCalendar() {
  const events = State.get("events");
  const el = document.getElementById("calendar-list");
  if (!el) return;

  el.innerHTML = events
    .map(
      (evt) => `
    <div class="calendar-event" id="event-${evt.id}">
      <div class="event-time">${evt.time}</div>
      <div class="event-info">
        <div class="event-title">${evt.title}</div>
        <div class="event-duration">${evt.duration}</div>
      </div>
    </div>
  `
    )
    .join("");
}

// ─── Goals ───

function initGoals() {
  renderGoals();
  State.subscribe("goals", renderGoals);
}

function renderGoals() {
  const goals = State.get("goals");
  const el = document.getElementById("goals-list");
  if (!el) return;

  el.innerHTML = goals
    .map((goal) => {
      const pct = Math.round((goal.current / goal.target) * 100);
      return `
      <div class="goal-item" id="goal-${goal.id}">
        <div class="goal-header">
          <span class="goal-label">${goal.label}</span>
          <span class="goal-progress-text">${goal.current}/${goal.target}${goal.unit ? " " + goal.unit : ""}</span>
        </div>
        <div class="goal-bar">
          <div class="goal-bar-fill" style="width:${pct}%"></div>
        </div>
      </div>
    `;
    })
    .join("");
}

// ─── Live Updates ───

function startLiveUpdates() {
  // Listen for online/offline changes
  window.addEventListener("online", () => State.update("system", { online: true }));
  window.addEventListener("offline", () => State.update("system", { online: false }));
}

/**
 * Cleanup intervals on destroy.
 */
export function destroy() {
  clearInterval(clockInterval);
  clearInterval(statsInterval);
}
