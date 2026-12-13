const {chromium} = require("playwright-core");
const assert = require("node:assert/strict");
(async()=>{
  const browser = await chromium.launch({channel:"chrome"});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844}});
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto("http://127.0.0.1:8000/");
    await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await page.fill("#person","Maya");
    await page.fill("#total","2450");
    await page.fill("#paid","1500");
    await page.fill("#note","Rice");
    await page.click("#save");
    await page.locator("#owe").filter({hasText:"950"}).waitFor();
    await page.fill("#person","Maya");
    await page.selectOption("#kind","payment");
    await page.fill("#paid","500");
    await page.click("#save");
    await page.locator("#owe").filter({hasText:"450"}).waitFor();
    await page.fill("#query","Rice");
    await page.locator("#accounts").filter({hasText:"450"}).waitFor();
    assert.equal(await page.locator(".row").count(),1);
    await context.setOffline(true);
    await page.reload();
    await page.locator("#owe").filter({hasText:"450"}).waitFor();
    await page.fill("#query","How much do I owe Maya?");
    assert.equal(await page.locator(".row").count(),2);
    console.log("Mobile ledger, search and offline reload passed");
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});