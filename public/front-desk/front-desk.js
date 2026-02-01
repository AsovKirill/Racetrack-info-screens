export default function startFrontDesk(socket) {
  let raceSessions = []; // store race sessions
  let currentSessionId = null;
  let currentLiveSession = null;
  let liveCountdown = 0;

  // Elements
  const newRaceBtn = document.querySelector(".panel-header .btn.primary");
  const refreshBtn = document.getElementById("refreshBtn");
  const tableBody = document.querySelector(".race-table tbody");
  const modal = document.getElementById("driverModal");
  const closeModalBtn = document.getElementById("closeModalBtn");
  const saveDriversBtn = document.getElementById("saveDriversBtn");
  const addDriverBtn = document.getElementById("addDriverBtn");
  const driverNameInput = document.getElementById("driverNameInput");
  const driversList = document.getElementById("driversList");

  // Authentication response
  socket.on("auth:ok", ({ role }) => {
    console.log("Authenticated as", role);
  });

  socket.on("auth:fail", ({ message }) => {
    alert(message || "Invalid key");
    location.reload();
  });

  // Race sessions updates
  socket.on("state:update", ({ sessions: s }) => {
    raceSessions = s || [];
    renderTable();
  });

  socket.on("sessions:update", ({ sessions: s }) => {
    raceSessions = s || [];
    renderTable();
  });

  
  socket.on("race:start", ({ currentSession, countdown }) => {
    if (currentSession?.id) {
      currentLiveSession = currentSession;
      liveCountdown = countdown || 0;

      const idx = raceSessions.findIndex((s) => s.id === currentSession.id);
      if (idx !== -1) {
        raceSessions[idx].status = "Ongoing";
      }
      renderTable();
      setLockedUI(true);
      updateBanner();
    }
  });

  
  socket.on("race:end", () => {
    // Reset statuses
    raceSessions = raceSessions.map((s) => ({ ...s, status: "Pending" }));
    currentLiveSession = null;
    liveCountdown = 0;
    renderTable();
    setLockedUI(false);
    updateBanner();
  });

  // live countdown updates from safety official
  socket.on("countdown:update", ({ countdown }) => {
    liveCountdown = countdown ?? 0;
    updateBanner();
  });

  //toggle lock class and update banner container
  function setLockedUI(isLocked) {
    document.body.classList.toggle("race-locked", isLocked);
  }

  //Create or update banner element
  function updateBanner() {
    let banner = document.getElementById("race-banner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "race-banner";
      banner.className = "race-banner";
      document.body.prepend(banner);
    }

    if (currentLiveSession) {
      const name = currentLiveSession.name || "Unnamed Race";
      const mins = Math.floor(liveCountdown / 60)
        .toString()
        .padStart(2, "0");
      const secs = (liveCountdown % 60).toString().padStart(2, "0");

      banner.innerHTML = `🏁 Race in progress: <strong>${name}</strong> — Time left: <strong>${mins}:${secs}</strong>`;
      banner.style.display = "block";
    } else {
      banner.style.display = "none";
    }
  }

  // Render helper
  function renderTable() {
    tableBody.innerHTML = "";

    if (!raceSessions.length) {
      tableBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center; padding:16px;">
          No upcoming races
        </td>
      </tr>`;
      return;
    }

    raceSessions.forEach((session, i) => {
      const driverCount = session.driverCount || session.drivers?.length || 0;
      const status =
        session.status === "Ongoing"
          ? `<span style="color:#16a34a;font-weight:600;">Ongoing</span>`
          : session.status || "Pending";

      const tr = document.createElement("tr");
      tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${session.name}</td>
      <td>${
        session.createdAt || session.addedOn
          ? new Date(session.createdAt || session.addedOn).toLocaleString(
              undefined,
              {
                year: "numeric",
                month: "short",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              }
            )
          : "—"
      }</td>
      <td>${driverCount} driver${driverCount !== 1 ? "s" : ""}</td>
      <td>${status}</td>
      <td class="actions-cell">
        <button class="btn view" data-id="${session.id}">VIEW</button>
        <button class="btn session-delete" data-id="${
          session.id
        }">DELETE</button>
      </td>
    `;
      tableBody.appendChild(tr);
    });
  }

  refreshBtn.addEventListener("click", () => {
    socket.emit("sessions:get", (res) => {
      raceSessions = res?.sessions || [];
      renderTable();
    });
  });

  // Modal handling

  // allow closing
  /*function closeModal() {
    modal.classList.add("hidden");
    isViewMode = false;
    updateModalMode();
  }*/

  function closeModal() {
    modal.classList.add("hidden");
    isViewMode = false;
    currentSessionId = null; // 
    drivers = []; // 
    renderDrivers();
    updateModalMode();
  }

  closeModalBtn.addEventListener("click", closeModal);

  let isViewMode = false; // global flag

  newRaceBtn.addEventListener("click", () => {
    currentSessionId = null;
    isViewMode = false; // create mode
    document.getElementById("modalTitle").textContent = "Create a new race";
    drivers = [];
    renderDrivers();
    driverNameInput.value = "";
    modal.classList.remove("hidden");
    updateModalMode();
  });

  const closeDetailsBtn = document.getElementById("closeDetailsBtn");
  if (closeDetailsBtn) {
    closeDetailsBtn.addEventListener("click", closeModal);
  }

  // Add new driver

  let drivers = [];

  addDriverBtn.addEventListener("click", () => {
    const name = driverNameInput.value.trim();
    let car = Number(document.getElementById("carSelect").value);

    if (!name) return alert("Please enter driver name.");

    if (drivers.length >= 8) {
      alert("A race can have up to 8 drivers.");
      return;
    }

    if (drivers.some((d) => d.name.toLowerCase() === name.toLowerCase())) {
      alert("Driver name already exists.");
      return;
    }

    const usedCars = drivers.map((d) => d.car);
    const availableCars = Array.from({ length: 8 }, (_, i) => i + 1).filter(
      (n) => !usedCars.includes(n)
    );

    //if no car chosen, pick one randomly
    if (!car) {
      if (availableCars.length === 0)
        return alert("All cars are already assigned.");
      car = availableCars[Math.floor(Math.random() * availableCars.length)];
    }

    if (drivers.some((d) => d.car === car)) {
      alert(`Car ${car} is already assigned.`);
      return;
    }

    drivers.push({ name, car });
    renderDrivers();

    // reset form
    driverNameInput.value = "";
    document.getElementById("carSelect").value = "";
  });

  function updateCarDropdown() {
    const select = document.getElementById("carSelect");
    if (!select) return;

    // get all currently used cars
    const usedCars = drivers.map((d) => d.car);

    // loop through all options and disable those already in use
    for (const opt of select.options) {
      const val = Number(opt.value);
      if (!val) continue; // skip "Select car" option
      opt.disabled = usedCars.includes(val);
    }
  }

  function renderDrivers() {
    driversList.innerHTML = "";

    drivers.forEach((d, i) => {
      const tr = document.createElement("tr");

      // Show actions only if editing (new race or editable session)
      const actionsHTML = !isViewMode
        ? `
          <button class="btn edit" data-index="${i}">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button class="btn delete" data-index="${i}">
            <i class="fa-solid fa-trash"></i>
          </button>
        `
        : "";

      tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${d.name}</td>
      <td>${d.car}</td>
      ${!isViewMode ? `<td>${actionsHTML}</td>` : ""}
    `;
      driversList.appendChild(tr);
    });
    updateCarDropdown();
  }

  driversList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-index]");
    if (!btn) return; // not a driver action

    const index = Number(btn.dataset.index);
    if (Number.isNaN(index)) return;

    // DELETE
    if (btn.classList.contains("delete")) {
      drivers.splice(index, 1);
      renderDrivers();
      return;
    }

    // EDIT
    if (btn.classList.contains("edit")) {
      const d = drivers[index];

      const newName = prompt("Edit driver name:", d.name)?.trim() || d.name;
      const newCar = Number(prompt("Edit car number (1–8):", d.car));

      if (!newName) return alert("Driver name cannot be empty.");
      if (!newCar || newCar < 1 || newCar > 8)
        return alert("Please enter a valid car number (1–8).");

      // prevent duplicate names
      if (
        drivers.some(
          (x, i) =>
            i !== index && x.name.toLowerCase() === newName.toLowerCase()
        )
      ) {
        alert("Driver name already exists.");
        return;
      }

      // prevent duplicate cars
      if (drivers.some((x, i) => i !== index && x.car === newCar)) {
        alert(`Car ${newCar} is already assigned.`);
        return;
      }

      // apply updates
      drivers[index] = { name: newName, car: newCar };
      renderDrivers();
    }
  });

  // Add drivers to a new session or update existing one
  saveDriversBtn.addEventListener("click", () => {
    if (drivers.length === 0) {
      alert("Add at least one driver.");
      return;
    }

    // check duplicates before saving
    const names = drivers.map((d) => d.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
      alert("Driver names must be unique.");
      return;
    }

    // Create a new race session
    if (!currentSessionId) {
      const sessionName =
        prompt("Enter session name (optional):") ||
        `Session ${new Date().toLocaleString(undefined, {
          month: "short",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })}`;

      const sessionData = {
        id: Date.now().toString(), // temp unique ID
        name: sessionName.trim(),
        drivers: drivers.map((d) => ({ name: d.name, car: d.car })),
        driverCount: drivers.length,
        createdAt: new Date().toISOString(),
        status: "Pending",
      };

      socket.emit("sessions:add", sessionData, (res) => {
        // optional server ack handler
        if (res?.sessions) {
          raceSessions = res.sessions;
          renderTable();
        } else {
          socket.emit("sessions:get", (r) => {
            raceSessions = r?.sessions || raceSessions;
            renderTable();
          });
        }
      });
    }

    //  Edit existing session
    else {
      const updatedSession = {
        id: currentSessionId,
        drivers: drivers.map((d) => ({ name: d.name, car: d.car })),
        driverCount: drivers.length,
      };

      // Emit update request to server
      socket.emit("sessions:update", updatedSession, (res) => {
        // If server sends back updated sessions
        if (res?.sessions) {
          raceSessions = res.sessions;
          renderTable();
        } else {
          // fallback: fetch latest list
          socket.emit("sessions:get", (r) => {
            raceSessions = r?.sessions || raceSessions;
            renderTable();
          });
        }
      });

      //  Step 4: Optimistic local update (instant visual feedback)
      const idx = raceSessions.findIndex((s) => s.id === currentSessionId);
      if (idx !== -1) {
        raceSessions[idx] = {
          ...raceSessions[idx],
          drivers: updatedSession.drivers,
          driverCount: updatedSession.driverCount,
        };
        renderTable();
      }
    }

    alert("Session saved successfully!");

    // Reset & close modal
    currentSessionId = null;
    drivers = [];
    renderDrivers();
    modal.classList.add("hidden");
  });

  tableBody.addEventListener("click", (e) => {
    const target = e.target.closest("button");
    if (!target) return; // not a button click

    const id = target.dataset.id;

    // View button
    if (target.classList.contains("view")) {
      const session = raceSessions.find((s) => s.id == id);
      if (!session) return alert("Session not found");

      showRaceDetails(session);
    }

    // Delete button
    if (target.classList.contains("session-delete")) {
      if (confirm("Delete this session?")) {
        socket.emit("sessions:remove", { id });
      }
    }
  });

  function showRaceDetails(session) {
    currentSessionId = session.id;

    // Lock editing only if THIS race is ongoing
    isViewMode = session.status === "Ongoing";

    document.getElementById("modalTitle").textContent = session.name
      ? session.name.toUpperCase()
      : "RACE DRIVERS";

    drivers = Array.isArray(session.drivers)
      ? session.drivers.map((d) => ({ ...d }))
      : [];

    renderDrivers();
    modal.classList.remove("hidden");
    updateModalMode();
  }

  function updateModalMode() {
    const actionsHeader = document.getElementById("actionsHeader");
    const driverAddRow = document.querySelector(".driver-add-row");
    const modalActions = document.querySelector(".modal-actions");

    if (isViewMode) {
      if (actionsHeader) actionsHeader.style.display = "none";
      if (driverAddRow) driverAddRow.style.display = "none";
      if (modalActions) modalActions.style.display = "none";
      modal.classList.remove("edit-mode");
    } else {
      if (actionsHeader) actionsHeader.style.display = "";
      if (driverAddRow) driverAddRow.style.display = "flex";
      if (modalActions) modalActions.style.display = "flex";
      modal.classList.add("edit-mode");
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) {
      modal.classList.add("hidden");
    }
  });

  // ask for current state right after starting
  socket.emit("sessions:get", (res) => {
    if (res?.sessions) {
      raceSessions = res.sessions;
      renderTable();
    }
  });
}
