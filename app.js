const $ = s => document.querySelector(s);
const view = $("#view");
let db, tab = "Today", drawn = 0, month = new Date(), ticker;

// build elements safely: typed text is never treated as HTML
function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k !== null && k !== undefined));
  return n;
}
function say(text) { $("#msg").textContent = text || ""; $("#msg").hidden = !text; }
async function run(query) {
  const { data, error } = await query;
  if (error) { say("Something went wrong: " + error.message); throw error; }
  return data;
}
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const at = (d, hm) => { const [h, m] = hm.split(":"); const x = new Date(d); x.setHours(+h, +m, 0, 0); return x; };
function weekStart(d = new Date()) { const x = new Date(d); x.setHours(0,0,0,0); x.setDate(x.getDate() - (x.getDay()+6)%7); return x; }
const hours = e => ((e.ended_at ? new Date(e.ended_at) : new Date()) - new Date(e.started_at)) / 36e5;
const dur = h => { const m = Math.round(h*60); return `${Math.floor(m/60)}h ${pad(m%60)}m`; };
const time = s => new Date(s).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
const naira = n => "₦" + Number(n).toLocaleString("en-NG");
const panel = (title, ...kids) => el("div", {className:"panel"}, title ? el("h2", {textContent:title}) : null, ...kids);
const card = (title, sub, ...right) => el("div", {className:"row"}, el("div", {}, el("strong", {textContent:title}), el("small", {textContent:sub || ""})), el("div", {}, ...right));
const header = (title, sub, pill) => { const n = el("div", {className:"head"}, el("div", {}, el("small", {textContent:sub || ""}), el("h1", {textContent:title})), pill ? el("div", {className:"pill", textContent:pill}) : null);
  const p = PHOTOS[PAGE_PHOTO[tab] ?? 0]; if (p) n.style.setProperty("--cover", `url("${photoUrl(p, 1400)}")`); return n; };
const stat = (label, value, note) => el("div", {className:"panel"}, el("small", {textContent:label}), el("span", {className:"big", textContent:value}), el("small", {textContent:note || ""}));
const btn = (text, onclick, main) => el("button", {type:"button", textContent:text, onclick, className: main ? "main" : ""});
const bar = (value, max) => el("progress", {value: Math.min(value, max), max});
const badge = status => el("span", {className:"badge " + status.split(" ")[0], textContent:status});
const total = list => list.reduce((s,e) => s + hours(e), 0);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const blocksFor = d => BLOCKS.filter(b => b.days.includes(d.getDay())).sort((a,b) => a.start.localeCompare(b.start));

function statusOf(b, day, entries) {
  const now = new Date();
  const first = entries.filter(e => e.block_key === b.key && ymd(new Date(e.started_at)) === ymd(day))
    .sort((x,y) => x.started_at.localeCompare(y.started_at))[0];
  if (first) return new Date(first.started_at) - at(day, b.start) <= 15*60000 ? "On time" : "Late";
  if (now > at(day, b.end)) return "Missed";
  return now >= at(day, b.start) ? "Now" : "Upcoming";
}

async function running() { return (await run(db.from("entries").select("*").is("ended_at", null)))[0]; }
async function stop(id) { await run(db.from("entries").update({ended_at: new Date().toISOString()}).eq("id", id)); }
async function start(area, label, block_key, task_id) {
  const now = await running();
  if (now) await stop(now.id);
  await run(db.from("entries").insert({area, label, block_key, task_id: task_id || null, started_at: new Date().toISOString()}));
  render();
}
const since = d => run(db.from("entries").select("*").gte("started_at", d.toISOString()).order("started_at", {ascending:false}));
const weekEntries = () => since(weekStart());

const entryRow = e => card(e.label, `${new Date(e.started_at).toDateString()} · ${time(e.started_at)} to ${e.ended_at ? time(e.ended_at) : "now"} · ${dur(hours(e))}`,
  btn("Delete", async () => { if (confirm("Delete this entry?")) { await run(db.from("entries").delete().eq("id", e.id)); render(); } }));

const targetBars = entries => AREAS.flatMap(a => {
  const h = total(entries.filter(e => e.area === a)), t = TARGETS[a];
  return t ? [el("div", {textContent:`${a}: ${dur(h)} of ${t}h`}), bar(h, t)] : [];
});

function manualForm() {
  const area = el("select", {}, ...AREAS.map(a => el("option", {textContent:a})));
  const label = el("input", {placeholder:"What did you do?", required:true});
  const from = el("input", {type:"datetime-local", required:true});
  const to = el("input", {type:"datetime-local", required:true});
  return el("details", {}, el("summary", {textContent:"+ Log time manually"}), el("form", {onsubmit: async ev => {
    ev.preventDefault();
    if (new Date(to.value) <= new Date(from.value)) return say("The end time must be after the start time.");
    await run(db.from("entries").insert({area: area.value, label: label.value, started_at: new Date(from.value).toISOString(), ended_at: new Date(to.value).toISOString()}));
    render();
  }}, area, label, el("label", {}, "From ", from), el("label", {}, "To ", to), el("button", {textContent:"Add"})));
}

