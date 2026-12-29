const STORAGE_KEY = "daydream-v1";
const USER_STORAGE_PREFIX = "daydream-v1-user:";
const TASK_OUTBOX_PREFIX = "daydream-task-outbox:";
const $ = (id) => document.getElementById(id);
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
let data = loadData();
let currentFilter = "all";
let editingId = null;
let toastTimer;
let activeTaskUserId = null;
let taskSyncReady = false;
let taskSyncBusy = false;
let taskSyncTimer = null;
let taskSyncClient = null;
let taskRefreshBusy = false;
let taskRefreshRequested = false;
let taskRefreshTimer = null;
let taskRealtimeChannel = null;

function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.tasks) && Array.isArray(saved.thoughts)) return saved;
  } catch (e) {}
  return { tasks: [], thoughts: [] };
}
function userStorageKey(userId) { return `${USER_STORAGE_PREFIX}${userId}`; }
function outboxStorageKey(userId) { return `${TASK_OUTBOX_PREFIX}${userId}`; }
function readStoredData(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && Array.isArray(saved.tasks) && Array.isArray(saved.thoughts)) return saved;
  } catch (e) {}
  return { tasks: [], thoughts: [] };
}
function persistData() {
  if (tutorialActive) return;
  const key = activeTaskUserId ? userStorageKey(activeTaskUserId) : STORAGE_KEY;
  localStorage.setItem(key, JSON.stringify(data));
}
function saveData() { persistData(); render(); }
function setTaskSyncStatus(label, state = "") {
  const el = $("taskSyncStatus");
  if (!el) return;
  el.textContent = label;
  el.dataset.state = state;
  el.title = state === "error" ? "Tasks are saved on this device but could not be synchronized yet." : label;
}
function readTaskOutbox(userId = activeTaskUserId) {
  if (!userId) return [];
  try {
    const value = JSON.parse(localStorage.getItem(outboxStorageKey(userId)) || "[]");
    return Array.isArray(value) ? value : [];
  } catch (e) { return []; }
}
function writeTaskOutbox(queue, userId = activeTaskUserId) {
  if (!userId) return;
  localStorage.setItem(outboxStorageKey(userId), JSON.stringify(queue));
}
function queueTaskOperation(operation) {
  if (!activeTaskUserId) return;
  const queue = readTaskOutbox();
  const existing = queue.findIndex(item => item.id === operation.id);
  if (existing >= 0) queue.splice(existing, 1);
  queue.push({ ...operation, queuedAt: new Date().toISOString() });
  writeTaskOutbox(queue);
  if (!navigator.onLine) setTaskSyncStatus("Saved on this device · waiting for internet", "pending");
  else if (taskSyncReady) scheduleTaskSync();
}
function taskToDatabase(task, userId = activeTaskUserId) {
  return {
    id: String(task.id), user_id: userId, title: task.title,
    due_date: task.date || null,
    due_time: task.time ? (task.time.length === 5 ? `${task.time}:00` : task.time) : null,
    reminder_minutes: task.reminderMinutes === "" || task.reminderMinutes == null ? null : Number(task.reminderMinutes),
    priority: task.priority || "gentle", category: task.category || "Personal",
    notes: task.notes || "", is_done: !!task.done, updated_at: new Date().toISOString()
  };
}
function taskFromDatabase(row) {
  return {
    id: String(row.id), title: row.title || "", date: row.due_date || "",
    time: row.due_time ? String(row.due_time).slice(0, 5) : "",
    reminderMinutes: row.reminder_minutes == null ? "" : String(row.reminder_minutes),
    reminderSent: false, priority: row.priority || "gentle", category: row.category || "Personal",
    notes: row.notes || "", done: !!row.is_done
  };
}
function applyQueuedTaskOperations(tasks, queue) {
  let result = [...tasks];
  queue.forEach(operation => {
    if (operation.type === "delete") result = result.filter(task => String(task.id) !== String(operation.id));
    if (operation.type === "upsert" && operation.task) {
      const index = result.findIndex(task => String(task.id) === String(operation.id));
      if (index >= 0) result[index] = operation.task;
      else result.unshift(operation.task);
    }
  });
  return result;
}
function scheduleTaskSync() {
  clearTimeout(taskSyncTimer);
  taskSyncTimer = setTimeout(() => flushTaskOutbox(), 250);
}
function scheduleCloudTaskRefresh() {
  if (!activeTaskUserId || !taskSyncReady) return;
  clearTimeout(taskRefreshTimer);
  taskRefreshTimer = setTimeout(() => refreshCloudTasks(), 180);
}
async function refreshCloudTasks() {
  if (!activeTaskUserId || !taskSyncClient || !taskSyncReady || !navigator.onLine) return;
  // Do not lose a refresh request that arrives while another query is running.
  if (taskRefreshBusy) { taskRefreshRequested = true; return; }
  const userId = activeTaskUserId;
  const client = taskSyncClient;
  taskRefreshBusy = true;
  try {
    const { data: rows, error } = await client.from("tasks").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    if (activeTaskUserId !== userId) return;
    data.tasks = applyQueuedTaskOperations((rows || []).map(taskFromDatabase), readTaskOutbox(userId));
    persistData();
    render();
    if (!readTaskOutbox(userId).length) {
      setTaskSyncStatus("Tasks synced", "success");
    } else {
      // Cloud is reachable, but local queued edits still need to be uploaded.
      setTaskSyncStatus("Syncing tasks…", "syncing");
      scheduleTaskSync();
    }
  } catch (error) {
    console.warn("Daydream task refresh:", error);
    // A refresh failure does not mean queued changes failed to sync.
    if (activeTaskUserId === userId && readTaskOutbox(userId).length) setTaskSyncStatus("Sync needs attention", "error");
  } finally {
    taskRefreshBusy = false;
    if (taskRefreshRequested) {
      taskRefreshRequested = false;
      scheduleCloudTaskRefresh();
    }
  }
}
function startTaskRealtime(userId) {
  if (!taskSyncClient || !userId) return;
  if (taskRealtimeChannel) taskSyncClient.removeChannel(taskRealtimeChannel);
  taskRealtimeChannel = taskSyncClient.channel(`daydream-tasks-${userId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `user_id=eq.${userId}` }, scheduleCloudTaskRefresh)
    .subscribe();
}
async function flushTaskOutbox() {
  if (!activeTaskUserId || !taskSyncClient || !taskSyncReady || taskSyncBusy || !navigator.onLine) return;
  const userId = activeTaskUserId;
  const client = taskSyncClient;
  taskSyncBusy = true;
  setTaskSyncStatus("Syncing tasks…", "syncing");
  try {
    let queue = readTaskOutbox(userId);
    while (queue.length) {
      const operation = queue[0];
      let result;
      if (operation.type === "delete") {
        result = await client.from("tasks").delete().eq("id", String(operation.id)).eq("user_id", userId);
      } else {
        result = await client.from("tasks").upsert(taskToDatabase(operation.task, userId), { onConflict: "id" });
      }
      if (result.error) throw result.error;
      queue.shift();
      writeTaskOutbox(queue, userId);
    }
    if (activeTaskUserId === userId) setTaskSyncStatus("Tasks synced", "success");
  } catch (error) {
    console.error("Daydream task sync:", error);
    if (activeTaskUserId === userId) setTaskSyncStatus("Sync needs attention", "error");
  } finally {
    taskSyncBusy = false;
    if (activeTaskUserId !== userId && activeTaskUserId && taskSyncReady) scheduleTaskSync();
  }
}
async function initializeTaskSync(user) {
  if (!user?.id) return;
  activeTaskUserId = user.id;
  taskSyncClient = window.DaydreamAuth?.client || null;
  taskSyncReady = false;
  const legacyOwner = localStorage.getItem(`${STORAGE_KEY}-owner`);
  const migrationOwnerKey = `${STORAGE_KEY}-migration-owner`;
  const migrationOwner = localStorage.getItem(migrationOwnerKey);
  const isLegacyMigration = !legacyOwner && (!migrationOwner || migrationOwner === user.id);
  if (isLegacyMigration) {
    localStorage.setItem(migrationOwnerKey, user.id);
    data = readStoredData(STORAGE_KEY);
    localStorage.setItem(userStorageKey(user.id), JSON.stringify(data));
  } else {
    data = readStoredData(userStorageKey(user.id));
  }
  render();
  if (!taskSyncClient) {
    taskSyncReady = true;
    setTaskSyncStatus("Saved on this device", "pending");
    return;
  }
  setTaskSyncStatus("Connecting…", "syncing");
  try {
    const { data: rows, error } = await taskSyncClient.from("tasks").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    const cloudTasks = (rows || []).map(taskFromDatabase);
    if (isLegacyMigration) {
      const merged = new Map(cloudTasks.map(task => [String(task.id), task]));
      data.tasks.forEach(task => { if (!merged.has(String(task.id))) merged.set(String(task.id), task); });
      data.tasks = [...merged.values()];
      // Import the browser's existing tasks into this first signed-in account.
      if (data.tasks.length) {
        const { error: importError } = await taskSyncClient.from("tasks").upsert(data.tasks.map(task => taskToDatabase(task)), { onConflict: "id" });
        if (importError) throw importError;
      }
      localStorage.setItem(`${STORAGE_KEY}-owner`, user.id);
    } else {
      data.tasks = applyQueuedTaskOperations(cloudTasks, readTaskOutbox());
    }
    persistData();
    render();
    taskSyncReady = true;
    await flushTaskOutbox();
    // The initial cloud query plus locally queued operations already form the current view.
    // Avoid a second query here: mobile connections can briefly fail after a successful upload.
    startTaskRealtime(user.id);
  } catch (error) {
    console.error("Daydream task sync initialization:", error);
    taskSyncReady = true;
    setTaskSyncStatus(navigator.onLine ? "Sync needs attention" : "Saved on this device · offline", "error");
  }
}
document.addEventListener("daydream:authenticated", event => initializeTaskSync(event.detail?.user));
// Cover the case where an existing session is restored before this script finishes loading.
if (window.DAYDREAM_USER) initializeTaskSync(window.DAYDREAM_USER);
window.addEventListener("online", () => {
  if (activeTaskUserId) {
    flushTaskOutbox();
    scheduleCloudTaskRefresh();
  }
});
window.addEventListener("focus", scheduleCloudTaskRefresh);
window.addEventListener("pageshow", scheduleCloudTaskRefresh);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") scheduleCloudTaskRefresh();
});
function makeId() { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function formatDate(value) {
  if (!value) return "No date";
  const [y,m,d] = value.split("-").map(Number);
  return new Date(y,m-1,d).toLocaleDateString(undefined,{month:"short",day:"numeric"});
}
function showToast(message) {
  const toast = $("toast"); toast.textContent = message; toast.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
}
function openTaskModal(task = null, defaultDate = "") {
  editingId = task ? task.id : null;
  $("modalTitle").textContent = task ? "Edit task" : "Add a task";
  $("taskTitle").value = task?.title || "";
  $("taskDate").value = task?.date || defaultDate;
  $("taskTime").value = task?.time || "";
  $("taskReminder").value = task?.reminderMinutes ?? "";
  $("taskPriority").value = task?.priority || "gentle";
  $("taskCategory").value = task?.category || "Personal";
  $("taskNotes").value = task?.notes || "";
  $("taskModal").classList.add("open");
  $("taskModal").setAttribute("aria-hidden","false");
  setTimeout(() => $("taskTitle").focus(), 50);
}
function closeTaskModal() {
  $("taskModal").classList.remove("open");
  $("taskModal").setAttribute("aria-hidden","true");
  $("taskForm").reset(); editingId = null;
}
function taskRow(task) {
  const priorityClass = task.priority === "high" ? "high" : task.priority === "medium" ? "medium" : "";
  return `<div class="task-row ${task.done ? "done" : ""}">
    <input class="task-check" type="checkbox" aria-label="Mark ${escapeHTML(task.title)} complete" data-action="toggle" data-id="${task.id}" ${task.done ? "checked" : ""}>
    <div class="task-main"><div class="task-title">${escapeHTML(task.title)}</div><div class="task-meta">${escapeHTML(task.category || "Personal")} · ${formatDate(task.date)}${task.time ? " at " + escapeHTML(task.time) : ""}${task.reminderMinutes !== "" ? " · reminder set" : ""}${task.notes ? " · " + escapeHTML(task.notes) : ""}</div></div>
    <span class="priority-dot ${priorityClass}" title="${task.priority === "high" ? "Top priority" : task.priority === "medium" ? "Important" : "Whenever"}"></span>
    <div class="task-actions"><button class="icon-button" data-action="edit" data-id="${task.id}" aria-label="Edit task">✎</button><button class="icon-button" data-action="delete" data-id="${task.id}" aria-label="Delete task">×</button></div>
  </div>`;
}
function renderTasks() {
  const today = todayISO();
  const activeToday = data.tasks.filter(t => !t.done && t.date === today);
  const completed = data.tasks.filter(t => t.done);
  const upcoming = data.tasks.filter(t => !t.done && t.date && t.date > today);
  $("todayCount").textContent = activeToday.length;
  $("completedCount").textContent = completed.length;
  $("upcomingCount").textContent = upcoming.length;
  $("taskNavCount").textContent = data.tasks.filter(t => !t.done).length;
  const todayList = $("todayTaskList");
  todayList.innerHTML = activeToday.length ? activeToday.slice(0,5).map(taskRow).join("") : `<div class="empty-state"><span>☁</span>No tasks for today yet. You can add one whenever you're ready.</div>`;
  let filtered = data.tasks.filter(t => {
    if (currentFilter === "today") return !t.done && t.date === today;
    if (currentFilter === "upcoming") return !t.done && t.date && t.date > today;
    if (currentFilter === "completed") return t.done;
    return true;
  });
  const search = $("taskSearch").value.trim().toLowerCase();
  if (search) filtered = filtered.filter(t => `${t.title} ${t.category} ${t.notes}`.toLowerCase().includes(search));
  filtered.sort((a,b) => Number(a.done)-Number(b.done) || (a.date || "9999").localeCompare(b.date || "9999"));
  $("allTaskList").innerHTML = filtered.length ? filtered.map(taskRow).join("") : `<div class="empty-state"><span>✧</span>Nothing here right now. That's okay.</div>`;
  const totalToday = activeToday.length + data.tasks.filter(t => t.done && t.date === today).length;
  const doneToday = data.tasks.filter(t => t.done && t.date === today).length;
  const percent = totalToday ? Math.round(doneToday / totalToday * 100) : 0;
  $("progressPercent").textContent = `${percent}%`;
  $("progressRing").style.setProperty("--progress", `${percent * 3.6}deg`);
  $("progressMessage").textContent = percent === 100 && totalToday ? "Look at you go. Every little win counts!" : totalToday ? "You're making space for what matters." : "Your day is a blank page. Start wherever you like.";
}
function renderThoughts() {
  $("thoughtCount").textContent = `${data.thoughts.length} ${data.thoughts.length === 1 ? "thought" : "thoughts"}`;
  $("thoughtList").innerHTML = data.thoughts.length ? data.thoughts.map(t => `<article class="thought-card">${escapeHTML(t.text).replace(/\n/g,"<br>")}<small>${new Date(t.created).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</small><button class="icon-button thought-delete" data-action="delete-thought" data-id="${t.id}" aria-label="Delete thought">×</button></article>`).join("") : `<div class="empty-state">Your saved thoughts will find a home here.</div>`;
}
function render() { renderTasks(); renderThoughts(); if ($("calendarView").classList.contains("active-view")) renderCalendar(); }
function showView(view) {
  const titles = {home:"Home",tasks:"My tasks",brain:"Brain dump",calendar:"Calendar",routines:"Routines"};
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active-view"));
  const target = ["home","tasks","brain","calendar","routines"].includes(view) ? `${view}View` : "placeholderView";
  $(target).classList.add("active-view");
  $("topTitle").textContent = titles[view] || "Home";
  if (view === "calendar") renderCalendar();
  if (view === "routines") renderRoutines();
  if (view === "brain") renderJournal();
  if (target === "placeholderView") {
    const info = {calendar:["▦","Calendar","Your calendar is on our roadmap. For now, add dates to tasks to keep track of what's coming up."],routines:["↻","Routines","Recurring routines are coming soon. You can keep one-time tasks in My Tasks for now."]}[view];
    $("comingIcon").textContent = info[0]; $("comingTitle").textContent = info[1]; $("comingText").textContent = info[2];
  }
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  $("sidebar").classList.remove("open");
  if(!tutorialActive)window.scrollTo({top:0,behavior:"smooth"});
}
document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));
$("focusButton").addEventListener("click", () => showView("tasks"));
$("viewAllTasks").addEventListener("click", () => showView("tasks"));
$("newTaskButton").addEventListener("click", () => openTaskModal());
$("addTodayTask").addEventListener("click", () => openTaskModal(null,todayISO()));
$("topQuickAdd").addEventListener("click", () => openTaskModal());
$("sidebarQuickAdd").addEventListener("click", () => openTaskModal());
$("closeTaskModal").addEventListener("click", closeTaskModal);
$("cancelTask").addEventListener("click", closeTaskModal);
$("taskModal").addEventListener("click", e => { if (e.target === $("taskModal")) closeTaskModal(); });
$("taskForm").addEventListener("submit", e => {
  e.preventDefault();
  const title = $("taskTitle").value.trim();
  if (!title) return;
  const task = {id:editingId || makeId(),title,date:$("taskDate").value,time:$("taskTime").value,reminderMinutes:$("taskReminder").value === "" ? "" : ($("taskReminder").value === "due" ? "0" : $("taskReminder").value),reminderSent:false,priority:$("taskPriority").value,category:$("taskCategory").value,notes:$("taskNotes").value.trim(),done:false};
  if (task.reminderMinutes !== "" && (!task.date || !task.time)) { showToast("Add a due date and time to set a reminder."); return; }
  if (editingId) {
    const old = data.tasks.find(t => t.id === editingId); task.done = old?.done || false; task.reminderSent = old?.reminderSent && old?.date===task.date && old?.time===task.time && old?.reminderMinutes===task.reminderMinutes;
    data.tasks = data.tasks.map(t => t.id === editingId ? task : t);
    showToast("Task updated. Nice and easy.");
  } else { data.tasks.unshift(task); showToast("Task saved. It's out of your head."); }
  closeTaskModal(); saveData();
  queueTaskOperation({ type: "upsert", id: task.id, task: { ...task } });
});
document.addEventListener("click", e => {
  const button = e.target.closest("[data-action]"); if (!button) return;
  const id = button.dataset.id, action = button.dataset.action;
  if (action === "toggle") { const t=data.tasks.find(x=>x.id===id); if(t){t.done=button.checked;saveData();queueTaskOperation({type:"upsert",id:t.id,task:{...t}});showToast(t.done?"One little win. Well done!":"Task moved back to your list.");} }
  if (action === "edit") { const t=data.tasks.find(x=>x.id===id); if(t)openTaskModal(t); }
  if (action === "delete" && confirm("Remove this task?")) { data.tasks=data.tasks.filter(t=>t.id!==id);saveData();queueTaskOperation({type:"delete",id});showToast("Task removed."); }
  if (action === "delete-thought" && confirm("Remove this thought?")) { data.thoughts=data.thoughts.filter(t=>t.id!==id);saveData(); }
});
document.querySelectorAll(".filter-tab").forEach(b => b.addEventListener("click", () => {
  currentFilter=b.dataset.filter;document.querySelectorAll(".filter-tab").forEach(x=>x.classList.toggle("active",x===b));renderTasks();
}));
$("taskSearch").addEventListener("input", renderTasks);
$("saveBrain").addEventListener("click", () => {
  const text=$("brainInput").value.trim(); if(!text){$("brainInput").focus();return;}
  data.thoughts.unshift({id:makeId(),text,created:new Date().toISOString()});$("brainInput").value="";saveData();showToast("Thought saved. You can come back to it anytime.");
});
$("mobileMenu").addEventListener("click", () => $("sidebar").classList.toggle("open"));
document.addEventListener("keydown", e => { if(e.key==="Escape")closeTaskModal(); });

