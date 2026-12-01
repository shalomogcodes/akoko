let myActivities = [];
let editingActivity = null;
let currentDueActivity = null;
let dueNotificationQueue = [];
let toastTimer = null;
let lastCheckedMinute = "";
let draftSubtasks = [];

// Calendar & view state
let currentViewMode = "list"; // "list" | "calendar"
let currentCalendarMode = "week"; // "week" | "month"
let calendarAnchorDate = new Date();

// Focus / Pomodoro state
const FOCUS_DEFAULT_SECONDS = 25 * 60;
let focusActivity = null;
let focusSecondsLeft = FOCUS_DEFAULT_SECONDS;
let focusInterval = null;
let focusRunning = false;

const intro = document.getElementById("intro");
intro.textContent = "Daily Moves: Mapped and Planned.";

const activityInput = document.getElementById("activity");
const activityDateInput = document.getElementById("activity-date");
const activityForm = document.getElementById("activity-form");
const cancelEditBtn = document.getElementById("cancel-edit-btn");
const subtaskInput = document.getElementById("subtask-input");
const addSubtaskBtn = document.getElementById("add-subtask-btn");
const formSubtasksList = document.getElementById("form-subtasks-list");

function normalizeActivity(raw) {
    if (!raw || typeof raw !== "object") return null;
    const name = String(raw.name || "").trim();
    const date = String(raw.date || "").trim();
    if (!name || !date) return null;

    const subtasks = Array.isArray(raw.subtasks)
        ? raw.subtasks
              .map(s => ({
                  text: String((s && s.text) || "").trim(),
                  done: Boolean(s && s.done)
              }))
              .filter(s => s.text)
        : [];

    const reminderNum = Number(raw.reminderMinutes);
    return {
        name: name,
        date: date,
        time: String(raw.time || "").trim(),
        category: String(raw.category || "Personal"),
        priority: String(raw.priority || "Medium"),
        description: String(raw.description || ""),
        repeat: String(raw.repeat || "None"),
        reminderMinutes: Number.isFinite(reminderNum) && reminderNum >= 0 ? reminderNum : 0,
        subtasks: subtasks,
        isCompleted: Boolean(raw.isCompleted),
        notified: Boolean(raw.notified)
    };
}

function saveActivities() {
    try {
        localStorage.setItem("savedActivities", JSON.stringify(myActivities));
    } catch (error) {
        console.error("Failed to save activities:", error);
    }
}

function renderDraftSubtasks() {
    if (!formSubtasksList) return;
    formSubtasksList.innerHTML = "";
    draftSubtasks.forEach(function(step, index) {
        const li = document.createElement("li");
        li.className = "form-subtask-item";

        const label = document.createElement("span");
        label.textContent = step.text;

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "remove-subtask-btn";
        removeBtn.textContent = "✕";
        removeBtn.title = "Remove step";
        removeBtn.addEventListener("click", function() {
            draftSubtasks.splice(index, 1);
            renderDraftSubtasks();
        });

        li.appendChild(label);
        li.appendChild(removeBtn);
        formSubtasksList.appendChild(li);
    });
}

function addDraftSubtask() {
    if (!subtaskInput) return;
    const text = subtaskInput.value.trim();
    if (!text) return;
    draftSubtasks.push({ text: text, done: false });
    subtaskInput.value = "";
    renderDraftSubtasks();
    subtaskInput.focus();
}

if (addSubtaskBtn) {
    addSubtaskBtn.addEventListener("click", addDraftSubtask);
}
if (subtaskInput) {
    subtaskInput.addEventListener("keydown", function(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            addDraftSubtask();
        }
    });
}

function resetEditState(clearForm = false) {
    editingActivity = null;
    if (cancelEditBtn) {
        cancelEditBtn.classList.add("hidden");
    }
    if (activityForm) {
        const submitBtn = activityForm.querySelector("button[type='submit']");
        if (submitBtn) {
            submitBtn.textContent = "Add Activity";
            submitBtn.style.backgroundColor = "";
            submitBtn.style.color = "";
        }
        if (clearForm) {
            activityForm.reset();
            draftSubtasks = [];
            renderDraftSubtasks();
        }
    }
}

if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", function() {
        resetEditState(true);
    });
}

// --- QUICK DATE SHORTCUTS ---
const quickTodayBtn = document.getElementById("quick-today-btn");
const quickTomorrowBtn = document.getElementById("quick-tomorrow-btn");

if (quickTodayBtn) {
    quickTodayBtn.addEventListener("click", function() {
        if (activityDateInput) activityDateInput.value = getTodayDateString();
    });
}
if (quickTomorrowBtn) {
    quickTomorrowBtn.addEventListener("click", function() {
        if (activityDateInput) {
            const d = new Date();
            d.setDate(d.getDate() + 1);
            activityDateInput.value = formatDateString(d);
        }
    });
}

// --- DARK MODE TOGGLE LOGIC ---
const themeToggleBtn = document.getElementById("theme-toggle");
const body = document.body;

if (localStorage.getItem("theme") === "dark") {
    body.classList.add("dark-mode");
}

if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", function() {
        body.classList.toggle("dark-mode");
        if (body.classList.contains("dark-mode")) {
            localStorage.setItem("theme", "dark");
        } else {
            localStorage.setItem("theme", "light");
        }
    });
}

function showToast(message) {
    const toast = document.getElementById("toast-message");
    if (toast) {
        if (toastTimer) {
            clearTimeout(toastTimer);
        }
        toast.textContent = message;
        toast.classList.add("show");
        toastTimer = setTimeout(function() {
            toast.classList.remove("show");
            toastTimer = null;
        }, 3000);
    }
}

// --- STREAK LOGIC ---
function getStreakData() {
    try {
        const raw = localStorage.getItem("akokoStreak");
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed.count === "number") {
                return parsed;
            }
        }
    } catch (e) {}
    return { count: 0, lastDate: "" };
}

function getActiveStreakCount() {
    const data = getStreakData();
    if (!data.lastDate || data.count <= 0) return 0;

    const todayStr = getTodayDateString();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDateString(yesterday);

    if (data.lastDate === todayStr || data.lastDate === yesterdayStr) {
        return data.count;
    }
    return 0;
}

function recordStreakCompletion() {
    const todayStr = getTodayDateString();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDateString(yesterday);

    const data = getStreakData();
    if (data.lastDate === todayStr) {
        return;
    }

    const nextCount = data.lastDate === yesterdayStr ? data.count + 1 : 1;
    try {
        localStorage.setItem("akokoStreak", JSON.stringify({ count: nextCount, lastDate: todayStr }));
    } catch (e) {}
}

// --- NOTIFICATION & 20-SECOND ALARM FUNCTIONS ---
function requestNotificationPermission() {
    if (!("Notification" in window)) {
        return Promise.resolve("unsupported");
    }
    if (window.location.protocol === "file:" && Notification.permission !== "granted") {
        return Promise.resolve(Notification.permission);
    }
    if (Notification.permission !== "default") {
        return Promise.resolve(Notification.permission);
    }

    try {
        return Promise.resolve(Notification.requestPermission()).catch(function(error) {
            console.log("Permission request failed:", error);
            return "denied";
        });
    } catch (error) {
        console.log("Permission request failed:", error);
        return Promise.resolve("denied");
    }
}

if ("Notification" in window && Notification.permission === "default" && window.location.protocol !== "file:") {
    document.addEventListener("click", function() {
        requestNotificationPermission();
    }, { once: true });
}