const views = {
  async Today() {
    const now = new Date(), today = ymd(now);
    const [entries, live, days, tasks] = await Promise.all([weekEntries(), running(), run(db.from("days").select("*").eq("day", today)), allTasks()]);
    const due = tasks.filter(t => t.done_on === today || (!t.done_on && t.due <= today));
    const [habits, hlogs, checks, goals, ms] = await Promise.all([run(db.from("habits").select("*").order("created_at", {ascending:true})), run(db.from("habit_logs").select("*").eq("day", today)),
      run(db.from("checkins").select("*").eq("day", today)), run(db.from("goals").select("*")), run(db.from("milestones").select("*").eq("month", thisMonth()))]);
    const titleOf = id => goals.find(g => g.id === id)?.title;
    const monthList = [...ms].sort((a,b) => Number(a.done) - Number(b.done)).slice(0, 5);
    const mine = entries.filter(e => ymd(new Date(e.started_at)) === today);
    const greet = now.getHours() < 12 ? "morning" : now.getHours() < 17 ? "afternoon" : "evening";
    const todays = blocksFor(now);

    let timer;
    if (live) {
      const clock = el("span", {className:"big"});
      const tick = () => { const s = Math.floor((new Date() - new Date(live.started_at))/1000); clock.textContent = `${pad(Math.floor(s/3600))}:${pad(Math.floor(s/60)%60)}:${pad(s%60)}`; };
      tick(); ticker = setInterval(tick, 1000);
      const block = BLOCKS.find(b => b.key === live.block_key);
      timer = panel("", card(live.label, `${live.area} · started ${time(live.started_at)}`, clock, " ", btn("Stop", async () => { await stop(live.id); render(); }, true)),
        block && now > at(live.started_at, block.end) ? el("div", {className:"warn", textContent:"This timer is past its block. Are you still working?"}) : null);
    } else {
      const label = el("input", {type:"text", placeholder:"What are you working on?", required:true});
      const area = el("select", {}, ...AREAS.map(a => el("option", {textContent:a})));
      timer = panel("", el("form", {onsubmit: ev => { ev.preventDefault(); start(area.value, label.value, null); }}, label, area, el("button", {textContent:"▶ Start", className:"main"})),
        todays.length ? el("div", {className:"chips"}, el("small", {textContent:"Quick start"}), ...todays.map(b => btn("▶ " + b.label, () => start(b.area, b.label, b.key)))) : null);
    }
    timer.classList.add("timer");
    timer.append(manualForm());

    const plan = panel("Today's blocks", ...todays.map(b => card(b.label, `${b.start} to ${b.end}`, badge(statusOf(b, now, entries)))),
      todays.length ? null : el("p", {textContent:"No work blocks today. Rest, and do your Sunday review."}));

    const d = days[0] || {};
    const sleep = el("input", {type:"number", min:0, max:24, step:0.25, placeholder:"Hours slept", value: d.sleep_hours ?? ""});
    const moved = el("input", {type:"checkbox", checked: !!d.exercised});
    const health = panel("Health check-in", el("form", {onsubmit: async ev => {
      ev.preventDefault();
      await run(db.from("days").upsert({day: today, sleep_hours: sleep.value === "" ? null : +sleep.value, exercised: moved.checked}, {onConflict:"user_id,day"}));
      say("Saved.");
    }}, sleep, el("label", {}, moved, " I exercised"), el("button", {textContent:"Save"})));

    return [header(`Good ${greet}, Margaret`, now.toDateString(), `${dur(total(mine))} today · ${dur(total(entries))} this week`), timer,
      el("div", {className:"grid"},
        el("div", {}, checkinPanel(checks, today), panel("To-do today", ...due.map(taskRow), none(due, "Nothing on your list yet."), taskForm()), plan, health),
        el("div", {}, panel("Vision board", el("div", {className:"thumbs"}, ...PHOTOS.slice(0, 4).map(p => el("img", {src:photoUrl(p, 400), alt:p.cap, loading:"lazy", onerror: ev => ev.target.remove()})))), panel("Habits today", habitChips(habits, hlogs, today), none(habits, "Add a habit on the Habits page.")),
          panel(`${MONTHS[thisMonth()-1]} milestones`, ...monthList.map(m => milestoneRow(m, titleOf(m.goal_id))), none(monthList, "Nothing set for this month. Add some under Goals.")),
          panel("Today's entries", ...mine.map(entryRow), mine.length ? null : el("p", {textContent:"Nothing logged yet today."})),
          panel("This week against your targets", ...targetBars(entries))))];
  },

  async "My week"() {
    const monday = weekStart();
    const all = await since(addDays(monday, -49));
    const inWeek = from => all.filter(e => { const t = new Date(e.started_at); return t >= from && t < addDays(from, 7); });
    const week = inWeek(monday), last = inWeek(addDays(monday, -7));
    const days = [0,1,2,3,4,5,6].map(i => addDays(monday, i));
    const goal = Object.values(TARGETS).reduce((a,b) => a + b, 0);
    const cell = h => h ? dur(h) : "–";
    const table = el("table", {},
      el("tr", {}, el("th", {textContent:"Area"}), ...days.map(d => el("th", {textContent:d.toLocaleDateString("en-GB", {weekday:"short", day:"numeric"})})), el("th", {textContent:"Total"})),
      ...AREAS.map(a => { const list = week.filter(e => e.area === a); return el("tr", {}, el("td", {textContent:a}),
        ...days.map(d => el("td", {textContent:cell(total(list.filter(e => ymd(new Date(e.started_at)) === ymd(d))))})), el("td", {textContent:cell(total(list))})); }));
    const weeks = [7,6,5,4,3,2,1,0].map(n => { const from = addDays(monday, -7*n); return {from, h: total(inWeek(from))}; });
    const top = Math.max(goal, ...weeks.map(w => w.h));
    const chart = el("div", {className:"bars"}, ...weeks.map(w => { const fill = el("i"); fill.style.height = (w.h/top*100) + "px";
      return el("div", {}, el("span", {textContent: w.h ? dur(w.h) : ""}), fill, el("span", {textContent:w.from.toLocaleDateString("en-GB", {day:"numeric", month:"short"})})); }));
    return [header("My week", `${monday.toDateString()} to ${days[6].toDateString()}`, `Target: ${goal}h a week`),
      el("div", {className:"stats"}, stat("So far this week", dur(total(week)), `of ${goal}h`), stat("Sessions logged", String(week.length)), stat("Last week", dur(total(last)))),
      panel("Hours by area", el("div", {className:"scroll"}, table)),
      el("div", {className:"grid"}, panel("Targets", ...targetBars(week)), panel("Last 8 weeks", chart)),
      panel("Entries this week", ...week.map(entryRow), manualForm())];
  },

  async Attendance() {
    const first = new Date(month.getFullYear(), month.getMonth(), 1), end = new Date(month.getFullYear(), month.getMonth()+1, 1);
    const [entries, oldest] = await Promise.all([
      run(db.from("entries").select("*").gte("started_at", first.toISOString()).lt("started_at", end.toISOString())),
      run(db.from("entries").select("*").order("started_at", {ascending:true}).limit(1))
    ]);
    const began = oldest[0] ? ymd(new Date(oldest[0].started_at)) : null, today = ymd(new Date());
    const cells = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(n => el("div", {className:"dow", textContent:n}));
    for (let i = 0; i < (first.getDay()+6)%7; i++) cells.push(el("div", {className:"blank"}));
    const count = {"On time":0, Late:0, Missed:0};
    for (let d = new Date(first); d < end; d = addDays(d, 1)) {
      const blocks = blocksFor(d), key = ymd(d);
      const box = el("div", {}, el("strong", {textContent:String(d.getDate())}), el("br"));
      if (blocks.length && began && key >= began && key <= today) {
        const states = blocks.map(b => statusOf(b, d, entries));
        const done = states.filter(s => s === "On time" || s === "Late").length;
        const status = states.includes("Missed") ? "Missed" : states.includes("Late") ? "Late" : done ? "On time" : null;
        if (status) { if (key < today) count[status]++; box.append(badge(status), el("br"), el("small", {textContent:`${done}/${blocks.length}`})); }
      }
      cells.push(box);
    }
    const move = n => () => { month = new Date(first.getFullYear(), first.getMonth()+n, 1); render(); };
    return [header("Attendance", "Did you show up for your blocks?", `${count["On time"]} on time · ${count.Late} late · ${count.Missed} missed`),
      el("div", {className:"chips"}, btn("‹", move(-1)), el("strong", {textContent:first.toLocaleDateString("en-GB", {month:"long", year:"numeric"})}), btn("›", move(1))),
      el("p", {}, el("small", {textContent:"On time: every block started within 15 minutes. Late: all done, but some started late. Missed: at least one block not logged."})),
      el("div", {className:"cal"}, ...cells)];
  },

  async Money() {
    const rows = await run(db.from("money").select("*").order("day", {ascending:false}));
    const month = ymd(new Date()).slice(0,7);
    const sum = (kind, list) => list.filter(r => r.kind === kind).reduce((s,r) => s + Number(r.amount), 0);
    const these = rows.filter(r => r.day.startsWith(month));
    const out = [header("Money", "This month and all time"),
      el("div", {className:"stats"}, stat("Income this month", naira(sum("income", these)), `floor ${naira(INCOME_FLOOR)}`),
        stat("Spent this month", naira(sum("expense", these))), stat("Saved", naira(sum("savings", rows)), "all time"), stat("Invested", naira(sum("investment", rows)), "all time")),
      panel("Income floor", bar(sum("income", these), INCOME_FLOOR))];
    const kind = el("select", {}, ...["income","expense","savings","investment"].map(k => el("option", {textContent:k})));
    const category = el("input", {placeholder:"Category, e.g. Stafforaglobal, food", required:true});
    const amount = el("input", {type:"number", min:1, step:"any", placeholder:"Amount (₦)", required:true});
    const day = el("input", {type:"date", value: ymd(new Date()), required:true});
    out.push(panel("Add money", el("form", {onsubmit: async ev => {
      ev.preventDefault();
      await run(db.from("money").insert({kind: kind.value, category: category.value, amount: +amount.value, day: day.value}));
      render();
    }}, kind, category, amount, day, el("button", {textContent:"Add", className:"main"}))));
    out.push(panel("Records", ...rows.slice(0,50).map(r => card(`${naira(r.amount)} · ${r.category}`, `${r.kind} · ${r.day}`,
      btn("Delete", async () => { if (confirm("Delete this record?")) { await run(db.from("money").delete().eq("id", r.id)); render(); } })))));
    return out;
  },

  async Review() {
    const week = ymd(weekStart()), month = week.slice(0,7);
    const [entries, days, money, saved] = await Promise.all([
      weekEntries(),
      run(db.from("days").select("*").gte("day", week)),
      run(db.from("money").select("*").eq("kind","income").gte("day", week)),
      run(db.from("reviews").select("*").eq("week", week))
    ]);
    const study = entries.filter(e => e.area === "School").reduce((s,e) => s + hours(e), 0);
    const slept = days.filter(d => d.sleep_hours !== null);
    const r = saved[0] || {};
    const apps = el("input", {type:"number", min:0, value: r.applications ?? 0});
    const replies = el("textarea", {placeholder:"What replies came back?", value: r.replies || ""});
    const change = el("textarea", {placeholder:"What will you change next week?", value: r.next_change || ""});
    return [header("Sunday review", `Week of ${weekStart().toDateString()}`), el("div", {className:"stats"},
      stat("Study", dur(study), "hours this week"),
      stat("Exercise", String(days.filter(d => d.exercised).length), `target ${EXERCISE_TARGET} days`),
      stat("Sleep", slept.length ? (slept.reduce((s,d) => s + Number(d.sleep_hours), 0)/slept.length).toFixed(1) + "h" : "none logged", "average per logged night"),
      stat("Earned", naira(money.reduce((s,m) => s + Number(m.amount), 0)), "this week")),
      panel("Your notes", el("form", {onsubmit: async ev => {
        ev.preventDefault();
        await run(db.from("reviews").upsert({week, applications: +apps.value, replies: replies.value, next_change: change.value}, {onConflict:"user_id,week"}));
        say("Review saved.");
      }}, el("label", {}, "Applications and pitches sent: ", apps), replies, change, el("button", {textContent:"Save review", className:"main"})))];
  }
};

