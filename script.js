let myActivities = [];
let editingActivity = null;
let isReopeningActivity = false;
let activeDueActivities = [];
const dueModalShownAt = new WeakMap();
let toastTimer = null;
let lastCheckedMinute = "";
let draftSubtasks = [];
let swRegistration = null;
let pushSyncTimer = null;
let activePushSubscription = null;
const pushConfigState = {
    loaded: false,
    configured: false,
    hasVapid: false,
    hasRedis: false,
    publicKey: ""
};

const intro = document.getElementById("intro");
intro.textContent = "Daily Moves: Mapped and Planned.";

const activityInput = document.getElementById("activity");
const activityDateInput = document.getElementById("activity-date");
const activityEndDateInput = document.getElementById("activity-end-date");
const durationPreviewEl = document.getElementById("duration-preview");
const activityTimeInput = document.getElementById("activity-time");
const timeFieldGroup = document.getElementById("time-field-group");
const reminderFieldGroup = document.getElementById("reminder-field-group");
const checklistTimeNoteEl = document.getElementById("checklist-time-note");
const activityForm = document.getElementById("activity-form");
const cancelEditBtn = document.getElementById("cancel-edit-btn");
const subtaskInput = document.getElementById("subtask-input");
const addSubtaskBtn = document.getElementById("add-subtask-btn");
const formSubtasksList = document.getElementById("form-subtasks-list");

function parseDateParts(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return [y, m, d];
}

function getDateSpanDays(startDateStr, endDateStr) {
    const s = parseDateParts(startDateStr);
    const e = parseDateParts(endDateStr);
    if (!s || !e) return 0;
    return Math.round((Date.UTC(e[0], e[1] - 1, e[2]) - Date.UTC(s[0], s[1] - 1, s[2])) / 86400000);
}

function addDaysToDateString(dateStr, days) {
    const p = parseDateParts(dateStr);
    if (!p) return dateStr;
    const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function getEffectiveEndDate(activity) {
    if (!activity || !activity.date) return "";
    return activity.endDate && activity.endDate > activity.date
        ? activity.endDate
        : activity.date;
}

function updateDurationPreview() {
    if (!durationPreviewEl) return;
    const startVal = activityDateInput ? activityDateInput.value : "";
    const endVal = activityEndDateInput ? activityEndDateInput.value : "";

    if (activityEndDateInput) {
        activityEndDateInput.min = startVal || "";
    }

    if (!endVal) {
        durationPreviewEl.textContent = "";
        durationPreviewEl.classList.add("hidden");
        durationPreviewEl.classList.remove("error");
        return;
    }

    if (startVal && endVal < startVal) {
        durationPreviewEl.textContent = "⚠️ End date must be on or after the start date.";
        durationPreviewEl.classList.remove("hidden");
        durationPreviewEl.classList.add("error");
        return;
    }

    if (!startVal) {
        durationPreviewEl.textContent = `⏳ Ends on ${endVal}`;
        durationPreviewEl.classList.remove("hidden", "error");
        return;
    }

    const spanDays = getDateSpanDays(startVal, endVal);
    if (spanDays === 0) {
        durationPreviewEl.textContent = "📅 Single-day task (same start & end date)";
    } else {
        const dayWord = spanDays === 1 ? "day" : "days";
        durationPreviewEl.textContent = `⏳ Duration: ${spanDays} ${dayWord} (${startVal} → ${endVal})`;
    }
    durationPreviewEl.classList.remove("hidden", "error");
}

if (activityDateInput) {
    activityDateInput.addEventListener("change", updateDurationPreview);
    activityDateInput.addEventListener("input", updateDurationPreview);
}
if (activityEndDateInput) {
    activityEndDateInput.addEventListener("change", updateDurationPreview);
    activityEndDateInput.addEventListener("input", updateDurationPreview);
}

function generateActivityUid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
    }
    return "act-" + Math.random().toString(36).slice(2) + "-" + Date.now().toString(36);
}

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

    const validCategories = {
        personal: "Personal",
        work: "Work",
        school: "School",
        health: "Health",
        other: "Other"
    };
    const validPriorities = {
        low: "Low",
        medium: "Medium",
        high: "High"
    };
    const validRepeats = {
        none: "None",
        daily: "Daily",
        weekly: "Weekly",
        monthly: "Monthly"
    };
    const catKey = String(raw.category || "").trim().toLowerCase();
    const prioKey = String(raw.priority || "").trim().toLowerCase();
    const repKey = String(raw.repeat || "").trim().toLowerCase();

    const rawEndDate = String(raw.endDate || "").trim();
    const validEndDate = parseDateParts(rawEndDate) && rawEndDate > date ? rawEndDate : "";
    const rawUid = typeof raw.uid === "string" ? raw.uid.trim() : "";

    const reminderNum = Number(raw.reminderMinutes);
    const activity = {
        uid: rawUid || generateActivityUid(),
        name: name,
        date: date,
        time: String(raw.time || "").trim(),
        category: validCategories[catKey] || "Personal",
        priority: validPriorities[prioKey] || "Medium",
        description: String(raw.description || ""),
        repeat: validRepeats[repKey] || "None",
        reminderMinutes: Number.isFinite(reminderNum) && reminderNum >= 0 ? reminderNum : 0,
        subtasks: subtasks,
        isCompleted: Boolean(raw.isCompleted),
        notified: Boolean(raw.notified)
    };
    if (validEndDate) activity.endDate = validEndDate;
    if (raw.completedDate) activity.completedDate = String(raw.completedDate);
    if (raw.baseTime) activity.baseTime = String(raw.baseTime);
    if (raw.baseDate) activity.baseDate = String(raw.baseDate);
    if (raw.baseEndDate) activity.baseEndDate = String(raw.baseEndDate);
    if (Number.isFinite(Number(raw.baseReminderMinutes))) {
        activity.baseReminderMinutes = Number(raw.baseReminderMinutes);
    }
    return activity;
}

function openActivitiesDB() {
    if (!("indexedDB" in window)) {
        return Promise.resolve(null);
    }
    return new Promise(function(resolve) {
        try {
            const req = window.indexedDB.open("akokoSchedulerDB", 1);
            req.onupgradeneeded = function(event) {
                const db = event.target.result;
                if (!db.objectStoreNames.contains("state")) {
                    db.createObjectStore("state");
                }
            };
            req.onsuccess = function() {
                resolve(req.result);
            };
            req.onerror = function() {
                resolve(null);
            };
        } catch (e) {
            resolve(null);
        }
    });
}

function saveActivitiesToIDB(activities) {
    openActivitiesDB().then(function(db) {
        if (!db) return;
        try {
            const tx = db.transaction("state", "readwrite");
            tx.objectStore("state").put(activities, "savedActivities");
            tx.oncomplete = function() {
                try { db.close(); } catch (e) {}
            };
            tx.onerror = function() {
                try { db.close(); } catch (e) {}
            };
        } catch (e) {
            try { db.close(); } catch (err) {}
        }
    });
}

function loadActivitiesFromIDB() {
    return openActivitiesDB().then(function(db) {
        if (!db) return null;
        return new Promise(function(resolve) {
            try {
                const tx = db.transaction("state", "readonly");
                const getReq = tx.objectStore("state").get("savedActivities");
                getReq.onsuccess = function() {
                    const result = getReq.result;
                    try { db.close(); } catch (e) {}
                    resolve(Array.isArray(result) ? result : null);
                };
                getReq.onerror = function() {
                    try { db.close(); } catch (e) {}
                    resolve(null);
                };
            } catch (e) {
                try { db.close(); } catch (err) {}
                resolve(null);
            }
        });
    });
}

function saveActivities() {
    try {
        localStorage.setItem("savedActivities", JSON.stringify(myActivities));
    } catch (error) {
        console.error("Failed to save activities:", error);
    }
    saveActivitiesToIDB(myActivities);
    if (typeof schedulePushSync === "function") {
        schedulePushSync();
    }
}

function hasChecklistInput() {
    return draftSubtasks.length > 0 || Boolean(subtaskInput && subtaskInput.value.trim());
}

function syncChecklistTimeFields() {
    const isChecklist = hasChecklistInput();
    if (timeFieldGroup) {
        timeFieldGroup.classList.remove("hidden");
    }
    if (reminderFieldGroup) {
        reminderFieldGroup.classList.remove("hidden");
    }
    if (checklistTimeNoteEl) {
        checklistTimeNoteEl.classList.toggle("hidden", !isChecklist);
    }
    if (activityTimeInput) {
        activityTimeInput.required = true;
    }
}

function renderDraftSubtasks() {
    if (!formSubtasksList) {
        syncChecklistTimeFields();
        return;
    }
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
    syncChecklistTimeFields();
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
    subtaskInput.addEventListener("input", syncChecklistTimeFields);
    subtaskInput.addEventListener("keydown", function(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            addDraftSubtask();
        }
    });
}
syncChecklistTimeFields();

function resetEditState(clearForm = false) {
    editingActivity = null;
    isReopeningActivity = false;
    if (cancelEditBtn) {
        cancelEditBtn.classList.add("hidden");
        cancelEditBtn.textContent = "Cancel Edit";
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
            if (activityEndDateInput) activityEndDateInput.min = "";
            updateDurationPreview();
        }
    }
}

function cancelEditSession() {
    resetEditState(true);
    closeMobileForm();
    redrawAll();
    showToast("Edit cancelled.");
}

if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", cancelEditSession);
}

// --- MOBILE FORM DRAWER & PWA INSTALL ---
const formColumnEl = document.getElementById("form-column");
const mobileFormBackdrop = document.getElementById("mobile-form-backdrop");
const mobileFormTitleEl = document.getElementById("mobile-form-title");
const mobileFormCloseBtn = document.getElementById("mobile-form-close-btn");
const mobileAddFab = document.getElementById("mobile-add-fab");

function openMobileForm(titleText) {
    if (mobileFormTitleEl && titleText) {
        mobileFormTitleEl.textContent = titleText;
    }
    if (window.innerWidth <= 820) {
        if (formColumnEl) formColumnEl.classList.add("mobile-open");
        if (mobileFormBackdrop) mobileFormBackdrop.classList.add("open");
    }
}

function closeMobileForm() {
    if (formColumnEl) formColumnEl.classList.remove("mobile-open");
    if (mobileFormBackdrop) mobileFormBackdrop.classList.remove("open");
}

if (mobileAddFab) {
    mobileAddFab.addEventListener("click", function() {
        resetEditState(true);
        openMobileForm("New Activity");
        if (activityInput) activityInput.focus();
    });
}
if (mobileFormCloseBtn) {
    mobileFormCloseBtn.addEventListener("click", function() {
        if (editingActivity) {
            cancelEditSession();
        } else {
            closeMobileForm();
        }
    });
}
if (mobileFormBackdrop) {
    mobileFormBackdrop.addEventListener("click", function() {
        if (editingActivity) {
            cancelEditSession();
        } else {
            closeMobileForm();
        }
    });
}