// Calendar: month grid is generated locally from task due dates.
let calendarCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedCalendarDate = todayISO();
function dateKey(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
function renderCalendar() {
  const year=calendarCursor.getFullYear(), month=calendarCursor.getMonth();
  $("calendarMonthTitle").textContent=calendarCursor.toLocaleDateString(undefined,{month:"long",year:"numeric"});
  const first=new Date(year,month,1), start=new Date(year,month,1-first.getDay());
  const today=todayISO();
  $("calendarGrid").innerHTML=Array.from({length:42},(_,i)=>{
    const d=new Date(start);d.setDate(start.getDate()+i);const key=dateKey(d);
    const tasks=data.tasks.filter(t=>t.date===key);
    return `<button class="calendar-day ${d.getMonth()!==month?"outside":""} ${key===today?"today":""} ${key===selectedCalendarDate?"selected":""}" data-calendar-date="${key}">
      <span class="day-number">${d.getDate()}</span><span class="day-events">${tasks.slice(0,2).map(t=>`<span class="day-event ${t.done?"done-event":""}">${escapeHTML(t.title)}</span>`).join("")}${tasks.length>2?`<span class="day-event">+${tasks.length-2} more</span>`:""}</span></button>`;
  }).join("");
  const chosen=new Date(selectedCalendarDate+"T12:00:00");
  $("selectedDateTitle").textContent=chosen.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"});
  const selected=data.tasks.filter(t=>t.date===selectedCalendarDate);
  $("calendarDayTasks").innerHTML=selected.length?selected.map(taskRow).join(""):`<div class="empty-state"><span>✧</span>No plans for this day yet. Leave it open or add something.</div>`;
}
$("calendarPrev").addEventListener("click",()=>{calendarCursor.setMonth(calendarCursor.getMonth()-1);renderCalendar();});
$("calendarNext").addEventListener("click",()=>{calendarCursor.setMonth(calendarCursor.getMonth()+1);renderCalendar();});
$("calendarToday").addEventListener("click",()=>{calendarCursor=new Date(new Date().getFullYear(),new Date().getMonth(),1);selectedCalendarDate=todayISO();renderCalendar();});
$("calendarGrid").addEventListener("click",e=>{const day=e.target.closest("[data-calendar-date]");if(day){selectedCalendarDate=day.dataset.calendarDate;renderCalendar();}});
$("calendarAddTask").addEventListener("click",()=>openTaskModal(null,selectedCalendarDate));
$("calendarSelectedAdd").addEventListener("click",()=>openTaskModal(null,selectedCalendarDate));


// Daily journal: one entry per date, saved locally during this prototype stage.
const JOURNAL_KEY = "daydream-journals-v1";
let journalDate = todayISO();
let journalSaveTimer;
function loadJournalEntries() {
  try {
    const saved = JSON.parse(localStorage.getItem(JOURNAL_KEY));
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch (e) { return {}; }
}
let journalEntries = loadJournalEntries();
function currentJournalEntry() {
  return journalEntries[journalDate] || {weather:"",mood:"",water:[],sleep:"",affirmation:"",gratitude:"",journal:""};
}
function saveJournalEntry(showStatus=true) {
  journalEntries[journalDate] = {
    weather: document.querySelector("#notesWeatherChoices [aria-pressed='true']")?.dataset.weather || "",
    mood: document.querySelector("#notesMoodChoices [aria-pressed='true']")?.dataset.mood || "",
    water: [...document.querySelectorAll("#notesWater [data-water].active")].map(b=>Number(b.dataset.water)),
    sleep: $("notesSleep").value,
    affirmation: $("notesAffirmation").value,
    gratitude: $("notesGratitude").value,
    journal: $("notesJournal").value
  };
  if (!tutorialActive) localStorage.setItem(JOURNAL_KEY, JSON.stringify(journalEntries));
  updateJournalWordCount();
  if(showStatus) {
    $("notesSaveStatus").textContent = "Saved just now";
    clearTimeout(journalSaveTimer);
    journalSaveTimer = setTimeout(()=>$("notesSaveStatus").textContent="Saved on this device",1500);
  }
}
function updateJournalWordCount() {
  const text=$("notesJournal").value.trim();
  const words=text ? text.split(/\s+/).length : 0;
  $("notesWordCount").textContent=`${words} ${words===1?"word":"words"}`;
}
function renderJournal() {
  if(!$("notesDate"))return;
  const d=new Date(journalDate+"T12:00:00");
  $("notesDate").value=journalDate;
  $("notesDayNumber").textContent=d.getDate();
  $("notesDayName").textContent=d.toLocaleDateString(undefined,{weekday:"long"});
  $("notesMonthYear").textContent=d.toLocaleDateString(undefined,{month:"long",year:"numeric"});
  const entry=journalEntries[journalDate] || {weather:"",mood:"",water:[],sleep:"",affirmation:"",gratitude:"",journal:""};
  $("notesSleep").value=entry.sleep || "";
  $("notesAffirmation").value=entry.affirmation || "";
  $("notesGratitude").value=entry.gratitude || "";
  $("notesJournal").value=entry.journal || "";
  document.querySelectorAll("#notesWeatherChoices [data-weather],#notesMoodChoices [data-mood]").forEach(b=>{
    const selected=b.dataset.weather ? b.dataset.weather===entry.weather : b.dataset.mood===entry.mood;
    b.classList.toggle("active",selected);
    b.setAttribute("aria-pressed",String(selected));
  });
  document.querySelectorAll("#notesWater [data-water]").forEach(b=>{
    const active=(entry.water||[]).includes(Number(b.dataset.water));
    b.classList.toggle("active",active);
    b.setAttribute("aria-pressed",String(active));
  });
  $("notesWaterCount").textContent=`${(entry.water||[]).length} of 8 checked`;
  $("notesSaveStatus").textContent="Saved on this device";
  updateJournalWordCount();
}
function changeJournalDate(offset) {
  saveJournalEntry(false);
  const d=new Date(journalDate+"T12:00:00");
  d.setDate(d.getDate()+offset);
  journalDate=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  renderJournal();
}
$("notesPrevDay").addEventListener("click",()=>changeJournalDate(-1));
$("notesNextDay").addEventListener("click",()=>changeJournalDate(1));
$("notesToday").addEventListener("click",()=>{saveJournalEntry(false);journalDate=todayISO();renderJournal();});
$("notesDate").addEventListener("change",e=>{saveJournalEntry(false);journalDate=e.target.value||todayISO();renderJournal();});
["notesSleep","notesAffirmation","notesGratitude","notesJournal"].forEach(id=>{
  $(id).addEventListener("input",()=>{saveJournalEntry();});
});
$("notesJournal").addEventListener("input",updateJournalWordCount);
$("notesWeatherChoices").addEventListener("click",e=>{
  const b=e.target.closest("[data-weather]");if(!b)return;
  document.querySelectorAll("#notesWeatherChoices [data-weather]").forEach(x=>{const active=x===b;x.classList.toggle("active",active);x.setAttribute("aria-pressed",String(active));});
  saveJournalEntry();
});
$("notesMoodChoices").addEventListener("click",e=>{
  const b=e.target.closest("[data-mood]");if(!b)return;
  document.querySelectorAll("#notesMoodChoices [data-mood]").forEach(x=>{const active=x===b;x.classList.toggle("active",active);x.setAttribute("aria-pressed",String(active));});
  saveJournalEntry();
});
$("notesWater").addEventListener("click",e=>{
  const b=e.target.closest("[data-water]");if(!b)return;
  b.classList.toggle("active");
  b.setAttribute("aria-pressed",String(b.classList.contains("active")));
  $("notesWaterCount").textContent=`${document.querySelectorAll("#notesWater [data-water].active").length} of 8 checked`;
  saveJournalEntry();
});
renderJournal();

// Weekly routine tracker. Check-ins are stored by date and kept between visits.
const ROUTINE_KEY = "daydream-routines-v1";
const defaultRoutines = [
  {id:"morning-1",group:"morning",title:"Wake up and get ready"},
  {id:"morning-2",group:"morning",title:"Plan the day and set goals"},
  {id:"morning-3",group:"morning",title:"Write down one thing I'm grateful for"},
  {id:"morning-4",group:"morning",title:"Make breakfast"},
  {id:"morning-5",group:"morning",title:"Check important messages"},
  {id:"afternoon-1",group:"afternoon",title:"Take a short movement break"},
  {id:"afternoon-2",group:"afternoon",title:"Prioritize tasks and manage time"},
  {id:"afternoon-3",group:"afternoon",title:"Focus on one important task"},
  {id:"afternoon-4",group:"afternoon",title:"Connect with family or friends"},
  {id:"afternoon-5",group:"afternoon",title:"Review the day's progress"},
  {id:"evening-1",group:"evening",title:"Unwind and reset"},
  {id:"evening-2",group:"evening",title:"Make time for a hobby"},
  {id:"evening-3",group:"evening",title:"Prepare for tomorrow"},
  {id:"evening-4",group:"evening",title:"Read, journal, or reflect"},
  {id:"evening-5",group:"evening",title:"Settle in for the night"}
];
function loadRoutines(){
  try{const saved=JSON.parse(localStorage.getItem(ROUTINE_KEY));if(saved&&Array.isArray(saved.items)&&saved.checkins&&typeof saved.checkins==="object")return saved;}catch(e){}
  return {items:defaultRoutines.map(x=>({...x})),checkins:{}};
}
let routineData=loadRoutines();
let routineWeekOffset=0;
const routineGroups=[
  {id:"morning",title:"Morning",subtitle:"Start the day at your own pace.",mark:"☀"},
  {id:"afternoon",title:"Afternoon",subtitle:"Find a little focus in the middle of the day.",mark:"◒"},
  {id:"evening",title:"Evening",subtitle:"Make space to slow down and reset.",mark:"◐"}
];
function saveRoutines(){if(!tutorialActive)localStorage.setItem(ROUTINE_KEY,JSON.stringify(routineData));renderRoutines();}
function startOfRoutineWeek(offset=0){const d=new Date();d.setHours(12,0,0,0);const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day+offset*7);return d;}
function routineDateKey(date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;}
function renderRoutines(){
  if(!$("routineGroups"))return;
  const monday=startOfRoutineWeek(routineWeekOffset);
  const dates=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(monday.getDate()+i);return d;});
  const fmt={month:"short",day:"numeric"};
  $("routineWeekLabel").textContent=routineWeekOffset===0?"This week":`${dates[0].toLocaleDateString(undefined,fmt)} – ${dates[6].toLocaleDateString(undefined,fmt)}`;
  const total=routineData.items.length*7;let checked=0;
  routineData.items.forEach(item=>dates.forEach(date=>{if(routineData.checkins[`${item.id}_${routineDateKey(date)}`])checked++;}));
  $("routineWeekProgress").textContent=`${total?Math.round(checked/total*100):0}% complete`;
  $("routineGroups").innerHTML=routineGroups.map(group=>{
    const items=routineData.items.filter(item=>item.group===group.id);
    const rows=items.length?items.map(item=>{
      const checks=dates.map(date=>{const key=`${item.id}_${routineDateKey(date)}`;const done=!!routineData.checkins[key];return `<label class="routine-check-cell"><input type="checkbox" data-routine-check="${escapeHTML(key)}" aria-label="${escapeHTML(item.title)} on ${date.toLocaleDateString(undefined,{weekday:"long"})}" ${done?"checked":""}><span></span></label>`;}).join("");
      return `<div class="routine-item-row"><div class="routine-item-title"><span class="routine-item-bullet"></span><span>${escapeHTML(item.title)}</span><div class="routine-item-actions"><button class="icon-button" data-routine-edit="${escapeHTML(item.id)}" aria-label="Edit ${escapeHTML(item.title)}" title="Edit">✎</button><button class="icon-button" data-routine-delete="${escapeHTML(item.id)}" aria-label="Delete ${escapeHTML(item.title)}" title="Delete">×</button></div></div><div class="routine-checks">${checks}</div></div>`;
    }).join(""):`<p class="routine-empty">Nothing here yet. Add a habit to get started.</p>`;
    return `<section class="routine-group routine-${group.id}"><div class="routine-group-heading"><div class="routine-group-title"><span class="routine-period-mark">${group.mark}</span><div><h2>${group.title}</h2><p>${group.subtitle}</p></div></div><button class="routine-add-button" data-routine-add="${group.id}">＋ Add item</button></div><div class="routine-table"><div class="routine-table-head"><div class="routine-label-heading">YOUR HABITS</div><div class="routine-day-headings">${dates.map(date=>`<span><b>${date.toLocaleDateString(undefined,{weekday:"short"})}</b><small>${date.getDate()}</small></span>`).join("")}</div></div>${rows}</div></section>`;
  }).join("");
}
$("routinePrevWeek").addEventListener("click",()=>{routineWeekOffset--;renderRoutines();});
$("routineNextWeek").addEventListener("click",()=>{routineWeekOffset++;renderRoutines();});
$("routineThisWeek").addEventListener("click",()=>{routineWeekOffset=0;renderRoutines();});
$("routineGroups").addEventListener("change",e=>{const input=e.target.closest("[data-routine-check]");if(!input)return;if(input.checked)routineData.checkins[input.dataset.routineCheck]=true;else delete routineData.checkins[input.dataset.routineCheck];if(!tutorialActive)localStorage.setItem(ROUTINE_KEY,JSON.stringify(routineData));renderRoutines();});
$("routineGroups").addEventListener("click",e=>{
  const add=e.target.closest("[data-routine-add]"),edit=e.target.closest("[data-routine-edit]"),del=e.target.closest("[data-routine-delete]");
  if(add){const title=prompt(`Add a ${add.dataset.routineAdd} routine item:`);if(title&&title.trim()){routineData.items.push({id:makeId(),group:add.dataset.routineAdd,title:title.trim().slice(0,100)});saveRoutines();}}
  if(edit){const item=routineData.items.find(x=>x.id===edit.dataset.routineEdit);if(!item)return;const title=prompt("Edit this routine item:",item.title);if(title&&title.trim()){item.title=title.trim().slice(0,100);saveRoutines();}}
  if(del){const item=routineData.items.find(x=>x.id===del.dataset.routineDelete);if(!item||!confirm(`Delete "${item.title}" from your routine?`))return;routineData.items=routineData.items.filter(x=>x.id!==item.id);Object.keys(routineData.checkins).forEach(key=>{if(key.startsWith(item.id+"_"))delete routineData.checkins[key];});saveRoutines();}
});