const TASK_AREAS = [...AREAS, "Faith", "Relationships", "Home"];
let historyDay;
let taskLog = [];
const allTasks = async () => {
  const [tasks, log] = await Promise.all([run(db.from("tasks").select("*").order("due", {ascending:true})), run(db.from("entries").select("*").not("task_id", "is", null))]);
  taskLog = log; return tasks;
};
const taskHours = id => total(taskLog.filter(e => e.task_id === id));

function taskRow(t) {
  const box = el("input", {type:"checkbox", checked: !!t.done_on, onchange: async () => {
    await run(db.from("tasks").update({done_on: box.checked ? ymd(new Date()) : null}).eq("id", t.id)); render();
  }});
  const late = !t.done_on && t.due < ymd(new Date());
  return el("div", {className:"row"},
    el("label", {}, box, " ", el("strong", {textContent:t.title}), el("small", {textContent:`${t.area} · due ${t.due}${late ? " · overdue" : ""}${t.done_on ? " · done " + t.done_on : ""}${taskLog.some(e => e.task_id === t.id) ? " · " + dur(taskHours(t.id)) + " spent" : ""}`})),
    t.done_on ? null : taskLog.some(e => e.task_id === t.id && !e.ended_at)
      ? btn("Stop", async () => { await stop(taskLog.find(e => e.task_id === t.id && !e.ended_at).id); render(); }, true)
      : btn("Start", () => start(t.area, t.title, null, t.id)),
    btn("Delete", async () => { if (confirm("Delete this task?")) { await run(db.from("tasks").delete().eq("id", t.id)); render(); } }));
}
function taskForm() {
  const title = el("input", {type:"text", placeholder:"Add a to-do", required:true});
  const area = el("select", {}, ...TASK_AREAS.map(a => el("option", {textContent:a, selected: a === "Personal"})));
  const due = el("input", {type:"date", value: ymd(new Date()), required:true});
  return el("form", {className:"stack", onsubmit: async ev => {
    ev.preventDefault();
    await run(db.from("tasks").insert({title: title.value, area: area.value, due: due.value}));
    render();
  }}, title, el("div", {className:"split"}, el("label", {}, el("small", {textContent:"Area"}), area), el("label", {}, el("small", {textContent:"Due"}), due)),
    el("div", {className:"actions"}, el("button", {textContent:"Add", className:"main"})));
}
const note = j => el("div", {className:"row"}, el("div", {}, el("small", {textContent:`${j.day} · ${time(j.created_at)}`}), el("div", {className:"note", textContent:j.body})),
  btn("Delete", async () => { if (confirm("Delete this journal entry?")) { await run(db.from("journal").delete().eq("id", j.id)); render(); } }));
