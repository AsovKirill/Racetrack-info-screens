const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const TMP_FILE = path.join(DATA_DIR, "state.tmp.json");

/**
 * Atomically write state to disk.
 */
function saveState(state) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const json = JSON.stringify(state, null, 2);
    fs.writeFileSync(TMP_FILE, json, "utf8");
    fs.renameSync(TMP_FILE, STATE_FILE); // atomic on most platforms
  } catch (err) {
    console.error("[persist] save failed:", err.message);
  }
}

/**
 * Read state from disk, or return null if none.
 */
function loadState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return null;
    const json = fs.readFileSync(STATE_FILE, "utf8");
    return JSON.parse(json);
  } catch (err) {
    console.error("[persist] load failed:", err.message);
    return null;
  }
}

module.exports = { saveState, loadState };
