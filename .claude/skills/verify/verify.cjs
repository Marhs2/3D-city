// 사용법: node .claude/skills/verify/verify.cjs [스크린샷 폴더]
// 실제 Chromium에서 게임을 열어 키보드, 마우스, 터치로 플레이한다. 실패가 있으면 종료 코드 1.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');

const ROOT = path.resolve(__dirname, '../../..');
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), '3d-city-verify'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };
let failed = 0;
const check = (name, ok, got) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (실제: ${JSON.stringify(got)})`}`);
};

const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!file.startsWith(ROOT + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, body) => res.writeHead(err ? 404 : 200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body));
});

async function open(browser, label, options, settings) {
  const page = await (await browser.newContext(options)).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && !m.location().url.includes('/_vercel/') && errors.push(m.text()));
  // Vercel 분석 스크립트는 배포된 사이트에만 있다
  page.on('response', r => r.status() >= 400 && !r.url().includes('/_vercel/') && errors.push(`${r.status()} ${r.url()}`));
  await page.addInitScript(s => localStorage.getItem('empty-street') || localStorage.setItem('empty-street', JSON.stringify(s)), settings);
  await page.goto(`http://127.0.0.1:${server.address().port}/#debug`);
  const ready = await page.waitForFunction(() => !document.getElementById('fail').hidden || (window.city && !document.getElementById('start').disabled), null, { timeout: 90000 })
    .then(() => page.evaluate(() => document.getElementById('fail').hidden), () => false);
  check(`${label}: 불러오기가 끝나고 시작 버튼이 켜진다`, ready, await page.evaluate(() => document.getElementById('detail').textContent || document.getElementById('stage').textContent));
  if (!ready) { check(`${label}: 오류 없음`, !errors.length, errors); return null; }
  // GPU가 없으면 한 프레임이 몇 초씩 걸린다. 조작 검사 중에는 그리기만 멈추고 shot()에서 실제로 그린다.
  await page.evaluate(() => {
    const { post, gun, camera } = city, real = [post.render, gun.render];
    window.draw = on => { [post.render, gun.render] = on ? real : [() => camera.updateMatrixWorld(), () => {}]; };
    draw(false);
  });
  return { page, errors };
}

// 거리를 한 프레임 실제로 그린 뒤 멈춰 놓고 찍는다. 메뉴 화면(scene = false)은 뒤의 거리를 다시 그리지 않는다.
// 밝기 편차가 거의 없으면 빈 화면이다.
async function shot(page, name, scene = true) {
  await page.waitForTimeout(700); // 셔터가 움직이는 시간
  await page.evaluate(scene => new Promise(done => {
    draw(scene);
    requestAnimationFrame(() => { city.debug.freeze = true; requestAnimationFrame(done); });
  }), scene);
  const png = await page.screenshot({ path: path.join(OUT, name + '.png'), timeout: 60000 });
  const spread = await page.evaluate(async b64 => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const g = new OffscreenCanvas(64, 64).getContext('2d');
    g.drawImage(img, 0, 0, 64, 64);
    const d = g.getImageData(0, 0, 64, 64).data, v = [];
    for (let i = 0; i < d.length; i += 4) v.push((d[i] + d[i + 1] + d[i + 2]) / 3);
    const mean = v.reduce((a, b) => a + b) / v.length;
    draw(false); city.debug.freeze = false;
    return Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  }, png.toString('base64'));
  check(`화면이 비어 있지 않다: ${name}.png`, spread > 8, spread);
}

const until = (page, fn, timeout = 15000) => page.waitForFunction(fn, null, { timeout }).then(() => true, () => false);
const look = page => page.evaluate(() => ({ state: city.state, ammo: city.gun.ammo, gun: city.gun.cur, hp: city.player.hp, x: city.player.pos.x, z: city.player.pos.z, wave: city.foes.wave, kills: city.foes.kills }));

