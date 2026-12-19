'use strict';
const { test, expect } = require('@playwright/test');

// L4 browser matrix uses the real local Gateway + frontend server. No Pages Preview is deployed.
// Viewport profiles are emulation, not proof of physical-device keyboard/touch behavior.
async function mobileCase(id, input, operation, expected, failureRule, run) {
  console.log("CASE " + id + " | input=" + JSON.stringify(input) + " | operation=" + operation + " | expected=" + expected + " | fail-if=" + failureRule);
  await run();
}

// Layout checks intentionally bypass the login overlay, matching the isolated UI suite.
// This does not mock Worker APIs or claim to test authentication.
async function gotoReadyPreview(page) {
  const baseUrl = process.env.PLAYWRIGHT_BASE_URL;
  if (!baseUrl) throw new Error('PLAYWRIGHT_BASE_URL is required for local browser checks.');
  const host = new URL(baseUrl).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') throw new Error('L4 browser checks must target the CI-local server, not a remote Preview.');
  const response = await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  expect(response && response.status(), 'local Gateway server must return HTTP 200').toBe(200);
  await expect(page.locator('#wb-open')).toBeAttached();
}

async function openMobileWorkbench(page) {
  await page.addInitScript(() => localStorage.setItem('openmanus_token', 'playwright-mobile-token'));
  await gotoReadyPreview(page);
  await expect(page.locator('#wb-open')).toBeAttached();
  await page.addStyleTag({ content: '#auth-mask { display: none !important; }' });
  await page.evaluate(() => {
    const mask = document.getElementById('auth-mask');
    if (mask) mask.classList.add('hidden');
    document.body.classList.remove('auth-locked');
  });
  await expect(page.locator('#auth-mask')).toBeHidden();
  await page.locator('#wb-open').click();
  await expect(page.locator('#wb')).toBeVisible();
  await page.locator('#wb-studio-tabs [data-wbpanel="code"]').click();
  await expect(page.locator('#wb-studio-tabs [data-wbpanel="code"]')).toHaveAttribute('aria-pressed', 'true');
}

test('WB3-MOBILE-003: document root does not overflow device width', async ({ page }) => {
  await mobileCase('WB3-MOBILE-003',{viewport:'configured iPhone/iPad profile'},'measure documentElement clientWidth and scrollWidth','scrollWidth <= clientWidth + 1','root introduces horizontal page overflow',async()=>{
    await gotoReadyPreview(page);
    const dimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport+1);
  });
});

test('WB3-MOBILE-004: body does not create a horizontal scroll lane', async ({ page }) => {
  await mobileCase('WB3-MOBILE-004',{viewport:'configured iPhone/iPad profile'},'measure body scrollWidth against window.innerWidth','body width <= viewport + 1','body content exceeds device width',async()=>{
    await gotoReadyPreview(page);
    const dimensions=await page.evaluate(()=>({viewport:window.innerWidth,body:document.body.scrollWidth}));
    expect(dimensions.body).toBeLessThanOrEqual(dimensions.viewport+1);
  });
});

test('WB3-MOBILE-005: workbench open control is present and reachable', async ({ page }) => {
  await mobileCase('WB3-MOBILE-005',{selector:'#wb-open'},'locate control and measure its rendered bounds','one visible control fully inside viewport','control absent, hidden, or clipped outside viewport',async()=>{
    await gotoReadyPreview(page);
    const open=page.locator('#wb-open');
    await expect(open).toHaveCount(1);
    const rect=await open.boundingBox();
    expect(rect).not.toBeNull();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x+rect.width).toBeLessThanOrEqual(await page.evaluate(()=>window.innerWidth)+1);
  });
});

test('WB3-MOBILE-006: workbench root is mounted and width-constrained', async ({ page }) => {
  await mobileCase('WB3-MOBILE-006',{selector:'#wb'},'measure workbench root width and internal scroll width','root and content do not exceed viewport','workbench root or its content forces horizontal overflow',async()=>{
    await gotoReadyPreview(page);
    const root=page.locator('#wb');
    await expect(root).toHaveCount(1);
    const result=await root.evaluate(el=>({width:el.getBoundingClientRect().width,scroll:el.scrollWidth,client:el.clientWidth,viewport:document.documentElement.clientWidth}));
    expect(result.width).toBeLessThanOrEqual(result.viewport+1);
    expect(result.scroll).toBeLessThanOrEqual(Math.max(result.client,result.viewport)+1);
  });
});