const ALARM_DURATION_MS = 20000;
const ALARM_TONES = {
    classic: {
        wave: "triangle",
        volume: 0.22,
        notes: [
            { freq: 880, offset: 0, duration: 0.12 },
            { freq: 1046.5, offset: 0.16, duration: 0.12 },
            { freq: 880, offset: 0.32, duration: 0.12 }
        ]
    },
    chime: {
        wave: "sine",
        volume: 0.2,
        notes: [
            { freq: 523.25, offset: 0, duration: 0.22 },
            { freq: 659.25, offset: 0.18, duration: 0.22 },
            { freq: 783.99, offset: 0.36, duration: 0.28 }
        ]
    },
    urgent: {
        wave: "sawtooth",
        volume: 0.12,
        notes: [
            { freq: 1174.66, offset: 0, duration: 0.09 },
            { freq: 1174.66, offset: 0.13, duration: 0.09 },
            { freq: 1174.66, offset: 0.26, duration: 0.09 },
            { freq: 1174.66, offset: 0.39, duration: 0.09 }
        ]
    }
};

let selectedAlarmTone = localStorage.getItem("alarmTone") || "classic";
if (!ALARM_TONES[selectedAlarmTone]) selectedAlarmTone = "classic";

const alarmToneSelect = document.getElementById("alarm-tone");
const testAlarmBtn = document.getElementById("test-alarm-btn");

if (alarmToneSelect) {
    alarmToneSelect.value = selectedAlarmTone;
    alarmToneSelect.addEventListener("change", function() {
        selectedAlarmTone = ALARM_TONES[alarmToneSelect.value] ? alarmToneSelect.value : "classic";
        localStorage.setItem("alarmTone", selectedAlarmTone);
    });
}

let sharedAudioCtx = null;
let alarmInterval = null;
let alarmStopTimeout = null;
let alarmStartTime = 0;
let isAlarmRinging = false;
let isTestingAlarm = false;
let activeAlarmOscillators = [];

function getAudioContext() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
            sharedAudioCtx = new AudioCtx();
        }
        return sharedAudioCtx;
    } catch (error) {
        console.log("AudioContext unavailable:", error);
        return null;
    }
}

function unlockAudio() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
        ctx.resume().then(function() {
            if (isAlarmRinging && ctx.state === "running") {
                updateAlarmUI();
            }
        }).catch(function() {});
    }
}

document.addEventListener("click", unlockAudio);
document.addEventListener("keydown", unlockAudio);

function updateAlarmUI(stoppedMessage) {
    const statusEl = document.getElementById("alarm-status");
    const stopBtn = document.getElementById("stop-alarm-btn");

    if (statusEl) {
        if (isAlarmRinging && !isTestingAlarm) {
            const audioSuspended = sharedAudioCtx && sharedAudioCtx.state === "suspended";
            statusEl.textContent = audioSuspended
                ? "🔔 Alarm ringing... (click anywhere for sound)"
                : "🔔 Alarm ringing...";
            statusEl.classList.add("ringing");
            statusEl.classList.remove("hidden");
        } else if (stoppedMessage && !isTestingAlarm) {
            statusEl.textContent = stoppedMessage;
            statusEl.classList.remove("ringing");
            statusEl.classList.remove("hidden");
        } else {
            statusEl.classList.remove("ringing");
            statusEl.classList.add("hidden");
        }
    }

    if (stopBtn) {
        if (isAlarmRinging && !isTestingAlarm) {
            stopBtn.classList.remove("hidden");
        } else {
            stopBtn.classList.add("hidden");
        }
    }

    if (testAlarmBtn) {
        if (isAlarmRinging && isTestingAlarm) {
            testAlarmBtn.textContent = "🔕 Stop Test";
            testAlarmBtn.classList.add("ringing-test");
        } else {
            testAlarmBtn.textContent = "🔊 Test Alarm";
            testAlarmBtn.classList.remove("ringing-test");
        }
    }
}

function checkAlarmExpiration() {
    if (isAlarmRinging && Date.now() - alarmStartTime >= ALARM_DURATION_MS) {
        stopAlarm(true);
    }
}

function playAlarmRingCycle() {
    checkAlarmExpiration();
    if (!isAlarmRinging || Date.now() - alarmStartTime >= ALARM_DURATION_MS - 150) {
        return;
    }
    try {
        const ctx = getAudioContext();
        if (!ctx) return;

        const scheduleRingTones = function() {
            if (!isAlarmRinging || ctx.state !== "running" || Date.now() - alarmStartTime >= ALARM_DURATION_MS - 150) {
                return;
            }
            const now = ctx.currentTime;
            const profile = ALARM_TONES[selectedAlarmTone] || ALARM_TONES.classic;

            profile.notes.forEach(function(note) {
                const osc = ctx.createOscillator();
                const gainNode = ctx.createGain();
                osc.type = profile.wave;
                osc.frequency.setValueAtTime(note.freq, now + note.offset);

                gainNode.gain.setValueAtTime(0.001, now + note.offset);
                gainNode.gain.exponentialRampToValueAtTime(profile.volume, now + note.offset + 0.015);
                gainNode.gain.exponentialRampToValueAtTime(0.001, now + note.offset + note.duration);

                osc.connect(gainNode);
                gainNode.connect(ctx.destination);

                activeAlarmOscillators.push(osc);
                osc.onended = function() {
                    const idx = activeAlarmOscillators.indexOf(osc);
                    if (idx !== -1) activeAlarmOscillators.splice(idx, 1);
                    try { gainNode.disconnect(); } catch (e) {}
                };

                osc.start(now + note.offset);
                osc.stop(now + note.offset + note.duration + 0.01);
            });
        };

        if (ctx.state === "suspended") {
            ctx.resume().then(function() {
                if (isAlarmRinging && ctx.state === "running") {
                    updateAlarmUI();
                    scheduleRingTones();
                }
            }).catch(function() {});
        } else if (ctx.state === "running") {
            scheduleRingTones();
        }
    } catch (error) {
        console.log("Sound play prevented:", error);
    }
}

function stopAlarm(autoStopped = false) {
    if (alarmInterval) {
        clearInterval(alarmInterval);
        alarmInterval = null;
    }
    if (alarmStopTimeout) {
        clearTimeout(alarmStopTimeout);
        alarmStopTimeout = null;
    }

    const wasRinging = isAlarmRinging;
    const wasTesting = isTestingAlarm;
    isAlarmRinging = false;
    isTestingAlarm = false;

    activeAlarmOscillators.slice().forEach(function(osc) {
        try {
            osc.stop();
            osc.disconnect();
        } catch (e) {}
    });
    activeAlarmOscillators = [];

    if (wasRinging && !wasTesting) {
        updateAlarmUI(autoStopped ? "🔕 Alarm stopped after 20 seconds." : "🔕 Alarm stopped.");
    } else {
        updateAlarmUI("");
    }
}

function startAlarm(isTest = false) {
    stopAlarm(false);
    isAlarmRinging = true;
    isTestingAlarm = Boolean(isTest);
    alarmStartTime = Date.now();
    updateAlarmUI();
    playAlarmRingCycle();
    alarmInterval = setInterval(playAlarmRingCycle, 1000);
    alarmStopTimeout = setTimeout(function() {
        stopAlarm(true);
    }, ALARM_DURATION_MS);
}

if (testAlarmBtn) {
    testAlarmBtn.addEventListener("click", function() {
        if (isAlarmRinging && isTestingAlarm) {
            stopAlarm(false);
            showToast("Test alarm stopped.");
        } else {
            unlockAudio();
            startAlarm(true);
            showToast("Testing alarm tone (stops in 20s)...");
        }
    });
}

let swRegistration = null;

if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").then(function(reg) {
        swRegistration = reg;
    }).catch(function(error) {
        console.log("Service Worker registration skipped:", error);
    });
}

function showWindowNotificationFallback(title, options) {
    try {
        const notification = new Notification(title, options);
        notification.onclick = function() {
            window.focus();
            notification.close();
        };
    } catch (error) {
        try {
            const fallback = new Notification(title, {
                body: options.body
            });
            fallback.onclick = function() {
                window.focus();
                fallback.close();
            };
        } catch (fallbackError) {
            console.log("Notification failed:", fallbackError);
        }
    }
}