async function desktop(browser) {
  const g = await open(browser, 'PC', { viewport: { width: 960, height: 540 } }, { foes: 'off' });
  if (!g) return;
  const { page, errors } = g;
  await page.click('#start');
  check('PC: 시작하면 걷기 상태가 되고 HUD가 보인다', (await look(page)).state === 'walk' && await page.isVisible('#hud'), await look(page));
  await shot(page, 'pc-street');

  const from = await look(page);
  await page.keyboard.down('KeyW');
  const walked = await until(page, `Math.hypot(city.player.pos.x - ${from.x}, city.player.pos.z - ${from.z}) > 1`);
  await page.keyboard.up('KeyW');
  check('PC: W를 누르면 걷는다', walked, { from, to: await look(page) });

  const full = (await look(page)).ammo;
  await page.mouse.click(480, 270); // 첫 클릭은 마우스를 잠그고, 잠긴 뒤의 클릭이 쏜다
  await until(page, () => document.pointerLockElement);
  await page.waitForTimeout(500);
  await page.mouse.click(480, 270);
  check('PC: 클릭하면 총알이 줄어든다', await until(page, `city.gun.ammo < ${full}`), await look(page));
  await page.keyboard.press('KeyR');
  check('PC: R로 재장전된다', await until(page, () => city.gun.ammo >= city.gun.spec.mag), await look(page));
  await page.keyboard.press('Digit2');
  check('PC: 2로 총이 바뀐다', await until(page, () => city.gun.cur === 1), await look(page));

  await page.keyboard.press('Escape');
  check('PC: Esc로 멈춘다', await until(page, () => city.state === 'pause'), await look(page));
  await page.selectOption('#foes', 'on');
  check('PC: 설정이 저장된다', await page.evaluate(() => JSON.parse(localStorage.getItem('empty-street')).foes === 'on'));
  await page.click('#resume');
  await page.evaluate(() => { city.foes.rest = 0; });
  check('PC: 적이 나타난다', await until(page, () => city.foes.wave === 1 && city.foes.left > 0, 30000), await look(page));

  // 적 하나를 정면 8m에 세우고, 조준만 대신하고 사격은 실제 마우스로 한다
  await page.evaluate(() => {
    const { player: p, foes } = city, foe = foes.list.find(f => f.alive);
    const x = p.pos.x - Math.sin(p.yaw) * 8, z = p.pos.z - Math.cos(p.yaw) * 8;
    foe.spawn(x, p.floor(x, z, p.pos.y + 1), z, 95);
    window.aim = () => {
      p.hp = 100;
      const c = foe.chest, dx = c.x - p.pos.x, dz = c.z - p.pos.z;
      p.yaw = Math.atan2(-dx, -dz);
      p.pitch = Math.atan2(c.y - p.pos.y - p.eye, Math.hypot(dx, dz));
    };
  });
  await page.waitForTimeout(200);
  await page.evaluate(() => aim());
  await shot(page, 'pc-foe');
  for (const end = Date.now() + 20000; Date.now() < end && !(await look(page)).kills;) {
    await page.evaluate(() => { aim(); city.gun.ammo ||= city.gun.spec.mag; });
    await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up();
  }
  check('PC: 총으로 적을 쓰러뜨린다', (await look(page)).kills > 0, await look(page));

  await page.evaluate(() => city.player.hurt(999, city.camera.position));
  check('PC: 체력이 0이면 결과 화면이 나온다', await until(page, () => city.state === 'over') && /\d/.test(await page.textContent('#tally')), await look(page));
  await shot(page, 'pc-over', false);
  await page.click('#again');
  const again = await look(page);
  check('PC: 다시 시작하면 초기화된다', again.state === 'walk' && again.hp === 100 && again.kills === 0, again);
  check('PC: 콘솔 오류와 실패한 요청이 없다', !errors.length, errors);
}

async function mobile(browser) {
  const g = await open(browser, '모바일', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, { foes: 'off' });
  if (!g) return;
  const { page, errors } = g;
  await shot(page, 'mobile-title', false);
  await page.tap('#start');
  check('모바일: 조작 버튼이 모두 보인다', (await Promise.all(['#stop', '#fire', '#reload', '#aim', '#swap'].map(s => page.isVisible(s)))).every(Boolean));
  await shot(page, 'mobile-street');
  const full = (await look(page)).ammo;
  await page.tap('#fire');
  check('모바일: 쏘기 버튼으로 총알이 줄어든다', await until(page, `city.gun.ammo < ${full}`), await look(page));
  await page.tap('#stop');
  check('모바일: 멈춤 버튼으로 멈춘다', await until(page, () => city.state === 'pause'), await look(page));
  const wide = await page.evaluate(() => [document.documentElement, document.getElementById('pause')].map(e => e.scrollWidth - e.clientWidth));
  check('모바일: 가로로 넘치지 않는다', wide.every(w => w <= 0), wide);
  await shot(page, 'mobile-pause', false);
  check('모바일: 콘솔 오류와 실패한 요청이 없다', !errors.length, errors);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    for (const r of await Promise.allSettled([desktop(browser), mobile(browser)]))
      if (r.status === 'rejected') check('검사가 끝까지 실행된다', false, r.reason.message);
  } finally { await browser.close(); server.close(); }
  console.log(`\n${failed ? `실패 ${failed}건` : '모두 통과'}. 스크린샷: ${OUT}`);
  process.exit(failed ? 1 : 0);
})();