// Weather uses the free Open-Meteo geocoding and forecast endpoints; no API key required.
const weatherCodes={0:["Clear sky","☀"],1:["Mainly clear","🌤"],2:["Partly cloudy","⛅"],3:["Overcast","☁"],45:["Fog","🌫"],48:["Rime fog","🌫"],51:["Light drizzle","🌦"],53:["Drizzle","🌦"],55:["Heavy drizzle","🌧"],61:["Light rain","🌦"],63:["Rain","🌧"],65:["Heavy rain","🌧"],71:["Light snow","🌨"],73:["Snow","❄"],75:["Heavy snow","❄"],80:["Rain showers","🌦"],81:["Rain showers","🌧"],82:["Heavy showers","🌧"],95:["Thunderstorm","⛈"],96:["Thunderstorm","⛈"],99:["Thunderstorm","⛈"]};
async function loadWeather(place) {
  const query=place.trim();if(!query)return showToast("Enter a city or ZIP code first.");
  $("weatherSearch").textContent="…";
  try{
    const geo=await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`);
    const gd=await geo.json();if(!gd.results?.length)throw new Error("Location not found");
    const loc=gd.results[0];
    const response=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,apparent_temperature,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto&forecast_days=7`);
    const weather=await response.json();const c=weather.current;const desc=weatherCodes[c.weather_code]||["Current conditions","☁"];
    $("weatherPlace").textContent=`Today · ${loc.name}${loc.admin1?", "+loc.admin1:""}`;
    $("weatherTemp").textContent=`${Math.round(c.temperature_2m)}°`;
    $("weatherFeels").textContent=`Feels like ${Math.round(c.apparent_temperature)}°F`;
    $("weatherSummary").textContent=desc[0];
    $("weatherSymbol").textContent=desc[1];
    $("forecastRow").innerHTML=weather.daily.time.map((day,i)=>{
      const dt=new Date(day+"T12:00:00"), code=weather.daily.weather_code[i], info=weatherCodes[code]||["Conditions","☁"];
      return `<div class="forecast-day"><strong>${i===0?"Today":dt.toLocaleDateString(undefined,{weekday:"short"})}</strong><span class="forecast-icon">${info[1]}</span><b>${Math.round(weather.daily.temperature_2m_max[i])}°</b><small>${Math.round(weather.daily.temperature_2m_min[i])}°</small></div>`;
    }).join("");
    $("weatherUpdated").textContent="Updated just now · Open-Meteo";
    localStorage.setItem("daydream-weather-place",query);
  }catch(err){$("weatherSummary").textContent=err.message==="Location not found"?"Couldn't find that location. Try a nearby city.":"Weather couldn't load. Check your connection and try again.";showToast("Weather couldn't be updated.");}
  finally{$("weatherSearch").textContent="Update";}
}
$("weatherSearch").addEventListener("click",()=>loadWeather($("weatherLocation").value));
$("weatherLocation").addEventListener("keydown",e=>{if(e.key==="Enter")loadWeather($("weatherLocation").value);});
const savedWeather=localStorage.getItem("daydream-weather-place");
if(savedWeather){$("weatherLocation").value=savedWeather;loadWeather(savedWeather);}

