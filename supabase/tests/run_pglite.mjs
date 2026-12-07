import { PGlite } from "@electric-sql/pglite";
import fs from "fs";
const R = new URL("../", import.meta.url).pathname;
const db = new PGlite();
function split(sql){ const out=[]; let cur="", q=false, d=false;
  for (let i=0;i<sql.length;i++){ const c=sql[i];
    if(!q && sql.startsWith("$$",i)){ d=!d; cur+="$$"; i++; continue; }
    if(!d && c==="'") q=!q;
    if(!q && !d && c===";"){ if(cur.trim()) out.push(cur.trim()); cur=""; continue; }
    cur+=c; }
  if(cur.trim()) out.push(cur.trim()); return out; }
await db.exec(fs.readFileSync(R+"tests/stub_supabase.sql","utf8"));
await db.exec(fs.readFileSync(R+"migrations/20261206000000_cape_cycle_init.sql","utf8"));
console.log("MIGRATION_OK");
let t = fs.readFileSync(R+"tests/test_bidding.sql","utf8").split("\n").filter(l=>!l.startsWith("\\set"))
  .map(l=>l.startsWith("\\i ")? fs.readFileSync(R+"../"+l.slice(3).trim(),"utf8"):l).join("\n");
t = t.split("\n").filter(l=>!l.trim().startsWith("--")).join("\n");
for (const s of split(t)){
  try { const r = await db.query(s); if (r.rows?.length && /^(select|with)/i.test(s) && !/set_config/.test(s)) console.log(JSON.stringify(r.rows)); else if (!/^(select|with)/i.test(s)) console.log("OK:", s.slice(0,70).replace(/\s+/g," "), r.affectedRows!=null?`(${r.affectedRows} rows)`:""); }
  catch(e){ console.log("ERR:", e.message, "<=", s.slice(0,60).replace(/\s+/g," ")); }
}
