import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 } }); await p.goto('http://127.0.0.1:5199/'); await p.waitForFunction(() => window.__ld?.match); await p.waitForTimeout(5000);
await p.addStyleTag({ content: '#how,#form,#status{display:none!important}h1{font-size:150px!important}.pitch{font-size:27px!important;max-width:17em!important}#menu{width:520px!important}' }); await p.waitForTimeout(400);
await p.screenshot({ path: 'public/og.jpg', type: 'jpeg', quality: 78 }); await b.close();