const none = (list, text) => list.length ? null : el("p", {textContent:text});

const extra = {
  async Tasks() {
    const tasks = await allTasks(), today = ymd(new Date());
    const open = tasks.filter(t => !t.done_on), now = open.filter(t => t.due <= today), later = open.filter(t => t.due > today);
    const done = tasks.filter(t => t.done_on).sort((a,b) => b.done_on.localeCompare(a.done_on)).slice(0,30);
    return [header("Tasks", "Your to-do list", `${now.length} to do now`), panel("", taskForm()),
      panel("Time per task", ...tasks.filter(t => taskLog.some(e => e.task_id === t.id)).sort((a,b) => taskHours(b.id) - taskHours(a.id)).slice(0,15).map(t => card(t.title, `${t.area}${t.done_on ? " · done" : ""}`, el("strong", {textContent:dur(taskHours(t.id))}))), none(taskLog, "Press Start on a task to begin timing it.")),
      panel("Today and overdue", ...now.map(taskRow), none(now, "Nothing waiting.")),
      panel("Coming up", ...later.map(taskRow), none(later, "Nothing scheduled.")),
      panel("Done", ...done.map(taskRow), none(done, "Nothing finished yet."))];
  },

  async Journal() {
    const rows = await run(db.from("journal").select("*").order("created_at", {ascending:false}).limit(60));
    const body = el("textarea", {rows:8, placeholder:"What happened today? What are you thinking about?", required:true});
    const day = el("input", {type:"date", value: ymd(new Date()), required:true});
    return [header("Journal", "Only you can see this in the app"), panel("", el("form", {onsubmit: async ev => {
      ev.preventDefault();
      await run(db.from("journal").insert({day: day.value, body: body.value}));
      render();
    }}, body, day, el("button", {textContent:"Save entry", className:"main"}))),
      panel("Past entries", ...rows.map(note), none(rows, "No entries yet."))];
  },

  async History() {
    const key = historyDay || ymd(new Date()), day = at(key + "T00:00", "00:00");
    const [entries, tasks, days, money, notes, ideas, feelings] = await Promise.all([
      run(db.from("entries").select("*").gte("started_at", day.toISOString()).lt("started_at", addDays(day, 1).toISOString())),
      allTasks(),
      run(db.from("days").select("*").eq("day", key)),
      run(db.from("money").select("*").eq("day", key)),
      run(db.from("journal").select("*").eq("day", key)),
      run(db.from("thoughts").select("*").eq("day", key)),
      run(db.from("moods").select("*").eq("day", key))
    ]);
    const states = blocksFor(day).map(b => ({b, s: statusOf(b, day, entries)}));
    const did = states.filter(x => x.s === "On time" || x.s === "Late");
    const didNot = states.filter(x => x.s === "Missed");
    const open = states.filter(x => x.s === "Now" || x.s === "Upcoming");
    const finished = tasks.filter(t => t.done_on === key), unfinished = tasks.filter(t => t.due === key && t.done_on !== key);
    const block = x => card(x.b.label, `${x.b.start} to ${x.b.end}`, badge(x.s));
    const pick = el("input", {type:"date", value:key, onchange: () => { historyDay = pick.value; render(); }});
    const d = days[0];
    return [header("History", "What you did and did not do", `${did.length} blocks done · ${didNot.length} missed · ${finished.length} tasks done`),
      el("div", {className:"chips"}, el("small", {textContent:"Pick a day"}), pick), el("p"),
      el("div", {className:"grid"},
        panel("Did", ...did.map(block), ...finished.map(taskRow), did.length || finished.length ? null : el("p", {textContent:"Nothing logged."})),
        panel("Did not do", ...didNot.map(block), ...unfinished.map(taskRow), didNot.length || unfinished.length ? null : el("p", {textContent:"Nothing missed."})),
        open.length ? panel("Still ahead", ...open.map(block)) : null),
      panel("Time logged", ...entries.map(entryRow), none(entries, "No time logged.")),
      panel("Health and money", el("p", {textContent: d ? `Slept ${d.sleep_hours ?? "?"}h · ${d.exercised ? "Exercised" : "No exercise marked"}` : "No health check-in."}),
        ...money.map(r => card(r.category, r.kind, el("strong", {textContent:naira(r.amount)})))),
      panel("Mood", ...feelings.map(moodRow), none(feelings, "No mood logged.")),
      panel("Thoughts", ...ideas.map(thought), none(ideas, "Nothing captured.")),
      panel("Journal", ...notes.map(note), none(notes, "No entry for this day."))];
  }
};