// Push notifications: device subscriptions are stored against the signed-in account.
let daydreamPushEnabledOnThisDevice = false;
function updateNotificationStatus(messageOverride = "") {
  const supported = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
  const status = $("notificationStatus");
  if (messageOverride) status.textContent = messageOverride;
  else if (!supported) status.textContent = "This browser or device does not support background push notifications.";
  else if (Notification.permission === "denied") status.textContent = "Notifications are blocked in browser settings. Change that permission to enable reminders.";
  else if (Notification.permission === "granted") status.textContent = "Notifications are allowed. Enable this device to receive reminders while Daydream is closed.";
  else status.textContent = "Push notifications are not enabled yet.";
  $("notificationDot").style.display = supported && Notification.permission === "granted" ? "block" : "none";
}
function base64UrlToUint8Array(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, char => char.charCodeAt(0));
}
function getDaydreamDeviceLabel() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "Apple device";
  if (/Windows/i.test(ua)) return "Windows device";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac device";
  return "This device";
}
async function savePushSubscription(subscription) {
  const user = window.DAYDREAM_USER;
  const client = window.DaydreamAuth?.client;
  if (!user?.id || !client) throw new Error("Sign in to Daydream before enabling device notifications.");
  const subscriptionJson = subscription.toJSON();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { error } = await client.from("push_subscriptions").upsert({
    user_id: user.id,
    endpoint: subscription.endpoint,
    subscription: subscriptionJson,
    device_label: getDaydreamDeviceLabel(),
    timezone,
    enabled: true,
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id,endpoint" });
  if (error) throw error;
  daydreamPushEnabledOnThisDevice = true;
  localStorage.setItem(`daydream-push-enabled:${user.id}`, "true");
}
async function syncExistingPushSubscription() {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || Notification.permission !== "granted") return;
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if (existing && window.DAYDREAM_USER?.id) await savePushSubscription(existing);
  } catch (error) {
    console.warn("Daydream push subscription sync:", error);
  }
}
async function enablePushNotifications() {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    updateNotificationStatus("This browser or device does not support background push notifications. You can still use reminders while Daydream is open.");
    return;
  }
  if (!window.DAYDREAM_USER?.id || !window.DaydreamAuth?.client) {
    showToast("Please sign in before enabling notifications.");
    return;
  }
  const publicKey = window.DAYDREAM_VAPID_PUBLIC_KEY || "";
  if (!publicKey || publicKey.includes("PASTE_PUBLIC")) {
    showToast("Finish the VAPID key setup first. See PUSH_SETUP_README.txt.");
    return;
  }
  try {
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") {
      updateNotificationStatus(permission === "denied" ? "Notifications are blocked in your browser settings." : "Notification permission was not granted.");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(publicKey)
      });
    }
    await savePushSubscription(subscription);
    updateNotificationStatus("Push notifications are enabled on this device. Task reminders can arrive while Daydream is closed.");
    showToast("Push notifications enabled on this device.");
  } catch (error) {
    console.error("Daydream push setup:", error);
    updateNotificationStatus("Could not enable push notifications. Check browser permission and your Supabase setup.");
    showToast(error.message || "Couldn't enable push notifications.");
  }
}
$("enableNotifications").addEventListener("click", enablePushNotifications);
$("notificationBell").addEventListener("click", () => { showView("calendar"); $("enableNotifications").focus(); });
document.addEventListener("daydream:authenticated", () => syncExistingPushSubscription());
if (window.DAYDREAM_USER) syncExistingPushSubscription();
updateNotificationStatus();

