"use strict";
const $ = id => document.getElementById(id);
const examples = {
  growth: [0.5557295,0.49522,0.475761,0.556325,0.6126535,0.57886,0.52812,0.602097],
  repeat: [0.442959,0.504908,0.5942675,0.522137,0.508297,0.5561405,0.5666805,0.5526635],
  carry: [0.504908,0.5942675,0.522137,0.508297,0.5561405,0.5666805,0.5526635,0.546519],
  review: [0.4849185,0.5246985,0.4252465,0.516008,0.533983,0.579735,0.577793,0.487113],
  wait: [0.445281,0.480609,0.5865025,0.58684,0.55914,0.559577,0.583037,0.5867515]
};
const notes = {
  healed_7d: ["The seven-day pattern suggests leaf area growth. Check the graft separately.", "ok", "check"],
  retest_6d: ["Only the six-day ensemble suggests recovery. Measure leaf area again.", "retest", "repeat"],
  retest_carry1: ["The previous window showed signs of recovery. Repeat the measurement today.", "retest", "repeat"],
  anomaly_alert: ["Check the seedling, patch contact and recording before interpreting growth.", "alert", "alert"],
  not_ready: ["The screen found no clear sign of leaf area growth. Continue daily monitoring.", "wait", "clock"],
  early_wait: ["Collect a seventh reading for a full growth and anomaly screen.", "wait", "clock"],
  early_retest: ["Recheck leaf area. A full screen requires a seventh reading.", "retest", "repeat"]
};
const outcomeScale = [
  ["Likely Healed", "ok"],
  ["Likely Unhealed", "wait"],
  ["Retest Recommended", "retest"],
  ["Abnormal Signal", "alert"]
];
let report = null, example = null;
const tabs = [...document.querySelectorAll("[data-days]")];
const fields = () => [...$("fields").querySelectorAll("input")];
const fmt = v => v === null ? "—" : (Math.abs(v) < .0005 && v !== 0 ? v.toExponential(1) : (v > 0 ? "+" : "") + v.toFixed(3));
const number = text => {
  if (!/^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text.trim()) || !Number.isFinite(+text) || +text > 1e100)
    throw Error("Enter a nonnegative number for every day. Do not skip missing days.");
  return +text;
};
function readSeries(raw) {
  let s = raw.trim().replace(/[，;；]/g, ",");
  if (!s || /(^,|,$|,\s*,|\n\s*\n|\t[ \t]*\t)/.test(s)) throw Error("Missing reading. Use consecutive days only.");
  const lines = s.split(/\r?\n/);
  if (/^day\s*,\s*median$/i.test(lines[0])) {
    let prev;
    return lines.slice(1).map(line => {
      const pair = line.split(",");
      const day = number(pair[0]);
      if (pair.length !== 2 || !Number.isSafeInteger(day) || (prev !== undefined && day !== prev+1))
        throw Error("Use consecutive day numbers in ascending order.");
      prev = day;
      return number(pair[1]);
    });
  }
  if (/^median$/i.test(lines[0])) lines.shift();
  if (lines.length > 1 && lines.some(l => /[,\t]/.test(l) || /\s/.test(l.trim())))
    throw Error("Use one column of medians, or include the day,median header.");
  return lines.join(" ").split(/[,\s]+/).map(number);
}
function empty() {
  report = example = null;
  $("source").textContent = "Awaiting prediction";
  for (const id of ["chart","scores","verdict","scale","metrics","error","range"]) $(id).replaceChildren();
  $("scale").hidden = $("diagnostics").hidden = $("export").disabled = true;
  $("diagnostics").open = false;
}
function showFields(values) {
  empty();
  tabs.forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.days === values.length)));
  $("fields").replaceChildren();
  values.forEach((value,i) => {
    const label = document.createElement("label");
    label.innerHTML = "<span>#" + (i+1) + '</span><input autocomplete="off" inputmode="decimal" placeholder="0.000">';
    const input = label.lastChild;
    input.value = value;
    input.addEventListener("input", empty);
    input.addEventListener("paste", e => {
      const text = e.clipboardData.getData("text");
      if (!/[,，;\s]/.test(text.trim())) return;
      e.preventDefault();
      try { load(readSeries(text)); }
      catch (exc) { empty(); $("error").textContent = exc.message; }
    });
    $("fields").append(label);
  });
}
function chart() {
  if (!report) return;
  const el = $("chart"), v = report.values;
  const width = el.clientWidth, height = el.clientHeight;
  const min = Math.min(...v), max = Math.max(...v);
  const span = max-min;
  const low = Math.max(0,min-.14*span), high = max+.14*span;
  const label = n => n >= 1e4 || span < 1e-5 ? n.toExponential(2) : n.toFixed(Math.min(6,Math.max(3, Math.ceil(-Math.log10(span))+1)));
  const top = v.length === 8 ? 26 : 18;
  const left = Math.max(47, label(high).length*6.6+8), bottom = height-25, right = width-17;
  const px = i => left + (right-left)*i/(v.length-1);
  const py = n => top + (bottom-top)*(high-n)/(high-low);
  let svg = '<svg role="img" aria-label="Daily signal medians, oldest to newest" viewBox="0 0 '+width+' '+height+'"><defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#3da873" stop-opacity=".28"/><stop offset="1" stop-color="#3da873" stop-opacity=".02"/></linearGradient></defs>';
  if (v.length === 8) {
    const bx = (px(0) + px(1)) / 2;
    svg += '<rect x="'+bx+'" y="2" width="'+(right-bx+8)+'" height="'+(bottom-2)+'" rx="6" fill="#eef7ef"/>';
    svg += '<text class="band-lbl" text-anchor="start" x="'+(bx+8)+'" y="15">Current 7-day window</text>';
  }
  for(let i=0;i<5;i++){
    const level = low+(high-low)*i/4, y = py(level);
    svg += '<path d="M'+left+' '+y+'H'+right+'" stroke="#e3ebe5" stroke-dasharray="3 4"/><text text-anchor="end" x="'+(left-10)+'" y="'+(y+4)+'">'+label(level)+'</text>';
  }
  const path = "M"+v.map((val,i)=>px(i)+" "+py(val)).join(" L");
  svg += '<path d="'+path+'V'+bottom+'H'+left+'Z" fill="url(#fade)"/><path d="'+path+'" stroke="#127251" stroke-width="2.5" fill="none" stroke-linejoin="round"/>';
  v.forEach((val,i)=>{
    const x=px(i), y=py(val), last=i===v.length-1;
    if(last) svg+='<circle cx="'+x+'" cy="'+y+'" r="10.5" fill="#b9e5b0" opacity=".6"/>';
    svg+='<circle cx="'+x+'" cy="'+y+'" r="4.2" fill="'+(last?"#16744c":"white")+'" stroke="#127251" stroke-width="2.2"><title>Reading '+(i+1)+' · '+val+'</title></circle><text x="'+x+'" y="'+(height-4)+'" text-anchor="middle">#'+(i+1)+'</text>';
  });
  const lastVal = v[v.length-1], prevVal = v[v.length-2];
  const lastPy = py(lastVal);
  const placeBelow = lastVal < prevVal && lastPy + 22 < bottom - 4;
  const lastY = placeBelow ? lastPy + 21 : Math.max(12, lastPy - 13);
  svg += '<text class="val-lbl" text-anchor="end" x="'+(right+2)+'" y="'+lastY+'">'+label(lastVal)+'</text>';
  el.innerHTML = svg+"</svg>";
}
function run() {
  $("error").textContent = "";
  try {
    const values = fields().map(i => number(i.value));
    const result = predictPlant(values, WEIGHTS);
    // The unregularized share U describes this window. The classifier uses R and F.
    const changes = _diff(values.slice(-7)).map(Math.abs);
    const total = changes.reduce((sum, x) => sum + x, 0);
    const share = result.diagnostics && total > 0 ? (changes[4] + changes[5]) / total : null;
    report = {
      model: WEIGHTS.model_name,
      assessment: "Growth Recovery After Grafting",
      indicator: "Leaf area growth is the reference for growth recovery. The screen cannot confirm vascular reconnection or graft survival.",
      fit: "Full-data refit",
      amplitude_unit: "a.u.",
      recent_change_share_U: share,
      version: WEIGHTS.version,
      example,
      values,
      result
    };
    const r = result, d = r.diagnostics;
    const [note,cls,icon] = notes[r.verdict_code];
    const kicker = r.n_days === 6 ? "Early screen · 6 days" : (r.n_days === 8 ? "Seven-day assessment · previous window checked" : "Seven-day assessment");
    $("source").textContent = example ? "Example data" : "Your readings";
    $("verdict").innerHTML = '<div class="flag '+cls+'"><svg class="ico"><use href="#'+icon+'"/></svg><div><span class="kicker">'+kicker+'</span><strong>'+r.verdict+'</strong><p>'+note+'</p></div></div>';
    if (r.n_days === 6) {
      $("scale").replaceChildren();
      $("scale").hidden = true;
    } else {
      $("scale").innerHTML = outcomeScale.map(([lbl,tone]) => '<span class="'+tone+(lbl===r.verdict?" on":"")+'">'+lbl+'</span>').join("");
      $("scale").hidden = false;
    }
    $("range").textContent = values.length+" days";
    chart();
    const score = (key,value,style,cardTone,sub) => '<div class="'+cardTone+'"><span>'+key+'</span><b class="'+style+'">'+value+'</b><small>'+sub+'</small></div>';
    const healSub = !d ? "Needs 7 days" : r.score_7d >= 0 ? "Triggered" : "Below threshold";
    const healTone = d && r.score_7d >= 0 ? "ok" : "";
    const retSub = r.score_6d >= 0 ? "Triggered" : "Below threshold";
    const retTone = r.score_6d >= 0 ? "ok" : "";
    const anomSub = !d ? "Needs 7 days" : r.anomaly_flag ? "Inspect plant" : "Below threshold";
    const anomTone = !d ? "" : r.anomaly_flag ? "alert" : "ok";
    $("scores").innerHTML =
      score("Growth score",fmt(r.score_7d),d && r.score_7d>=0?"on":"",healTone,healSub) +
      score("Retest score",fmt(r.score_6d),r.score_6d>=0?"on":"",retTone,retSub) +
      score("Anomaly detection",!d?"N/A":r.anomaly_flag?"Abnormal":"Unflagged",!d?"":r.anomaly_flag?"review":"on",anomTone,anomSub);
    $("diagnostics").hidden = $("export").disabled = false;
    const line = (a,b) => '<div class="row"><span>'+a+'</span><b>'+b+'</b></div>';
    $("metrics").innerHTML = '<p>The growth score uses seven days and the retest score uses six. A nonnegative score triggers the branch. Scores have no probability calibration.</p>' +
      (d ? line("Previous window",!r.prev_window?"Needs 8 days":r.prev_window.anomaly_flag?"Abnormal Signal":r.prev_window.raw?"Triggered":"No trigger") +
      line("Carryover",r.anomaly_flag?"Anomaly takes priority":r.carry_used?"Used once":"Unused") +
      line("Recent change share (U)",share === null ? "N/A" : (100 * share).toFixed(1) + "%") +
      line("Stabilized ratio (R)",d.R7.toFixed(4)) +
      line("Early variation (F)",d.early_spread.toFixed(4)) +
      line("Consecutive declines",d.consec_drop) +
      line("BOCPD · P(run length ≤ 2)",(100*d.bocpd_pcp2).toFixed(1)+"%") +
      line("Segmented trend",d.hinge_kind.replaceAll("_"," ")) +
      '<p>U is the share of total absolute day-to-day change in the last two steps. The seven-day classifier uses R and F. The BOCPD readout and segmented trend describe the signal only. The study’s BOCPD comparison used a separate classifier.</p>' :
      '<p>Six days support an early screen only. This result cannot carry forward.</p>');
    return true;
  } catch(err) { empty(); $("error").textContent = err.message; return false; }
}
function load(values,name=null) {
  predictPlant(values, WEIGHTS);
  showFields(values);
  example = name;
  run();
}
tabs.forEach(b => b.onclick = () => {
  const n = +b.dataset.days;
  const v = fields().map(i=>i.value);
  if(n===v.length) return;
  if(example) load(examples[example].slice(-n),example);
  else showFields(Array.from({length:n},(_,i)=>v[i]??""));
});
$("clear").onclick = () => {showFields(fields().map(()=>"")); fields()[0].focus();};
$("examples").onchange = e => {
  const key = e.target.value;
  if (key) load(examples[key],key);
  e.target.value = "";
};
$("form").onsubmit = e => {
  e.preventDefault();
  if (run() && innerWidth<=800) document.querySelector(".results").scrollIntoView({block:"start"});
};
$("paste").onclick = () => {
  $("badimport").textContent = $("file").value = $("bulk").value = "";
  $("importer").showModal();
  $("bulk").focus();
};
$("file").onchange = async e => {
  const file = e.target.files[0];
  $("bulk").value = $("badimport").textContent = "";
  if(!file) return;
  try{
    if(file.size>65536) throw Error("Select a small CSV of daily medians (up to 64 KB).");
    $("bulk").value = await file.text();
  } catch(err) { $("badimport").textContent = err.message; }
};
$("apply").onclick = () => {
  try { load(readSeries($("bulk").value)); $("importer").close(); }
  catch(err) { $("badimport").textContent = err.message; }
};
$("sample").href = "data:text/csv;charset=utf-8,"+encodeURIComponent("day,median\n"+examples.growth.map((v,i)=>i+","+v).join("\n"));
$("export").onclick = () => {
  if(!report) return;
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  a.download="grafttempo-result.json"; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
new ResizeObserver(chart).observe($("chart"));
load(examples.growth,"growth");
