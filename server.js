require("dotenv").config();

const http = require("http");
const express = require("express");
const path = require("path");
const { Server } = require("socket.io");

const { saveState, loadState } = require("./lib/persist");
const fs = require("fs");

const RECEPTIONIST_KEY = process.env.RECEPTIONIST_KEY;
const OBSERVER_KEY = process.env.OBSERVER_KEY;
const SAFETY_KEY = process.env.SAFETY_KEY;

if (!RECEPTIONIST_KEY || !OBSERVER_KEY || !SAFETY_KEY) {
  console.error(
    "\n❌ Missing access keys: RECEPTIONIST_KEY, OBSERVER_KEY, SAFETY_KEY.\n"
  );
  console.error("Set them and re-run, e.g.:");
  console.error("  export RECEPTIONIST_KEY=123qverty");
  console.error("  export OBSERVER_KEY=123qverty");
  console.error("  export SAFETY_KEY=123qverty");
  console.error("  npm start\n");
  process.exit(1);
}

const DEV = process.env.NODE_ENV === "development";
const RACE_SECONDS = Number(process.env.RACE_SECONDS ?? (DEV ? 60 : 600));
console.log(
  `[config] ${
    DEV ? "DEV" : "PROD"
  } mode → Race duration = ${RACE_SECONDS} seconds`
);

const app = express();

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_, res) =>
  res.json({ ok: true, env: process.env.NODE_ENV })
);

app.get("/front-desk", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "front-desk", "index.html"))
);
app.get("/race-control", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "race-control", "index.html"))
);
app.get("/lap-line-tracker", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "lap-line-tracker", "index.html"))
);

app.get("/leader-board", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "leader-board", "index.html"))
);
app.get("/race-countdown", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "race-countdown", "index.html"))
);
app.get("/next-race", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "next-race", "index.html"))
);
app.get("/race-flags", (_, res) =>
  res.sendFile(path.join(__dirname, "public", "race-flags", "index.html"))
);

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

let sessions = [];
let currentSession = null;
let lastFinishedSession = null;
let finishOrder = [];
let mode = "Danger";
let countdown = 0;
let ticker = null;

// 🔄 Load previously saved state, if any
const saved = loadState();
if (saved) {
  // safer, explicit assignments
  sessions = Array.isArray(saved.sessions) ? saved.sessions : [];
  currentSession = saved.currentSession || null;
  lastFinishedSession = saved.lastFinishedSession || null;
  finishOrder = Array.isArray(saved.finishOrder) ? saved.finishOrder : [];
  mode = saved.mode || "Danger";
  countdown = Number.isFinite(saved.countdown) ? saved.countdown : 0;

  // Recompute remaining time if a race was mid-run
  if (currentSession && countdown > 0) {
    const elapsed = Math.floor(
      (Date.now() - (saved.lastSavedAt || Date.now())) / 1000
    );
    countdown = Math.max(countdown - elapsed, 0);
  }

  // If a race was saved as "current", but its remaining time is now 0,
  // treat it as finished so Safety can start the next race.
  if (currentSession && countdown <= 0) {
    // normalize drivers (strip private timing fields if present)
    const cleanDrivers = Array.isArray(currentSession.drivers)
      ? currentSession.drivers.map(({ _lastCrossAt, _startedAt, ...r }) => r)
      : [];

    lastFinishedSession = {
      ...currentSession,
      drivers: cleanDrivers,
      finishedAt: saved.lastSavedAt || Date.now(),
      finishOrder: Array.isArray(finishOrder) ? finishOrder.slice() : [],
    };

    currentSession = null;
    finishOrder = [];
    mode = "Danger";
    countdown = 0;
  }

  // 👉 auto-resume the ticker if needed (prevents frozen countdown on UI)
  if (countdown > 0 && mode !== "Finish") {
    startTicker();
    console.log("[persist] Resumed countdown ticker");
  }

  // if a race is active after restore, broadcast a proper 'race:start' snapshot
  if (currentSession && countdown > 0) {
    console.log("[boot] rebroadcasting race:start with", countdown, "sec left");
    io.emit("race:start", {
      currentSession: {
        ...currentSession,
        drivers:
          currentSession.drivers?.map(
            ({ _lastCrossAt, _startedAt, ...r }) => r
          ) || [],
      },
      countdown,
    });
    io.emit("race:mode", { mode });
    io.emit("sessions:update", { sessions });
  }

  // keep: boot-time sync for all clients
  io.emit("countdown:update", { countdown });
  io.emit("state:update", {
    sessions,
    currentSession: currentSession
      ? {
          ...currentSession,
          drivers:
            currentSession.drivers?.map(
              ({ _lastCrossAt, _startedAt, ...r }) => r
            ) || [],
        }
      : null,
    lastFinishedSession,
    mode,
    countdown,
    finishOrder,
  });

  console.log("[persist] State restored from disk");
}