const KINDS = ["Thought","Idea","Prayer","Dream","Dream list","Letter from future me","Research note","Lesson","Gratitude"];
const MOODS = ["Very low","Low","Okay","Good","Great"];
const FACES = ["😞","😕","😐","🙂","😄"];
const FEELINGS = ["Calm","Happy","Tired","Anxious","Stressed","Sad","Hopeful","Focused","Grateful","Angry","Lonely","Overwhelmed"];
const FACTORS = ["Sleep","School","Work","Money","Health","Faith","Family","Friends","Relationship","Exercise","Weather"];
let search = "";

function thoughtForm(done) {
  const body = el("textarea", {rows:4, placeholder:"What's on your mind?", required:true});
  const kind = el("select", {}, ...KINDS.map(k => el("option", {textContent:k})));
  const tags = el("input", {type:"text", placeholder:"Tags, e.g. memory, business"});
  return el("form", {className:"stack", onsubmit: async ev => {
    ev.preventDefault();
    await run(db.from("thoughts").insert({day: ymd(new Date()), kind: kind.value, body: body.value, tags: tags.value}));
    body.value = tags.value = "";
    done();
  }}, body, el("div", {className:"split"}, el("label", {}, el("small", {textContent:"Type"}), kind), el("label", {}, el("small", {textContent:"Tags"}), tags)),
    el("div", {className:"actions"}, el("button", {textContent:"Save", className:"main"})));
}
const thought = t => el("div", {className:"row"}, el("div", {}, el("small", {textContent:`${t.kind} · ${t.day} · ${time(t.created_at)}${t.tags ? " · " + t.tags : ""}`}), el("div", {className:"note", textContent:t.body})),
  btn("Delete", async () => { if (confirm("Delete this?")) { await run(db.from("thoughts").delete().eq("id", t.id)); render(); } }));
const moodRow = m => el("div", {className:"row"}, el("div", {}, el("strong", {textContent:`${m.score}/5 ${MOODS[m.score-1]}`}),
  el("small", {textContent:[m.day, time(m.created_at), m.feelings, m.factors && "affected by: " + m.factors].filter(Boolean).join(" · ")}), el("div", {className:"note", textContent:m.note})),
  btn("Delete", async () => { if (confirm("Delete this mood entry?")) { await run(db.from("moods").delete().eq("id", m.id)); render(); } }));
function chipPicker(names, shown) {
  const on = new Set(), wrap = el("div", {className:"chips"});
  const chips = names.map((n, i) => { const b = btn(n, () => { on.has(n) ? on.delete(n) : on.add(n); b.className = "chip" + (on.has(n) ? " on" : ""); b.setAttribute("aria-pressed", on.has(n)); }); b.className = "chip"; b.setAttribute("aria-pressed", false); b.hidden = i >= shown; return b; });
  wrap.append(...chips);
  if (shown < names.length) { const more = btn("More…", () => { chips.forEach(c => c.hidden = false); more.remove(); }); more.className = "chip more"; wrap.append(more); }
  return {node: wrap, value: () => [...on].join(", ")};
}
const average = list => list.length ? (list.reduce((a,b) => a + b, 0)/list.length).toFixed(1) : null;

