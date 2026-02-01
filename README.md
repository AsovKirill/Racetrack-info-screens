# 🏁 Racetrack — Real-Time Racing Session Manager

Racetrack is a real-time web application for managing racing events.
It coordinates multiple interfaces and roles, using a single Node.js server with Socket.IO for live communication.

## 🧭 Available Interfaces

| Role / Screen           | URL Path            | Persona / User Description |
| ----------------------- | ------------------- | -------------------------- | --------------------------------------------------------------------------------- |
|   **Main Page**         `http://localhost:3000`  Main Page                 |  Main page acsses for all interface. 
|🧍 **Front Desk**        | `/front-desk`       | Receptionist               | Create and manage race sessions, assign driver names and car numbers.             |
| 🚦 **Race Control**     | `/race-control`     | Safety Official            | Start, stop, and control race modes (Safe, Hazard, Danger, Finish).               |
| 🕹️ **Lap Line Tracker** | `/lap-line-tracker` | Lap-line Observer          | Log each car’s lap by tapping car buttons when crossing the lap line.             |
| 🏁 **Next Race**        | `/next-race`        | Race Driver                | Displays upcoming sessions and informs drivers when to proceed to the paddock.    |
| 🏆 **Leader Board**     | `/leader-board`     | Spectator / Guest          | Shows real-time rankings, lap times, and fastest laps for spectators.             |
| ⏱️ **Race Countdown**   | `/race-countdown`   | Race Driver                | Displays a large timer with current race status for visual timing.                |
| 🚩 **Race Flags**       | `/race-flags`       | Race Driver                | Displays the current flag color or mode (Safe, Hazard, Danger, Finish) on screen. |

---

### 🖥️ Typical Workflow (All Interfaces)

1. **Front Desk**  
   The **Receptionist** creates upcoming race sessions, assigns drivers to cars, and manages the driver list.

   - Drivers must have unique names per race.
   - Race sessions disappear from this view once they are safe to start.

2. **Race Control**  
   The **Safety Official** sees the queue of races and starts the next one.

   - When **Start Race** is pressed:
     - Race mode switches to **Safe** (green flag).
     - The **Leader Board** updates to show live results.
     - The **Next Race** screen automatically moves to the following session.
     - Race mode buttons become active: **Safe**, **Hazard**, **Danger**, **Finish**.

3. **Lap Line Tracker**  
   The **Lap-line Observer** taps a large button for each car when it crosses the line.

   - Each tap records a lap time in real time.
   - Buttons are disabled when no race is active or after the race is ended.
   - Works in both portrait and landscape tablet mode.

4. **Leader Board**  
   Updates in real time to show:

   - Each driver’s car number, name, lap count, and fastest lap.
   - Remaining time and current flag color.
   - After a race ends, the last results remain visible until the next race starts.

5. **Race Countdown**  
   Displays the countdown timer.  
   Automatically synchronizes with the race session state.

6. **Race Flags**  
   Shows a full-screen visual of the current race mode:

   - 🟩 **Safe** – Green
   - 🟨 **Hazard** – Yellow
   - 🟥 **Danger** – Red
   - 🏁 **Finish** – Chequered

7. **After the race ends**
   - Race Control changes mode to **Danger** (red flag).
   - The **Next Race** screen displays the following message:
     > “Session ended. Drivers, proceed to the paddock.”
   - Race Control can then queue or start the next session.
   - The system state is persisted — if the server restarts, timers, sessions, and race results resume automatically.

---

```bash
racetrack/
├─ server.js                 # Express + Socket.IO + race state machine
├─ .env                      # RECEPTIONIST_KEY=..., OBSERVER_KEY=..., SAFETY_KEY=...
├─ public/                   # Static client files served by Express
│  ├─ assets/
│  ├─ auth/                  # Access key prompt logic and authentication scripts
│  ├─ front-desk/            # Receptionist interface (create & manage race sessions)
│  ├─ race-control/          # Safety Official interface (start & control race modes)
│  ├─ lap-line-tracker/      # Lap-line Observer interface (log laps for each car)
│  ├─ leader-board/          # Spectator interface (real-time race results)
│  ├─ next-race/             # Drivers’ upcoming race display
│  ├─ race-countdown/        # Shared countdown timer display
│  ├─ race-flags/            # Visual flag display for race modes
│  ├─ index.html             # Landing or redirect page for quick navigation
│  └─ main.css
├─ lib/                      # Shared server-side logic and utilities
│  ├─ persist.js
│  ├─ access.js
│  ├─ events.js
│  └─ persist.js             # Handles system state persistence across restarts
├─ README.md
└─ .gitignore
```

---

# 🚀 Quick Start

## 1. 📦 Install Prerequisites

Make sure you have:

- Node.js ≥ 18
- npm (comes with Node)

```bash
node -v
npm -v
```

## 2. 🧰 Download or Clone the Project

```bash
git clone https://<your-repo-url>.git
cd racetrack
```

## 3. 📥 Install Dependencies

```bash
npm install
```

## 4. 🔐 Set Up Environment Variables

Copy the example environment file and edit your access keys:

```bash
cp .env.example .env
```

Then open .env and set your secret keys, for example:

```bash
RECEPTIONIST_KEY=front123
OBSERVER_KEY=observer123
SAFETY_KEY=safety123
```

## 5. ▶️ Start the Local Server

To run in development mode (1 minute race sessions):

```bash
npm run dev
```

If you just want to run it normally (10 minute sessions):

```bash
npm start
```

Then open your browser at:

```bash
http://localhost:3000
```

---

# 🌍 Using Ngrok to Access the Server Externally

Ngrok creates a secure public URL that allows your local Racetrack server to be accessed from other devices (phones, tablets, or teammates’ computers).

## 🔧 Installation

Install ngrok globally (only required once):

```bash
npm install -g ngrok
```

### 💡 Alternatively, you can use the included command without installing it globally:

```bash
npx ngrok http 3000
```

## 🚀 Starting the Tunnel

Run the development server with an automatic ngrok tunnel:

```bash
npm run dev-tunnel
```

or manually start ngrok if the server is already running:

```bash
npx ngrok http 3000
```

You’ll see output similar to:

```bash
Forwarding  https://27fff10b2ba2.ngrok-free.app -> http://localhost:3000
```

Use that public link (e.g., https://27fff10b2ba2.ngrok-free.app) to open the project interfaces:

```bash
/front-desk
/race-control
/leader-board
/lap-line-tracker
/next-race
/race-countdown
/race-flags
```

Example:

```bash
https://27fff10b2ba2.ngrok-free.app/front-desk
```

## 🧹 Exiting Ngrok

To stop ngrok:
Press Ctrl + C in the same terminal, or
Close the terminal window.

---

# 💾 Data Persistence (New Feature)

Every few seconds (and after key actions), the server saves its internal state to data/state.json.
When the server restarts:

- The last race session, lap data, timers, and upcoming sessions are automatically re-loaded.
- If a race was in progress, the countdown timer resumes from where it left off.

```bash
lib/persist.js      # Handles saveState() and loadState()
data/state.json     # Saved data (sessions, countdown, mode, etc.)
server.js           # Loads and restores state on startup
```
