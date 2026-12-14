const $ = s => document.querySelector(s);
const view = $("#view");
let db, tab = "Today", drawn = 0;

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
const card = (title, sub, ...right) => el("div", {className:"card"}, el("div", {}, el("strong", {textContent:title}), el("small", {textContent:sub || ""})), el("div", {}, ...right));
const btn = (text, onclick, main) => el("button", {type:"button", textContent:text, onclick, className: main ? "main" : ""});
const bar = (value, max) => el("progress", {value: Math.min(value, max), max});

async function running() { return (await run(db.from("entries").select("*").is("ended_at", null)))[0]; }
async function stop(id) { await run(db.from("entries").update({ended_at: new Date().toISOString()}).eq("id", id)); }
async function start(area, label, block_key) {
  const now = await running();
  if (now) await stop(now.id);
  await run(db.from("entries").insert({area, label, block_key, started_at: new Date().toISOString()}));
  render();
}
const weekEntries = () => run(db.from("entries").select("*").gte("started_at", weekStart().toISOString()).order("started_at", {ascending:false}));

const views = {
  async Today() {
    const now = new Date(), today = ymd(now);
    const [entries, live, days] = await Promise.all([
      weekEntries(), running(), run(db.from("days").select("*").eq("day", today))
    ]);
    const out = [el("h2", {textContent: now.toDateString()})];

    if (live) {
      const block = BLOCKS.find(b => b.key === live.block_key);
      const over = block && now > at(live.started_at, block.end);
      out.push(card(live.label, over ? "This timer is past its block. Are you still working?" : `Running for ${dur(hours(live))}`,
        btn("Stop", async () => { await stop(live.id); render(); }, true)));
    }

    const todays = BLOCKS.filter(b => b.days.includes(now.getDay())).sort((a,b) => a.start.localeCompare(b.start));
    for (const b of todays) {
      const first = entries.filter(e => e.block_key === b.key && ymd(new Date(e.started_at)) === today).at(-1);
      let status = "Upcoming";
      if (first) status = new Date(first.started_at) - at(now, b.start) <= 15*60000 ? "On time" : "Late";
      else if (now > at(now, b.end)) status = "Missed";
      else if (now >= at(now, b.start)) status = "Now";
      out.push(card(b.label, `${b.start} to ${b.end} · ${status}`,
        live?.block_key === b.key ? el("span", {textContent:"Running"}) : btn("Start", () => start(b.area, b.label, b.key))));
    }
    if (!todays.length) out.push(el("p", {textContent:"No work blocks today. Rest, and do your Sunday review."}));

    const d = days[0] || {};
    const sleep = el("input", {type:"number", min:0, max:24, step:0.25, placeholder:"Hours slept", value: d.sleep_hours ?? ""});
    const moved = el("input", {type:"checkbox", checked: !!d.exercised});
    out.push(el("h2", {textContent:"Health check-in"}), el("form", {onsubmit: async ev => {
      ev.preventDefault();
      await run(db.from("days").upsert({day: today, sleep_hours: sleep.value === "" ? null : +sleep.value, exercised: moved.checked}, {onConflict:"user_id,day"}));
      say("Saved.");
    }}, sleep, el("label", {}, moved, " I exercised"), el("button", {textContent:"Save"})));
    return out;
  },

  async Time() {
    const entries = await weekEntries();
    const out = [el("h2", {textContent:"This week"})];
    for (const a of AREAS) {
      const h = entries.filter(e => e.area === a).reduce((s,e) => s + hours(e), 0);
      const t = TARGETS[a];
      if (t || h) out.push(el("div", {textContent: `${a}: ${dur(h)}${t ? ` of ${t}h` : ""}`}), t ? bar(h, t) : null);
    }
    const area = el("select", {}, ...AREAS.map(a => el("option", {textContent:a})));
    const label = el("input", {placeholder:"What did you do?", required:true});
    const from = el("input", {type:"datetime-local", required:true});
    const to = el("input", {type:"datetime-local", required:true});
    out.push(el("h2", {textContent:"Add time you forgot to log"}), el("form", {onsubmit: async ev => {
      ev.preventDefault();
      if (new Date(to.value) <= new Date(from.value)) return say("The end time must be after the start time.");
      await run(db.from("entries").insert({area: area.value, label: label.value, started_at: new Date(from.value).toISOString(), ended_at: new Date(to.value).toISOString()}));
      render();
    }}, area, label, from, to, el("button", {textContent:"Add"})));
    out.push(el("h2", {textContent:"Entries"}));
    for (const e of entries) out.push(card(e.label, `${new Date(e.started_at).toDateString()} · ${time(e.started_at)} to ${e.ended_at ? time(e.ended_at) : "now"} · ${dur(hours(e))}`,
      btn("Delete", async () => { if (confirm("Delete this entry?")) { await run(db.from("entries").delete().eq("id", e.id)); render(); } })));
    return out;
  },

  async Money() {
    const rows = await run(db.from("money").select("*").order("day", {ascending:false}));
    const month = ymd(new Date()).slice(0,7);
    const sum = (kind, list) => list.filter(r => r.kind === kind).reduce((s,r) => s + Number(r.amount), 0);
    const these = rows.filter(r => r.day.startsWith(month));
    const out = [el("h2", {textContent:"This month"}),
      el("div", {textContent:`Income: ${naira(sum("income", these))} of ${naira(INCOME_FLOOR)} floor`}), bar(sum("income", these), INCOME_FLOOR),
      card("Spent", "this month", el("strong", {textContent: naira(sum("expense", these))})),
      card("Saved", "all time", el("strong", {textContent: naira(sum("savings", rows))})),
      card("Invested", "all time", el("strong", {textContent: naira(sum("investment", rows))}))];
    const kind = el("select", {}, ...["income","expense","savings","investment"].map(k => el("option", {textContent:k})));
    const category = el("input", {placeholder:"Category, e.g. Stafforaglobal, food", required:true});
    const amount = el("input", {type:"number", min:1, step:"any", placeholder:"Amount (₦)", required:true});
    const day = el("input", {type:"date", value: ymd(new Date()), required:true});
    out.push(el("h2", {textContent:"Add money"}), el("form", {onsubmit: async ev => {
      ev.preventDefault();
      await run(db.from("money").insert({kind: kind.value, category: category.value, amount: +amount.value, day: day.value}));
      render();
    }}, kind, category, amount, day, el("button", {textContent:"Add"})));
    out.push(el("h2", {textContent:"Records"}));
    for (const r of rows.slice(0,50)) out.push(card(`${naira(r.amount)} · ${r.category}`, `${r.kind} · ${r.day}`,
      btn("Delete", async () => { if (confirm("Delete this record?")) { await run(db.from("money").delete().eq("id", r.id)); render(); } })));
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
    return [el("h2", {textContent:`Week of ${weekStart().toDateString()}`}),
      card("Study", "hours this week", el("strong", {textContent: dur(study)})),
      card("Exercise", `target ${EXERCISE_TARGET} days`, el("strong", {textContent: String(days.filter(d => d.exercised).length)})),
      card("Sleep", "average per logged night", el("strong", {textContent: slept.length ? (slept.reduce((s,d) => s + Number(d.sleep_hours), 0)/slept.length).toFixed(1) + "h" : "none logged"})),
      card("Earned", "this week", el("strong", {textContent: naira(money.reduce((s,m) => s + Number(m.amount), 0))})),
      el("form", {onsubmit: async ev => {
        ev.preventDefault();
        await run(db.from("reviews").upsert({week, applications: +apps.value, replies: replies.value, next_change: change.value}, {onConflict:"user_id,week"}));
        say("Review saved.");
      }}, el("label", {}, "Applications and pitches sent: ", apps), replies, change, el("button", {textContent:"Save review", className:"main"}))];
  }
};

async function render() {
  const mine = ++drawn;
  say("");
  $("nav").replaceChildren(...Object.keys(views).map(n => btn(n, () => { tab = n; render(); }, n === tab)), btn("Sign out", () => db.auth.signOut()));
  const nodes = await views[tab]();
  if (mine === drawn) view.replaceChildren(...nodes.filter(Boolean)); // ignore a slow, outdated screen
}
function show(session) {
  $("#login").hidden = !!session;
  $("#app").hidden = !session;
  if (session) render(); else view.replaceChildren();
}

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
