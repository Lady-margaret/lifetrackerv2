// Paste your two values from Supabase (Project Settings > API Keys / Data API).
// Use the PUBLISHABLE (or "anon") key only. Never the secret or service_role key.
const SUPABASE_URL = "https://uvzyluvcptwcqhudlfyw.supabase.co";
const SUPABASE_KEY = "sb_publishable_k5dLnhiHZqL3-OdwkXIlsQ_bGP8UfmX";

const INCOME_FLOOR = 300000;   // monthly, naira
const EXERCISE_TARGET = 4;     // days a week

// Your routine. days: 1 = Monday ... 6 = Saturday, 0 = Sunday
const WEEKDAYS = [1,2,3,4,5];
const BLOCKS = [
  {key:"study",    label:"Miva study",        area:"School",       start:"05:00", end:"07:00", days:WEEKDAYS},
  {key:"exercise", label:"Exercise",          area:"Health",       start:"07:00", end:"08:00", days:[1,2,4]},
  {key:"staffora", label:"Stafforaglobal",    area:"Client work",  start:"08:00", end:"10:00", days:WEEKDAYS},
  {key:"client",   label:"New client",        area:"Client work",  start:"10:00", end:"12:30", days:WEEKDAYS},
  {key:"gra",      label:"Global Readiness Academy", area:"GRA",   start:"15:00", end:"19:00", days:WEEKDAYS},
  {key:"apply",    label:"Applications / outreach",  area:"Applications", start:"19:45", end:"20:45", days:WEEKDAYS},
  {key:"workout",  label:"Exercise",          area:"Health",       start:"07:00", end:"08:00", days:[6]},
  {key:"research", label:"Research",          area:"Research",     start:"09:00", end:"10:00", days:[6]},
  {key:"pmm",      label:"PMM and marketing", area:"Growth",       start:"10:30", end:"12:30", days:[6]},
];
const AREAS = ["School","Client work","GRA","Applications","Growth","Research","Health","Personal"];
// weekly hour targets
const TARGETS = {School:10, "Client work":22.5, GRA:20, Applications:5, Growth:2, Research:1};