// Open-app fallback. Background delivery is handled by the server and service worker.
// A reminder is only marked locally after a notification is successfully displayed.
async function checkReminders() {
  if (!("Notification" in window) || Notification.permission !== "granted" || daydreamPushEnabledOnThisDevice) return;
  const now = Date.now();
  for (const task of data.tasks) {
    if (task.done || task.reminderMinutes === "" || !task.date || !task.time || task.reminderSent) continue;
    const due = new Date(`${task.date}T${task.time}`).getTime();
    const reminder = due - Number(task.reminderMinutes) * 60000;
    if (now >= reminder && now <= due + 5 * 60000) {
      try {
        const label = Number(task.reminderMinutes) === 0 ? "It's time" : `Coming up in ${task.reminderMinutes} minutes`;
        const registration = await navigator.serviceWorker?.ready;
        if (registration?.showNotification) {
          await registration.showNotification("Daydream reminder", { body: `${label}: ${task.title}`, tag: String(task.id), icon: "./daydream-icon.svg", data: { url: "./" } });
        } else {
          new Notification("Daydream reminder", { body: `${label}: ${task.title}`, tag: String(task.id) });
        }
        task.reminderSent = true;
        persistData();
      } catch (error) {
        console.warn("Daydream local reminder:", error);
      }
    }
  }
}
setInterval(checkReminders, 30000);
const now = new Date();
$("todayDate").textContent = now.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"});
render();