function showDesktopNotification(title, body, tag) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    const options = {
        body: body || "It's time for this activity!",
        icon: "favicon.ico",
        requireInteraction: true
    };
    if (tag) {
        options.tag = tag;
        options.renotify = true;
    }

    if (swRegistration && swRegistration.active) {
        swRegistration.showNotification(title, options).catch(function() {
            showWindowNotificationFallback(title, options);
        });
    } else {
        showWindowNotificationFallback(title, options);
    }
}

function sendNotification(title, body, activity) {
    const tag = activity ? `akoko-${activity.date}-${activity.time}-${activity.name}` : undefined;
    showDesktopNotification(title, body, tag);
}

function openModal(activity) {
    currentDueActivity = activity;
    const offset = activity.reminderMinutes || 0;
    const now = new Date();
    const dueDt = getActivityDateTime(activity);
    const isEarly = offset > 0 && dueDt && now < dueDt;

    document.getElementById("modal-title").textContent = isEarly
        ? `⏰ Upcoming in ${offset} min: ${activity.name}`
        : `⏰ Time for: ${activity.name}`;
    document.getElementById("modal-desc").textContent = activity.description || "No description provided.";
    startAlarm(false);

    const hintEl = document.getElementById("modal-notify-hint");
    if (hintEl) {
        if (window.location.protocol === "file:") {
            hintEl.textContent = "Windows pop-ups are blocked on file:// pages. Open via http://localhost or HTTPS.";
            hintEl.classList.remove("hidden");
        } else if ("Notification" in window && Notification.permission === "denied") {
            hintEl.textContent = "Windows pop-ups are blocked. Allow Notifications in your browser site settings & Windows Settings.";
            hintEl.classList.remove("hidden");
        } else if ("Notification" in window && Notification.permission !== "granted") {
            hintEl.textContent = "Allow notifications in your browser to also get Windows pop-out banners.";
            hintEl.classList.remove("hidden");
        } else {
            hintEl.textContent = "";
            hintEl.classList.add("hidden");
        }
    }

    document.getElementById("snooze-modal").classList.remove("hidden");
}

function showNextModal() {
    while (dueNotificationQueue.length > 0) {
        const nextActivity = dueNotificationQueue.shift();
        if (myActivities.includes(nextActivity) && !nextActivity.isCompleted) {
            openModal(nextActivity);
            return;
        }
    }
}

function closeModal() {
    stopAlarm(false);
    document.getElementById("snooze-modal").classList.add("hidden");
    currentDueActivity = null;
    showNextModal();
}

// Shared helper to complete single or recurring activities
function completeActivity(activity) {
    const repeat = activity.repeat || "None";
    activity.isCompleted = true;
    recordStreakCompletion();

    if (repeat !== "None") {
        const [y, m, d] = activity.date.split('-').map(Number);
        const currentDateObj = new Date(y, m - 1, d);
        const now = new Date();
        const todayString = formatDateString(now);
        const currentTime24 = getCurrentTime24(now);
        const activityTime24 = activity.time ? convertTo24Hour(activity.time) : "";

        const advanceOneStep = () => {
            if (repeat === "Daily") {
                currentDateObj.setDate(currentDateObj.getDate() + 1);
            } else if (repeat === "Weekly") {
                currentDateObj.setDate(currentDateObj.getDate() + 7);
            } else if (repeat === "Monthly") {
                const targetMonth = currentDateObj.getMonth() + 1;
                currentDateObj.setDate(1);
                currentDateObj.setMonth(targetMonth);
                const daysInTargetMonth = new Date(currentDateObj.getFullYear(), currentDateObj.getMonth() + 1, 0).getDate();
                currentDateObj.setDate(Math.min(d, daysInTargetMonth));
            }
        };

        let steps = 0;
        let nextDateString = "";
        do {
            advanceOneStep();
            nextDateString = formatDateString(currentDateObj);
            steps++;
        } while (
            steps < 1000 &&
            (nextDateString < todayString || (nextDateString === todayString && activityTime24 && activityTime24 < currentTime24))
        );

        myActivities.push({
            name: activity.name,
            date: nextDateString,
            time: activity.time,
            category: activity.category || "Personal",
            priority: activity.priority,
            description: activity.description,
            repeat: activity.repeat,
            reminderMinutes: activity.reminderMinutes || 0,
            subtasks: Array.isArray(activity.subtasks)
                ? activity.subtasks.map(s => ({ text: s.text, done: false }))
                : [],
            isCompleted: false,
            notified: false
        });
        showToast("Done! Next occurrence scheduled for " + nextDateString);
    } else {
        showToast("Activity marked as done!");
    }

    if (editingActivity === activity) {
        resetEditState(true);
    }

    saveActivities();
    redrawAll();
}

function reopenActivity(activity) {
    activity.isCompleted = false;
    activity.notified = isActivityOverdue(activity);
    saveActivities();
    redrawAll();
    showToast("Activity reopened!");
}

let pendingConfirmAction = null;

function closeConfirmModal() {
    const confirmModal = document.getElementById("confirm-modal");
    if (confirmModal) {
        confirmModal.classList.add("hidden");
    }
    pendingConfirmAction = null;
}

function openConfirmModal(options) {
    const confirmModal = document.getElementById("confirm-modal");
    const titleEl = document.getElementById("confirm-title");
    const msgEl = document.getElementById("confirm-message");
    const okBtn = document.getElementById("confirm-ok-btn");

    if (!confirmModal || !titleEl || !msgEl || !okBtn) return;

    titleEl.textContent = options.title;
    msgEl.textContent = options.message;
    okBtn.textContent = options.confirmText || "Confirm";

    okBtn.classList.remove("delete", "done", "warn");
    if (options.variant === "delete") {
        okBtn.classList.add("delete");
    } else if (options.variant === "done") {
        okBtn.classList.add("done");
    } else {
        okBtn.classList.add("warn");
    }

    pendingConfirmAction = options.onConfirm || null;
    confirmModal.classList.remove("hidden");
}

const confirmCancelBtn = document.getElementById("confirm-cancel-btn");
const confirmOkBtn = document.getElementById("confirm-ok-btn");
const confirmModalEl = document.getElementById("confirm-modal");

if (confirmCancelBtn) {
    confirmCancelBtn.addEventListener("click", closeConfirmModal);
}
if (confirmOkBtn) {
    confirmOkBtn.addEventListener("click", function() {
        const action = pendingConfirmAction;
        closeConfirmModal();
        if (typeof action === "function") {
            action();
        }
    });
}
if (confirmModalEl) {
    confirmModalEl.addEventListener("click", function(event) {
        if (event.target === confirmModalEl) {
            closeConfirmModal();
        }
    });
}
document.addEventListener("keydown", function(event) {
    if (event.key === "Escape" && confirmModalEl && !confirmModalEl.classList.contains("hidden")) {
        closeConfirmModal();
    }
});

function confirmDeleteActivity(activity) {
    openConfirmModal({
        title: "⚠️ Delete Task?",
        message: `Are you sure you want to delete "${activity.name}"? This action cannot be undone.`,
        confirmText: "Delete",
        variant: "delete",
        onConfirm: function() {
            const index = myActivities.indexOf(activity);
            if (index !== -1) myActivities.splice(index, 1);
            if (editingActivity === activity) {
                resetEditState(true);
            }
            if (focusActivity === activity) {
                closeFocusWidget();
            }
            saveActivities();
            redrawAll();
            showToast("Activity deleted.");
        }
    });
}

function confirmDoneActivity(activity, onConfirmed) {
    const repeat = activity.repeat || "None";
    const repeatNote = repeat !== "None"
        ? ` Next ${repeat.toLowerCase()} occurrence will be scheduled automatically.`
        : "";
    openConfirmModal({
        title: "⚠️ Complete Task?",
        message: `Are you sure you want to mark "${activity.name}" as done?${repeatNote}`,
        confirmText: "Mark as Done",
        variant: "done",
        onConfirm: function() {
            completeActivity(activity);
            if (typeof onConfirmed === "function") {
                onConfirmed();
            }
        }
    });
}