let deferredInstallPrompt = null;
const installAppBtn = document.getElementById("install-app-btn");
const installAppIconEl = document.getElementById("install-app-icon");
const installAppLabelEl = document.getElementById("install-app-label");
const installModalEl = document.getElementById("install-modal");
const installModalTitleEl = document.getElementById("install-modal-title");
const installModalSubtitleEl = document.getElementById("install-modal-subtitle");
const installStepsListEl = document.getElementById("install-steps-list");
const installModalCloseBtn = document.getElementById("install-modal-close-btn");
const APP_INSTALLED_KEY = "akokoAppInstalled";

function isIOSBrowser() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isAndroidBrowser() {
    return /Android/i.test(navigator.userAgent);
}

function isStandalonePWA() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isAppMarkedInstalled() {
    if (isStandalonePWA()) {
        try { localStorage.setItem(APP_INSTALLED_KEY, "true"); } catch (e) {}
        return true;
    }
    try {
        return localStorage.getItem(APP_INSTALLED_KEY) === "true";
    } catch (e) {
        return false;
    }
}

function setAppInstalledFlag(isInstalled) {
    try {
        if (isInstalled) {
            localStorage.setItem(APP_INSTALLED_KEY, "true");
        } else {
            localStorage.removeItem(APP_INSTALLED_KEY);
        }
    } catch (e) {}
}

function syncInstallButtons() {
    if (!installAppBtn) return;
    if (window.location.protocol === "file:") {
        installAppBtn.classList.add("hidden");
        return;
    }
    installAppBtn.classList.remove("hidden");

    const installed = isAppMarkedInstalled();
    installAppBtn.classList.toggle("installed", installed);
    installAppBtn.disabled = installed;
    if (installAppIconEl && installAppLabelEl) {
        installAppIconEl.textContent = installed ? "✅" : "📲";
        installAppLabelEl.textContent = installed ? "App Installed" : "Install App";
    } else {
        installAppBtn.textContent = installed ? "✅ App Installed" : "📲 Install App";
    }
}

function closeInstallModal() {
    if (installModalEl) {
        installModalEl.classList.add("hidden");
    }
}

function openInstallModal() {
    if (!installModalEl || !installStepsListEl) return;
    let steps = [];
    if (isIOSBrowser()) {
        if (installModalTitleEl) installModalTitleEl.textContent = "📲 Add akoko-daily to iPhone/iPad";
        if (installModalSubtitleEl) installModalSubtitleEl.textContent = "Install directly from Safari onto your Home Screen (also required for iPhone notifications).";
        steps = [
            "Open this page in Safari (if you are in another app/browser).",
            "Tap the Share button (the square with an arrow pointing up) at the bottom or top bar.",
            "Scroll down and tap \"Add to Home Screen\", then tap \"Add\"."
        ];
    } else if (isAndroidBrowser()) {
        if (installModalTitleEl) installModalTitleEl.textContent = "📲 Install akoko-daily on Android";
        if (installModalSubtitleEl) installModalSubtitleEl.textContent = "Add akoko-daily to your phone's home screen so it launches like a native app.";
        steps = [
            "Tap the browser menu button (⋮ in Chrome/Edge or ≡ in Samsung Internet) at the corner of the screen.",
            "Tap \"Add to Home screen\" or \"Install app\".",
            "Tap \"Install\" or \"Add\" to place the akoko-daily icon on your phone home screen."
        ];
    } else {
        if (installModalTitleEl) installModalTitleEl.textContent = "📲 Install akoko-daily on Desktop";
        if (installModalSubtitleEl) installModalSubtitleEl.textContent = "Save akoko-daily to your desktop/Start Menu for one-click launch.";
        steps = [
            "Click the Install icon (⊕ or monitor with arrow) on the right side of Chrome or Edge's address bar.",
            "Or open the browser menu (⋮ / ⋯) → \"Cast, save, and share\" → \"Install akoko-daily\".",
            "Click \"Install\" to add the shortcut to your desktop or app launcher."
        ];
    }

    installStepsListEl.innerHTML = "";
    steps.forEach(function(stepText) {
        const li = document.createElement("li");
        li.textContent = stepText;
        installStepsListEl.appendChild(li);
    });
    installModalEl.classList.remove("hidden");
}

function triggerAppInstall() {
    if (isAppMarkedInstalled()) {
        showToast("App is already installed on this device!");
        return;
    }
    if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then(function(choice) {
            if (choice && choice.outcome === "accepted") {
                setAppInstalledFlag(true);
                showToast("App installed!");
            }
        }).finally(function() {
            deferredInstallPrompt = null;
            syncInstallButtons();
        });
        return;
    }
    closeSidePanel();
    openInstallModal();
}

window.addEventListener("beforeinstallprompt", function(event) {
    event.preventDefault();
    deferredInstallPrompt = event;
    setAppInstalledFlag(false);
    syncInstallButtons();
});

window.addEventListener("appinstalled", function() {
    deferredInstallPrompt = null;
    setAppInstalledFlag(true);
    syncInstallButtons();
    closeInstallModal();
    showToast("App installed!");
});

if (installAppBtn) {
    installAppBtn.addEventListener("click", triggerAppInstall);
}
if (installModalCloseBtn) {
    installModalCloseBtn.addEventListener("click", closeInstallModal);
}
if (installModalEl) {
    installModalEl.addEventListener("click", function(event) {
        if (event.target === installModalEl) {
            closeInstallModal();
        }
    });
}
syncInstallButtons();

document.addEventListener("keydown", function(event) {
    if (event.key !== "Escape") return;
    if (installModalEl && !installModalEl.classList.contains("hidden")) {
        closeInstallModal();
        return;
    }
    const confirmOpen = document.getElementById("confirm-modal") && !document.getElementById("confirm-modal").classList.contains("hidden");
    if (confirmOpen) return;
    if (sidePanel && sidePanel.classList.contains("open")) {
        closeSidePanel();
        return;
    }
    const snoozeOpen = document.getElementById("snooze-modal") && !document.getElementById("snooze-modal").classList.contains("hidden");
    if (!snoozeOpen && editingActivity) {
        cancelEditSession();
        return;
    }
    if (!snoozeOpen && formColumnEl && formColumnEl.classList.contains("mobile-open")) {
        closeMobileForm();
    }
});

// --- FAVICON-TRIGGERED SIDE PANEL LOGIC ---
const sidePanel = document.getElementById("side-panel");
const sidePanelBackdrop = document.getElementById("side-panel-backdrop");
const faviconPanelBtn = document.getElementById("favicon-panel-btn");
const sidebarCloseBtn = document.getElementById("sidebar-close-btn");
const sidebarLinks = document.querySelectorAll(".sidebar-link");

function openSidePanel() {
    if (sidePanel) {
        sidePanel.classList.add("open");
        sidePanel.setAttribute("aria-hidden", "false");
    }
    if (sidePanelBackdrop) sidePanelBackdrop.classList.add("open");
}

function closeSidePanel() {
    if (sidePanel) {
        sidePanel.classList.remove("open");
        sidePanel.setAttribute("aria-hidden", "true");
    }
    if (sidePanelBackdrop) sidePanelBackdrop.classList.remove("open");
}

function toggleSidePanel() {
    if (sidePanel && sidePanel.classList.contains("open")) {
        closeSidePanel();
    } else {
        openSidePanel();
    }
}

if (faviconPanelBtn) faviconPanelBtn.addEventListener("click", toggleSidePanel);
if (sidebarCloseBtn) sidebarCloseBtn.addEventListener("click", closeSidePanel);
if (sidePanelBackdrop) sidePanelBackdrop.addEventListener("click", closeSidePanel);

sidebarLinks.forEach(function(link) {
    link.addEventListener("click", function() {
        sidebarLinks.forEach(l => l.classList.remove("active"));
        link.classList.add("active");
        closeSidePanel();
    });
});

// --- DARK MODE TOGGLE LOGIC ---
const panelThemeToggleBtn = document.getElementById("panel-theme-toggle");
const panelThemeIcon = document.getElementById("panel-theme-icon");
const panelThemeLabel = document.getElementById("panel-theme-label");
const body = document.body;

function syncThemeUI() {
    const isDark = body.classList.contains("dark-mode");
    if (panelThemeIcon) panelThemeIcon.textContent = isDark ? "☀️" : "🌙";
    if (panelThemeLabel) panelThemeLabel.textContent = isDark ? "Light Mode" : "Dark Mode";
}

function toggleTheme() {
    body.classList.toggle("dark-mode");
    localStorage.setItem("theme", body.classList.contains("dark-mode") ? "dark" : "light");
    syncThemeUI();
}

if (localStorage.getItem("theme") === "dark") {
    body.classList.add("dark-mode");
}
syncThemeUI();

if (panelThemeToggleBtn) panelThemeToggleBtn.addEventListener("click", toggleTheme);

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
        localStorage.setItem("akokoStreak", JSON.stringify({
            count: nextCount,
            lastDate: todayStr,
            prevCount: data.count || 0,
            prevLastDate: data.lastDate || ""
        }));
    } catch (e) {}
}

function revertTodayStreakIfNeeded() {
    const todayStr = getTodayDateString();
    const hasCompletedToday = myActivities.some(act =>
        act.isCompleted && (act.completedDate ? act.completedDate === todayStr : act.date === todayStr)
    );
    if (hasCompletedToday) return;

    const data = getStreakData();
    if (data.lastDate === todayStr) {
        try {
            localStorage.setItem("akokoStreak", JSON.stringify({
                count: typeof data.prevCount === "number" ? data.prevCount : 0,
                lastDate: typeof data.prevLastDate === "string" ? data.prevLastDate : ""
            }));
        } catch (e) {}
    }
}

// --- NOTIFICATION & 20-SECOND ALARM FUNCTIONS ---
const enableNotificationsBtn = document.getElementById("enable-notifications-btn");
const pushStatusTextEl = document.getElementById("push-status-text");

function getMissingPushConfigMessage() {
    if (!pushConfigState.loaded || pushConfigState.configured) return "";
    if (!pushConfigState.hasRedis && !pushConfigState.hasVapid) {
        return "In-app alerts active. Connect Upstash Redis & VAPID keys on Vercel for outside-app push.";
    }
    if (!pushConfigState.hasRedis) {
        return "In-app alerts active. Connect Upstash Redis on Vercel for outside-app push.";
    }
    return "In-app alerts active. Add VAPID keys on Vercel for outside-app push.";
}

