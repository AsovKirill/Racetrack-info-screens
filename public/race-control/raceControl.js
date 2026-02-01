export function startSafety(socket) {
  const $ = (s, p = document) => p.querySelector(s);
  const $$ = (s, p = document) => Array.from(p.querySelectorAll(s));

  const bodyEl = document.body;
  const statusTitleEl = $(".status-title");
  const statusMutedEl = $(".status-muted");
  const sessionTitleEl = $("#lb-session");
  const listEl = $("#lb-list");
  const upcomingListEl = $("#upcoming-list");
  const startBtn = $("#start-btn");
  const stopBtn = $("#stop-btn");
  const flagsWrap = $(".mode-controls");

  const state = {
    sessions: [],
    currentSession: null,
    mode: "Danger",
    countdown: 0,
  };


  socket.on("connect", () => console.log("[safety] connected", socket.id));
  socket.on("auth:ok", ({ role }) => console.log("[safety] auth:ok", role));
  socket.on("race:start", (p) =>
    console.log(
      "[safety] race:start",
      p?.currentSession?.id,
      "t=",
      p?.countdown
    )
  );
  socket.on("state:update", (p) =>
    console.log("[safety] state:update", {
      mode: p?.mode,
      countdown: p?.countdown,
      hasCurrent: !!p?.currentSession,
    })
  );
  socket.on("countdown:update", ({ countdown }) =>
    console.log("[safety] countdown", countdown)
  );
  
  function setButtonsState() {
    const hasLive = !!state.currentSession;
    const hasQueue = state.sessions.length > 0;

    if (startBtn) startBtn.disabled = hasLive || !hasQueue;
    if (stopBtn) stopBtn.disabled = !hasLive;

    $$(".mode-btn").forEach(
      (b) => (b.disabled = !hasLive || state.mode === "Finish")
    );
  }

  function setControlsVisibility() {
    const hasLive = !!state.currentSession;
    const isFinish = state.mode === "Finish";
    const hasQueue = state.sessions.length > 0;

    if (startBtn) {
      startBtn.style.display = !hasLive && hasQueue ? "" : "none";
    }

    if (flagsWrap) {
      flagsWrap.style.display = hasLive && !isFinish ? "flex" : "none";
    }

    if (stopBtn) {
      stopBtn.textContent = isFinish ? "END SESSION" : "STOP";
      stopBtn.style.display = hasLive ? "" : "none";
    }
  }

  function setPageState() {
    const hasLive = !!state.currentSession;
    bodyEl.setAttribute("data-state", hasLive ? "live" : "idle");

    if (hasLive) {
      if (statusTitleEl) statusTitleEl.textContent = "Current Race Status";
      if (statusMutedEl) statusMutedEl.textContent = "";
      if (sessionTitleEl)
        sessionTitleEl.textContent = state.currentSession?.name || "Session";
    } else {
      if (statusTitleEl) statusTitleEl.textContent = "Upcoming Sessions";
      if (statusMutedEl)
        statusMutedEl.textContent = state.sessions.length
          ? "Tap START to begin the first session in the queue."
          : "No upcoming sessions";
    }
  }

  function renderUpcoming() {
    if (!upcomingListEl) return;
    if (state.currentSession || !state.sessions.length) {
      upcomingListEl.innerHTML = "";
      return;
    }

    const html = state.sessions
      .map((sess, idx) => {
        const drivers = (sess.drivers || [])
          .map((d) => {
            const carTxt = Number.isInteger(Number(d.car))
              ? `Car ${d.car}`
              : "";
            return `<li class="lb-row">
          <span class="lb-name">${(d.name || "").toString()}</span>
          <span class="lb-car">${carTxt}</span></li>`;
          })
          .join("");
        return `
        <li class="lb-row" style="display:block;border:none;padding:0;">
          <div class="sess-head" style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid #C8C8C8;font-weight:700;">
            <span>${idx + 1}. ${sess.name || "Session"}</span>
            <span class="lb-car">${sess.drivers?.length || 0} drivers</span>
          </div>
          <ul class="lb" style="padding:0;margin:0;">${drivers || ""}</ul>
        </li>`;
      })
      .join("");

    upcomingListEl.innerHTML = html;
  }

  function renderLiveDrivers() {
    if (!listEl) return;
    if (!state.currentSession?.drivers) {
      listEl.innerHTML = "";
      return;
    }
    const rows = state.currentSession.drivers
      .map((d) => {
        const carTxt = Number.isInteger(Number(d.car)) ? `Car ${d.car}` : "";
        return `<li class="lb-row"><span class="lb-name">${
          d.name || ""
        }</span><span class="lb-car">${carTxt}</span></li>`;
      })
      .join("");
    listEl.innerHTML =
      rows ||
      '<li class="lb-row"><span class="lb-name">—</span><span class="lb-car"></span></li>';
  }

  function renderCountdownNote() {
    const note = document.querySelector(".lb-note");
    if (note)
      note.textContent =
        `Scores are delayed by 3–5 sec. You can still expect them when the race is stopped.` +
        (state.countdown ? `  Time left: ${state.countdown}s` : "");
  }

  function renderAll() {
    setPageState();
    state.currentSession ? renderLiveDrivers() : renderUpcoming();
    renderCountdownNote();
    setButtonsState();
    setControlsVisibility();
  }

  socket.emit("sessions:get", (res) => {
    if (res?.sessions) {
      state.sessions = res.sessions;
      renderAll();
    }
  });

  socket.emit("state:get", (snap) => {
    
    if (!snap) return;
    if (Array.isArray(snap.sessions)) state.sessions = snap.sessions;
    if (snap.currentSession !== undefined)
      state.currentSession = snap.currentSession;
    if (typeof snap.countdown === "number") state.countdown = snap.countdown;
    if (snap.mode) state.mode = snap.mode;
    renderAll();
  });

  socket.on("state:update", ({ sessions, currentSession, mode, countdown }) => {
    if (Array.isArray(sessions)) state.sessions = sessions;
    if (currentSession !== undefined) state.currentSession = currentSession;
    if (mode) state.mode = mode;
    if (typeof countdown === "number") state.countdown = countdown;
    renderAll();
  });

  socket.on("sessions:update", ({ sessions }) => {
    state.sessions = Array.isArray(sessions) ? sessions : [];

    if (!state.currentSession) renderAll();
  });

  socket.on("race:start", ({ currentSession, countdown }) => {
    state.currentSession = currentSession;
    state.countdown = countdown;
    state.mode = "Safe";
    renderAll();
  });

  socket.on("race:end", () => {
    state.currentSession = null;
    state.countdown = 0;
    state.mode = "Danger";
    renderAll();
  });

  socket.on("race:mode", ({ mode }) => {
    state.mode = mode;
    renderAll();
  });

  socket.on("countdown:update", ({ countdown }) => {
    state.countdown = countdown;
    renderCountdownNote();
  });

  socket.on("leaderboard:update", ({ drivers, mode, countdown }) => {
    if (state.currentSession && Array.isArray(drivers))
      state.currentSession.drivers = drivers;
    if (mode) state.mode = mode;
    if (typeof countdown === "number") state.countdown = countdown;
    renderAll();
  });

  startBtn?.addEventListener("click", () => socket.emit("race:start"));
  stopBtn?.addEventListener("click", () => socket.emit("race:end"));
  $$(".mode-btn").forEach((btn) =>
    btn.addEventListener("click", () => {
      socket.emit("race:mode", { nextMode: btn.dataset.mode });
    })
  );
  window.addEventListener("keydown", (e) => {
    const map = { s: "Safe", h: "Hazard", d: "Danger", f: "Finish" };
    const next = map[e.key?.toLowerCase()];
    if (next) socket.emit("race:mode", { nextMode: next });
  });

  renderAll();
}

export default startSafety;
