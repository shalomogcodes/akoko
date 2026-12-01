let myActivities = [];
let editingActivity = null;
let currentDueActivity = null;
let dueNotificationQueue = [];
let toastTimer = null;
let lastCheckedMinute = "";

const intro = document.getElementById("intro");
intro.textContent = "Daily Moves: Mapped and Planned.";

const activityInput = document.getElementById("activity");
const activityDateInput = document.getElementById("activity-date");
const activityForm = document.getElementById("activity-form");
const cancelEditBtn = document.getElementById("cancel-edit-btn");

// Default the date input to empty (user must select)

function saveActivities() {
    try {
        localStorage.setItem("savedActivities", JSON.stringify(myActivities));
    } catch (error) {
        console.error("Failed to save activities:", error);
    }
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
        }
    }
}

if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", function() {
        resetEditState(true);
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

// --- NOTIFICATION & SOUND FUNCTIONS ---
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

// --- NOTIFICATION & 20-SECOND ALARM FUNCTIONS ---
const ALARM_DURATION_MS = 20000;
let sharedAudioCtx = null;
let alarmInterval = null;
let alarmStopTimeout = null;
let alarmStartTime = 0;
let isAlarmRinging = false;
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
        if (isAlarmRinging) {
            const audioSuspended = sharedAudioCtx && sharedAudioCtx.state === "suspended";
            statusEl.textContent = audioSuspended
                ? "🔔 Alarm ringing... (click anywhere for sound)"
                : "🔔 Alarm ringing...";
            statusEl.classList.add("ringing");
            statusEl.classList.remove("hidden");
        } else if (stoppedMessage) {
            statusEl.textContent = stoppedMessage;
            statusEl.classList.remove("ringing");
            statusEl.classList.remove("hidden");
        } else {
            statusEl.classList.remove("ringing");
            statusEl.classList.add("hidden");
        }
    }

    if (stopBtn) {
        if (isAlarmRinging) {
            stopBtn.classList.remove("hidden");
        } else {
            stopBtn.classList.add("hidden");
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
            const notes = [
                { freq: 880, offset: 0 },
                { freq: 1046.5, offset: 0.16 },
                { freq: 880, offset: 0.32 }
            ];

            notes.forEach(function(note) {
                const osc = ctx.createOscillator();
                const gainNode = ctx.createGain();
                osc.type = "triangle";
                osc.frequency.setValueAtTime(note.freq, now + note.offset);

                gainNode.gain.setValueAtTime(0.001, now + note.offset);
                gainNode.gain.exponentialRampToValueAtTime(0.22, now + note.offset + 0.015);
                gainNode.gain.exponentialRampToValueAtTime(0.001, now + note.offset + 0.12);

                osc.connect(gainNode);
                gainNode.connect(ctx.destination);

                activeAlarmOscillators.push(osc);
                osc.onended = function() {
                    const idx = activeAlarmOscillators.indexOf(osc);
                    if (idx !== -1) activeAlarmOscillators.splice(idx, 1);
                    try { gainNode.disconnect(); } catch (e) {}
                };

                osc.start(now + note.offset);
                osc.stop(now + note.offset + 0.13);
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
    isAlarmRinging = false;

    activeAlarmOscillators.slice().forEach(function(osc) {
        try {
            osc.stop();
            osc.disconnect();
        } catch (e) {}
    });
    activeAlarmOscillators = [];

    if (wasRinging) {
        updateAlarmUI(autoStopped ? "🔕 Alarm stopped after 20 seconds." : "🔕 Alarm stopped.");
    } else {
        updateAlarmUI("");
    }
}

function startAlarm() {
    stopAlarm(false);
    isAlarmRinging = true;
    alarmStartTime = Date.now();
    updateAlarmUI();
    playAlarmRingCycle();
    alarmInterval = setInterval(playAlarmRingCycle, 1000);
    alarmStopTimeout = setTimeout(function() {
        stopAlarm(true);
    }, ALARM_DURATION_MS);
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
    showDesktopNotification("⏰ Reminder: " + title, body, tag);
}

function openModal(activity) {
    currentDueActivity = activity;
    document.getElementById("modal-title").textContent = "⏰ Time for: " + activity.name;
    document.getElementById("modal-desc").textContent = activity.description || "No description provided.";
    startAlarm();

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
            priority: activity.priority,
            description: activity.description,
            repeat: activity.repeat,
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
    const snoozeUntil = new Date();
    snoozeUntil.setMinutes(snoozeUntil.getMinutes() + minutes);
    
    const newHours = snoozeUntil.getHours().toString().padStart(2, '0');
    const newMinutes = snoozeUntil.getMinutes().toString().padStart(2, '0');
    const newTime24 = newHours + ':' + newMinutes;
    const newTime12 = convertTo12Hour(newTime24);
    
    currentDueActivity.date = formatDateString(snoozeUntil);
    currentDueActivity.time = newTime12;
    currentDueActivity.notified = false; 
    
    saveActivities();
    closeModal();
    redrawAll();
    showToast("Snoozed for " + minutes + " minutes!");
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

    let didNotify = false;

    myActivities.forEach(function(activity) {
        if (activity.date === todayString && !activity.isCompleted && !activity.notified && activity.time) {
            const activityTime24 = convertTo24Hour(activity.time);
            if (activityTime24 <= currentTime24) {
                sendNotification(activity.name, activity.description, activity);
                activity.notified = true;
                didNotify = true;
                if (!dueNotificationQueue.includes(activity) && currentDueActivity !== activity) {
                    dueNotificationQueue.push(activity);
                }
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

function formatDateString(dateObj) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getTodayDateString() {
    return formatDateString(new Date());
}

function convertTo12Hour(time24) {
    if (!time24) return ""; 
    const [hours, minutes] = time24.split(':');
    let hour = parseInt(hours);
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
    if (period === 'PM' && hours !== '12') hours = parseInt(hours) + 12;
    else if (period === 'AM' && hours === '12') hours = '00';
    return hours.toString().padStart(2, '0') + ':' + minutes;
}

function sortActivities(activities) {
    return activities.sort(function(a, b) {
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
}

const searchInput = document.getElementById("search-input");
const filterPriority = document.getElementById("filter-priority");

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

    const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : "";
    const selectedPriority = filterPriority ? filterPriority.value : "All";

    const matchesFilter = (activity) => {
        const matchesSearch = activity.name.toLowerCase().includes(searchTerm) || 
                              (activity.description && activity.description.toLowerCase().includes(searchTerm));
        const matchesPriority = selectedPriority === "All" || activity.priority === selectedPriority;
        return matchesSearch && matchesPriority;
    };

    const overdue = uncompleted.filter(act => isActivityOverdue(act, now)).filter(matchesFilter);
    const todaysActivities = uncompleted.filter(act => act.date === todayString && !isActivityOverdue(act, now)).filter(matchesFilter);
    const upcomingActivities = uncompleted.filter(act => act.date > todayString).filter(matchesFilter);
    const filteredCompleted = completed.filter(matchesFilter);

    sortActivities(overdue);
    sortActivities(todaysActivities);
    sortActivities(upcomingActivities);

    overdue.forEach(function(activity) { drawActivity(activity, "overdue-list", true); });
    todaysActivities.forEach(function(activity) { drawActivity(activity, "today-list", false); });
    upcomingActivities.forEach(function(activity) { drawActivity(activity, "upcoming-list", false); });
    filteredCompleted.forEach(function(activity) { drawActivity(activity, "completed-list", false); });
    
    toggleClearButton();
    updateStats();
}

if (searchInput) searchInput.addEventListener("input", redrawAll);
if (filterPriority) filterPriority.addEventListener("change", redrawAll);

// --- EXPORT TO CSV FUNCTION ---
function exportToCSV() {
    if (myActivities.length === 0) {
        showToast("No activities to export!");
        return;
    }

    let csvContent = "Name,Date,Time,Priority,Description,Repeat,Status\r\n";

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
            escapeText(activity.priority),
            escapeText(activity.description),
            escapeText(activity.repeat || "None"),
            status
        ].join(",");
        csvContent += row + "\r\n";
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "my_scheduler_activities.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    showToast("Activities exported successfully!");
}

const exportBtn = document.getElementById("export-btn");
if (exportBtn) {
    exportBtn.addEventListener("click", exportToCSV);
}

function drawActivity(activity, targetListId, isOverdue = false) {
    const name = activity.name;
    const date = activity.date;
    const time = activity.time;
    const priority = activity.priority;
    const description = activity.description;
    const isCompleted = activity.isCompleted;
    const repeat = activity.repeat || "None";

    const card = document.createElement("li");
    card.className = "activity-card";
    
    if (isCompleted) {
        card.style.opacity = "0.6";
        card.style.textDecoration = "line-through";
    } else if (isOverdue) {
        card.style.borderLeftColor = "#e67e22"; 
    }
    
    const header = document.createElement("div");
    header.className = "activity-header";
    const nameSpan = document.createElement("strong");
    nameSpan.textContent = name;
    const priorityBadge = document.createElement("span");
    priorityBadge.className = "priority-badge " + priority.toLowerCase();
    priorityBadge.textContent = priority;
    header.appendChild(nameSpan);
    header.appendChild(priorityBadge);
    
    const details = document.createElement("div");
    details.className = "activity-details";
    details.textContent = time ? `📅 ${date} at ${time}` : `📅 ${date}`;
    
    if (repeat !== "None" && !isCompleted) {
        const repeatBadge = document.createElement("span");
        repeatBadge.className = "priority-badge";
        repeatBadge.style.backgroundColor = "#9b59b6";
        repeatBadge.style.color = "white";
        repeatBadge.style.marginLeft = "5px";
        repeatBadge.textContent = "🔁 " + repeat;
        details.appendChild(repeatBadge);
    }

    const buttonContainer = document.createElement("div");
    buttonContainer.className = "activity-buttons";
    
    const editBtn = document.createElement("button");
    editBtn.textContent = isOverdue ? "Reschedule" : "Edit";
    editBtn.className = isOverdue ? "reschedule-btn" : "edit-btn";
    editBtn.addEventListener("click", function() {
        document.getElementById("activity").value = activity.name;
        document.getElementById("activity-date").value = activity.date;
        document.getElementById("activity-time").value = convert12HourToInputTime(activity.time);
        document.getElementById("activity-description").value = activity.description || "";
        document.getElementById("priority").value = activity.priority;
        document.getElementById("repeat").value = repeat;
        
        editingActivity = activity;
        if (cancelEditBtn) {
            cancelEditBtn.classList.remove("hidden");
        }
        const submitBtn = activityForm.querySelector("button[type='submit']");
        submitBtn.textContent = isOverdue ? "Reschedule Activity" : "Update Activity";
        submitBtn.style.backgroundColor = isOverdue ? "#e67e22" : "#fdcb6e"; 
        submitBtn.style.color = "#2d3436";
        activityForm.scrollIntoView({ behavior: "smooth" });
    });
    buttonContainer.appendChild(editBtn);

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
    }
    
    card.appendChild(header);
    card.appendChild(details);
    
    if (description && description.trim() !== "") {
        const descDiv = document.createElement("div");
        descDiv.className = "activity-desc";
        descDiv.textContent = description;
        card.appendChild(descDiv);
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
    const activityRepeat = document.getElementById("repeat").value;

    const finalizeFormSubmit = () => {
        saveActivities();
        redrawAll();
        if (time24Hour) {
            requestNotificationPermission().then(checkForNotifications);
        }
        activityForm.reset();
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
            priority: activityPriority, description: activityDescription,
            repeat: activityRepeat,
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
                priority: activityPriority, description: activityDescription,
                repeat: activityRepeat,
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
            myActivities = parsed;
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