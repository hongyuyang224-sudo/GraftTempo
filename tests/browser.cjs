const {chromium} = require("playwright");
const path = require("path"), fs = require("fs"), assert = require("node:assert/strict");
const {pathToFileURL} = require("url");
(async () => {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL||"chrome", headless:true});
  try {
    fs.mkdirSync("build",{recursive:true});
    const site = process.argv[2] || pathToFileURL(path.resolve("docs/index.html")).href;
    const page = await browser.newPage({viewport:{width:1366,height:940},offline:site.startsWith("file:")});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on("pageerror", e=>errors.push(String(e)));
    await page.goto(site,{timeout:30000,waitUntil:"load"});
    console.log(await page.title(),site);
    await page.waitForSelector("#chart svg");
    const txt = s=>page.locator(s).innerText();
    const fit = async () => assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await fit();
    assert.equal(await txt("h1"),"Growth Recovery After Grafting");
    assert.match(await txt(".intro p"),/leaf area growth/);
    assert.match(await txt("footer p"),/Vascular reconnection and graft survival/);
    assert.equal(await txt("#fields label:first-child span"),"#1");
    const guide = await page.locator("#guide").textContent();
    for (const fact of ["D0–D6","89.5%","91.2%","−2.5 to 17.2","8 flags (7.6%)","66 of 417","5 of 6"]) {
      assert.ok(guide.includes(fact),fact);
    }
    await page.screenshot({path:"build/desktop.png"});
    await page.screenshot({path:"build/desktop-full.png",fullPage:true});
    const examples = {repeat:"Retest Recommended",carry:"Retest Recommended",review:"Abnormal Signal",wait:"Likely Unhealed",growth:"Likely Healed"};
    for(const [key,val] of Object.entries(examples)){
      await page.selectOption("#examples",key);
      assert.equal(await txt("#verdict strong"),val);
      assert.equal(await txt("#scale .on"),val);
      if(key==="carry") assert.match(await txt("#verdict p"),/previous window/);
      if(key==="repeat") assert.match(await txt("#verdict p"),/six-day ensemble/);
    }
    await page.click('[data-days="6"]');
    assert.ok(await page.locator("#scale").isHidden());
    assert.equal(await txt(".scores div:last-child b"),"N/A");
    assert.match(await txt("#verdict strong"),/^(Early Retest Recommended|No Early Flag)$/);
    await page.click('[data-days="7"]');
    assert.equal(await page.locator("#fields input").count(),7);
    await page.click("#clear");
    await page.click(".primary");
    assert.match(await txt("#error"),/nonnegative/);
    await page.click("#paste");
    for (const bad of ["1,2,,3,4,5,6","day,median\n1,3\n2,3\n4,4\n5,4\n6,5\n7,6","1,2,3,-4,5,6","1,1,1,1,1,1"]) {
      await page.fill("#bulk",bad);
      await page.click("#apply");
      assert.ok((await txt("#badimport")).length>0);
    }
    await page.setInputFiles("#file",{name:"test.csv",mimeType:"text/csv",buffer:Buffer.from("day,median\n1,0.5\n2,0.4\n3,0.55\n4,0.6\n5,0.4\n6,0.55\n7,0.6")});
    await page.waitForFunction(()=>document.getElementById("bulk").value.startsWith("day,median"));
    await page.click("#apply");
    assert.equal(await txt("#source"),"Your readings");
    const [file] = await Promise.all([page.waitForEvent("download"),page.click("#export")]);
    const report=JSON.parse(fs.readFileSync(await file.path()));
    assert.equal(report.model,"GraftTempo");
    assert.equal(report.result.n_days,7);
    assert.equal(report.result.verdict,await txt("#verdict strong"));
    assert.match(report.indicator,/Leaf area growth/);
    assert.equal(report.assessment,await txt("h1"));
    assert.equal(report.fit,"Full-data refit");
    assert.equal(report.amplitude_unit,"a.u.");
    // Changes in the imported series are .10, .15, .05, .20, .15 and .05.
    assert.ok(Math.abs(report.recent_change_share_U - 2/7)<1e-12);
    assert.ok(report.result.diagnostics.R7 < report.recent_change_share_U);
    await page.click("#diagnostics summary");
    assert.match(await txt("#metrics"),/BOCPD/);
    assert.match(await txt("#metrics"),/28.6%/);
    await page.click('[data-days="6"]');
    await page.click(".primary");
    const [early] = await Promise.all([page.waitForEvent("download"),page.click("#export")]);
    const six = JSON.parse(fs.readFileSync(await early.path()));
    assert.equal(six.recent_change_share_U,null);
    assert.equal(six.result.diagnostics,null);
    await page.reload();
    await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
    for (const width of [1024,801,768,390,320]) {
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
      await fit();
      if(width===1024)await page.screenshot({path:"build/w1024.png",fullPage:true});
      if(width===390)await page.screenshot({path:"build/mobile.png",fullPage:true});
      if(width===320)await page.screenshot({path:"build/w320.png",fullPage:true});
    }
    assert.deepEqual(errors,[]);
    console.log("Passed screen sizes, examples, input validation, CSV, diagnostics and download.");
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