function markActivityDone() {
    stopAlarm(false);
    if (currentDueActivity) {
        const activity = currentDueActivity;
        confirmDoneActivity(activity, closeModal);
    }
}

function snoozeActivity(minutes) {
    if (!currentDueActivity) return;
    const mins = parseInt(minutes, 10);
    if (!Number.isFinite(mins) || mins < 1) {
        showToast("Please enter a valid number of minutes!");
        return;
    }

    const snoozeUntil = new Date();
    snoozeUntil.setMinutes(snoozeUntil.getMinutes() + mins);
    
    const newHours = snoozeUntil.getHours().toString().padStart(2, '0');
    const newMinutes = snoozeUntil.getMinutes().toString().padStart(2, '0');
    const newTime24 = newHours + ':' + newMinutes;
    const newTime12 = convertTo12Hour(newTime24);
    
    currentDueActivity.date = formatDateString(snoozeUntil);
    currentDueActivity.time = newTime12;
    currentDueActivity.reminderMinutes = 0;
    currentDueActivity.notified = false; 
    
    saveActivities();
    closeModal();
    redrawAll();
    showToast("Snoozed for " + mins + " minutes!");
}

const customSnoozeInput = document.getElementById("custom-snooze-input");
const customSnoozeBtn = document.getElementById("custom-snooze-btn");

function handleCustomSnooze() {
    if (!customSnoozeInput) return;
    const mins = parseInt(customSnoozeInput.value, 10);
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
        showToast("Enter snooze minutes between 1 and 1440.");
        customSnoozeInput.focus();
        return;
    }
    customSnoozeInput.value = "";
    snoozeActivity(mins);
}

if (customSnoozeBtn) {
    customSnoozeBtn.addEventListener("click", handleCustomSnooze);
}
if (customSnoozeInput) {
    customSnoozeInput.addEventListener("keydown", function(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            handleCustomSnooze();
        }
    });
}

function getActivityDateTime(activity) {
    if (!activity || !activity.date) return null;
    const parts = activity.date.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const time24 = activity.time ? convertTo24Hour(activity.time) : "00:00";
    const [hh, mm] = time24.split(':').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], hh || 0, mm || 0, 0, 0);
}

function checkForNotifications() {
    checkAlarmExpiration();

    const now = new Date();
    const todayString = formatDateString(now);
    const currentTime24 = getCurrentTime24(now);
    const currentMinuteKey = todayString + " " + currentTime24;

    if (lastCheckedMinute && currentMinuteKey !== lastCheckedMinute) {
        lastCheckedMinute = currentMinuteKey;
        redrawAll();
    } else {
        lastCheckedMinute = currentMinuteKey;
    }

    const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let didNotify = false;

    myActivities.forEach(function(activity) {
        if (activity.isCompleted || activity.notified || !activity.time) return;

        const dueDt = getActivityDateTime(activity);
        if (!dueDt) return;

        const offsetMs = (activity.reminderMinutes || 0) * 60000;
        const triggerMs = dueDt.getTime() - offsetMs;
        const triggerDateString = formatDateString(new Date(triggerMs));

        const dueTodayOrTriggeredToday =
            triggerDateString === todayString ||
            (activity.date === todayString && dueDt.getTime() >= startOfTodayMs);

        if (dueTodayOrTriggeredToday && now.getTime() >= triggerMs) {
            const offset = activity.reminderMinutes || 0;
            const prefix = offset > 0 && now.getTime() < dueDt.getTime()
                ? `⏰ Upcoming in ${offset} min: `
                : "⏰ Reminder: ";
            sendNotification(prefix + activity.name, activity.description, activity);
            activity.notified = true;
            didNotify = true;
            if (!dueNotificationQueue.includes(activity) && currentDueActivity !== activity) {
                dueNotificationQueue.push(activity);
            }
        }
    });

    if (didNotify) {
        saveActivities();
    }
    if (!currentDueActivity && dueNotificationQueue.length > 0) {
        showNextModal();
    }
}

function formatDateString(dateObj) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getTodayDateString() {
    return formatDateString(new Date());
}

function getCurrentTime24(dateObj = new Date()) {
    const hours = dateObj.getHours().toString().padStart(2, '0');
    const minutes = dateObj.getMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
}

function isActivityOverdue(activity, now = new Date()) {
    const todayString = formatDateString(now);
    if (activity.date < todayString) return true;
    if (activity.date > todayString) return false;
    if (!activity.time) return false;
    return convertTo24Hour(activity.time) < getCurrentTime24(now);
}

function convertTo12Hour(time24) {
    if (!time24) return ""; 
    const [hours, minutes] = time24.split(':');
    let hour = parseInt(hours, 10);
    const period = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12;
    hour = hour ? hour : 12; 
    return hour + ':' + minutes + ' ' + period;
}