Object.assign(extra, {
  async Thoughts() {
    const [thoughts, journal] = await Promise.all([
      run(db.from("thoughts").select("*").order("created_at", {ascending:false}).limit(1000)),
      run(db.from("journal").select("*").order("created_at", {ascending:false}).limit(1000))
    ]);
    const all = [...thoughts, ...journal.map(j => ({...j, kind:"Journal", tags:"", journal:true}))].sort((a,b) => b.created_at.localeCompare(a.created_at));
    const results = el("div");
    const find = el("input", {type:"search", placeholder:"Search everything you've written", value:search});
    const show = () => {
      search = find.value;
      const q = search.trim().toLowerCase();
      const hits = all.filter(t => !q || `${t.body} ${t.tags} ${t.kind} ${t.day}`.toLowerCase().includes(q));
      results.replaceChildren(...hits.slice(0,100).map(t => t.journal ? note(t) : thought(t)));
      if (!hits.length) results.append(el("p", {textContent:"Nothing found."}));
    };
    find.oninput = show; show();
    return [header("Thoughts", "Capture now, organise later", `${thoughts.length} saved`), panel("New", thoughtForm(render)), panel("Find", find, results)];
  },

  async Mood() {
    const from = addDays(new Date(), -29), key = ymd(from);
    const [moods, days] = await Promise.all([
      run(db.from("moods").select("*").gte("day", key).order("created_at", {ascending:false})),
      run(db.from("days").select("*").gte("day", key))
    ]);
    let score = null;
    const faces = MOODS.map((name, i) => { const b = el("button", {type:"button", className:"face", onclick: () => {
      score = i+1; faces.forEach(f => f.classList.toggle("on", f === b)); more.hidden = false; }}, el("span", {textContent:FACES[i]}), el("small", {textContent:name})); return b; });
    const feelings = chipPicker(FEELINGS, 6), factors = chipPicker(FACTORS, 6);
    const words = el("textarea", {rows:3, placeholder:"Why do you feel this way? (optional)"});
    const more = el("div", {hidden:true}, el("h3", {textContent:"I feel"}), feelings.node, el("h3", {textContent:"Affected by"}), factors.node, el("h3", {textContent:"Note"}), words,
      el("div", {className:"actions"}, el("button", {textContent:"Save mood", className:"main"})));
    const form = el("form", {className:"stack", onsubmit: async ev => {
      ev.preventDefault();
      if (!score) return say("Choose a mood from 1 to 5 first.");
      await run(db.from("moods").insert({day: ymd(new Date()), score, feelings: feelings.value(), factors: factors.value(), note: words.value}));
      render();
    }}, el("h3", {textContent:"How are you feeling?"}), el("div", {className:"faces"}, ...faces), more);
    const dayScore = d => average(moods.filter(m => m.day === d).map(m => m.score));
    const chart = el("div", {className:"bars"}, ...[...Array(30).keys()].map(i => { const d = addDays(from, i), v = dayScore(ymd(d));
      const fill = el("i", {title: `${ymd(d)}: ${v ?? "no entry"}`}); fill.style.height = (v ? v/5*110 : 0) + "px";
      return el("div", {}, fill, el("span", {textContent: i % 5 === 4 ? String(d.getDate()) : "\u00a0"})); }));
    const compare = test => average(days.filter(d => test(d) && dayScore(d.day)).map(d => Number(dayScore(d.day)))) ?? "not enough data";
    return [header("Mood", "Last 30 days", moods.length ? `Average ${average(moods.map(m => m.score))} of 5` : "No entries yet"),
      el("div", {className:"grid"}, panel("Check in", form), el("div", {}, panel("Last 30 days", chart),
      panel("Compare", el("p", {textContent:`Slept 7h or more: ${compare(d => d.sleep_hours >= 7)}`}), el("p", {textContent:`Slept under 7h: ${compare(d => d.sleep_hours !== null && d.sleep_hours < 7)}`}),
        el("p", {textContent:`Exercised: ${compare(d => d.exercised)}`}), el("p", {textContent:`No exercise marked: ${compare(d => !d.exercised)}`}),
        el("small", {textContent:"Average mood on days with a health check-in. A few days of data can't show a real pattern."})))),
      panel("Entries", ...moods.map(moodRow), none(moods, "No entries yet."))];
  }
});

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const GOAL_AREAS = ["School","Income","Health","Growth","Research","Personal"];
const PROMPTS = {morning:["Top priority today","What I'm grateful for","One thing I will protect (sleep, exercise, prayer)"], evening:["What went well","What I'd do differently","First task tomorrow"]};
let checkKind = new Date().getHours() < 15 ? "morning" : "evening";
const thisMonth = () => new Date().getMonth() + 1;

async function toggleHabit(id, day, done) {
  if (done) await run(db.from("habit_logs").delete().eq("habit_id", id).eq("day", day));
  else await run(db.from("habit_logs").insert({habit_id:id, day}));
}
function streakOf(days) {
  const set = new Set(days); let d = new Date(), n = 0;
  if (!set.has(ymd(d))) d = addDays(d, -1);
  while (set.has(ymd(d))) { n++; d = addDays(d, -1); }
  return n;
}
function milestoneRow(m, goalTitle) {
  const box = el("input", {type:"checkbox", checked: !!m.done, onchange: async () => { await run(db.from("milestones").update({done: box.checked}).eq("id", m.id)); render(); }});
  return el("div", {className:"row"}, el("label", {}, box, " ", el("strong", {textContent:m.title}),
    el("small", {textContent: [goalTitle, MONTHS[m.month-1] + (m.month === thisMonth() ? " · this month" : "")].filter(Boolean).join(" · ")})),
    btn("Delete", async () => { if (confirm("Delete this milestone?")) { await run(db.from("milestones").delete().eq("id", m.id)); render(); } }));
}
function checkinPanel(rows, today) {
  const row = rows.find(r => r.kind === checkKind) || {};
  const fields = PROMPTS[checkKind].map((p, i) => el("textarea", {rows:2, value: row["abc"[i]] || ""}));
  const tabs = el("div", {className:"chips"}, ...["morning","evening"].map(k => { const b = btn(k === "morning" ? "Morning" : "Evening", () => { checkKind = k; render(); }); b.className = "chip" + (k === checkKind ? " on" : ""); return b; }));
  return panel("Check-in", tabs, el("form", {className:"stack", onsubmit: async ev => {
    ev.preventDefault();
    await run(db.from("checkins").upsert({day: today, kind: checkKind, a: fields[0].value, b: fields[1].value, c: fields[2].value}, {onConflict:"user_id,day,kind"}));
    say("Saved.");
  }}, ...fields.map((f, i) => el("label", {}, el("small", {textContent: PROMPTS[checkKind][i]}), f)), el("div", {className:"actions"}, el("button", {textContent:"Save", className:"main"}))));
}
function habitChips(habits, logs, today) {
  return el("div", {className:"chips"}, ...habits.map(h => {
    const done = logs.some(l => l.habit_id === h.id && l.day === today);
    const b = btn((done ? "✓ " : "") + h.title, async () => { await toggleHabit(h.id, today, done); render(); });
    b.className = "chip" + (done ? " on" : ""); return b;
  }));
}
function noteForm(kind, placeholder) {
  const body = el("textarea", {rows:3, placeholder, required:true});
  return el("form", {className:"stack", onsubmit: async ev => {
    ev.preventDefault();
    await run(db.from("thoughts").insert({day: ymd(new Date()), kind, body: body.value, tags: ""}));
    render();
  }}, body, el("div", {className:"actions"}, el("button", {textContent:"Save", className:"main"})));
}

