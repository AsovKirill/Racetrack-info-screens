// connect to socket.io
const socket = io();

// element that shows the time
const timerEl = document.getElementById("timeText");

// helper: seconds -> MM:SS (always safe)
function renderTimer(sec) {
  const n = Number(sec);
  const safe = Number.isFinite(n) && n >= 0 ? n : 0;

  const mm = String(Math.floor(safe / 60)).padStart(2, "0");
  const ss = String(safe % 60).padStart(2, "0");

  if (timerEl) timerEl.textContent = `${mm}:${ss}`;
}

// get initial state if server sends it on connect
socket.on("connect", () => {
  
  socket.emit("state:get", (snapshot) => {
    if (snapshot && typeof snapshot.countdown === "number") {
      renderTimer(snapshot.countdown);
    }
  });
});

// generic state updates
socket.on("state:update", (payload) => {
  if (payload && typeof payload.countdown === "number") {
    renderTimer(payload.countdown);
  }
});

// some servers send countdown as plain number OR { countdown: N }
socket.on("countdown:update", (data) => {
  if (typeof data === "number") {
    renderTimer(data);
  } else if (data && typeof data.countdown === "number") {
    renderTimer(data.countdown);
  }
});

// when race starts – render start value
socket.on("race:start", ({ countdown }) => {
  renderTimer(countdown);
});

// when race ends – reset to 0
socket.on("race:end", () => {
  renderTimer(0);
});

/*FULLSCREEN TOGGLE*/
const fsBtn = document.getElementById("fsBtn");

if (fsBtn) {
  fsBtn.addEventListener("click", () => {
    // enter fullscreen
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((err) => {
        console.warn("Fullscreen failed:", err);
      });
      fsBtn.textContent = "EXIT FULLSCREEN";
    } else {
      // exit fullscreen
      document.exitFullscreen();
      fsBtn.textContent = "FULLSCREEN";
    }
  });

  // if user exits with ESC, fix button text
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) {
      fsBtn.textContent = "FULLSCREEN";
    }
  });
}