function startTicker() {
  stopTicker();
  ticker = setInterval(() => {
    if (countdown > 0) {
      countdown -= 1;
      io.emit("countdown:update", { countdown });
      if (countdown === 0) {
        mode = "Finish";
        io.emit("race:mode", { mode });
        io.emit("finish:update", { finishOrder });
      }
    }
  }, 1000);
}

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}

function persistNow() {
  const snapshot = {
    sessions,
    currentSession,
    lastFinishedSession,
    finishOrder,
    mode,
    countdown,
    lastSavedAt: Date.now(),
  };
  // log the snapshot for debugging purposes
  console.log(
    "[persist] writing state.json with",
    snapshot.sessions.length,
    "sessions"
  );

  saveState(snapshot);
}

/*function allow(roles, fn) {
  return (...args) => {
    const socket = this;
    fn(...args);
  };
}*/

io.on("connection", (socket) => {
  socket.data.authed = false;
  socket.data.role = null;

  socket.on("sessions:get", (ack) => ack?.({ sessions }));

  socket.on("state:get", (ack) => {
    if (typeof ack === "function") {
      ack({
        sessions,
        currentSession: currentSession
          ? {
              ...currentSession,
              drivers:
                currentSession.drivers?.map(
                  ({ _lastCrossAt, _startedAt, ...r }) => r
                ) || [],
            }
          : null,
        lastFinishedSession,
        mode,
        countdown,
        finishOrder,
      });
    }
  });

  socket.on("auth:request", ({ role, key }, ack) => {
    console.log("[auth:request]", socket.id, role);
    setTimeout(() => {
      const ok =
        (role === "receptionist" && key === RECEPTIONIST_KEY) ||
        (role === "observer" && key === OBSERVER_KEY) ||
        (role === "safety" && key === SAFETY_KEY) ||
        role === "guest"; // 👈 allow read-only guest connections

      if (ok) {
        console.log("[auth:ok]", socket.id, role); // log successful authentication for debugging purposes
        socket.data.authed = true;
        socket.data.role = role;

        socket.emit("auth:ok", { role });

        ack?.({ ok: true, role });

        socket.emit("state:update", {
          sessions,
          currentSession: currentSession
            ? {
                ...currentSession,
                drivers:
                  currentSession.drivers?.map(
                    ({ _lastCrossAt, _startedAt, ...r }) => r
                  ) || [],
              }
            : null,
          lastFinishedSession,
          mode,
          countdown,
          finishOrder,
        });

        if (currentSession && countdown > 0) {
          console.log(
            "[replay] sending race:start to",
            socket.id,
            "role=",
            role
          );
          socket.emit("race:start", {
            currentSession: {
              ...currentSession,
              drivers:
                currentSession.drivers?.map(
                  ({ _lastCrossAt, _startedAt, ...r }) => r
                ) || [],
            },
            countdown,
          });
          socket.emit("race:mode", { mode });
          socket.emit("countdown:update", { countdown });
        }
      } else {
        console.log("[auth:fail]", socket.id, role);
        socket.emit("auth:fail", { message: "Invalid access key" });
        ack?.({ ok: false, reason: "Invalid key" });
      }
    }, 500);
  });

  const guard =
    (roles, fn) =>
    (...args) => {
      if (!socket.data.authed) return;
      if (!roles.includes(socket.data.role)) return;
      fn(...args);
    };

  socket.on(
    "sessions:add",
    /*guard(["receptionist"], ({ name, drivers }) => {
      const id = Date.now().toString();*/
    guard(["receptionist"], (sessionData, ack) => {
      const { id, name, drivers = [], createdAt, status } = sessionData || {};

      // log the received session data for debugging purposes
      console.log(
        "[sessions:add] received payload:",
        JSON.stringify(sessionData)
      );

      const raw = Array.isArray(drivers) ? drivers : [];
      const seenNames = new Set();

      let cleaned = raw
        .map((d) => (typeof d === "string" ? { name: d } : d))
        .map((d) => ({ name: String(d.name || "").trim(), car: d.car }))
        .filter((d) => d.name.length > 0)
        .filter((d) => {
          const lower = d.name.toLowerCase();
          if (seenNames.has(lower)) return false;
          seenNames.add(lower);
          return true;
        })
        .slice(0, 8);

      const taken = new Set();
      cleaned = cleaned.map((d) => {
        const c = Number(d.car);
        const valid = Number.isInteger(c) && c >= 1 && c <= 8 && !taken.has(c);
        if (valid) {
          taken.add(c);
          return { ...d, car: c };
        }
        return { ...d, car: null };
      });

      const free = Array.from({ length: 8 }, (_, i) => i + 1).filter(
        (n) => !taken.has(n)
      );
      let fi = 0;
      cleaned = cleaned.map((d) => (d.car ? d : { ...d, car: free[fi++] }));

      const norm = cleaned.map((d) => ({
        name: d.name,
        car: d.car,
        laps: 0,
        best: null,
        last: null,
      }));

      /*sessions.push({
        id,
        name: name || `Session ${sessions.length + 1}`,
        drivers: norm,
        status: "Upcoming",
        addedOn: new Date().toISOString(),
      });*/

      const before = sessions.length; // for debugging

      sessions.push({
        id: id || Date.now().toString(),
        name: name || `Session ${sessions.length + 1}`,
        drivers: norm,
        status: status || "Upcoming",
        addedOn: createdAt || new Date().toISOString(),
      });

      const after = sessions.length; // <-- ADD THIS LINE
      console.log(`[sessions:add] sessions length ${before} -> ${after}`); // <-- ADD THIS LINE

      io.emit("sessions:update", { sessions });

      // Save state slightly after emit to ensure full update
      setTimeout(() => persistNow(), 200);
      ack?.({ sessions }); // send updated sessions back to the front-desk
    })
  );

  socket.on(
    "sessions:remove",
    guard(["receptionist"], ({ id }) => {
      sessions = sessions.filter((s) => s.id !== id);

      io.emit("sessions:update", { sessions });
      setTimeout(() => persistNow(), 200);
    })
  );

  socket.on(
    "sessions:update",
    guard(["receptionist"], (updatedSession, ack) => {
      const idx = sessions.findIndex((s) => s.id === updatedSession.id);
      if (idx === -1) return;

      // merge the updated data (drivers, name, etc.)
      sessions[idx] = { ...sessions[idx], ...updatedSession };

      // broadcast to everyone so Race Control / Next Race update immediately
      io.emit("sessions:update", { sessions });
      setTimeout(() => persistNow(), 200);

      ack?.({ sessions });
    })
  );

  socket.on(
    "race:start",
    guard(["safety"], () => {
      if (currentSession || sessions.length === 0) {
        console.log(
          "[race:start] blocked: currentSession?",
          !!currentSession,
          "queueLen",
          sessions.length
        );
        return;
      }
      console.log(
        "[race:start] allowed by",
        socket.id,
        "role=",
        socket.data.role
      );
      currentSession = sessions.shift();

      const now = Date.now();
      currentSession.drivers = (currentSession.drivers || []).map((d) => ({
        ...d,
        laps: 0,
        best: null,
        last: null,
        _lastCrossAt: null,
        _startedAt: now,
      }));

      mode = "Safe";
      countdown = RACE_SECONDS;
      finishOrder = [];
      startTicker();

      io.emit("countdown:update", { countdown }); // sync immediately on start

      io.emit("race:start", {
        currentSession: {
          ...currentSession,
          drivers: currentSession.drivers.map(
            ({ _lastCrossAt, _startedAt, ...r }) => r
          ),
        },
        countdown,
      });
      setTimeout(() => persistNow(), 200);
      io.emit("race:mode", { mode });

      io.emit("sessions:update", { sessions });
    })
  );

  /*socket.on(
    "race:mode",
    guard(["safety"], ({ nextMode }) => {
      if (mode === "Finish") return;
      if (!["Safe", "Hazard", "Danger", "Finish"].includes(nextMode)) return;
      mode = nextMode;
      io.emit("race:mode", { mode });
      setTimeout(() => persistNow(), 200);
    })
  );*/
  socket.on(
    "race:mode",
    guard(["safety"], ({ nextMode }) => {
      if (!["Safe", "Hazard", "Danger", "Finish"].includes(nextMode)) return;

      mode = nextMode;

      if (nextMode === "Finish") {
        console.log("[race:mode] Finish pressed — keep timer running");
        io.emit("finish:update", { finishOrder });
      }

      io.emit("race:mode", { mode });
      setTimeout(() => persistNow(), 200);
    })
  );

  socket.on(
    "race:end",
    guard(["safety"], () => {
      stopTicker();

      if (currentSession) {
        lastFinishedSession = {
          ...currentSession,
          drivers: currentSession.drivers.map(
            ({ _lastCrossAt, _startedAt, ...r }) => r
          ),
          finishedAt: Date.now(),
          finishOrder: [...finishOrder],
        };
      }

      mode = "Danger";
      currentSession = null;
      countdown = 0;
      finishOrder = [];

      if (lastFinishedSession && Array.isArray(lastFinishedSession.drivers)) {
        // sort: more laps first; tie-break by fastest lap (lower is better)
        const sorted = lastFinishedSession.drivers.slice().sort((a, b) => {
          if ((b.laps || 0) !== (a.laps || 0))
            return (b.laps || 0) - (a.laps || 0);
          if (a.best == null && b.best == null) return 0;
          if (a.best == null) return 1;
          if (b.best == null) return -1;
          return a.best - b.best;
        });
        // attach the winner to lastFinishedSession and broadcast a winner event
        lastFinishedSession.winner = sorted[0] || null;
        io.emit("race:winner", { winner: lastFinishedSession.winner });
      }

      io.emit("race:end", { lastFinishedSession });
      io.emit("race:mode", { mode });
      io.emit("state:update", {
        sessions,
        currentSession,
        lastFinishedSession,
        mode,
        countdown,
        finishOrder,
      });
      setTimeout(() => persistNow(), 200);
    })
  );

  socket.on(
    "laps:tap",
    guard(["observer"], ({ car }) => {
      if (!currentSession) {
        console.log(
          "[laps:tap] ignored: no currentSession",
          "socket",
          socket.id
        );
        return;
      }
      const d = currentSession.drivers.find((x) => x.car === car);
      if (!d) {
        console.log(
          "[laps:tap] ignored: car not found",
          car,
          "socket",
          socket.id
        );
        return;
      }
      console.log("[laps:tap] tap by", socket.id, "car", car);
      const now = Date.now();

      if (mode === "Finish" && !finishOrder.some((x) => x.car === car)) {
        finishOrder.push({ car: d.car, name: d.name });
        io.emit("finish:update", { finishOrder });
      }

      let lapSec;
      if (d._lastCrossAt == null) lapSec = (now - d._startedAt) / 1000;
      else lapSec = (now - d._lastCrossAt) / 1000;

      d._lastCrossAt = now;
      d.laps = (d.laps || 0) + 1;
      d.last = lapSec;
      if (d.best == null || lapSec < d.best) d.best = lapSec;

      io.emit("leaderboard:update", {
        drivers: currentSession.drivers.map(
          ({ _lastCrossAt, _startedAt, ...r }) => r
        ),
        currentSession: {
          id: currentSession.id,
          name: currentSession.name,
          drivers: currentSession.drivers.map(
            ({ _lastCrossAt, _startedAt, ...r }) => r
          ),
        },
        mode,
        countdown,
      });
      setTimeout(() => persistNow(), 200);
    })
  );
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () =>
  console.log(`Server listening on http://localhost:${PORT}`)
);