function convert12HourToInputTime(time12) {
    if (!time12) return "";
    const [time, period] = time12.split(' ');
    let [hours, minutes] = time.split(':');
    hours = parseInt(hours, 10);
    if (period === 'PM' && hours !== 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;
    return hours.toString().padStart(2, '0') + ':' + minutes;
}

function convertTo24Hour(time12) {
    if (!time12) return "00:00";
    const [time, period] = time12.split(' ');
    let [hours, minutes] = time.split(':');
    if (period === 'PM' && hours !== '12') hours = parseInt(hours, 10) + 12;
    else if (period === 'AM' && hours === '12') hours = '00';
    return hours.toString().padStart(2, '0') + ':' + minutes;
}

const sortSelect = document.getElementById("sort-by");

function sortActivities(activities) {
    const sortBy = sortSelect ? sortSelect.value : "time";
    const priorityRank = { High: 0, Medium: 1, Low: 2 };

    return activities.sort(function(a, b) {
        if (sortBy === "priority") {
            const rankA = priorityRank[a.priority] ?? 3;
            const rankB = priorityRank[b.priority] ?? 3;
            if (rankA !== rankB) return rankA - rankB;
        } else if (sortBy === "name") {
            const cmp = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
            if (cmp !== 0) return cmp;
        }

        if (a.date < b.date) return -1;
        if (a.date > b.date) return 1;
        const timeA = convertTo24Hour(a.time);
        const timeB = convertTo24Hour(b.time);
        if (timeA < timeB) return -1;
        if (timeA > timeB) return 1;
        return 0;
    });
}

function toggleClearButton() {
    const hasCompleted = myActivities.some(act => act.isCompleted);
    const btn = document.getElementById("clear-completed-btn");
    if (btn) {
        btn.style.display = hasCompleted ? "block" : "none";
    }
}

function updateStats() {
    const now = new Date();
    const todayString = formatDateString(now);
    const uncompleted = myActivities.filter(act => !act.isCompleted);
    const completed = myActivities.filter(act => act.isCompleted);

    const overdueCount = uncompleted.filter(act => isActivityOverdue(act, now)).length;
    const todayCount = uncompleted.filter(act => act.date === todayString && !isActivityOverdue(act, now)).length;
    const upcomingCount = uncompleted.filter(act => act.date > todayString).length;
    const completedCount = completed.length;

    document.getElementById("stat-overdue").textContent = overdueCount;
    document.getElementById("stat-today").textContent = todayCount;
    document.getElementById("stat-upcoming").textContent = upcomingCount;
    document.getElementById("stat-completed").textContent = completedCount;

    // Daily Progress Bar & Streak
    const todaysTotal = myActivities.filter(act => act.date === todayString).length;
    const todaysCompleted = myActivities.filter(act => act.date === todayString && act.isCompleted).length;
    const pct = todaysTotal > 0 ? Math.round((todaysCompleted / todaysTotal) * 100) : 0;

    const progressTextEl = document.getElementById("daily-progress-text");
    const progressFillEl = document.getElementById("daily-progress-fill");
    const streakBadgeEl = document.getElementById("streak-badge");

    if (progressTextEl) {
        progressTextEl.textContent = `Today's Progress: ${todaysCompleted} / ${todaysTotal} tasks completed (${pct}%)`;
    }
    if (progressFillEl) {
        progressFillEl.style.width = `${pct}%`;
    }
    if (streakBadgeEl) {
        const streakCount = getActiveStreakCount();
        streakBadgeEl.textContent = `🔥 ${streakCount} day streak`;
    }
}

const searchInput = document.getElementById("search-input");
const filterCategory = document.getElementById("filter-category");
const filterPriority = document.getElementById("filter-priority");

function getMatchesFilter() {
    const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : "";
    const selectedCategory = filterCategory ? filterCategory.value : "All";
    const selectedPriority = filterPriority ? filterPriority.value : "All";

    return function(activity) {
        const matchesSearch =
            activity.name.toLowerCase().includes(searchTerm) ||
            (activity.description && activity.description.toLowerCase().includes(searchTerm)) ||
            (activity.category && activity.category.toLowerCase().includes(searchTerm));
        const matchesCategory = selectedCategory === "All" || (activity.category || "Personal") === selectedCategory;
        const matchesPriority = selectedPriority === "All" || activity.priority === selectedPriority;
        return matchesSearch && matchesCategory && matchesPriority;
    };
}

function redrawAll() {
    const overdueList = document.getElementById("overdue-list");
    const todayList = document.getElementById("today-list");
    const upcomingList = document.getElementById("upcoming-list");
    const completedList = document.getElementById("completed-list");
    
    if (overdueList) overdueList.innerHTML = "";
    if (todayList) todayList.innerHTML = "";
    if (upcomingList) upcomingList.innerHTML = "";
    if (completedList) completedList.innerHTML = "";

    const now = new Date();
    const todayString = formatDateString(now);
    const uncompleted = myActivities.filter(act => !act.isCompleted);
    const completed = myActivities.filter(act => act.isCompleted);
    const matchesFilter = getMatchesFilter();

    const overdue = uncompleted.filter(act => isActivityOverdue(act, now)).filter(matchesFilter);
    const todaysActivities = uncompleted.filter(act => act.date === todayString && !isActivityOverdue(act, now)).filter(matchesFilter);
    const upcomingActivities = uncompleted.filter(act => act.date > todayString).filter(matchesFilter);
    const filteredCompleted = completed.filter(matchesFilter);

    sortActivities(overdue);
    sortActivities(todaysActivities);
    sortActivities(upcomingActivities);
    sortActivities(filteredCompleted);

    overdue.forEach(function(activity) { drawActivity(activity, "overdue-list", true); });
    todaysActivities.forEach(function(activity) { drawActivity(activity, "today-list", false); });
    upcomingActivities.forEach(function(activity) { drawActivity(activity, "upcoming-list", false); });
    filteredCompleted.forEach(function(activity) { drawActivity(activity, "completed-list", false); });
    
    toggleClearButton();
    updateStats();
    if (currentViewMode === "calendar") {
        renderCalendarView();
    }
}

if (searchInput) searchInput.addEventListener("input", redrawAll);
if (filterCategory) filterCategory.addEventListener("change", redrawAll);
if (filterPriority) filterPriority.addEventListener("change", redrawAll);
if (sortSelect) sortSelect.addEventListener("change", redrawAll);

// --- VIEW SWITCH & CALENDAR / WEEKLY VIEW ---
const listViewContainer = document.getElementById("list-view-container");
const calendarViewContainer = document.getElementById("calendar-view-container");
const viewListBtn = document.getElementById("view-list-btn");
const viewCalendarBtn = document.getElementById("view-calendar-btn");
const calWeekBtn = document.getElementById("cal-week-btn");
const calMonthBtn = document.getElementById("cal-month-btn");
const calPrevBtn = document.getElementById("cal-prev-btn");
const calTodayBtn = document.getElementById("cal-today-btn");
const calNextBtn = document.getElementById("cal-next-btn");

function setViewMode(mode) {
    currentViewMode = mode;
    if (viewListBtn) viewListBtn.classList.toggle("active", mode === "list");
    if (viewCalendarBtn) viewCalendarBtn.classList.toggle("active", mode === "calendar");
    if (listViewContainer) listViewContainer.classList.toggle("hidden", mode !== "list");
    if (calendarViewContainer) calendarViewContainer.classList.toggle("hidden", mode !== "calendar");
    if (mode === "calendar") {
        renderCalendarView();
    }
}

if (viewListBtn) viewListBtn.addEventListener("click", () => setViewMode("list"));
if (viewCalendarBtn) viewCalendarBtn.addEventListener("click", () => setViewMode("calendar"));
document.querySelectorAll(".nav-links a").forEach(function(link) {
    link.addEventListener("click", function() {
        if (currentViewMode !== "list") {
            setViewMode("list");
        }
    });
});

if (calWeekBtn) {
    calWeekBtn.addEventListener("click", function() {
        currentCalendarMode = "week";
        calWeekBtn.classList.add("active");
        if (calMonthBtn) calMonthBtn.classList.remove("active");
        renderCalendarView();
    });
}
if (calMonthBtn) {
    calMonthBtn.addEventListener("click", function() {
        currentCalendarMode = "month";
        calMonthBtn.classList.add("active");
        if (calWeekBtn) calWeekBtn.classList.remove("active");
        renderCalendarView();
    });
}
if (calPrevBtn) {
    calPrevBtn.addEventListener("click", function() {
        if (currentCalendarMode === "week") {
            calendarAnchorDate.setDate(calendarAnchorDate.getDate() - 7);
        } else {
            calendarAnchorDate.setMonth(calendarAnchorDate.getMonth() - 1);
        }
        renderCalendarView();
    });
}
if (calNextBtn) {
    calNextBtn.addEventListener("click", function() {
        if (currentCalendarMode === "week") {
            calendarAnchorDate.setDate(calendarAnchorDate.getDate() + 7);
        } else {
            calendarAnchorDate.setMonth(calendarAnchorDate.getMonth() + 1);
        }
        renderCalendarView();
    });
}
if (calTodayBtn) {
    calTodayBtn.addEventListener("click", function() {
        calendarAnchorDate = new Date();
        renderCalendarView();
    });
}

function renderCalendarView() {
    const grid = document.getElementById("calendar-grid");
    const titleEl = document.getElementById("cal-range-title");
    if (!grid || !titleEl) return;

    grid.innerHTML = "";
    const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    dayNames.forEach(function(dayName) {
        const hdr = document.createElement("div");
        hdr.className = "calendar-day-header";
        hdr.textContent = dayName;
        grid.appendChild(hdr);
    });

    const todayStr = getTodayDateString();
    const matchesFilter = getMatchesFilter();
    const filteredActivities = myActivities.filter(matchesFilter);

    const anchor = new Date(calendarAnchorDate.getFullYear(), calendarAnchorDate.getMonth(), calendarAnchorDate.getDate());
    let startDate;
    let totalDays;

    if (currentCalendarMode === "week") {
        const dayIdx = (anchor.getDay() + 6) % 7; // Monday = 0
        startDate = new Date(anchor);
        startDate.setDate(anchor.getDate() - dayIdx);
        totalDays = 7;

        const endDate = new Date(startDate);
        endDate.setDate(startDate.getDate() + 6);
        const fmtOpts = { month: "short", day: "numeric" };
        titleEl.textContent = `${startDate.toLocaleDateString(undefined, fmtOpts)} – ${endDate.toLocaleDateString(undefined, { ...fmtOpts, year: "numeric" })}`;
    } else {
        const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
        const startOffset = (firstOfMonth.getDay() + 6) % 7;
        startDate = new Date(firstOfMonth);
        startDate.setDate(1 - startOffset);

        const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
        totalDays = Math.ceil((startOffset + daysInMonth) / 7) * 7;
        titleEl.textContent = firstOfMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    }

    for (let i = 0; i < totalDays; i++) {
        const cellDate = new Date(startDate);
        cellDate.setDate(startDate.getDate() + i);
        const cellDateStr = formatDateString(cellDate);

        const cell = document.createElement("div");
        cell.className = "calendar-cell";
        if (cellDateStr === todayStr) cell.classList.add("today");
        if (currentCalendarMode === "month" && cellDate.getMonth() !== anchor.getMonth()) {
            cell.classList.add("other-month");
        }

        const dateLabel = document.createElement("div");
        dateLabel.className = "calendar-cell-date";
        dateLabel.textContent = currentCalendarMode === "week"
            ? `${dayNames[i]} ${cellDate.getDate()}`
            : String(cellDate.getDate());
        cell.appendChild(dateLabel);

        const itemsWrap = document.createElement("div");
        itemsWrap.className = "calendar-cell-items";

        const dayActivities = filteredActivities
            .filter(act => act.date === cellDateStr)
            .slice()
            .sort((a, b) => convertTo24Hour(a.time).localeCompare(convertTo24Hour(b.time)));

        dayActivities.forEach(function(act) {
            const pill = document.createElement("div");
            pill.className = `calendar-event-pill ${(act.priority || "medium").toLowerCase()}`;
            if (act.isCompleted) pill.classList.add("completed");
            pill.textContent = act.time ? `${act.time} ${act.name}` : act.name;
            pill.title = `${act.name}${act.time ? " (" + act.time + ")" : ""} — Click to edit`;
            pill.addEventListener("click", function(event) {
                event.stopPropagation();
                populateFormForEdit(act, isActivityOverdue(act) && !act.isCompleted);
            });
            itemsWrap.appendChild(pill);
        });

        cell.addEventListener("click", function() {
            if (activityDateInput) {
                activityDateInput.value = cellDateStr;
                if (activityInput) activityInput.focus();
                showToast("Date set to " + cellDateStr);
            }
        });

        cell.appendChild(itemsWrap);
        grid.appendChild(cell);
    }
}

// --- FOCUS / POMODORO TIMER ---
const focusWidget = document.getElementById("focus-widget");
const focusTaskNameEl = document.getElementById("focus-task-name");
const focusTimerDisplay = document.getElementById("focus-timer-display");
const focusToggleBtn = document.getElementById("focus-toggle-btn");
const focusAddBtn = document.getElementById("focus-add-btn");
const focusResetBtn = document.getElementById("focus-reset-btn");
const focusDoneBtn = document.getElementById("focus-done-btn");
const focusCloseBtn = document.getElementById("focus-close-btn");

function formatFocusTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
    const secs = (totalSeconds % 60).toString().padStart(2, "0");
    return `${mins}:${secs}`;
}

