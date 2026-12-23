// Shared Playwright helper. Usage: const {open}=require('./lib.cjs'); const {page,browser,errors}=await open(url,{width,height,mobile})
const { chromium } = require('playwright');
exports.open = async (url, o = {}) => {
  const browser = o.browser || await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...(o.args || [])] });
  const ctx = await browser.newContext({ viewport: { width: o.width || 960, height: o.height || 540 }, hasTouch: !!o.mobile, isMobile: !!o.mobile });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message)); page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /shader|WebGL|THREE/i.test(m.text()))) errors.push(m.text().slice(0, 1500)); });
  await page.goto(url); return { browser, ctx, page, errors };
};