function updatePushStatusUI() {
    if (!pushStatusTextEl) return;
    pushStatusTextEl.classList.remove("ready", "warn");

    if (!("Notification" in window)) {
        if (isIOSBrowser() && !isStandalonePWA()) {
            pushStatusTextEl.textContent = "📲 Add to Home Screen on iPhone for notifications.";
            pushStatusTextEl.classList.add("warn");
        } else {
            pushStatusTextEl.textContent = "Notifications are not supported in this browser.";
        }
        return;
    }
    if (window.location.protocol === "file:") {
        pushStatusTextEl.textContent = "Open via HTTPS to enable background push.";
        return;
    }
    if (!pushConfigState.loaded) {
        pushStatusTextEl.textContent = "Checking background push status...";
        return;
    }
    if (!pushConfigState.configured) {
        const missing = [];
        if (!pushConfigState.hasRedis) missing.push("Upstash Redis");
        if (!pushConfigState.hasVapid) missing.push("VAPID keys");
        pushStatusTextEl.textContent = `⚠️ Closed-app push off: add ${missing.join(" & ")} on Vercel (+ 1-min cron).`;
        pushStatusTextEl.classList.add("warn");
        return;
    }
    if (Notification.permission !== "granted") {
        pushStatusTextEl.textContent = "Tap Enable Notifications above for closed-app push.";
        return;
    }
    if (activePushSubscription) {
        pushStatusTextEl.textContent = "☁️ Closed-app push active (requires 1-min cron on Vercel URL).";
        pushStatusTextEl.classList.add("ready");
    } else {
        pushStatusTextEl.textContent = "Syncing push subscription...";
    }
}

function syncNotificationButton() {
    if (!enableNotificationsBtn) return;
    enableNotificationsBtn.classList.remove("enabled");

    if (!("Notification" in window)) {
        enableNotificationsBtn.textContent = (isIOSBrowser() && !isStandalonePWA())
            ? "📲 Add to Home Screen (iOS)"
            : "ℹ️ Notifications Unsupported";
        updatePushStatusUI();
        return;
    }
    if (window.location.protocol === "file:") {
        enableNotificationsBtn.textContent = "ℹ️ Open via HTTPS for Pop-ups";
        updatePushStatusUI();
        return;
    }
    if (Notification.permission === "granted") {
        enableNotificationsBtn.textContent = "✅ Notifications Enabled";
        enableNotificationsBtn.classList.add("enabled");
    } else if (Notification.permission === "denied") {
        enableNotificationsBtn.textContent = "🚫 Notifications Blocked";
    } else {
        enableNotificationsBtn.textContent = "🔔 Enable Notifications";
    }
    updatePushStatusUI();
}

function requestNotificationPermission() {
    if (!("Notification" in window)) {
        syncNotificationButton();
        return Promise.resolve("unsupported");
    }
    if (window.location.protocol === "file:" && Notification.permission !== "granted") {
        syncNotificationButton();
        return Promise.resolve(Notification.permission);
    }
    if (Notification.permission !== "default") {
        syncNotificationButton();
        return Promise.resolve(Notification.permission);
    }

    try {
        return Promise.resolve(Notification.requestPermission()).then(function(perm) {
            syncNotificationButton();
            if (perm === "granted" && typeof schedulePushSync === "function") {
                schedulePushSync();
            }
            return perm;
        }).catch(function(error) {
            console.log("Permission request failed:", error);
            syncNotificationButton();
            return "denied";
        });
    } catch (error) {
        console.log("Permission request failed:", error);
        syncNotificationButton();
        return Promise.resolve("denied");
    }
}

syncNotificationButton();

if (enableNotificationsBtn) {
    enableNotificationsBtn.addEventListener("click", function() {
        unlockAudio();
        if (!("Notification" in window)) {
            if (isIOSBrowser() && !isStandalonePWA()) {
                showToast("On iPhone: tap Share → Add to Home Screen, then open the installed app to enable notifications.");
            } else {
                showToast("Notifications require a supported browser (or iOS 16.4+ installed via Add to Home Screen).");
            }
            return;
        }
        if (window.location.protocol === "file:") {
            showToast("Open via HTTPS or localhost to enable notifications.");
            return;
        }
        if (Notification.permission === "denied") {
            showToast("Unblock notifications in your browser site settings.");
            return;
        }
        const wasGranted = Notification.permission === "granted";
        requestNotificationPermission().then(function(perm) {
            syncNotificationButton();
            if (perm === "granted") {
                syncPushRemindersNow(true).then(function(sub) {
                    const missingMsg = getMissingPushConfigMessage();
                    if (wasGranted) {
                        if (sub && pushConfigState.configured) {
                            sendTestServerPush(sub).then(function(sent) {
                                if (sent) {
                                    showToast("Background push test sent!");
                                } else {
                                    showDesktopNotification("🔔 akoko-daily", "Notifications are active on this device!", "akoko-test-notify");
                                    showToast("Notifications & alarm sound ready!");
                                }
                            });
                        } else {
                            showDesktopNotification("🔔 akoko-daily", "Notifications are active on this device!", "akoko-test-notify");
                            showToast(missingMsg || "Notifications & alarm sound ready!");
                        }
                    } else {
                        showToast(
                            sub && pushConfigState.configured
                                ? "Background push notifications enabled!"
                                : (missingMsg || "Notifications & alarm sound ready!")
                        );
                    }
                });
                checkForNotifications();
            } else {
                showToast("Notification permission was not granted.");
            }
        });
    });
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
    const statusEls = document.querySelectorAll("#due-modals-container .alarm-status");
    const stopBtns = document.querySelectorAll("#due-modals-container .stop-alarm-btn");

    statusEls.forEach(function(statusEl) {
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
    });

    stopBtns.forEach(function(stopBtn) {
        if (isAlarmRinging && !isTestingAlarm) {
            stopBtn.classList.remove("hidden");
        } else {
            stopBtn.classList.add("hidden");
        }
    });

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
    if ("vibrate" in navigator) {
        try { navigator.vibrate(0); } catch (e) {}
    }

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
    if ("vibrate" in navigator) {
        try { navigator.vibrate([250, 150, 250, 150, 250]); } catch (e) {}
    }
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

if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").then(function(reg) {
        swRegistration = reg;
    }).catch(function(error) {
        console.log("Service Worker registration skipped:", error);
    });
}

function getDeviceId() {
    const STORAGE_KEY = "akokoDeviceId";
    let existing = "";
    try {
        existing = localStorage.getItem(STORAGE_KEY) || "";
    } catch (e) {}
    if (/^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
        return existing;
    }
    let generated = "";
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        generated = window.crypto.randomUUID();
    } else {
        generated = "akoko-" + Math.random().toString(36).slice(2) + "-" + Date.now().toString(36);
    }
    try {
        localStorage.setItem(STORAGE_KEY, generated);
    } catch (e) {}
    return generated;
}

function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

function getActivityKey(activity) {
    if (!activity) return "";
    const dueDateStr = getEffectiveEndDate(activity);
    const offset = activity.reminderMinutes || 0;
    return `${dueDateStr}|${activity.time}|${offset}|${activity.name}`;
}

function getReminderTag(activity) {
    const offset = activity.reminderMinutes || 0;
    const dueDateStr = getEffectiveEndDate(activity);
    return `akoko-${dueDateStr}-${activity.time}-${offset}-${activity.name}`;
}

function buildPushReminders() {
    const reminders = [];
    myActivities.forEach(function(activity) {
        if (activity.isCompleted || activity.notified || !activity.time) return;
        const dueDt = getActivityDateTime(activity);
        if (!dueDt) return;

        const offset = activity.reminderMinutes || 0;
        const triggerAt = dueDt.getTime() - offset * 60000;
        const dueDateStr = getEffectiveEndDate(activity);
        const id = getActivityKey(activity);
        const title = offset > 0
            ? `⏰ Upcoming in ${offset} min: ${activity.name}`
            : `⏰ Reminder: ${activity.name}`;
        const body = (activity.description && activity.description.trim())
            ? activity.description.trim()
            : `Due ${dueDateStr} at ${activity.time}`;

        reminders.push({
            id,
            uid: activity.uid || "",
            activityKey: id,
            title,
            body,
            tag: getReminderTag(activity),
            hasIncompleteChecklist: hasIncompleteChecklist(activity),
            triggerAt,
            dueAt: dueDt.getTime()
        });
    });
    return reminders;
}

function fetchPushConfig(force = false) {
    if (pushConfigState.loaded && !force) {
        return Promise.resolve(pushConfigState);
    }
    if (window.location.protocol === "file:") {
        pushConfigState.loaded = true;
        return Promise.resolve(pushConfigState);
    }
    return fetch("/api/push-config", { cache: "no-store" })
        .then(function(res) {
            if (!res.ok) throw new Error("push-config HTTP " + res.status);
            return res.json();
        })
        .then(function(data) {
            pushConfigState.loaded = true;
            pushConfigState.configured = Boolean(data && data.configured);
            pushConfigState.hasVapid = Boolean(data && data.hasVapid);
            pushConfigState.hasRedis = Boolean(data && data.hasRedis);
            pushConfigState.publicKey = (data && data.publicKey) || "";
            updatePushStatusUI();
            return pushConfigState;
        })
        .catch(function() {
            updatePushStatusUI();
            return pushConfigState;
        });
}

function ensurePushSubscription(forceResubscribe = false, forceConfigRefresh = false) {
    if (
        window.location.protocol === "file:" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window) ||
        Notification.permission !== "granted"
    ) {
        return fetchPushConfig(forceConfigRefresh).then(function() {
            return null;
        });
    }

    return fetchPushConfig(forceConfigRefresh).then(function(cfg) {
        if (!cfg.configured || !cfg.publicKey) {
            updatePushStatusUI();
            return null;
        }
        return navigator.serviceWorker.ready.then(function(reg) {
            swRegistration = reg;
            return reg.pushManager.getSubscription().then(function(existingSub) {
                if (existingSub && !forceResubscribe) {
                    activePushSubscription = existingSub;
                    updatePushStatusUI();
                    return existingSub;
                }
                const unsubPromise = (existingSub && forceResubscribe)
                    ? existingSub.unsubscribe().catch(function() {})
                    : Promise.resolve();
                return unsubPromise.then(function() {
                    return reg.pushManager.subscribe({
                        userVisibleOnly: true,
                        applicationServerKey: urlBase64ToUint8Array(cfg.publicKey)
                    }).then(function(newSub) {
                        activePushSubscription = newSub;
                        updatePushStatusUI();
                        return newSub;
                    });
                });
            });
        });
    }).catch(function(error) {
        console.log("Push subscription skipped:", error);
        updatePushStatusUI();
        return null;
    });
}

function syncPushRemindersNow(forceConfigRefresh = false) {
    return ensurePushSubscription(false, forceConfigRefresh).then(function(sub) {
        if (!sub) return null;
        return fetch("/api/push-sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                deviceId: getDeviceId(),
                subscription: sub.toJSON(),
                reminders: buildPushReminders()
            })
        }).then(function(res) {
            if (res.status === 410 || res.status === 400) {
                activePushSubscription = null;
            }
            return sub;
        }).catch(function() {
            return sub;
        });
    });
}

