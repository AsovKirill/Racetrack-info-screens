// public/lap-line-tracker/lap-line-tracker.js
export function startLapTracker(socket) {
  const $ = (s, p = document) => p.querySelector(s);
  const $$ = (s, p = document) => Array.from(p.querySelectorAll(s));

  const bodyEl = document.body;
  const sessionName = $("#session-name");
  const gridWrap = $("#grid");
  const timerEl = $("#timer");
  const noteEl = $("#note");
  const offlineEl = $("#offline");

  const state = {
    currentSession: null,
    countdown: 0,
    mode: "Danger",
  };

  const lastTapAt = new Map();
  const TAP_DEBOUNCE_MS = 180;

 
  socket.on("connect", () => console.log("[lap] connected", socket.id));
  socket.on("auth:ok", ({ role }) => console.log("[lap] auth:ok", role));
  socket.on("race:start", (p) =>
    console.log("[lap] race:start", p?.currentSession?.id, "t=", p?.countdown)
  );
  socket.on("state:update", (p) =>
    console.log("[lap] state:update", {
      mode: p?.mode,
      countdown: p?.countdown,
      hasCurrent: !!p?.currentSession,
    })
  );
  socket.on("countdown:update", ({ countdown }) =>
    console.log("[lap] countdown", countdown)
  );
 

  function formatMMSS(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function setPageState() {
    bodyEl.setAttribute("data-state", state.currentSession ? "live" : "idle");
    if (sessionName) {
      sessionName.textContent = state.currentSession
        ? state.currentSession.name || "Session"
        : "No active Sessions";
    }
    const standby = $("#pad-standby");
    const gridPad = $("#pad-grid");
    if (standby && gridPad) {
      const live = !!state.currentSession;
      standby.style.display = live ? "none" : "";
      gridPad.style.display = live ? "" : "none";
    }
  }

  function renderGrid() {
    if (!state.currentSession) {
      gridWrap.innerHTML = "";
      return;
    }
    const drivers = state.currentSession.drivers || [];
    const cars = drivers.length
      ? drivers.map((d) => d.car)
      : [1, 2, 3, 4, 5, 6, 7, 8];

    gridWrap.innerHTML = cars
      .map(
        (car) =>
          `<button class="car-btn" data-car="${car}" aria-label="Car ${car}" type="button">${car}</button>`
      )
      .join("");

    $$(".car-btn", gridWrap).forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.currentSession) return;

        const car = Number(btn.dataset.car);

        const now = performance.now();
        const prev = lastTapAt.get(car) || 0;
        if (now - prev < TAP_DEBOUNCE_MS) return;
        lastTapAt.set(car, now);

        socket.emit("laps:tap", { car });

        btn.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(0.97)" },
            { transform: "scale(1)" },
          ],
          { duration: 120, easing: "ease-out" }
        );
      });
    });

    updateButtonsDisabled();
  }

  function updateButtonsDisabled() {
    const disabled = !state.currentSession;
    $$(".car-btn", gridWrap).forEach((b) => (b.disabled = disabled));
  }

  function renderTimer() {
    if (timerEl) timerEl.textContent = formatMMSS(state.countdown || 0);
  }

  function renderNote() {
    if (!noteEl) return;
    if (!state.currentSession) {
      noteEl.textContent = "Session ended.";
      return;
    }
    if (state.mode === "Finish") {
      noteEl.textContent =
        "Race finished. Cars returning to pit lane — lap crossings still count until the session is ended.";
      return;
    }
    if (state.mode === "Danger") {
      noteEl.textContent =
        "Red flag — cars should stop. Press only if a car still crosses the line.";
      return;
    }
    if (state.mode === "Hazard") {
      noteEl.textContent = "Yellow flag — caution.";
      return;
    }
    noteEl.textContent = "";
  }

  function setOfflineBadge(show) {
    if (!offlineEl) return;
    offlineEl.style.display = show ? "" : "none";
  }

  function renderAll() {
    setPageState();
    renderGrid();
    renderTimer();
    renderNote();
  }

  socket.off("state:update");
  socket.off("race:start");
  socket.off("race:mode");
  socket.off("race:end");
  socket.off("countdown:update");
  socket.off("leaderboard:update");
  socket.off("connect");
  socket.off("disconnect");

  /*socket.emit("sessions:get", (res) => {
    renderAll();
  });*/
  // Get full snapshot immediately after auth so we “wake up” even if we missed push events
  socket.emit("state:get", (snap) => {
    if (!snap) return;
    if (snap.currentSession !== undefined)
      state.currentSession = snap.currentSession;
    if (typeof snap.countdown === "number") state.countdown = snap.countdown;
    if (snap.mode) state.mode = snap.mode;
    renderAll();
  });

  socket.on("state:update", ({ currentSession, mode, countdown }) => {
    if (currentSession !== undefined) state.currentSession = currentSession;
    if (mode) state.mode = mode;
    if (typeof countdown === "number") state.countdown = countdown;
    renderAll();
  });

  socket.on("race:start", ({ currentSession, countdown }) => {
    state.currentSession = currentSession;
    state.countdown = countdown;
    state.mode = "Safe";
    renderAll();
  });

  socket.on("race:mode", ({ mode }) => {
    state.mode = mode;
    renderNote();
  });

  socket.on("race:end", () => {
    state.currentSession = null;
    state.countdown = 0;
    state.mode = "Danger";
    renderAll();
  });

  socket.on("countdown:update", ({ countdown }) => {
    state.countdown = countdown;
    renderTimer();
  });

  socket.on("leaderboard:update", ({ drivers, mode, countdown }) => {
    if (state.currentSession && Array.isArray(drivers)) {
      state.currentSession.drivers = drivers;
    }
    if (mode) state.mode = mode;
    if (typeof countdown === "number") state.countdown = countdown;
    renderAll();
  });

  socket.on("connect", () => setOfflineBadge(false));
  socket.on("disconnect", () => setOfflineBadge(true));

  window.addEventListener("keydown", (e) => {
    const n = Number(e.key);
    if (!Number.isInteger(n) || n <= 0) return;
    if (bodyEl.getAttribute("data-state") !== "live") return;
    const btn = document.querySelector(`.car-btn[data-car="${n}"]`);
    if (btn) btn.click();
  });

  renderAll();
}

export default startLapTracker;