function updateFocusDisplay() {
    if (focusTimerDisplay) {
        focusTimerDisplay.textContent = formatFocusTime(focusSecondsLeft);
    }
    if (focusToggleBtn) {
        focusToggleBtn.textContent = focusRunning ? "Pause" : "Resume";
    }
}

function pauseFocusTimer() {
    if (focusInterval) {
        clearInterval(focusInterval);
        focusInterval = null;
    }
    focusRunning = false;
    updateFocusDisplay();
}

function runFocusInterval() {
    if (focusInterval) clearInterval(focusInterval);
    focusRunning = true;
    updateFocusDisplay();
    focusInterval = setInterval(function() {
        if (focusSecondsLeft > 0) {
            focusSecondsLeft--;
            updateFocusDisplay();
        }
        if (focusSecondsLeft <= 0) {
            pauseFocusTimer();
            const taskName = focusActivity ? focusActivity.name : "your task";
            showDesktopNotification("🎉 Focus Session Complete!", `Great work on: ${taskName}`, "akoko-focus-complete");
            startAlarm(true);
            showToast("🎉 Focus session finished for " + taskName + "!");
        }
    }, 1000);
}

function startFocusSession(activity) {
    focusActivity = activity;
    focusSecondsLeft = FOCUS_DEFAULT_SECONDS;
    if (focusTaskNameEl) focusTaskNameEl.textContent = activity.name;
    if (focusWidget) focusWidget.classList.remove("hidden");
    unlockAudio();
    runFocusInterval();
    if (focusWidget) focusWidget.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function closeFocusWidget() {
    pauseFocusTimer();
    focusActivity = null;
    if (focusWidget) focusWidget.classList.add("hidden");
}

if (focusToggleBtn) {
    focusToggleBtn.addEventListener("click", function() {
        if (focusRunning) {
            pauseFocusTimer();
        } else {
            if (focusSecondsLeft <= 0) focusSecondsLeft = FOCUS_DEFAULT_SECONDS;
            runFocusInterval();
        }
    });
}
if (focusAddBtn) {
    focusAddBtn.addEventListener("click", function() {
        focusSecondsLeft += 5 * 60;
        updateFocusDisplay();
    });
}
if (focusResetBtn) {
    focusResetBtn.addEventListener("click", function() {
        pauseFocusTimer();
        focusSecondsLeft = FOCUS_DEFAULT_SECONDS;
        updateFocusDisplay();
    });
}
if (focusDoneBtn) {
    focusDoneBtn.addEventListener("click", function() {
        if (focusActivity) {
            confirmDoneActivity(focusActivity, closeFocusWidget);
        }
    });
}
if (focusCloseBtn) {
    focusCloseBtn.addEventListener("click", closeFocusWidget);
}

// --- EXPORT CSV / JSON BACKUP / IMPORT RESTORE / .ICS ---
function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

function exportToCSV() {
    if (myActivities.length === 0) {
        showToast("No activities to export!");
        return;
    }

    let csvContent = "Name,Date,Time,Category,Priority,Description,Repeat,Reminder,Status\r\n";

    myActivities.forEach(function(activity) {
        const escapeText = (text) => {
            if (text == null) return "";
            const str = String(text);
            if (!str) return "";
            return '"' + str.replace(/"/g, '""') + '"';
        };

        const now = new Date();
        const todayString = formatDateString(now);
        let status = "Upcoming";
        if (activity.isCompleted) status = "Completed";
        else if (isActivityOverdue(activity, now)) status = "Overdue";
        else if (activity.date === todayString) status = "Today";

        const row = [
            escapeText(activity.name),
            escapeText(activity.date),
            escapeText(activity.time),
            escapeText(activity.category || "Personal"),
            escapeText(activity.priority),
            escapeText(activity.description),
            escapeText(activity.repeat || "None"),
            escapeText(String(activity.reminderMinutes || 0)),
            status
        ].join(",");
        csvContent += row + "\r\n";
    });

    triggerDownload(csvContent, "my_scheduler_activities.csv", "text/csv;charset=utf-8;");
    showToast("Activities exported to CSV!");
}

function backupToJSON() {
    if (myActivities.length === 0) {
        showToast("No activities to back up!");
        return;
    }
    const payload = {
        app: "akoko-daily",
        version: 1,
        exportedAt: new Date().toISOString(),
        activities: myActivities
    };
    triggerDownload(
        JSON.stringify(payload, null, 2),
        `akoko_backup_${getTodayDateString()}.json`,
        "application/json;charset=utf-8;"
    );
    showToast("Backup downloaded!");
}

function parseCSVRows(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const next = text[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                field += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field);
            field = "";
        } else if (ch === '\r' && next === '\n') {
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
            i++;
        } else if (ch === '\n' || ch === '\r') {
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else {
            field += ch;
        }
    }
    if (field.length > 0 || row.length > 0) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

function importFromText(filename, text) {
    let candidates = [];
    const lowerName = filename.toLowerCase();

    if (lowerName.endsWith(".json")) {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
            candidates = parsed;
        } else if (parsed && Array.isArray(parsed.activities)) {
            candidates = parsed.activities;
        } else {
            throw new Error("Invalid JSON backup format");
        }
    } else if (lowerName.endsWith(".csv")) {
        const rows = parseCSVRows(text).filter(r => r.some(cell => cell.trim() !== ""));
        if (rows.length < 2) throw new Error("CSV file has no activity rows");
        const headers = rows[0].map(h => h.trim().toLowerCase());
        const idx = (name, fallback) => {
            const pos = headers.indexOf(name);
            return pos !== -1 ? pos : fallback;
        };
        const nameI = idx("name", 0);
        const dateI = idx("date", 1);
        const timeI = idx("time", 2);
        const catI = headers.indexOf("category");
        const prioI = idx("priority", 3);
        const descI = idx("description", 4);
        const repI = idx("repeat", 5);
        const remI = headers.indexOf("reminder");
        const statI = idx("status", 6);

        for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            candidates.push({
                name: r[nameI] || "",
                date: r[dateI] || "",
                time: r[timeI] || "",
                category: catI !== -1 ? (r[catI] || "Personal") : "Personal",
                priority: r[prioI] || "Medium",
                description: r[descI] || "",
                repeat: r[repI] || "None",
                reminderMinutes: remI !== -1 ? Number(r[remI] || 0) : 0,
                isCompleted: (r[statI] || "").trim().toLowerCase() === "completed",
                notified: false
            });
        }
    } else {
        throw new Error("Please select a .json or .csv file");
    }

    const existingKeys = new Set(myActivities.map(a => `${a.name}|${a.date}|${a.time}`));
    let addedCount = 0;

    candidates.forEach(function(raw) {
        const normalized = normalizeActivity(raw);
        if (!normalized) return;
        if (!normalized.isCompleted && isActivityOverdue(normalized)) {
            normalized.notified = true;
        }
        const key = `${normalized.name}|${normalized.date}|${normalized.time}`;
        if (!existingKeys.has(key)) {
            existingKeys.add(key);
            myActivities.push(normalized);
            addedCount++;
        }
    });

    saveActivities();
    redrawAll();
    showToast(addedCount > 0 ? `Imported ${addedCount} activities!` : "No new activities found to import.");
}