function schedulePushSync() {
    if (pushSyncTimer) {
        clearTimeout(pushSyncTimer);
    }
    pushSyncTimer = setTimeout(function() {
        pushSyncTimer = null;
        syncPushRemindersNow();
    }, 450);
}

function sendTestServerPush(sub) {
    if (!sub) return Promise.resolve(false);
    return fetch("/api/push-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON() })
    }).then(function(res) {
        if (res.status === 410) {
            return ensurePushSubscription(true).then(function(freshSub) {
                if (!freshSub) return false;
                return fetch("/api/push-test", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ subscription: freshSub.toJSON() })
                }).then(function(retryRes) {
                    return retryRes.ok;
                });
            });
        }
        return res.ok;
    }).catch(function() {
        return false;
    });
}

const NOTIFY_AUTO_CLOSE_MS = 90000;
const TEST_NOTIFY_AUTO_CLOSE_MS = 12000;

function buildNotificationActions(allowDone) {
    const actions = [
        { action: "snooze-5", title: "⏰ +5m" }
    ];
    if (allowDone) {
        actions.push({ action: "done", title: "✅ Done" });
    }
    actions.push({ action: "cancel", title: "✖ Cancel" });
    actions.push({ action: "snooze-10", title: "⏰ +10m" });

    const maxActions = (typeof Notification !== "undefined" && typeof Notification.maxActions === "number" && Notification.maxActions > 0)
        ? Notification.maxActions
        : actions.length;
    return actions.slice(0, maxActions);
}

function closeDesktopNotificationsByTag(tag) {
    if (!tag || !("serviceWorker" in navigator) || window.location.protocol === "file:") return;
    const regPromise = (swRegistration && swRegistration.active)
        ? Promise.resolve(swRegistration)
        : navigator.serviceWorker.ready;
    regPromise.then(function(reg) {
        return reg.getNotifications({ tag: tag }).then(function(list) {
            list.forEach(function(n) { n.close(); });
        });
    }).catch(function() {});
}

function showWindowNotificationFallback(title, options) {
    const { actions, data, ...safeOptions } = options || {};
    const autoCloseMs = options && options.tag === "akoko-test-notify"
        ? TEST_NOTIFY_AUTO_CLOSE_MS
        : NOTIFY_AUTO_CLOSE_MS;
    try {
        const notification = new Notification(title, safeOptions);
        notification.onclick = function() {
            window.focus();
            notification.close();
        };
        setTimeout(function() {
            try { notification.close(); } catch (e) {}
        }, autoCloseMs);
    } catch (error) {
        try {
            const fallback = new Notification(title, {
                body: safeOptions.body
            });
            fallback.onclick = function() {
                window.focus();
                fallback.close();
            };
            setTimeout(function() {
                try { fallback.close(); } catch (e) {}
            }, autoCloseMs);
        } catch (fallbackError) {
            console.log("Notification failed:", fallbackError);
        }
    }
}

function showDesktopNotification(title, body, tag, extraData = {}) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;

    const options = {
        body: body || "It's time for this activity!",
        icon: "icon-192.png",
        badge: "icon-192.png",
        vibrate: [250, 150, 250],
        requireInteraction: true,
        data: {
            url: "./",
            deviceId: getDeviceId(),
            uid: extraData.uid || "",
            reminderId: extraData.activityKey || tag || "",
            activityKey: extraData.activityKey || "",
            tag: tag || ""
        }
    };
    if (tag) {
        options.tag = tag;
        options.renotify = true;
    }
    if (extraData && extraData.withActions) {
        options.actions = buildNotificationActions(!extraData.hasIncompleteChecklist);
    }

    const autoCloseMs = tag === "akoko-test-notify" ? TEST_NOTIFY_AUTO_CLOSE_MS : NOTIFY_AUTO_CLOSE_MS;

    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
        const regPromise = (swRegistration && swRegistration.active)
            ? Promise.resolve(swRegistration)
            : navigator.serviceWorker.ready;

        regPromise.then(function(reg) {
            swRegistration = reg;
            return reg.showNotification(title, options).then(function() {
                setTimeout(function() {
                    reg.getNotifications(tag ? { tag: tag } : undefined).then(function(list) {
                        list.forEach(function(n) { n.close(); });
                    }).catch(function() {});
                }, autoCloseMs);
            });
        }).catch(function() {
            showWindowNotificationFallback(title, options);
        });
    } else {
        showWindowNotificationFallback(title, options);
    }
}

function sendNotification(title, body, activity) {
    const tag = activity ? getReminderTag(activity) : undefined;
    showDesktopNotification(title, body, tag, activity ? {
        withActions: true,
        uid: activity.uid || "",
        activityKey: getActivityKey(activity),
        hasIncompleteChecklist: hasIncompleteChecklist(activity)
    } : {});
}

function getNotifyHintMessage() {
    if (window.location.protocol === "file:") {
        return "Windows pop-ups are blocked on file:// pages. Open via http://localhost or HTTPS.";
    }
    if ("Notification" in window && Notification.permission === "denied") {
        return "Windows pop-ups are blocked. Allow Notifications in your browser site settings & Windows Settings.";
    }
    if ("Notification" in window && Notification.permission !== "granted") {
        return "Allow notifications in your browser to also get Windows pop-out banners.";
    }
    return "";
}

function renderDueModalCards() {
    const modalOverlay = document.getElementById("snooze-modal");
    const container = document.getElementById("due-modals-container");
    if (!modalOverlay || !container) return;

    activeDueActivities = activeDueActivities.filter(act => myActivities.includes(act) && !act.isCompleted);
    if (activeDueActivities.length === 0) {
        stopAlarm(false);
        container.innerHTML = "";
        modalOverlay.classList.add("hidden");
        return;
    }

    const now = new Date();
    const hintText = getNotifyHintMessage();
    container.innerHTML = "";

    activeDueActivities.forEach(function(activity) {
        const card = document.createElement("div");
        card.className = "modal-content";

        const offset = activity.reminderMinutes || 0;
        const dueDt = getActivityDateTime(activity);
        const isEarly = offset > 0 && dueDt && now < dueDt;

        const titleEl = document.createElement("h3");
        titleEl.textContent = isEarly
            ? `⏰ Upcoming in ${offset} min: ${activity.name}`
            : `⏰ Time for: ${activity.name}`;

        const descEl = document.createElement("p");
        descEl.textContent = activity.description || "No description provided.";

        const alarmStatusEl = document.createElement("p");
        alarmStatusEl.className = "alarm-status hidden";

        const hintEl = document.createElement("p");
        hintEl.className = "modal-notify-hint" + (hintText ? "" : " hidden");
        hintEl.textContent = hintText;

        const buttonsEl = document.createElement("div");
        buttonsEl.className = "modal-buttons";

        const stopBtn = document.createElement("button");
        stopBtn.type = "button";
        stopBtn.className = "stop-alarm-btn hidden";
        stopBtn.textContent = "🔕 Stop Alarm";
        stopBtn.addEventListener("click", function() {
            stopAlarm(false);
        });

        const snooze5Btn = document.createElement("button");
        snooze5Btn.type = "button";
        snooze5Btn.className = "snooze-btn";
        snooze5Btn.textContent = "Snooze 5 min";
        snooze5Btn.addEventListener("click", function() {
            snoozeActivity(5, activity);
        });

        const snooze10Btn = document.createElement("button");
        snooze10Btn.type = "button";
        snooze10Btn.className = "snooze-btn";
        snooze10Btn.textContent = "Snooze 10 min";
        snooze10Btn.addEventListener("click", function() {
            snoozeActivity(10, activity);
        });

        const doneBtn = document.createElement("button");
        doneBtn.type = "button";
        doneBtn.className = "done-btn-modal";
        doneBtn.textContent = "Mark as Done";
        if (hasIncompleteChecklist(activity)) {
            doneBtn.disabled = true;
            doneBtn.title = "Complete all checklist items first";
        }
        doneBtn.addEventListener("click", function() {
            markActivityDone(activity);
        });

        const dismissBtn = document.createElement("button");
        dismissBtn.type = "button";
        dismissBtn.className = "dismiss-btn-modal";
        dismissBtn.textContent = "Cancel";
        dismissBtn.addEventListener("click", function() {
            removeDueActivity(activity);
        });

        buttonsEl.appendChild(stopBtn);
        buttonsEl.appendChild(snooze5Btn);
        buttonsEl.appendChild(snooze10Btn);
        buttonsEl.appendChild(doneBtn);
        buttonsEl.appendChild(dismissBtn);

        card.appendChild(titleEl);
        card.appendChild(descEl);
        card.appendChild(alarmStatusEl);
        card.appendChild(hintEl);
        card.appendChild(buttonsEl);
        container.appendChild(card);
    });

    modalOverlay.classList.remove("hidden");
    updateAlarmUI("");
}

function removeDueActivity(activity) {
    if (activity) {
        dueModalShownAt.delete(activity);
        closeDesktopNotificationsByTag(getReminderTag(activity));
    }
    const idx = activeDueActivities.indexOf(activity);
    if (idx !== -1) {
        activeDueActivities.splice(idx, 1);
    }
    renderDueModalCards();
}

function advanceDateByRepeat(dateObj, repeat, anchorDay) {
    if (repeat === "Daily") {
        dateObj.setDate(dateObj.getDate() + 1);
    } else if (repeat === "Weekly") {
        dateObj.setDate(dateObj.getDate() + 7);
    } else if (repeat === "Monthly") {
        const targetMonth = dateObj.getMonth() + 1;
        dateObj.setDate(1);
        dateObj.setMonth(targetMonth);
        const daysInTargetMonth = new Date(dateObj.getFullYear(), dateObj.getMonth() + 1, 0).getDate();
        dateObj.setDate(Math.min(anchorDay, daysInTargetMonth));
    }
}