test('WB3-MOBILE-007: preview frame is mounted and width-constrained', async ({ page }) => {
  await mobileCase('WB3-MOBILE-007',{selector:'#wb-preview'},'measure preview iframe and parent widths','iframe width <= parent width + 1','preview iframe expands beyond its parent',async()=>{
    await gotoReadyPreview(page);
    const frame=page.locator('#wb-preview');
    await expect(frame).toHaveCount(1);
    const result=await frame.evaluate(el=>({width:el.getBoundingClientRect().width,parent:el.parentElement.getBoundingClientRect().width}));
    expect(result.width).toBeLessThanOrEqual(result.parent+1);
  });
});

test('WB3-MOBILE-008: primary workbench control has usable touch dimensions', async ({ page }) => {
  await mobileCase('WB3-MOBILE-008',{selector:'#wb-open'},'measure primary open button hit area','width and height >= 28 CSS px','primary control is too small to tap reliably',async()=>{
    await gotoReadyPreview(page);
    const rect=await page.locator('#wb-open').boundingBox();
    expect(rect).not.toBeNull();
    expect(rect.width).toBeGreaterThanOrEqual(28);
    expect(rect.height).toBeGreaterThanOrEqual(28);
  });
});

test('WB3-MOBILE-009: page can scroll vertically to its final content', async ({ page }) => {
  await mobileCase('WB3-MOBILE-009',{viewport:'configured iPhone/iPad profile'},'scroll window to document bottom and read scroll position','scrollY + innerHeight reaches scrollHeight','bottom content cannot be reached by vertical scrolling',async()=>{
    await gotoReadyPreview(page);
    const before=await page.evaluate(()=>document.documentElement.scrollHeight);
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    const position=await page.evaluate(()=>({y:window.scrollY,height:document.documentElement.scrollHeight,viewport:window.innerHeight}));
    expect(position.height).toBeGreaterThanOrEqual(before);
    expect(position.y+position.viewport).toBeGreaterThanOrEqual(position.height-2);
  });
});

test('WB3-MOBILE-010: narrow 320px viewport still has no horizontal overflow', async ({ page }) => {
  await mobileCase('WB3-MOBILE-010',{viewport:{width:320,height:720}},'resize real preview page to 320x720 and measure root overflow','scrollWidth <= clientWidth + 1','narrow viewport produces horizontal overflow',async()=>{
    await page.setViewportSize({width:320,height:720});
    await gotoReadyPreview(page);
    const dimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport+1);
  });
});


// Additional independent L2 browser checks against the actual Pages Preview.
// These assert rendered controls/layout; they do not claim physical-device keyboard behavior.
test('WB3-MOBILE-011: file search control fits the narrow sidebar', async ({ page }) => {
  await mobileCase('WB3-MOBILE-011',{selector:'#wb-file-search',viewport:'iPhone profile'},'open workbench and measure search input bounds','search input fits its containing sidebar','search input is clipped or wider than sidebar',async()=>{
    await openMobileWorkbench(page);
    const search=page.locator('#wb-file-search');
    await expect(search).toHaveCount(1);
    const rect=await search.boundingBox();
    const parent=await search.evaluate(el=>el.parentElement.getBoundingClientRect().width);
    expect(rect).not.toBeNull();
    expect(rect.width).toBeLessThanOrEqual(parent+1);
  });
});

test('WB3-MOBILE-012: editor host is width-constrained for wrapping-safe content', async ({ page }) => {
  await mobileCase('WB3-MOBILE-012',{selector:'#wb-editor'},'open workbench and measure editor host constraints','editor host width fits its parent, min-width is zero, and overflow is contained','editor host widens its column or allows horizontal spill',async()=>{
    await openMobileWorkbench(page);
    const editor=page.locator('#wb-editor');
    await expect(editor).toBeVisible();
    const metrics=await editor.evaluate(el=>({width:el.getBoundingClientRect().width,parent:el.parentElement.getBoundingClientRect().width,minWidth:getComputedStyle(el).minWidth,overflow:getComputedStyle(el).overflow}));
    expect(metrics.width).toBeLessThanOrEqual(metrics.parent+1);
    expect(metrics.minWidth).toBe('0px');
    expect(metrics.overflow).toBe('hidden');
  });
});

