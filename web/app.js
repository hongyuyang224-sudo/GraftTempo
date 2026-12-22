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
  healed_7d: ["The seven-day signal suggests recovery. Check for leaf area growth.", ""],
  retest_6d: ["Only the six-day ensemble suggests recovery. Measure leaf area again.", "warn"],
  retest_carry1: ["The previous window showed signs of recovery. Repeat the measurement today.", "warn"],
  anomaly_alert: ["Inspect the graft and sensor contact before assessing healing.", "warn"],
  not_ready: ["The signal shows no clear sign of recovery yet. Continue daily measurements.", "off"],
  early_wait: ["Collect a seventh reading for a healing assessment and anomaly detection.", "off"],
  early_retest: ["Recheck leaf area. A healing assessment requires a seventh reading.", "warn"]
};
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
  for (const id of ["chart","scores","verdict","metrics","error","range"]) $(id).replaceChildren();
  $("diagnostics").hidden = $("export").disabled = true;
  $("diagnostics").open = false;
}
function showFields(values) {
  empty();
  tabs.forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.days === values.length)));
  $("fields").replaceChildren();
  values.forEach((value,i) => {
    const label = document.createElement("label");
    label.innerHTML = "<span>Day " + (i+1) + '</span><input autocomplete="off" inputmode="decimal" placeholder="0.000">';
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
  const left = Math.max(47, label(high).length*6.6+8), bottom = height-25;
  const px = i => left + (width-left-17)*i/(v.length-1);
  const py = n => 9 + (bottom-9)*(high-n)/(high-low);
  let svg = '<svg role="img" aria-label="Daily signal medians, oldest to newest" viewBox="0 0 '+width+' '+height+'"><defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#42b37c" stop-opacity=".30"/><stop offset="1" stop-color="#42b37c" stop-opacity=".02"/></linearGradient></defs>';
  for(let i=0;i<5;i++){
    const level = low+(high-low)*i/4, y = py(level);
    svg += '<path d="M'+left+' '+y+'H'+(width-17)+'" stroke="#dae5dd" stroke-dasharray="3 4"/><text text-anchor="end" x="'+(left-10)+'" y="'+(y+4)+'">'+label(level)+'</text>';
  }
  const path = "M"+v.map((val,i)=>px(i)+" "+py(val)).join(" L");
  svg += '<path d="'+path+'V'+bottom+'H'+left+'Z" fill="url(#fade)"/><path d="'+path+'" stroke="#127251" stroke-width="2.5" fill="none" stroke-linejoin="round"/>';
  v.forEach((val,i)=>{
    const x=px(i), y=py(val), last=i===v.length-1;
    if(last) svg+='<circle cx="'+x+'" cy="'+y+'" r="10" fill="#b9e5b0" opacity=".65"/>';
    svg+='<circle cx="'+x+'" cy="'+y+'" r="4.2" fill="'+(last?"#16744c":"white")+'" stroke="#127251" stroke-width="2.2"><title>Day '+(i+1)+' · '+val+'</title></circle><text x="'+x+'" y="'+(height-3)+'" text-anchor="middle">'+(width<400?"D":"Day ")+(i+1)+'</text>';
  });
  el.innerHTML = svg+"</svg>";
}
function run() {
  $("error").textContent = "";
  try {
    const values = fields().map(i => number(i.value));
    const result = predictPlant(values, WEIGHTS);
    report = {model:WEIGHTS.model_name,assessment:"Plant Graft Healing Predictor",proxy:"Leaf area growth is an indirect indicator of recovery.",version:WEIGHTS.version,example,values,result};
    const r = result, d = r.diagnostics;
    const [note,cls] = notes[r.verdict_code];
    $("source").textContent = example ? "Example data" : "Your readings";
    $("verdict").innerHTML = '<div class="flag '+cls+'"><svg class="ico"><use href="#pulse"/></svg><div><strong>'+r.verdict+'</strong><p>'+note+'</p></div></div>';
    $("range").textContent = values.length+" consecutive days";
    chart();
    const score = (key,value,style) => '<div><span>'+key+'</span><b class="'+style+'">'+value+'</b></div>';
    $("scores").innerHTML = score("Healing score",fmt(r.score_7d),d && r.score_7d>=0?"on":"") +
      score("Retest score",fmt(r.score_6d),r.score_6d>=0?"on":"") +
      score("Anomaly detection",!d?"N/A":r.anomaly_flag?"Abnormal":"Clear",!d?"":r.anomaly_flag?"review":"on");
    $("diagnostics").hidden = $("export").disabled = false;
    const line = (a,b) => '<div class="row"><span>'+a+'</span><b>'+b+'</b></div>';
    $("metrics").innerHTML = '<p>The healing score uses seven days and the retest score uses six. Scores trigger at zero or above. They are not probabilities.</p>' +
      (d ? line("Previous window",!r.prev_window?"Needs 8 days":r.prev_window.anomaly_flag?"Abnormal Signal":r.prev_window.raw?"Triggered":"No trigger") +
      line("Carryover",r.anomaly_flag?"Anomaly takes priority":r.carry_used?"Used once":"Unused") +
      line("Stabilized recent change ratio",d.R7.toFixed(4)) +
      line("Consecutive declines",d.consec_drop) +
      line("Recent change point (BOCPD)",(100*d.bocpd_pcp2).toFixed(1)+"%") +
      line("Segmented trend",d.hinge_kind.replaceAll("_"," ")) +
      '<p>The change-point estimate describes shifts in the signal. It does not measure the probability of recovery.</p>' :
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
$("sample").href = "data:text/csv;charset=utf-8,"+encodeURIComponent("day,median\n"+examples.growth.map((v,i)=>i+1+","+v).join("\n"));
$("export").onclick = () => {
  if(!report) return;
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  a.download="grafttempo-result.json"; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
new ResizeObserver(chart).observe($("chart"));
load(examples.growth,"growth");