function exportActivityToICS(activity) {
    const startDt = getActivityDateTime(activity);
    if (!startDt) {
        showToast("Invalid activity date for .ics export.");
        return;
    }
    const endDt = new Date(startDt.getTime() + 30 * 60000);
    const fmtICS = (d) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        return `${y}${m}${day}T${hh}${mm}00`;
    };
    const escapeICS = (val) =>
        String(val || "")
            .replace(/\\/g, "\\\\")
            .replace(/;/g, "\\;")
            .replace(/,/g, "\\,")
            .replace(/\r?\n/g, "\\n");

    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//akoko-daily//Personal Scheduler//EN",
        "BEGIN:VEVENT",
        `UID:akoko-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@akoko-daily`,
        `DTSTAMP:${fmtICS(new Date())}`,
        `DTSTART:${fmtICS(startDt)}`,
        `DTEND:${fmtICS(endDt)}`,
        `SUMMARY:${escapeICS(activity.name)}`,
        `CATEGORIES:${escapeICS(activity.category || "Personal")}`
    ];

    if (activity.description && activity.description.trim()) {
        lines.push(`DESCRIPTION:${escapeICS(activity.description.trim())}`);
    }
    if (activity.repeat && activity.repeat !== "None") {
        lines.push(`RRULE:FREQ=${activity.repeat.toUpperCase()}`);
    }
    lines.push("END:VEVENT", "END:VCALENDAR");

    const safeName = activity.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "activity";
    triggerDownload(lines.join("\r\n") + "\r\n", `${safeName}.ics`, "text/calendar;charset=utf-8;");
    showToast("Calendar .ics file downloaded!");
}

const exportBtn = document.getElementById("export-btn");
const backupJsonBtn = document.getElementById("backup-json-btn");
const importBtn = document.getElementById("import-btn");
const importFileInput = document.getElementById("import-file-input");

if (exportBtn) exportBtn.addEventListener("click", exportToCSV);
if (backupJsonBtn) backupJsonBtn.addEventListener("click", backupToJSON);
if (importBtn && importFileInput) {
    importBtn.addEventListener("click", () => importFileInput.click());
    importFileInput.addEventListener("change", function() {
        const file = importFileInput.files && importFileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function() {
            try {
                importFromText(file.name, String(reader.result || ""));
            } catch (error) {
                showToast("Import failed: " + error.message);
            }
            importFileInput.value = "";
        };
        reader.readAsText(file);
    });
}

function populateFormForEdit(activity, isOverdue = false) {
    document.getElementById("activity").value = activity.name;
    document.getElementById("activity-date").value = activity.date;
    document.getElementById("activity-time").value = convert12HourToInputTime(activity.time);
    document.getElementById("activity-description").value = activity.description || "";
    const catEl = document.getElementById("category");
    if (catEl) catEl.value = activity.category || "Personal";
    const remEl = document.getElementById("reminder-offset");
    if (remEl) remEl.value = String(activity.reminderMinutes || 0);
    document.getElementById("priority").value = activity.priority;
    document.getElementById("repeat").value = activity.repeat || "None";

    draftSubtasks = Array.isArray(activity.subtasks)
        ? activity.subtasks.map(s => ({ text: s.text, done: Boolean(s.done) }))
        : [];
    renderDraftSubtasks();

    editingActivity = activity;
    if (cancelEditBtn) {
        cancelEditBtn.classList.remove("hidden");
    }
    const submitBtn = activityForm.querySelector("button[type='submit']");
    submitBtn.textContent = isOverdue ? "Reschedule Activity" : "Update Activity";
    submitBtn.style.backgroundColor = isOverdue ? "#e67e22" : "#fdcb6e";
    submitBtn.style.color = "#2d3436";
    activityForm.scrollIntoView({ behavior: "smooth" });
}