test('WB3-MOBILE-013: project selector remains inside workbench toolbar', async ({ page }) => {
  await mobileCase('WB3-MOBILE-013',{selector:'#wb-project'},'open workbench and compare selector with toolbar bounds','selector contained by toolbar','selector clipped beyond toolbar or absent',async()=>{
    await openMobileWorkbench(page);
    const selector=page.locator('#wb-project');
    await expect(selector).toHaveCount(1);
    const rect=await selector.boundingBox();
    const bar=await page.locator('#wb-bar').boundingBox();
    expect(rect).not.toBeNull(); expect(bar).not.toBeNull();
    expect(rect.x).toBeGreaterThanOrEqual(bar.x-1);
    expect(rect.x+rect.width).toBeLessThanOrEqual(bar.x+bar.width+1);
  });
});

test('WB3-MOBILE-014: branch identity truncates on narrow screens while status remains readable', async ({ page }) => {
  await mobileCase('WB3-MOBILE-014',{selector:'#wb-branch'},'open workbench and inspect branch label overflow policy','branch label has bounded width and ellipsis','branch label can expand beyond its toolbar allocation',async()=>{
    await openMobileWorkbench(page);
    const branch=page.locator('#wb-branch');
    await expect(branch).toHaveCount(1);
    const style=await branch.evaluate(el=>({maxWidth:getComputedStyle(el).maxWidth,overflow:getComputedStyle(el).overflow,textOverflow:getComputedStyle(el).textOverflow,whiteSpace:getComputedStyle(el).whiteSpace}));
    expect(style.maxWidth).not.toBe('none');
    expect(style.overflow).toBe('hidden');
    expect(style.textOverflow).toBe('ellipsis');
    expect(style.whiteSpace).toBe('nowrap');
  });
});

test('WB3-MOBILE-015: preview and result panels do not exceed right pane', async ({ page }) => {
  await mobileCase('WB3-MOBILE-015',{selectors:['#wb-preview','#wb-res']},'open workbench and measure both output panels','each output panel width <= right pane width','any output panel expands beyond right pane',async()=>{
    await openMobileWorkbench(page);
    const right=page.locator('#wb-right');
    await expect(right).toHaveCount(1);
    for(const selector of ['#wb-preview','#wb-res']){
      const el=page.locator(selector); await expect(el).toHaveCount(1);
      const width=await el.evaluate(node=>node.getBoundingClientRect().width);
      const parent=await right.evaluate(node=>node.getBoundingClientRect().width);
      expect(width).toBeLessThanOrEqual(parent+1);
    }
  });
});

test('WB3-MOBILE-016: preview refresh control has a visible tap target', async ({ page }) => {
  await mobileCase('WB3-MOBILE-016',{selector:'#wb-prev-refresh'},'open workbench and measure refresh button','visible button at least 28 by 28 CSS px','refresh control is hidden or too small',async()=>{
    await openMobileWorkbench(page);
    const button=page.locator('#wb-prev-refresh');
    await expect(button).toBeVisible();
    const rect=await button.boundingBox();
    expect(rect).not.toBeNull();
    expect(rect.width).toBeGreaterThanOrEqual(28);
    expect(rect.height).toBeGreaterThanOrEqual(28);
  });
});

test('WB3-MOBILE-017: run result panel is mounted independently of preview iframe', async ({ page }) => {
  await mobileCase('WB3-MOBILE-017',{selectors:['#wb-preview','#wb-res']},'open workbench and inspect output panel identity','preview iframe and result panel are distinct mounted elements','result area missing or aliases preview iframe',async()=>{
    await openMobileWorkbench(page);
    await expect(page.locator('#wb-preview')).toHaveCount(1);
    await expect(page.locator('#wb-res')).toHaveCount(1);
    const same=await page.evaluate(()=>document.querySelector('#wb-preview')===document.querySelector('#wb-res'));
    expect(same).toBe(false);
  });
});