function rollOverRecurringActivities(now = new Date()) {
    const todayString = formatDateString(now);
    const currentTime24 = getCurrentTime24(now);
    let didRollOver = false;
    const duplicatesToRemove = new Set();

    myActivities.forEach(function(activity) {
        const repeat = activity.repeat || "None";
        const effectiveEnd = getEffectiveEndDate(activity);
        const hasChecklist = Array.isArray(activity.subtasks) && activity.subtasks.length > 0;
        if (activity.isCompleted || repeat === "None" || !activity.date || effectiveEnd >= todayString || hasChecklist) {
            return;
        }

        const sourceDate = activity.baseDate || activity.date;
        const sourceEndDate = activity.baseEndDate || (activity.endDate && activity.endDate > activity.date ? activity.endDate : "");
        const spanDays = sourceEndDate ? Math.max(0, getDateSpanDays(sourceDate, sourceEndDate)) : 0;
        const sourceTime = activity.baseTime || activity.time;
        const sourceReminder = typeof activity.baseReminderMinutes === "number"
            ? activity.baseReminderMinutes
            : (activity.reminderMinutes || 0);

        const parts = sourceDate.split('-').map(Number);
        if (parts.length !== 3 || parts.some(isNaN)) return;
        const [y, m, d] = parts;
        const currentDateObj = new Date(y, m - 1, d);

        let steps = 0;
        let nextDateString = sourceDate;
        let nextEndDateString = spanDays > 0 ? addDaysToDateString(nextDateString, spanDays) : nextDateString;
        while (steps < 1000 && nextEndDateString < todayString) {
            advanceDateByRepeat(currentDateObj, repeat, d);
            nextDateString = formatDateString(currentDateObj);
            nextEndDateString = spanDays > 0 ? addDaysToDateString(nextDateString, spanDays) : nextDateString;
            steps++;
        }

        if (nextDateString !== activity.date || activity.baseTime) {
            const hasExistingOccurrence = myActivities.some(function(other) {
                return other !== activity &&
                    !duplicatesToRemove.has(other) &&
                    !other.isCompleted &&
                    other.name === activity.name &&
                    other.date === nextDateString &&
                    other.time === sourceTime &&
                    (other.repeat || "None") === repeat;
            });

            if (hasExistingOccurrence) {
                duplicatesToRemove.add(activity);
                didRollOver = true;
                return;
            }

            activity.date = nextDateString;
            if (spanDays > 0) {
                activity.endDate = addDaysToDateString(nextDateString, spanDays);
            } else {
                delete activity.endDate;
            }
            activity.time = sourceTime;
            activity.reminderMinutes = sourceReminder;
            delete activity.baseDate;
            delete activity.baseEndDate;
            delete activity.baseTime;
            delete activity.baseReminderMinutes;
            if (Array.isArray(activity.subtasks)) {
                activity.subtasks.forEach(function(s) { s.done = false; });
            }
            const activityTime24 = activity.time ? convertTo24Hour(activity.time) : "";
            const rolledEndDate = getEffectiveEndDate(activity);
            activity.notified = rolledEndDate === todayString && Boolean(activityTime24 && activityTime24 < currentTime24);
            didRollOver = true;
        }
    });

    if (duplicatesToRemove.size > 0) {
        myActivities = myActivities.filter(act => !duplicatesToRemove.has(act));
        if (editingActivity && duplicatesToRemove.has(editingActivity)) {
            resetEditState(true);
        }
    }

    if (didRollOver) {
        saveActivities();
    }
    return didRollOver;
}

function hasIncompleteChecklist(activity) {
    return Boolean(
        activity &&
        Array.isArray(activity.subtasks) &&
        activity.subtasks.length > 0 &&
        activity.subtasks.some(s => !s.done)
    );
}

// Shared helper to complete single or recurring activities
function completeActivity(activity, customToastMessage = "") {
    if (hasIncompleteChecklist(activity)) {
        showToast("Complete all checklist steps before marking this activity as done!");
        return;
    }
    const repeat = activity.repeat || "None";
    const now = new Date();
    const todayString = formatDateString(now);
    activity.isCompleted = true;
    activity.completedDate = todayString;
    recordStreakCompletion();

    if (repeat !== "None") {
        const baseDate = activity.baseDate || activity.date;
        const baseEndDate = activity.baseEndDate || (activity.endDate && activity.endDate > activity.date ? activity.endDate : "");
        const spanDays = baseEndDate ? Math.max(0, getDateSpanDays(baseDate, baseEndDate)) : 0;
        const baseTime = activity.baseTime || activity.time;
        const baseReminder = typeof activity.baseReminderMinutes === "number"
            ? activity.baseReminderMinutes
            : (activity.reminderMinutes || 0);
        const [y, m, d] = baseDate.split('-').map(Number);
        const currentDateObj = new Date(y, m - 1, d);
        const currentTime24 = getCurrentTime24(now);
        const activityTime24 = baseTime ? convertTo24Hour(baseTime) : "";

        let steps = 0;
        let nextDateString = "";
        let nextEndDateString = "";
        do {
            advanceDateByRepeat(currentDateObj, repeat, d);
            nextDateString = formatDateString(currentDateObj);
            nextEndDateString = spanDays > 0 ? addDaysToDateString(nextDateString, spanDays) : nextDateString;
            steps++;
        } while (
            steps < 1000 &&
            (nextEndDateString < todayString || (nextEndDateString === todayString && activityTime24 && activityTime24 < currentTime24))
        );

        const nextActivity = {
            uid: generateActivityUid(),
            name: activity.name,
            date: nextDateString,
            time: baseTime,
            category: activity.category || "Personal",
            priority: activity.priority,
            description: activity.description,
            repeat: activity.repeat,
            reminderMinutes: baseReminder,
            subtasks: Array.isArray(activity.subtasks)
                ? activity.subtasks.map(s => ({ text: s.text, done: false }))
                : [],
            isCompleted: false,
            notified: false
        };
        if (spanDays > 0) {
            nextActivity.endDate = addDaysToDateString(nextDateString, spanDays);
        }
        myActivities.push(nextActivity);
        showToast(
            customToastMessage
                ? `${customToastMessage} Next scheduled for ${nextDateString}.`
                : "Done! Next occurrence scheduled for " + nextDateString
        );
    } else {
        showToast(customToastMessage || "Activity marked as done!");
    }

    if (editingActivity === activity) {
        resetEditState(true);
    }

    saveActivities();
    removeDueActivity(activity);
    redrawAll();
}