// PWA install prompt. The browser decides when installation is available.
let daydreamInstallPrompt = null;
const installButton = $("installAppButton");
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  daydreamInstallPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!daydreamInstallPrompt) return;
  daydreamInstallPrompt.prompt();
  await daydreamInstallPrompt.userChoice;
  daydreamInstallPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  installButton.hidden = true;
  showToast("Daydream has been installed.");
});

// User-selectable website color palettes; saved on this device.
const calendarThemes = ["lavender", "ocean", "sage", "slate", "sunset"];

function setCalendarTheme(theme) {
  if (!calendarThemes.includes(theme)) theme = "lavender";

  // Apply the selected palette to the whole website.
  document.body.dataset.calendarTheme = theme;
  document.body.dataset.theme = theme;

  // Remember the selection in this browser.
  localStorage.setItem("daydream-calendar-theme", theme);

  // Keep every palette selector in sync.
  document.querySelectorAll("[data-calendar-theme]").forEach(button => {
    const active = button.dataset.calendarTheme === theme;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

// Connect the palette buttons.
document.querySelectorAll("[data-calendar-theme]").forEach(button => {
  button.addEventListener("click", () => {
    setCalendarTheme(button.dataset.calendarTheme);
  });
});

// Restore the saved palette when Daydream opens.
setCalendarTheme(
  localStorage.getItem("daydream-calendar-theme") || "lavender"
);


/* Daydream first-run guided walkthrough (temporary demo data never reaches storage). */
const TUTORIAL_DONE_KEY = "daydream-walkthrough-complete-v1";
let tutorialActive = false;
let tutorialStepIndex = 0;
let tutorialSnapshot = null;
let tutorialResizeHandler = null;
const tutorialSteps = [
  {view:"home",target:"#homeView .welcome-row",title:"Welcome to your space",description:"Daydream brings your tasks, routines, calendar, and daily reflections together. This quick tour will show you where everything lives.",tip:"You can move through the tour with Back and Next, or skip it whenever you like."},
  {view:"home",target:".weather-card",title:"Start with a quick weather check",description:"Add your city or ZIP code to see the local conditions and a seven-day forecast. Weather is optional, so you can leave it blank if you prefer.",tip:"The forecast needs an internet connection."},
  {view:"home",target:".focus-card",title:"Choose a gentle starting point",description:"This focus card offers a simple nudge when you're not sure where to begin. Use See my tasks to jump straight to your task list."},
  {view:"home",target:".stats-grid",title:"See your day at a glance",description:"These cards summarize tasks due today, completed tasks, and what's coming up. The progress ring below gives you another quick view of today's progress."},
  {view:"tasks",target:"#newTaskButton",title:"Add a task",description:"Create a task with a title, due date, optional time, priority, category, notes, and a reminder. You can edit or delete it later.",tip:"Try the New task button after the walkthrough to add your first real task."},
  {view:"tasks",target:".task-toolbar",title:"Find the right task quickly",description:"Use the filters to switch between all tasks, today's tasks, upcoming tasks, and completed tasks. Search helps you find a task by its title or details."},
  {view:"calendar",target:"#calendarView .calendar-panel",title:"See your plans on the calendar",description:"Tasks with due dates appear on their calendar days. Select a date to see its tasks, or use the arrows to move between months."},
  {view:"routines",target:"#routineGroups",title:"Build routines that fit your day",description:"Your routines are grouped into Morning, Afternoon, and Evening. Check a day when you complete a habit, and add, edit, or remove habits as your needs change.",tip:"A routine is a guide, not a rule. You can change it at any time."},
  {view:"brain",target:"#brainInput",title:"Capture thoughts in Brain Dump",description:"Use Quick thoughts to get ideas, reminders, and loose ends out of your head. Save a thought to keep it handy for later."},
  {view:"brain",target:".brain-journal",title:"Make space for a daily reflection",description:"The journal keeps an entry for each date. You can record the weather, mood, water check-ins, sleep, an affirmation, gratitude, and anything you'd like to write about."},
  {view:"home",target:".sidebar-theme",title:"Make Daydream feel like yours",description:"Choose Lavender, Ocean, Sage, Slate, or Sunset. Your selected palette is remembered in this browser."},
  {view:"home",target:"#notificationBell",title:"Choose your reminder settings",description:"Open notification settings to choose which reminders you want. Your future account settings will let your preferences follow you between devices.",tip:"Notifications require permission and supported browser/device features. Background push reminders will be connected in a later app-conversion stage."}
];
function tutorialClone(value){return JSON.parse(JSON.stringify(value));}
function startTutorial(){
  if(tutorialActive)return;
  tutorialSnapshot={data:tutorialClone(data),journalEntries:tutorialClone(journalEntries),routineData:tutorialClone(routineData),journalDate,routineWeekOffset,currentFilter,calendarCursor:calendarCursor.toISOString(),selectedCalendarDate};
  tutorialActive=true;
  const today=todayISO();
  data={tasks:[
    {id:"tour-task-today",title:"Choose one small priority",date:today,time:"",reminderMinutes:"",reminderSent:false,priority:"medium",category:"Personal",notes:"A temporary example task",done:false},
    {id:"tour-task-upcoming",title:"Review the week ahead",date:(()=>{const d=new Date();d.setDate(d.getDate()+2);return dateKey(d);})(),time:"",reminderMinutes:"",reminderSent:false,priority:"gentle",category:"Planning",notes:"Another example",done:false}
  ],thoughts:[{id:"tour-thought",text:"An idea, reminder, or something to come back to later.",created:new Date().toISOString()}]};
  routineData=tutorialClone(routineData);
  if(!routineData.items.length)routineData.items=defaultRoutines.map(x=>({...x}));
  const todayRoutineKey=`${routineData.items[0]?.id||"morning-1"}_${today}`;
  routineData.checkins[todayRoutineKey]=true;
  journalDate=today;
  journalEntries=tutorialClone(journalEntries);
  journalEntries[today]={weather:"sunny",mood:"good",water:[0,1,2],sleep:"8",affirmation:"I can take things one step at a time.",gratitude:"A quiet moment and a good cup of tea.",journal:"Today, I want to focus on one thing at a time. This is temporary example text."};
  currentFilter="all";routineWeekOffset=0;
  render();renderRoutines();renderJournal();
  $("daydreamTutorial").classList.add("open");
  $("daydreamTutorial").setAttribute("aria-hidden","false");
  tutorialStepIndex=0;
  showTutorialStep();
  tutorialResizeHandler=()=>positionTutorialSpotlight();
  window.addEventListener("resize",tutorialResizeHandler);
  window.addEventListener("scroll",tutorialResizeHandler,true);
}
function positionTutorialSpotlight(){
  if(!tutorialActive)return;
  const step=tutorialSteps[tutorialStepIndex];
  const target=document.querySelector(step.target);
  const overlay=$("daydreamTutorial");
  overlay.querySelectorAll(".tutorial-highlight").forEach(el=>el.classList.remove("tutorial-highlight"));
  const shades=[...overlay.querySelectorAll(".tutorial-shade")];
  if(!target){shades.forEach(el=>{el.style.display="block";el.style.cssText+=";inset:0";});return;}
  const r=target.getBoundingClientRect();
  const pad=8,left=Math.max(0,r.left-pad),top=Math.max(0,r.top-pad),right=Math.min(window.innerWidth,r.right+pad),bottom=Math.min(window.innerHeight,r.bottom+pad);
  target.classList.add("tutorial-highlight");
  const rects=[
    {top:0,left:0,width:"100%",height:top},
    {top:top,left:0,width:left,height:Math.max(0,bottom-top)},
    {top:top,left:right,width:Math.max(0,window.innerWidth-right),height:Math.max(0,bottom-top)},
    {top:bottom,left:0,width:"100%",height:Math.max(0,window.innerHeight-bottom)}
  ];
  shades.forEach((el,i)=>{const q=rects[i];el.style.display="block";el.style.top=`${q.top}px`;el.style.left=`${q.left}px`;el.style.width=typeof q.width==="number"?`${q.width}px`:q.width;el.style.height=`${q.height}px`;});
}
function showTutorialStep(){
  const step=tutorialSteps[tutorialStepIndex];
  if(!step)return;
  if(step.view)showView(step.view);
  if(step.target.startsWith(".sidebar")){ $("sidebar").classList.add("open","tutorial-sidebar-front"); }
  else { $("sidebar").classList.remove("tutorial-sidebar-front"); if(window.innerWidth<=760)$("sidebar").classList.remove("open"); }
  $("tutorialCount").textContent=`STEP ${tutorialStepIndex+1} OF ${tutorialSteps.length}`;
  $("tutorialTitle").textContent=step.title;
  $("tutorialDescription").textContent=step.description;
  $("tutorialTip").textContent=step.tip||"";
  $("tutorialTip").hidden=!step.tip;
  $("tutorialProgressFill").style.width=`${((tutorialStepIndex+1)/tutorialSteps.length)*100}%`;
  $("tutorialBack").disabled=tutorialStepIndex===0;
  $("tutorialNext").textContent=tutorialStepIndex===tutorialSteps.length-1?"Finish":"Next";
  requestAnimationFrame(()=>{
    const target=document.querySelector(step.target);
    if(target)target.scrollIntoView({behavior:"auto",block:"center",inline:"nearest"});
    setTimeout(positionTutorialSpotlight,100);
  });
}
function finishTutorial(){
  if(!tutorialActive)return;
  tutorialActive=false;
  if(tutorialResizeHandler){window.removeEventListener("resize",tutorialResizeHandler);window.removeEventListener("scroll",tutorialResizeHandler,true);tutorialResizeHandler=null;}
  document.querySelectorAll(".tutorial-highlight").forEach(el=>el.classList.remove("tutorial-highlight"));
  $("daydreamTutorial").classList.remove("open");
  $("daydreamTutorial").setAttribute("aria-hidden","true");
  $("sidebar").classList.remove("open","tutorial-sidebar-front");
  if(tutorialSnapshot){
    data=tutorialSnapshot.data;journalEntries=tutorialSnapshot.journalEntries;routineData=tutorialSnapshot.routineData;
    journalDate=tutorialSnapshot.journalDate;routineWeekOffset=tutorialSnapshot.routineWeekOffset;currentFilter=tutorialSnapshot.currentFilter;
    calendarCursor=new Date(tutorialSnapshot.calendarCursor);selectedCalendarDate=tutorialSnapshot.selectedCalendarDate;
  }
  tutorialSnapshot=null;
  render();renderRoutines();renderJournal();
  showView("home");
  localStorage.setItem(TUTORIAL_DONE_KEY,"true");
  showToast("You're all set. Your space is ready.");
}
$("tutorialNext").addEventListener("click",()=>{if(tutorialStepIndex<tutorialSteps.length-1){tutorialStepIndex++;showTutorialStep();}else finishTutorial();});
$("tutorialBack").addEventListener("click",()=>{if(tutorialStepIndex>0){tutorialStepIndex--;showTutorialStep();}});
$("tutorialSkip").addEventListener("click",finishTutorial);
$("replayWalkthrough").addEventListener("click",startTutorial);
// Start onboarding only after a user has successfully authenticated.
document.addEventListener("daydream:authenticated", () => {
  if (!localStorage.getItem(TUTORIAL_DONE_KEY)) setTimeout(startTutorial, 450);
});