test('WB3-MOBILE-020: close control remains reachable after opening workbench', async ({ page }) => {
  await mobileCase('WB3-MOBILE-020',{selector:'#wb-close'},'open workbench and measure close control','visible close control inside viewport','close control missing, hidden, or clipped',async()=>{
    await openMobileWorkbench(page);
    const close=page.locator('#wb-close');
    await expect(close).toBeVisible();
    const rect=await close.boundingBox();
    expect(rect).not.toBeNull();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x+rect.width).toBeLessThanOrEqual(await page.evaluate(()=>window.innerWidth)+1);
  });
});


test('WB3-P0-810x1080: production login shell and current static assets render in a real browser', async ({ page }) => {
  const baseUrl = process.env.PLAYWRIGHT_BASE_URL;
  if (!baseUrl) throw new Error('PLAYWRIGHT_BASE_URL is required for P0 production rendering checks.');
  await page.setViewportSize({ width: 810, height: 1080 });
  const base = new URL(baseUrl);
  const responses = new Map();
  page.on('response', response => {
    try {
      if (new URL(response.url()).origin === base.origin) responses.set(response.url(), response);
    } catch {}
  });
  await gotoReadyPreview(page);
  await page.waitForFunction(() => {
    const link = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .find(item => item.href.includes('visual-system.css'));
    return !!(link && link.sheet);
  }, null, { timeout: 15000 });

  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(viewport).toEqual({ width: 810, height: 1080 });

  const visual = await page.evaluate(() => {
    const style = selector => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const computed = getComputedStyle(element);
      return {
        display: computed.display,
        background: computed.backgroundColor,
        backgroundImage: computed.backgroundImage,
        color: computed.color
      };
    };
    return {
      mask: style('#auth-mask'),
      card: style('#auth-card'),
      title: style('.auth-title'),
      subtitle: style('.auth-sub'),
      field: style('.auth-field')
    };
  });
  expect(visual.mask).not.toBeNull();
  expect(visual.mask.display).not.toBe('none');
  expect(visual.mask.background).toBe('rgb(9, 9, 11)');
  expect(visual.mask.backgroundImage).toBe('none');
  expect(visual.card.background).toBe('rgb(24, 24, 27)');
  expect(visual.title.color).toBe('rgb(244, 244, 245)');
  expect(visual.subtitle.color).toBe('rgb(161, 161, 170)');
  expect(visual.field.background).toBe('rgb(36, 36, 40)');

  const rootResponse = [...responses.values()].filter(response => new URL(response.url()).pathname === '/' && response.status() === 200).at(-1);
  expect(rootResponse, 'production root HTML response must be observable').toBeTruthy();
  const rootHeaders = await rootResponse.allHeaders();
  expect(rootHeaders['cache-control'] || '').toContain('no-cache');
  expect(rootHeaders['cache-control'] || '').toContain('must-revalidate');

  const deployConfigResponse = [...responses.values()].filter(response => new URL(response.url()).pathname === '/deploy-config.js').at(-1);
  expect(deployConfigResponse, 'local dynamic deploy config response must be observable').toBeTruthy();
  expect(deployConfigResponse.status()).toBe(200);
  expect((await deployConfigResponse.allHeaders())['cache-control'] || '').toContain('no-store');

  const assetResponses = [...responses.values()].filter(response => {
    const pathname = new URL(response.url()).pathname;
    return pathname !== '/deploy-config.js' && /\.(?:css|js)$/i.test(pathname);
  });
  expect(assetResponses.length).toBeGreaterThanOrEqual(8);
  for (const response of assetResponses) {
    expect(response.status(), response.url()).toBe(200);
    const url = new URL(response.url());
    expect(url.searchParams.get('v') || '', response.url()).toMatch(/^[a-f0-9]{40}$/);
    const headers = await response.allHeaders();
    expect(headers['cache-control'] || '', response.url()).toContain('immutable');
  }
});
