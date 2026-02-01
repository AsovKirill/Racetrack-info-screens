const socket = io();

// Elements
const countdownEl = document.getElementById("countdown");
const raceModeEl = document.getElementById("raceMode");
const tableBody = document.getElementById("leaderRows");
const raceNameEl = document.getElementById("raceName");

//  Server-authoritative countdown state
let serverCountdown = 0;
let lastServerTickAt = 0;

const state = {
  currentSession: null,
  lastFinishedSession: null, // added
  countdown: 0,
  mode: "Danger",
};

// Utility functions 
function formatMMSS(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// Adjust selector if your countdown element has a different id/class
function renderCountdown() {
  const el =
    document.getElementById("countdown") ||
    document.querySelector("#countdown");
  if (!el) return;
  el.textContent = formatMMSS(serverCountdown);
}

function updateCountdown() {
  countdownEl.textContent = formatMMSS(serverCountdown);
}

function updateFlagMode() {
  raceModeEl.textContent = state.mode.toUpperCase();
  raceModeEl.className = `mode-indicator ${state.mode.toLowerCase()}`;
}

function renderLeaderboard() {
  tableBody.innerHTML = "";

  // pick source session: current if live, otherwise last finished
  const sessionToShow = state.currentSession || state.lastFinishedSession;

  if (
    !sessionToShow ||
    !Array.isArray(sessionToShow.drivers) ||
    sessionToShow.drivers.length === 0
  ) {
    tableBody.innerHTML = `
    <tr>
      <td colspan="6" style="text-align:center;padding:16px;">
        Waiting for race to start...
      </td>
    </tr>`;
    return;
  }

  // sort drivers by fastest lap ascending 
  const sorted = [...sessionToShow.drivers].sort((a, b) => {
    if (a.best == null && b.best == null) return 0;
    if (a.best == null) return 1;
    if (b.best == null) return -1;
    return a.best - b.best;
  });

  sorted.forEach((d, i) => {
    const tr = document.createElement("tr");

    const fastest = d.best ? `${d.best.toFixed(3)}s` : "—";
    const lastLap = d.last ? `${d.last.toFixed(3)}s` : "—";
    const lap = d.laps ?? 0;

    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${d.car ?? "?"}</td>
      <td>${d.name ?? "Unknown"}</td>
      <td>${lap}</td>
      <td>${lastLap}</td>
      <td>${fastest}</td>
    `;

    // Animate the new leader (top row)
    if (i === 0) {
      tr.classList.add("leader-highlight");
      // remove the class after animation so the next change retriggers it
      setTimeout(() => tr.classList.remove("leader-highlight"), 1500);
    }

    tableBody.appendChild(tr);
  });
}

// Render all
function renderAll() {
  updateCountdown();
  updateFlagMode();

  const labelEl = document.getElementById("previousRaceLabel");

  // decide if we’re showing old race results
  const showingPrevious = !state.currentSession && state.lastFinishedSession;

  // toggle label visibility
  if (labelEl) {
    if (showingPrevious) {
      labelEl.classList.remove("hidden");
    } else {
      labelEl.classList.add("hidden");
    }
  }

  // Update race name
  const sessionName =
    state.currentSession?.name || state.lastFinishedSession?.name || "—";
  raceNameEl.textContent = sessionName.toUpperCase();

  renderLeaderboard();
}


socket.on("connect", () => {
  console.log("[leader-board] connected");
 
  socket.emit("auth:request", { role: "guest", key: null });
});

socket.emit("auth:request", { role: "guest", key: null });
socket.on("auth:fail", ({ message }) => {
  console.warn(message || "Guest connection (no key) allowed");
});

// Handle both active and last-finished sessions
socket.on(
  "state:update",
  ({ currentSession, lastFinishedSession, mode, countdown }) => {
    if (currentSession) {
      state.currentSession = currentSession;
    } else if (lastFinishedSession) {
      state.lastFinishedSession = lastFinishedSession;
    }

    if (mode) state.mode = mode;
    if (typeof countdown === "number") {
      serverCountdown = countdown | 0;
      lastServerTickAt = Date.now();
      state.countdown = serverCountdown; // keep in sync if other code reads it
    }
    renderAll();
  }
);

socket.on(
  "leaderboard:update",
  ({ drivers, currentSession, mode, countdown }) => {
    if (currentSession) state.currentSession = currentSession;
    if (Array.isArray(drivers)) state.currentSession.drivers = drivers;
    if (mode) state.mode = mode;
    if (typeof countdown === "number") state.countdown = countdown;
    renderAll();
  }
);

// When new race starts clear old results
socket.on("race:start", ({ currentSession, countdown }) => {
  state.currentSession = currentSession;
  state.lastFinishedSession = null; // clear old race results
  state.countdown = countdown;

  serverCountdown = countdown | 0;
  lastServerTickAt = Date.now();

  state.mode = "Safe";
  renderAll();
});

socket.on("race:mode", ({ mode }) => {
  state.mode = mode;
  updateFlagMode();
});

socket.on("countdown:update", ({ countdown }) => {
  serverCountdown = countdown | 0;
  lastServerTickAt = Date.now();
  state.countdown = serverCountdown; // keep in sync
  updateCountdown(); // renders serverCountdown now
});


socket.on("race:end", ({ lastFinishedSession }) => {
  if (lastFinishedSession) state.lastFinishedSession = lastFinishedSession; // store separately
  state.currentSession = null; // no active race now
  state.mode = "Danger";
  state.countdown = 0;
  renderAll();
});

socket.on("race:winner", ({ winner }) => {
  if (!winner) return;

  // remove any old banner or label
  document.getElementById("winner-banner")?.remove();
  document.getElementById("last-winner")?.remove();

  // full banner for the first few seconds
  const banner = document.createElement("div");
  banner.id = "winner-banner";
  banner.className = "winner-banner";
  banner.innerHTML = `🏁 WINNER: <strong>${winner.name}</strong> (Car ${
    winner.car
  }) — ${winner.laps} laps, best ${winner.best?.toFixed(3)} s`;
  document.body.appendChild(banner);

  // after 8 s, shrink into small top label
  setTimeout(() => {
    banner.remove();

    const small = document.createElement("div");
    small.id = "last-winner";
    small.className = "last-winner";
    small.innerHTML = `Last Race Winner: <strong>${winner.name}</strong> (Car ${winner.car})`;
    document.body.appendChild(small);
  }, 8000);
});

// When the next race starts, remove the old winner label
socket.on("race:start", () => {
  document.getElementById("last-winner")?.remove();
});

// === Smooth local timer tick, synced with server ===
/*let timerTick = null;

function startLocalTimer() {
  if (timerTick) clearInterval(timerTick);
  timerTick = setInterval(() => {
    if (state.mode === "Finish" || state.countdown <= 0) {
      clearInterval(timerTick);
      timerTick = null;
      return;
    }
    state.countdown = Math.max(0, state.countdown - 1);
    updateCountdown();
  }, 1000);
}

socket.on("countdown:update", ({ countdown }) => {
  // Keep authoritative sync from server
  state.countdown = countdown;
  updateCountdown();

  // Restart local timer if needed
  if (countdown > 0 && !timerTick && state.mode !== "Finish") {
    startLocalTimer();
  }
});

socket.on("race:mode", ({ mode }) => {
  state.mode = mode;
  updateFlagMode();

  // Pause local tick when race finishes
  if (mode === "Finish" && timerTick) {
    clearInterval(timerTick);
    timerTick = null;
  }
});
*/
// FULLSCREEN TOGGLE 
const fsBtn = document.getElementById("fsBtn");

if (fsBtn) {
  fsBtn.addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.warn("Failed to enter fullscreen:", err);
      });
      fsBtn.innerHTML = '<i class="fa-solid fa-compress"></i> EXIT FULLSCREEN';
    } else {
      document.exitFullscreen();
      fsBtn.innerHTML = '<i class="fa-solid fa-expand"></i> FULLSCREEN';
    }
  });

  // Keep icon correct when user exits via Esc key
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) {
      fsBtn.innerHTML = '<i class="fa-solid fa-expand"></i> FULLSCREEN';
    }
  });
}