async function coachText() {
  const monday = weekStart(), key = ymd(monday), month = thisMonth();
  const [entries, days, moods, tasks, ms, goals, habits, logs] = await Promise.all([
    weekEntries(), run(db.from("days").select("*").gte("day", key)), run(db.from("moods").select("*").gte("day", key)), allTasks(),
    run(db.from("milestones").select("*")), run(db.from("goals").select("*")), run(db.from("habits").select("*")), run(db.from("habit_logs").select("*").gte("day", key))]);
  const L = ["Act as my coach. Here are my numbers for this week. Tell me what went well, what to fix, and 3 actions for next week. My priorities are school (first class), income and health.", "",
    `Week starting ${key}`, "", "Hours by area (target):"];
  for (const a of AREAS) { const h = total(entries.filter(e => e.area === a)); if (h || TARGETS[a]) L.push(`- ${a}: ${dur(h)}${TARGETS[a] ? " of " + TARGETS[a] + "h" : ""}`); }
  const slept = days.filter(d => d.sleep_hours !== null);
  L.push("", `Exercise: ${days.filter(d => d.exercised).length} days (target ${EXERCISE_TARGET})`,
    `Sleep: ${slept.length ? average(slept.map(d => Number(d.sleep_hours))) + "h average" : "not logged"}`,
    `Mood: ${moods.length ? average(moods.map(m => m.score)) + " of 5 average, " + moods.length + " check-ins" : "not logged"}`,
    `Tasks: ${tasks.filter(t => t.done_on && t.done_on >= key).length} done, ${tasks.filter(t => !t.done_on && t.due < ymd(new Date())).length} overdue`, "", `Milestones for ${MONTHS[month-1]}:`);
  const cur = ms.filter(m => m.month === month);
  for (const g of goals) { const list = cur.filter(m => m.goal_id === g.id); if (list.length) L.push(`- ${g.title}: ${list.filter(m => m.done).length} of ${list.length} done`); }
  if (!cur.length) L.push("- none set");
  L.push("", "Habits this week:");
  for (const h of habits) L.push(`- ${h.title}: ${logs.filter(l => l.habit_id === h.id).length} of 7 days`);
  if (!habits.length) L.push("- none set");
  return L.join("\n");
}

Object.assign(extra, {
  async Goals() {
    const [goals, ms, dreams, letters] = await Promise.all([
      run(db.from("goals").select("*").order("created_at", {ascending:true})), run(db.from("milestones").select("*")),
      run(db.from("thoughts").select("*").eq("kind", "Dream list").order("created_at", {ascending:false})),
      run(db.from("thoughts").select("*").eq("kind", "Letter from future me").order("created_at", {ascending:false}))]);
    const title = el("input", {type:"text", placeholder:"A 2027 goal, e.g. Graduate with a first class", required:true});
    const area = el("select", {}, ...GOAL_AREAS.map(a => el("option", {textContent:a})));
    const newGoal = panel("New goal", el("form", {className:"stack", onsubmit: async ev => {
      ev.preventDefault(); await run(db.from("goals").insert({title: title.value, area: area.value})); render();
    }}, title, el("div", {className:"split"}, el("label", {}, el("small", {textContent:"Area"}), area)), el("div", {className:"actions"}, el("button", {textContent:"Add goal", className:"main"}))));
    const cards = goals.map(g => {
      const mine = ms.filter(m => m.goal_id === g.id).sort((a,b) => a.month - b.month), done = mine.filter(m => m.done).length;
      const month = el("select", {}, ...MONTHS.map((n, i) => el("option", {textContent:n, value:String(i+1), selected: i+1 === thisMonth()})));
      const what = el("input", {type:"text", placeholder:"Milestone for that month", required:true});
      return panel(g.title, el("small", {textContent:`${g.area} · ${done} of ${mine.length} milestones done`}), mine.length ? bar(done, mine.length) : null,
        ...mine.map(m => milestoneRow(m)),
        el("form", {className:"stack", onsubmit: async ev => {
          ev.preventDefault(); await run(db.from("milestones").insert({goal_id: g.id, month: +month.value, title: what.value})); render();
        }}, el("div", {className:"split"}, el("label", {}, el("small", {textContent:"Month"}), month), el("label", {}, el("small", {textContent:"Milestone"}), what)), el("div", {className:"actions"}, el("button", {textContent:"Add milestone"}))),
        btn("Delete goal", async () => { if (confirm("Delete this goal and its milestones?")) { await run(db.from("goals").delete().eq("id", g.id)); render(); } }));
    });
    return [header("Goals", "Your 2027 plan, month by month", `${ms.filter(m => m.done).length} of ${ms.length} milestones done`), newGoal, ...cards, none(goals, "Add your first goal above. Aim for one per priority: school, income, health."),
      panel("Dream list", noteForm("Dream list", "A big dream, no limits"), ...dreams.map(thought)),
      panel("A letter from future you", el("small", {textContent:"Write as if it's December 2027 and you're looking back."}), noteForm("Letter from future me", "Dear me, this year I..."), ...letters.map(thought))];
  },

  async Habits() {
    const since = ymd(addDays(new Date(), -60)), today = ymd(new Date());
    const [habits, logs] = await Promise.all([run(db.from("habits").select("*").order("created_at", {ascending:true})), run(db.from("habit_logs").select("*").gte("day", since))]);
    const name = el("input", {type:"text", placeholder:"A small daily habit, e.g. 5 minutes of prayer", required:true});
    const last7 = [...Array(7).keys()].map(i => ymd(addDays(new Date(), i - 6)));
    return [header("Habits", "Small things, done daily", `${habits.filter(h => logs.some(l => l.habit_id === h.id && l.day === today)).length} of ${habits.length} done today`),
      panel("New habit", el("form", {onsubmit: async ev => { ev.preventDefault(); await run(db.from("habits").insert({title: name.value})); render(); }}, name, el("button", {textContent:"Add", className:"main"}))),
      panel("Today", ...habits.map(h => {
        const mine = logs.filter(l => l.habit_id === h.id), days = mine.map(l => l.day), done = days.includes(today);
        const b = btn(done ? "✓ Done" : "Mark done", async () => { await toggleHabit(h.id, today, done); render(); }, !done);
        return el("div", {className:"row"}, el("div", {}, el("strong", {textContent:h.title}),
          el("small", {textContent:`${streakOf(days)} day streak · last 7 days: ${last7.map(d => days.includes(d) ? "●" : "○").join(" ")}`})), el("div", {}, b, " ",
          btn("Delete", async () => { if (confirm("Delete this habit and its history?")) { await run(db.from("habits").delete().eq("id", h.id)); render(); } })));
      }), none(habits, "No habits yet. Start with one that takes five minutes."))];
  }
});