function startReopenActivity(activity) {
    populateFormForEdit(activity, false, true);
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
    if (hasIncompleteChecklist(activity)) {
        showToast("Complete all checklist steps before marking this activity as done!");
        return;
    }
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

function markActivityDone(targetActivity) {
    stopAlarm(false);
    const activity = targetActivity || activeDueActivities[0];
    if (activity) {
        confirmDoneActivity(activity, function() {
            removeDueActivity(activity);
        });
    }
}

function snoozeActivity(minutes, targetActivity, baseTimeMs = Date.now()) {
    const activity = targetActivity || activeDueActivities[0];
    if (!activity) return;
    const mins = parseInt(minutes, 10);
    if (!Number.isFinite(mins) || mins < 1) {
        showToast("Please enter a valid number of minutes!");
        return;
    }

    stopAlarm(false);
    if ((activity.repeat || "None") !== "None") {
        if (!activity.baseDate) activity.baseDate = activity.date;
        if (activity.endDate && !activity.baseEndDate) activity.baseEndDate = activity.endDate;
        if (!activity.baseTime) activity.baseTime = activity.time;
        if (typeof activity.baseReminderMinutes !== "number") {
            activity.baseReminderMinutes = activity.reminderMinutes || 0;
        }
    }

    const startMs = Number.isFinite(baseTimeMs) ? baseTimeMs : Date.now();
    const snoozeUntil = new Date(startMs + mins * 60000);
    
    const newHours = snoozeUntil.getHours().toString().padStart(2, '0');
    const newMinutes = snoozeUntil.getMinutes().toString().padStart(2, '0');
    const newTime24 = newHours + ':' + newMinutes;
    const newTime12 = convertTo12Hour(newTime24);
    const snoozeDate = formatDateString(snoozeUntil);
    
    if (activity.endDate && activity.endDate > activity.date) {
        if (snoozeDate >= activity.date) {
            activity.endDate = snoozeDate;
        } else {
            activity.date = snoozeDate;
            delete activity.endDate;
        }
    } else {
        activity.date = snoozeDate;
        delete activity.endDate;
    }
    activity.time = newTime12;
    activity.reminderMinutes = 0;
    activity.notified = false; 
    
    saveActivities();
    removeDueActivity(activity);
    redrawAll();
    showToast("Snoozed for " + mins + " minutes!");
}

function getActivityDateTime(activity) {
    if (!activity || !activity.date) return null;
    const dueDateStr = getEffectiveEndDate(activity);
    const parts = dueDateStr.split('-').map(Number);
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

    const prevDate = lastCheckedMinute ? lastCheckedMinute.split(" ")[0] : "";
    if (prevDate && prevDate !== todayString) {
        rollOverRecurringActivities(now);
    }

    if (lastCheckedMinute && currentMinuteKey !== lastCheckedMinute) {
        lastCheckedMinute = currentMinuteKey;
        redrawAll();
    } else {
        lastCheckedMinute = currentMinuteKey;
    }

    const nowMs = now.getTime();
    const DUE_MODAL_GRACE_AFTER_DUE_MS = 60000;
    const DUE_MODAL_MIN_DISPLAY_MS = 30000;
    const expiredModalActivities = activeDueActivities.filter(function(act) {
        const dueDt = getActivityDateTime(act);
        if (!dueDt) return false;
        const shownAt = dueModalShownAt.get(act) || nowMs;
        return nowMs > dueDt.getTime() + DUE_MODAL_GRACE_AFTER_DUE_MS &&
            (nowMs - shownAt) >= DUE_MODAL_MIN_DISPLAY_MS;
    });
    if (expiredModalActivities.length > 0) {
        expiredModalActivities.forEach(function(act) {
            dueModalShownAt.delete(act);
            const idx = activeDueActivities.indexOf(act);
            if (idx !== -1) activeDueActivities.splice(idx, 1);
        });
        renderDueModalCards();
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
        const dueDateString = getEffectiveEndDate(activity);

        const dueTodayOrTriggeredToday =
            triggerDateString === todayString ||
            (dueDateString === todayString && dueDt.getTime() >= startOfTodayMs);

        if (dueTodayOrTriggeredToday && now.getTime() >= triggerMs) {
            const offset = activity.reminderMinutes || 0;
            const prefix = offset > 0 && now.getTime() < dueDt.getTime()
                ? `⏰ Upcoming in ${offset} min: `
                : "⏰ Reminder: ";
            sendNotification(prefix + activity.name, activity.description, activity);
            activity.notified = true;
            didNotify = true;
            if (!activeDueActivities.includes(activity)) {
                activeDueActivities.push(activity);
                dueModalShownAt.set(activity, nowMs);
            }
        }
    });

    if (didNotify) {
        saveActivities();
        renderDueModalCards();
        startAlarm(false);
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
    const dueDate = getEffectiveEndDate(activity);
    const hasChecklist = Array.isArray(activity.subtasks) && activity.subtasks.length > 0;
    const hasDuration = Boolean(activity.endDate && activity.endDate > activity.date);

    if (hasChecklist) {
        if (hasDuration && dueDate < todayString) return true;
        return false;
    }

    if (dueDate < todayString) return true;
    if (dueDate > todayString) return false;
    if (!activity.time) return false;
    return convertTo24Hour(activity.time) < getCurrentTime24(now);
}

function isActivityToday(activity, now = new Date()) {
    if (!activity || activity.isCompleted) return false;
    const todayString = formatDateString(now);
    const dueDate = getEffectiveEndDate(activity);
    const hasChecklist = Array.isArray(activity.subtasks) && activity.subtasks.length > 0;
    if (hasChecklist) {
        return !isActivityOverdue(activity, now) && activity.date <= todayString;
    }
    return !isActivityOverdue(activity, now) && activity.date <= todayString && todayString <= dueDate;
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
const smartContextBadgeEl = document.getElementById("smart-context-badge");
const smartSortToggleBtn = document.getElementById("smart-sort-toggle-btn");
const smartCollapseBtn = document.getElementById("smart-collapse-btn");
const smartScheduleBodyEl = document.getElementById("smart-schedule-body");
const smartScheduleListEl = document.getElementById("smart-schedule-list");
let isSmartPanelCollapsed = localStorage.getItem("akokoSmartCollapsed") === "true";

function getTimeOfDayContextForHour(hour) {
    if (hour >= 8 && hour < 17) {
        return {
            id: "work-school",
            label: "💼 Work & School Hours (8 AM–5 PM)",
            shortLabel: "Work & School hours",
            bonusCategories: ["Work", "School"],
            bonus: 25,
            reasonText: "💼 Work & School Window"
        };
    }
    if (hour >= 17 && hour < 21) {
        return {
            id: "personal-health",
            label: "🌿 Personal & Health Hours (5 PM–9 PM)",
            shortLabel: "Personal & Health hours",
            bonusCategories: ["Personal", "Health"],
            bonus: 25,
            reasonText: "🌿 Personal & Health Window"
        };
    }
    if (hour >= 21 || hour < 6) {
        return {
            id: "night-relax",
            label: "🌙 Relax Hours (9 PM–6 AM)",
            shortLabel: "Relax hours",
            bonusCategories: ["Personal"],
            bonus: 25,
            reasonText: "🌙 Personal (Relax) Window"
        };
    }
    return {
        id: "morning-prep",
        label: "🌅 Morning Window (6 AM–8 AM)",
        shortLabel: "Morning hours",
        bonusCategories: [],
        bonus: 0,
        reasonText: ""
    };
}

function getTimeOfDayContext(now = new Date()) {
    return getTimeOfDayContextForHour(now.getHours());
}

function computeSmartScore(activity, now = new Date()) {
    let score = 0;
    const reasons = [];
    const overdue = isActivityOverdue(activity, now);
    const today = isActivityToday(activity, now);
    const todayString = formatDateString(now);
    const dueDt = getActivityDateTime(activity);

    // 1. Urgency
    if (overdue) {
        score += 50;
        reasons.push({ text: "🔥 Overdue", type: "urgency" });
    } else if (today) {
        score += 20;
        const isOngoingChecklist = Array.isArray(activity.subtasks) && activity.subtasks.length > 0 && activity.date < todayString;
        reasons.push({ text: isOngoingChecklist ? "📋 Active Checklist" : "📅 Due Today", type: "urgency" });
        if (activity.time && dueDt) {
            const diffMs = dueDt.getTime() - now.getTime();
            if (diffMs >= 0 && diffMs <= 2 * 60 * 60 * 1000) {
                score += 10;
                reasons.push({ text: "⏰ Coming up soon", type: "urgency" });
            }
        }
    }

    // 2. Priority
    const priority = activity.priority || "Medium";
    if (priority === "High") {
        score += 30;
        reasons.push({ text: "🔴 High Priority", type: "priority" });
    } else if (priority === "Medium") {
        score += 15;
        reasons.push({ text: "🟡 Medium Priority", type: "priority" });
    } else {
        score += 5;
        reasons.push({ text: "🟢 Low Priority", type: "priority" });
    }

    // 3. Time-of-Day Context (category window + scheduled activity time correlation)
    const ctx = getTimeOfDayContext(now);
    const category = activity.category || "Personal";
    if (ctx.bonus > 0 && ctx.bonusCategories.includes(category)) {
        score += ctx.bonus;
        reasons.push({ text: ctx.reasonText, type: "context" });
    }

    let fitsCurrentTime = false;
    if (activity.time) {
        const schedHour = parseInt(convertTo24Hour(activity.time).split(":")[0], 10);
        if (Number.isFinite(schedHour)) {
            const schedCtx = getTimeOfDayContextForHour(schedHour);
            const withinTwoHours = Boolean(dueDt && Math.abs(now.getTime() - dueDt.getTime()) <= 2 * 60 * 60 * 1000);
            if (schedCtx.id === ctx.id) {
                score += 25;
                fitsCurrentTime = true;
                reasons.push({ text: "🕒 Fits Current Time of Day", type: "context" });
            } else if (withinTwoHours) {
                fitsCurrentTime = true;
                if (dueDt.getTime() <= now.getTime()) {
                    score -= 20;
                    reasons.push({ text: `🕰️ Set for ${schedCtx.shortLabel}`, type: "offhours" });
                } else {
                    reasons.push({ text: "⏰ Coming up next", type: "urgency" });
                }
            } else if (dueDt && dueDt.getTime() <= now.getTime()) {
                const hoursPast = (now.getTime() - dueDt.getTime()) / (60 * 60 * 1000);
                const penalty = hoursPast > 4 ? 50 : 20;
                score -= penalty;
                reasons.push({ text: `🕰️ Set for ${schedCtx.shortLabel}`, type: "offhours" });
            } else if (activity.date <= todayString) {
                score -= 15;
                reasons.push({ text: `🕰️ Scheduled for ${schedCtx.shortLabel}`, type: "offhours" });
            }
        }
    } else {
        fitsCurrentTime = ctx.bonusCategories.includes(category) || ctx.id === "morning-prep";
    }

    return { score, reasons, overdue, today, fitsCurrentTime };
}

function syncSmartPanelUI() {
    if (smartScheduleBodyEl) {
        smartScheduleBodyEl.classList.toggle("collapsed", isSmartPanelCollapsed);
    }
    if (smartCollapseBtn) {
        smartCollapseBtn.textContent = isSmartPanelCollapsed ? "Show" : "Hide";
        smartCollapseBtn.setAttribute("aria-expanded", String(!isSmartPanelCollapsed));
    }
    if (smartSortToggleBtn && sortSelect) {
        const isSmartSort = sortSelect.value === "smart";
        smartSortToggleBtn.classList.toggle("active", isSmartSort);
        smartSortToggleBtn.textContent = isSmartSort ? "⚡ Smart Sort: ON" : "⚡ Smart Sort";
    }
}

function focusActivityCardByUid(uid) {
    if (!uid) return;
    const escapedUid = (window.CSS && typeof window.CSS.escape === "function")
        ? window.CSS.escape(uid)
        : uid.replace(/"/g, '\\"');
    const card = document.querySelector(`.activity-card[data-uid="${escapedUid}"]`);
    if (!card) {
        showToast("Card is currently hidden by search/filters.");
        return;
    }
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("smart-highlight");
    setTimeout(function() {
        card.classList.remove("smart-highlight");
    }, 1800);
}

function renderSmartSchedule(now = new Date()) {
    const ctx = getTimeOfDayContext(now);
    if (smartContextBadgeEl) {
        smartContextBadgeEl.textContent = ctx.label;
    }
    syncSmartPanelUI();
    if (!smartScheduleListEl) return;

    smartScheduleListEl.innerHTML = "";
    const priorityRank = { High: 0, Medium: 1, Low: 2 };
    const activeActivities = myActivities.filter(act => !act.isCompleted);
    const ranked = activeActivities
        .map(act => ({ activity: act, evalData: computeSmartScore(act, now) }))
        .filter(entry => entry.evalData.fitsCurrentTime)
        .sort(function(a, b) {
            if (b.evalData.score !== a.evalData.score) {
                return b.evalData.score - a.evalData.score;
            }
            const endA = getEffectiveEndDate(a.activity);
            const endB = getEffectiveEndDate(b.activity);
            if (endA !== endB) return endA < endB ? -1 : 1;
            const timeA = convertTo24Hour(a.activity.time);
            const timeB = convertTo24Hour(b.activity.time);
            if (timeA !== timeB) return timeA < timeB ? -1 : 1;
            return (priorityRank[a.activity.priority] ?? 3) - (priorityRank[b.activity.priority] ?? 3);
        });

    if (ranked.length === 0) {
        const emptyLi = document.createElement("li");
        emptyLi.className = "smart-empty-state";
        emptyLi.textContent = activeActivities.length === 0
            ? "All caught up! Add an activity to see smart priority recommendations."
            : `No tasks scheduled for ${ctx.label}. Earlier or off-hours tasks remain in Overdue / Today below.`;
        smartScheduleListEl.appendChild(emptyLi);
        return;
    }

    const rankLabels = ["#1 Do Now", "#2 Next", "#3 Up Next"];
    ranked.slice(0, 3).forEach(function(entry, idx) {
        const act = entry.activity;
        const evalData = entry.evalData;

        const li = document.createElement("li");
        li.className = "smart-item";

        const topRow = document.createElement("div");
        topRow.className = "smart-item-top";

        const rankTitle = document.createElement("div");
        rankTitle.className = "smart-rank-title";

        const rankBadge = document.createElement("span");
        rankBadge.className = "smart-rank-badge" + (idx === 0 ? " rank-1" : "");
        rankBadge.textContent = rankLabels[idx] || `#${idx + 1}`;

        const titleEl = document.createElement("strong");
        titleEl.textContent = act.name;

        rankTitle.appendChild(rankBadge);
        rankTitle.appendChild(titleEl);

        topRow.appendChild(rankTitle);

        const metaRow = document.createElement("div");
        metaRow.className = "smart-item-meta";
        const dateLabel = (act.endDate && act.endDate > act.date) ? `${act.date} → ${act.endDate}` : act.date;
        const timeText = act.time ? `${dateLabel} at ${act.time}` : dateLabel;
        metaRow.textContent = `🏷️ ${act.category || "Personal"} · ${act.priority || "Medium"} · 📅 ${timeText}`;

        const reasonsRow = document.createElement("div");
        reasonsRow.className = "smart-reasons-row";
        evalData.reasons.forEach(function(reason) {
            const chip = document.createElement("span");
            chip.className = "smart-reason-chip " + reason.type;
            chip.textContent = reason.text;
            reasonsRow.appendChild(chip);
        });

        const actionsRow = document.createElement("div");
        actionsRow.className = "smart-item-actions";

        const focusBtn = document.createElement("button");
        focusBtn.type = "button";
        focusBtn.className = "smart-focus-btn";
        focusBtn.textContent = "🔎 View Task";
        focusBtn.addEventListener("click", function() {
            focusActivityCardByUid(act.uid);
        });

        const doneBtn = document.createElement("button");
        doneBtn.type = "button";
        doneBtn.className = "smart-done-btn";
        doneBtn.textContent = "✅ Done";
        if (hasIncompleteChecklist(act)) {
            doneBtn.disabled = true;
            doneBtn.title = "Complete all checklist items first";
        }
        doneBtn.addEventListener("click", function() {
            confirmDoneActivity(act);
        });

        actionsRow.appendChild(focusBtn);
        actionsRow.appendChild(doneBtn);

        li.appendChild(topRow);
        li.appendChild(metaRow);
        li.appendChild(reasonsRow);
        li.appendChild(actionsRow);
        smartScheduleListEl.appendChild(li);
    });
}

if (smartSortToggleBtn && sortSelect) {
    smartSortToggleBtn.addEventListener("click", function() {
        sortSelect.value = sortSelect.value === "smart" ? "time" : "smart";
        redrawAll();
    });
}
if (smartCollapseBtn) {
    smartCollapseBtn.addEventListener("click", function() {
        isSmartPanelCollapsed = !isSmartPanelCollapsed;
        try {
            localStorage.setItem("akokoSmartCollapsed", String(isSmartPanelCollapsed));
        } catch (e) {}
        syncSmartPanelUI();
    });
}

function sortActivities(activities, now = new Date()) {
    const sortBy = sortSelect ? sortSelect.value : "time";
    const priorityRank = { High: 0, Medium: 1, Low: 2 };

    return activities.sort(function(a, b) {
        if (sortBy === "smart") {
            const scoreDiff = computeSmartScore(b, now).score - computeSmartScore(a, now).score;
            if (scoreDiff !== 0) return scoreDiff;
        } else if (sortBy === "priority") {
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
    const todayCount = uncompleted.filter(act => isActivityToday(act, now)).length;
    const upcomingCount = uncompleted.filter(act => act.date > todayString).length;
    const completedCount = completed.length;

    document.getElementById("stat-overdue").textContent = overdueCount;
    document.getElementById("stat-today").textContent = todayCount;
    document.getElementById("stat-upcoming").textContent = upcomingCount;
    document.getElementById("stat-completed").textContent = completedCount;

    // Daily Progress Bar & Streak
    const isActiveInTodayWindow = act => act.date <= todayString && todayString <= getEffectiveEndDate(act);
    const todaysCompletedList = completed.filter(act =>
        act.completedDate ? act.completedDate === todayString : isActiveInTodayWindow(act)
    );
    const todaysCompleted = todaysCompletedList.length;
    const todaysTotal = todayCount + todaysCompleted;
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
    const todaysActivities = uncompleted.filter(act => isActivityToday(act, now)).filter(matchesFilter);
    const upcomingActivities = uncompleted.filter(act => act.date > todayString).filter(matchesFilter);
    const filteredCompleted = completed.filter(matchesFilter);

    sortActivities(overdue, now);
    sortActivities(todaysActivities, now);
    sortActivities(upcomingActivities, now);
    sortActivities(filteredCompleted, now);

    renderSmartSchedule(now);
    overdue.forEach(function(activity) { drawActivity(activity, "overdue-list", true); });
    todaysActivities.forEach(function(activity) { drawActivity(activity, "today-list", false); });
    upcomingActivities.forEach(function(activity) { drawActivity(activity, "upcoming-list", false); });
    filteredCompleted.forEach(function(activity) { drawActivity(activity, "completed-list", false); });
    
    toggleClearButton();
    updateStats();
}

if (searchInput) searchInput.addEventListener("input", redrawAll);
if (filterCategory) filterCategory.addEventListener("change", redrawAll);
if (filterPriority) filterPriority.addEventListener("change", redrawAll);
if (sortSelect) sortSelect.addEventListener("change", redrawAll);

// --- EXPORT CSV / JSON BACKUP / IMPORT RESTORE ---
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

    let csvContent = "Name,Date,End Date,Time,Category,Priority,Description,Repeat,Reminder,Status\r\n";

    myActivities.forEach(function(activity) {
        const escapeText = (text) => {
            if (text == null) return "";
            const str = String(text);
            if (!str) return "";
            return '"' + str.replace(/"/g, '""') + '"';
        };

        const now = new Date();
        let status = "Upcoming";
        if (activity.isCompleted) status = "Completed";
        else if (isActivityOverdue(activity, now)) status = "Overdue";
        else if (isActivityToday(activity, now)) status = "Today";

        const row = [
            escapeText(activity.name),
            escapeText(activity.date),
            escapeText(activity.endDate || ""),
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
        const endDateI = headers.indexOf("end date") !== -1 ? headers.indexOf("end date") : headers.indexOf("enddate");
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
                endDate: endDateI !== -1 ? (r[endDateI] || "") : "",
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

    const existingKeys = new Set(myActivities.map(a => `${a.name}|${a.date}|${a.endDate || ""}|${a.time}`));
    const newlyAdded = [];

    candidates.forEach(function(raw) {
        const normalized = normalizeActivity(raw);
        if (!normalized) return;
        if (!normalized.isCompleted && isActivityOverdue(normalized)) {
            normalized.notified = true;
        }
        const key = `${normalized.name}|${normalized.date}|${normalized.endDate || ""}|${normalized.time}`;
        if (!existingKeys.has(key)) {
            existingKeys.add(key);
            myActivities.push(normalized);
            newlyAdded.push(normalized);
        }
    });

    if (didBackfillUid) {
    saveActivities();
}
rollOverRecurringActivities();
    const addedCount = newlyAdded.filter(act => myActivities.includes(act)).length;
    saveActivities();
    redrawAll();
    showToast(addedCount > 0 ? `Imported ${addedCount} activities!` : "No new activities found to import.");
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

function populateFormForEdit(activity, isOverdue = false, isReopen = false) {
    const now = new Date();
    const todayString = formatDateString(now);
    const currentTime24 = getCurrentTime24(now);
    const rawSubtasks = Array.isArray(activity.subtasks) ? activity.subtasks : [];
    let prefillDate = activity.date;
    let prefillEndDate = activity.endDate && activity.endDate > activity.date ? activity.endDate : "";
    let prefillTime24 = convert12HourToInputTime(activity.time);

    if (isReopen) {
        // Default reopened activities to Today with an upcoming time so saving moves them to Today's section
        const spanDays = prefillEndDate ? Math.max(0, getDateSpanDays(activity.date, prefillEndDate)) : 0;
        prefillDate = todayString;
        prefillEndDate = spanDays > 0 ? addDaysToDateString(todayString, spanDays) : "";
        if (!prefillTime24 || prefillTime24 <= currentTime24) {
            const future = new Date(now.getTime() + 60 * 60 * 1000);
            prefillTime24 = formatDateString(future) === todayString
                ? getCurrentTime24(future)
                : "23:59";
        }
    }

    document.getElementById("activity").value = activity.name;
    document.getElementById("activity-date").value = prefillDate;
    if (activityEndDateInput) {
        activityEndDateInput.value = prefillEndDate;
    }
    updateDurationPreview();
    document.getElementById("activity-time").value = prefillTime24;
    document.getElementById("activity-description").value = activity.description || "";
    const catEl = document.getElementById("category");
    if (catEl) catEl.value = activity.category || "Personal";
    const remEl = document.getElementById("reminder-offset");
    if (remEl) remEl.value = String(activity.reminderMinutes || 0);
    document.getElementById("priority").value = activity.priority || "Medium";
    document.getElementById("repeat").value = activity.repeat || "None";

    const resetSubtaskChecks = isReopen && rawSubtasks.length > 0 && rawSubtasks.every(s => s.done);
    draftSubtasks = rawSubtasks.map(s => ({ text: s.text, done: resetSubtaskChecks ? false : Boolean(s.done) }));
    renderDraftSubtasks();

    editingActivity = activity;
    isReopeningActivity = Boolean(isReopen);
    if (cancelEditBtn) {
        cancelEditBtn.classList.remove("hidden");
        cancelEditBtn.textContent = isReopen ? "Cancel Reopen" : "Cancel Edit";
    }
    const submitBtn = activityForm.querySelector("button[type='submit']");
    if (isReopen) {
        submitBtn.textContent = "Update & Reopen";
        submitBtn.style.backgroundColor = "#6c5ce7";
        submitBtn.style.color = "#ffffff";
    } else {
        submitBtn.textContent = isOverdue ? "Reschedule Activity" : "Update Activity";
        submitBtn.style.backgroundColor = isOverdue ? "#e67e22" : "#fdcb6e";
        submitBtn.style.color = "#2d3436";
    }

    redrawAll();
    openMobileForm(isReopen ? "Reopen Activity" : (isOverdue ? "Reschedule Activity" : "Edit Activity"));
    const formColumn = activityForm.closest(".form-column");
    if (formColumn) {
        formColumn.scrollTop = 0;
    }
    activityForm.scrollIntoView({ behavior: "smooth" });
    if (activityInput) {
        activityInput.focus({ preventScroll: true });
    }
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
    if (activity.uid) {
        card.setAttribute("data-uid", activity.uid);
    }
    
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
    const hasDuration = Boolean(activity.endDate && activity.endDate > date);
    if (hasDuration) {
        dateSpan.textContent = time ? `📅 ${date} → ${activity.endDate} at ${time}` : `📅 ${date} → ${activity.endDate}`;
    } else {
        dateSpan.textContent = time ? `📅 ${date} at ${time}` : `📅 ${date}`;
    }
    details.appendChild(dateSpan);

    if (hasDuration) {
        const spanDays = getDateSpanDays(date, activity.endDate);
        const durationBadge = document.createElement("span");
        durationBadge.className = "priority-badge duration-badge";
        durationBadge.textContent = `⏳ ${spanDays} ${spanDays === 1 ? "day" : "days"}`;
        details.appendChild(durationBadge);
    }
    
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
                if (!activity.isCompleted && subtasks.length > 0 && subtasks.every(s => s.done)) {
                    completeActivity(activity, "Checklist complete! Activity marked as done!");
                    return;
                }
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
    
    const isCurrentlyEditing = editingActivity === activity;
    if (!isCompleted) {
        const editBtn = document.createElement("button");
        editBtn.textContent = isCurrentlyEditing
            ? (isOverdue ? "Cancel Reschedule" : "Cancel Edit")
            : (isOverdue ? "Reschedule" : "Edit");
        editBtn.className = isOverdue ? "reschedule-btn" : "edit-btn";
        editBtn.addEventListener("click", function() {
            if (editingActivity === activity) {
                cancelEditSession();
            } else {
                populateFormForEdit(activity, isOverdue, false);
            }
        });
        buttonContainer.appendChild(editBtn);
    }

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
        if (hasIncompleteChecklist(activity)) {
            doneBtn.disabled = true;
            doneBtn.title = "Complete all checklist items first";
        }
        doneBtn.addEventListener("click", function() {
            confirmDoneActivity(activity);
        });
        buttonContainer.appendChild(doneBtn);
    } else {
        const reopenBtn = document.createElement("button");
        reopenBtn.textContent = isCurrentlyEditing ? "Cancel Reopen" : "↩️ Reopen";
        reopenBtn.className = "reopen-btn";
        reopenBtn.addEventListener("click", function() {
            if (editingActivity === activity) {
                cancelEditSession();
            } else {
                startReopenActivity(activity);
            }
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
    const activityEndDateInputVal = activityEndDateInput ? activityEndDateInput.value : "";
    const time24Hour = activityTimeInput ? activityTimeInput.value : "";
    const activityPriority = document.getElementById("priority").value;

    if (subtaskInput && subtaskInput.value.trim()) {
        draftSubtasks.push({ text: subtaskInput.value.trim(), done: false });
        subtaskInput.value = "";
    }
    const subtasksCopy = draftSubtasks.map(s => ({ text: s.text, done: Boolean(s.done) }));
    const isChecklist = subtasksCopy.length > 0;

    if (!activityDateInputVal || !time24Hour || !activityPriority) {
        showToast("Please fill in Activity, Date, Time, and Priority!");
        return;
    }

    if (activityEndDateInputVal && activityEndDateInputVal < activityDateInputVal) {
        showToast("End date cannot be earlier than start date!");
        if (activityEndDateInput) activityEndDateInput.focus();
        return;
    }

    const activityDate = activityDateInputVal;
    const activityEndDate = activityEndDateInputVal && activityEndDateInputVal > activityDate
        ? activityEndDateInputVal
        : "";
    const effectiveEndDate = activityEndDate || activityDate;
    const activityTime = convertTo12Hour(time24Hour); 
    const activityDescription = document.getElementById("activity-description").value;
    const activityCategory = document.getElementById("category").value || "Personal";
    const activityRepeat = document.getElementById("repeat").value;
    const activityReminderMinutes = parseInt(document.getElementById("reminder-offset").value, 10) || 0;

    const finalizeFormSubmit = () => {
        saveActivities();
        redrawAll();
        if (time24Hour) {
            requestNotificationPermission().then(checkForNotifications);
        }
        activityForm.reset();
        draftSubtasks = [];
        renderDraftSubtasks();
        if (activityEndDateInput) activityEndDateInput.min = "";
        updateDurationPreview();
        closeMobileForm();
    };

    const now = new Date();
    const todayString = formatDateString(now);
    const currentTime24 = getCurrentTime24(now);
    const isPastScheduleTime = effectiveEndDate < todayString || (effectiveEndDate === todayString && time24Hour < currentTime24);
    const shouldConfirmOverdue = isChecklist
        ? (Boolean(activityEndDate) && activityEndDate < todayString)
        : isPastScheduleTime;

    const editingIndex = editingActivity ? myActivities.indexOf(editingActivity) : -1;
    if (editingIndex !== -1) {
        const originalActivity = myActivities[editingIndex];
        const wasReopen = isReopeningActivity || originalActivity.isCompleted;
        const scheduleUnchanged = !wasReopen &&
            activityDate === originalActivity.date &&
            (activityEndDate || "") === (originalActivity.endDate || "") &&
            activityTime === originalActivity.time &&
            activityRepeat === (originalActivity.repeat || "None") &&
            activityReminderMinutes === (originalActivity.reminderMinutes || 0);

        const updatedActivity = {
            uid: originalActivity.uid || generateActivityUid(),
            name: activityName, date: activityDate, time: activityTime,
            category: activityCategory, priority: activityPriority,
            description: activityDescription, repeat: activityRepeat,
            reminderMinutes: activityReminderMinutes,
            subtasks: subtasksCopy,
            isCompleted: wasReopen ? false : originalActivity.isCompleted,
            notified: isPastScheduleTime
        };
        if (activityEndDate) {
            updatedActivity.endDate = activityEndDate;
        }
        if (scheduleUnchanged) {
            if (originalActivity.baseDate) updatedActivity.baseDate = originalActivity.baseDate;
            if (originalActivity.baseEndDate) updatedActivity.baseEndDate = originalActivity.baseEndDate;
            if (originalActivity.baseTime) updatedActivity.baseTime = originalActivity.baseTime;
            if (typeof originalActivity.baseReminderMinutes === "number") {
                updatedActivity.baseReminderMinutes = originalActivity.baseReminderMinutes;
            }
        }
        myActivities[editingIndex] = updatedActivity;
        if (wasReopen) {
            revertTodayStreakIfNeeded();
        }
        resetEditState(false);
        showToast(
            wasReopen
                ? (isActivityToday(updatedActivity, now)
                    ? "Activity reopened and moved to Today!"
                    : "Activity reopened and updated!")
                : "Activity updated successfully!"
        );
        finalizeFormSubmit();
    } else {
        if (editingActivity) {
            resetEditState(false);
        }
        const addActivity = () => {
            const newActivity = {
                uid: generateActivityUid(),
                name: activityName, date: activityDate, time: activityTime,
                category: activityCategory, priority: activityPriority,
                description: activityDescription, repeat: activityRepeat,
                reminderMinutes: activityReminderMinutes,
                subtasks: subtasksCopy,
                isCompleted: false,
                notified: isPastScheduleTime
            };
            if (activityEndDate) {
                newActivity.endDate = activityEndDate;
            }
            myActivities.push(newActivity);
            showToast("Activity added successfully!");
            finalizeFormSubmit();
        };

        if (shouldConfirmOverdue) {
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

let didBackfillUid = false;
const savedData = localStorage.getItem("savedActivities");
if (savedData) {
    try {
        const parsed = JSON.parse(savedData);
        if (Array.isArray(parsed)) {
            didBackfillUid = parsed.some(raw => raw && typeof raw === "object" && !raw.uid);
            myActivities = parsed.map(normalizeActivity).filter(Boolean);
        }
    } catch (error) {
        console.error("Failed to parse saved activities:", error);
    }
}

if (navigator.storage && typeof navigator.storage.persist === "function") {
    navigator.storage.persist().catch(function() {});
}
function findActivityFromNotifyPayload(payload, batchTargetMap = null) {
    if (!payload) return null;
    const uid = payload.uid || "";
    const key = payload.activityKey || payload.reminderId || "";
    const tag = payload.tag || "";

    if (uid) {
        const byUid = myActivities.find(act => !act.isCompleted && act.uid === uid);
        if (byUid) return byUid;
    }
    if (batchTargetMap) {
        if (key && batchTargetMap.has(key)) {
            const mapped = batchTargetMap.get(key);
            if (mapped && myActivities.includes(mapped) && !mapped.isCompleted) return mapped;
        }
        if (tag && batchTargetMap.has(tag)) {
            const mapped = batchTargetMap.get(tag);
            if (mapped && myActivities.includes(mapped) && !mapped.isCompleted) return mapped;
        }
    }
    return myActivities.find(function(act) {
        if (act.isCompleted) return false;
        if (key && getActivityKey(act) === key) return true;
        if (tag && getReminderTag(act) === tag) return true;
        return false;
    }) || null;
}

function handleNotificationAction(payload, batchTargetMap = null) {
    if (!payload || !payload.action) return;
    const target = findActivityFromNotifyPayload(payload, batchTargetMap);
    if (target && batchTargetMap) {
        const key = payload.activityKey || payload.reminderId || "";
        const tag = payload.tag || "";
        if (key) batchTargetMap.set(key, target);
        if (tag) batchTargetMap.set(tag, target);
    }

    if (payload.action === "open") {
        if (target && !target.isCompleted) {
            target.notified = true;
            if (!activeDueActivities.includes(target)) {
                activeDueActivities.push(target);
                dueModalShownAt.set(target, Date.now());
            }
            saveActivities();
            renderDueModalCards();
        }
        return;
    }

    if (payload.action === "cancel") {
        stopAlarm(false);
        if (target) {
            target.notified = true;
            saveActivities();
            removeDueActivity(target);
        } else {
            activeDueActivities = [];
            renderDueModalCards();
        }
        return;
    }

    if (!target) return;

    if (payload.action === "snooze-5") {
        snoozeActivity(5, target, payload.actionAt);
    } else if (payload.action === "snooze-10") {
        snoozeActivity(10, target, payload.actionAt);
    } else if (payload.action === "done") {
        if (hasIncompleteChecklist(target)) {
            showToast("Complete all checklist steps before marking this activity as done!");
            return;
        }
        stopAlarm(false);
        completeActivity(target);
    }
}

function applyPendingNotificationActions() {
    if (!("caches" in window)) return Promise.resolve();
    return caches.open("akoko-pending-actions").then(function(cache) {
        return cache.keys().then(function(requests) {
            if (!requests || requests.length === 0) return;
            return Promise.all(requests.map(function(req) {
                return cache.match(req).then(function(res) {
                    return res ? res.json().catch(function() { return null; }) : null;
                }).then(function(entry) {
                    return cache.delete(req).then(function() { return entry; });
                });
            })).then(function(entries) {
                const batchTargetMap = new Map();
                entries
                    .filter(Boolean)
                    .sort(function(a, b) { return (a.actionAt || 0) - (b.actionAt || 0); })
                    .forEach(function(entry) {
                        handleNotificationAction(entry, batchTargetMap);
                    });
            });
        });
    }).catch(function() {});
}

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", function(event) {
        if (event.data && event.data.type === "AKOKO_NOTIFY_ACTION") {
            handleNotificationAction(event.data);
        }
    });
}

if (didBackfillUid) {
    saveActivities();
}
rollOverRecurringActivities();
redrawAll();
const initialPersistenceLoad = savedData === null
    ? loadActivitiesFromIDB().then(function(idbActivities) {
        if (Array.isArray(idbActivities) && idbActivities.length > 0 && myActivities.length === 0) {
            myActivities = idbActivities.map(normalizeActivity).filter(Boolean);
            try {
                localStorage.setItem("savedActivities", JSON.stringify(myActivities));
            } catch (e) {}
            if (didBackfillUid) {
    saveActivities();
}
rollOverRecurringActivities();
            redrawAll();
        }
    })
    : Promise.resolve();

setInterval(checkForNotifications, 5000);
document.addEventListener("visibilitychange", function() {
    if (!document.hidden) {
        applyPendingNotificationActions().then(checkForNotifications);
    }
});
window.addEventListener("focus", function() {
    applyPendingNotificationActions().then(checkForNotifications);
});
initialPersistenceLoad
    .then(applyPendingNotificationActions)
    .then(function() {
        checkForNotifications();
        syncPushRemindersNow();
    });
