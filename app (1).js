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
const header = (title, sub, pill) => el("div", {className:"head"}, el("div", {}, el("small", {textContent:sub || ""}), el("h1", {textContent:title})), pill ? el("div", {className:"pill", textContent:pill}) : null);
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
async function start(area, label, block_key) {
  const now = await running();
  if (now) await stop(now.id);
  await run(db.from("entries").insert({area, label, block_key, started_at: new Date().toISOString()}));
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
    const [entries, live, days] = await Promise.all([weekEntries(), running(), run(db.from("days").select("*").eq("day", today))]);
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
        el("div", {}, plan, health),
        el("div", {}, panel("Today's entries", ...mine.map(entryRow), mine.length ? null : el("p", {textContent:"Nothing logged yet today."})),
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

async function render() {
  const mine = ++drawn;
  say("");
  $("nav").replaceChildren(...Object.keys(views).map(n => { const b = btn(n, () => { tab = n; render(); }); b.className = n === tab ? "on" : ""; return b; }));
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