const baseReview = views.Review;
extra.Review = async () => {
  const text = await coachText();
  const box = el("textarea", {rows:12, readOnly:true, value:text});
  return [...await baseReview(), panel("Weekly coach summary", el("small", {textContent:"Numbers only. Copy this and paste it into a chat with Claude for coaching. Your journal and thoughts are not included."}), box,
    el("div", {className:"actions"}, btn("Copy summary", () => { navigator.clipboard.writeText(text).then(() => say("Copied."), () => { box.select(); say("Press Ctrl + C to copy."); }); }, true)))];
};

const PHOTOS = [
  {id:"1587272114422-ec88be13ab1a", cap:"The researcher I am becoming", by:"Bret Kavanaugh"},
  {id:"1689255170275-34db529d1182", cap:"First class", by:"Shalom Ejiofor"},
  {id:"1758598304540-1ac6fd7d477b", cap:"Product marketing, a focused workday", by:"Vitaly Gariev"},
  {id:"1698891668251-fd6974673f82", cap:"Remote work from my own space", by:"Resume Genius"},
  {id:"1522040942177-269680274214", cap:"Morning runs and a strong body", by:"Sage Friedman"},
  {id:"1607748862156-7c548e7e98f4", cap:"Friends and community", by:"Joel Muniz"},
  {id:"1630959301035-27da17911d17", cap:"Memory, genes and the brain", by:"National Cancer Institute"}
];
const photoUrl = (p, w) => `https://images.unsplash.com/photo-${p.id}?auto=format&fit=crop&w=${w}&q=75`;
const PAGE_PHOTO = {Today:2, Tasks:3, Goals:1, Vision:5, Habits:4, Thoughts:3, Mood:5, Journal:3, "My week":2, Attendance:4, History:3, Money:2, Review:6};

Object.assign(extra, {
  async Vision() {
    return [header("Vision board", "The life you are building", `${PHOTOS.length} pictures`),
      el("div", {className:"vgrid"}, ...PHOTOS.map(p => { const card = el("div", {className:"vcard"}, el("img", {src:photoUrl(p, 800), alt:p.cap, loading:"lazy", onerror: () => card.remove()}),
        el("div", {className:"cap"}, el("div", {}, el("strong", {textContent:p.cap}), el("small", {textContent:"Photo: " + p.by + " on Unsplash"})))); return card; })),
      el("p", {}, el("small", {textContent:"Free-to-use photos from Unsplash. Tell Claude which captions or pictures to change."}))];
  }
});

async function render() {
  const mine = ++drawn;
  say("");
  Object.assign(views, extra);
  $("nav").replaceChildren(...["Today","Tasks","Goals","Vision","Habits","Thoughts","Mood","Journal","My week","Attendance","History","Money","Review"].map(n => { const b = btn(n, () => { tab = n; render(); }); b.className = n === tab ? "on" : ""; return b; }));
  clearInterval(ticker);
  const nodes = await views[tab]();
  if (mine === drawn) view.replaceChildren(...nodes.filter(Boolean)); // ignore a slow, outdated screen
}
function show(session) {
  $("#login").hidden = !!session;
  $("#app").hidden = !session;
  if (session) render(); else { clearInterval(ticker); view.replaceChildren(); }
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $("#theme").textContent = t === "dark" ? "Light mode" : "Dark mode";
  try { localStorage.setItem("theme", t); } catch {}
}
let saved; try { saved = localStorage.getItem("theme"); } catch {}
setTheme(saved || "light");
$("#theme").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
$("#capture").onclick = () => {
  const box = $("#quick");
  box.replaceChildren(el("h2", {textContent:"Quick capture"}), thoughtForm(() => { box.close(); say("Saved."); if (tab === "Thoughts" || tab === "History") render(); }), btn("Close", () => box.close()));
  box.showModal();
};
$("#out").onclick = () => db?.auth.signOut();

if (SUPABASE_URL.startsWith("PASTE") || SUPABASE_KEY.startsWith("PASTE")) {
  say("Almost there: paste your Supabase URL and publishable key into config.js.");
} else {
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  $("#login").onsubmit = async ev => {
    ev.preventDefault();
    const { error } = await db.auth.signInWithPassword({email: $("#email").value, password: $("#password").value});
    say(error ? error.message : "");
  };
  let user;
  db.auth.onAuthStateChange((_event, session) => {
    const id = session?.user?.id || null;
    if (id === user) return;
    user = id;
    setTimeout(() => show(session), 0);
  });
}