function drawActivity(activity, targetListId, isOverdue = false) {
    const name = activity.name;
    const date = activity.date;
    const time = activity.time;
    const priority = activity.priority || "Medium";
    const category = activity.category || "Personal";
    const description = activity.description;
    const isCompleted = activity.isCompleted;
    const repeat = activity.repeat || "None";
    const reminderMinutes = activity.reminderMinutes || 0;
    const subtasks = Array.isArray(activity.subtasks) ? activity.subtasks : [];

    const card = document.createElement("li");
    card.className = "activity-card";
    
    if (isCompleted) {
        card.style.opacity = "0.65";
        card.style.textDecoration = "line-through";
    } else if (isOverdue) {
        card.style.borderLeftColor = "#e67e22"; 
    }
    
    const header = document.createElement("div");
    header.className = "activity-header";
    const nameSpan = document.createElement("strong");
    nameSpan.textContent = name;

    const badgeGroup = document.createElement("div");
    badgeGroup.className = "badge-group";

    const categoryBadge = document.createElement("span");
    categoryBadge.className = "category-badge";
    categoryBadge.textContent = "🏷️ " + category;
    badgeGroup.appendChild(categoryBadge);

    const priorityBadge = document.createElement("span");
    priorityBadge.className = "priority-badge " + priority.toLowerCase();
    priorityBadge.textContent = priority;
    badgeGroup.appendChild(priorityBadge);

    header.appendChild(nameSpan);
    header.appendChild(badgeGroup);
    
    const details = document.createElement("div");
    details.className = "activity-details";
    const dateSpan = document.createElement("span");
    dateSpan.textContent = time ? `📅 ${date} at ${time}` : `📅 ${date}`;
    details.appendChild(dateSpan);
    
    if (repeat !== "None" && !isCompleted) {
        const repeatBadge = document.createElement("span");
        repeatBadge.className = "priority-badge";
        repeatBadge.style.backgroundColor = "#9b59b6";
        repeatBadge.style.color = "white";
        repeatBadge.textContent = "🔁 " + repeat;
        details.appendChild(repeatBadge);
    }

    if (reminderMinutes > 0 && !isCompleted) {
        const remBadge = document.createElement("span");
        remBadge.className = "priority-badge";
        remBadge.style.backgroundColor = "#0984e3";
        remBadge.style.color = "white";
        remBadge.textContent = reminderMinutes === 60 ? "🔔 1h early" : `🔔 ${reminderMinutes}m early`;
        details.appendChild(remBadge);
    }

    card.appendChild(header);
    card.appendChild(details);
    
    if (description && description.trim() !== "") {
        const descDiv = document.createElement("div");
        descDiv.className = "activity-desc";
        descDiv.textContent = description;
        card.appendChild(descDiv);
    }

    if (subtasks.length > 0) {
        const subtasksBox = document.createElement("div");
        subtasksBox.className = "card-subtasks";
        const doneCount = subtasks.filter(s => s.done).length;

        const subtasksHeader = document.createElement("div");
        subtasksHeader.className = "card-subtasks-header";
        subtasksHeader.textContent = `Checklist (${doneCount}/${subtasks.length})`;
        subtasksBox.appendChild(subtasksHeader);

        const listEl = document.createElement("ul");
        listEl.className = "card-subtask-list";

        subtasks.forEach(function(step) {
            const itemEl = document.createElement("li");
            itemEl.className = "card-subtask-item" + (step.done ? " done" : "");

            const labelEl = document.createElement("label");
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.checked = Boolean(step.done);
            checkbox.addEventListener("change", function() {
                step.done = checkbox.checked;
                saveActivities();
                redrawAll();
            });

            const textEl = document.createElement("span");
            textEl.textContent = step.text;

            labelEl.appendChild(checkbox);
            labelEl.appendChild(textEl);
            itemEl.appendChild(labelEl);
            listEl.appendChild(itemEl);
        });

        subtasksBox.appendChild(listEl);
        card.appendChild(subtasksBox);
    }

    const buttonContainer = document.createElement("div");
    buttonContainer.className = "activity-buttons";
    
    const editBtn = document.createElement("button");
    editBtn.textContent = isOverdue ? "Reschedule" : "Edit";
    editBtn.className = isOverdue ? "reschedule-btn" : "edit-btn";
    editBtn.addEventListener("click", function() {
        populateFormForEdit(activity, isOverdue);
    });
    buttonContainer.appendChild(editBtn);

    if (!isCompleted) {
        const focusBtn = document.createElement("button");
        focusBtn.textContent = "⏱️ Focus";
        focusBtn.className = "focus-task-btn";
        focusBtn.addEventListener("click", function() {
            startFocusSession(activity);
        });
        buttonContainer.appendChild(focusBtn);
    }

    const icsBtn = document.createElement("button");
    icsBtn.textContent = "📆 .ics";
    icsBtn.className = "ics-btn";
    icsBtn.title = "Download calendar event (.ics)";
    icsBtn.addEventListener("click", function() {
        exportActivityToICS(activity);
    });
    buttonContainer.appendChild(icsBtn);

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "Delete";
    deleteBtn.className = "delete-btn";
    deleteBtn.addEventListener("click", function() {
        confirmDeleteActivity(activity);
    });
    buttonContainer.appendChild(deleteBtn);
    
    if (!isCompleted) {
        const doneBtn = document.createElement("button");
        doneBtn.textContent = "Done";
        doneBtn.className = "done-btn";
        doneBtn.addEventListener("click", function() {
            confirmDoneActivity(activity);
        });
        buttonContainer.appendChild(doneBtn);
    } else {
        const reopenBtn = document.createElement("button");
        reopenBtn.textContent = "↩️ Reopen";
        reopenBtn.className = "reopen-btn";
        reopenBtn.addEventListener("click", function() {
            reopenActivity(activity);
        });
        buttonContainer.appendChild(reopenBtn);
    }
    
    card.appendChild(buttonContainer);
    
    const targetList = document.getElementById(targetListId);
    if (targetList) targetList.appendChild(card);
}

activityForm.addEventListener("submit", function (event) {
    event.preventDefault();
    const activityName = activityInput.value.trim();
    if (!activityName) {
        showToast("Please enter an activity name!");
        activityInput.focus();
        return;
    }

    const activityDateInputVal = document.getElementById("activity-date").value;
    const time24Hour = document.getElementById("activity-time").value;
    const activityPriority = document.getElementById("priority").value;
    if (!activityDateInputVal || !time24Hour || !activityPriority) {
        showToast("Please fill in Activity, Date, Time, and Priority!");
        return;
    }

    const activityDate = activityDateInputVal;
    const activityTime = convertTo12Hour(time24Hour); 
    const activityDescription = document.getElementById("activity-description").value;
    const activityCategory = document.getElementById("category").value || "Personal";
    const activityRepeat = document.getElementById("repeat").value;
    const activityReminderMinutes = parseInt(document.getElementById("reminder-offset").value, 10) || 0;
    if (subtaskInput && subtaskInput.value.trim()) {
        draftSubtasks.push({ text: subtaskInput.value.trim(), done: false });
        subtaskInput.value = "";
    }
    const subtasksCopy = draftSubtasks.map(s => ({ text: s.text, done: Boolean(s.done) }));

    const finalizeFormSubmit = () => {
        saveActivities();
        redrawAll();
        if (time24Hour) {
            requestNotificationPermission().then(checkForNotifications);
        }
        activityForm.reset();
        draftSubtasks = [];
        renderDraftSubtasks();
    };

    const now = new Date();
    const todayString = formatDateString(now);
    const currentTime24 = getCurrentTime24(now);
    const isPastDateTime = activityDate < todayString || (activityDate === todayString && time24Hour < currentTime24);

    const editingIndex = editingActivity ? myActivities.indexOf(editingActivity) : -1;
    if (editingIndex !== -1) {
        const originalActivity = myActivities[editingIndex];
        myActivities[editingIndex] = {
            name: activityName, date: activityDate, time: activityTime,
            category: activityCategory, priority: activityPriority,
            description: activityDescription, repeat: activityRepeat,
            reminderMinutes: activityReminderMinutes,
            subtasks: subtasksCopy,
            isCompleted: originalActivity.isCompleted,
            notified: isPastDateTime
        };
        resetEditState(false);
        showToast("Activity updated successfully!");
        finalizeFormSubmit();
    } else {
        if (editingActivity) {
            resetEditState(false);
        }
        const addActivity = () => {
            myActivities.push({
                name: activityName, date: activityDate, time: activityTime,
                category: activityCategory, priority: activityPriority,
                description: activityDescription, repeat: activityRepeat,
                reminderMinutes: activityReminderMinutes,
                subtasks: subtasksCopy,
                isCompleted: false,
                notified: isPastDateTime
            });
            showToast("Activity added successfully!");
            finalizeFormSubmit();
        };

        if (isPastDateTime) {
            openConfirmModal({
                title: "⚠️ Past Date/Time Selected",
                message: "This date and time is in the past. Do you want to add it to your Overdue list?",
                confirmText: "Add to Overdue",
                variant: "warn",
                onConfirm: addActivity
            });
            return;
        }
        addActivity();
    }
});

const clearCompletedBtn = document.getElementById("clear-completed-btn");
if (clearCompletedBtn) {
    clearCompletedBtn.addEventListener("click", function() {
        openConfirmModal({
            title: "⚠️ Clear Completed Activities?",
            message: "Are you sure you want to remove all completed activities? This cannot be undone.",
            confirmText: "Clear All",
            variant: "delete",
            onConfirm: function() {
                if (editingActivity && editingActivity.isCompleted) {
                    resetEditState(true);
                }
                myActivities = myActivities.filter(act => !act.isCompleted);
                saveActivities();
                redrawAll();
                showToast("Completed activities cleared!");
            }
        });
    });
}

const savedData = localStorage.getItem("savedActivities");
if (savedData) {
    try {
        const parsed = JSON.parse(savedData);
        if (Array.isArray(parsed)) {
            myActivities = parsed.map(normalizeActivity).filter(Boolean);
        }
    } catch (error) {
        console.error("Failed to parse saved activities:", error);
    }
}
redrawAll();
setInterval(checkForNotifications, 5000);
document.addEventListener("visibilitychange", function() {
    if (!document.hidden) {
        checkForNotifications();
    }
});
window.addEventListener("focus", checkForNotifications);
checkForNotifications();
