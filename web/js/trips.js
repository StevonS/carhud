/* trips.js: the Trips page. A list with totals, and one trip with its map and graphs. Everything drawn here, nothing
 * from the internet, so it works over the app's Bluetooth line too. */
(function () {
  'use strict';
  const phone = window.RallyTrips;                    // inside the Android app: the phone's own copies (android/.../TripStore.java)
  if (phone || /[?&]app=1/.test(location.search)) document.body.classList.add('app');
  const waits = new Map(); let asked = 0; window.answer = (n, r) => { const w = waits.get(n); waits.delete(n); if (w) w(r); };
  const api = phone ? (p, b) => new Promise((ok) => { waits.set(++asked, ok); phone.ask(asked, p, b === undefined ? '' : JSON.stringify(b)); }) : CarHud.api;
  const { h, $ } = CarHud, page = $('#page'), NS = 'http://www.w3.org/2000/svg';
  const S = (tag, a, ...kids) => { const e = document.createElementNS(NS, tag); Object.entries(a || {}).forEach(([k, v]) => { if (k.startsWith('on')) e[k] = v; else if (v !== null && v !== undefined) e.setAttribute(k, v); }); kids.forEach((k) => e.append(k)); return e; };
  const isN = (x) => typeof x === 'number' && isFinite(x);
  const C = (n) => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim(), RAMP = C('ramp').split(',').map((c) => c.trim());
  let days = 30, timer = null, seq = 0;

  /* ---------- words ---------- */
  const n1 = (x, d) => (isN(x) ? x.toLocaleString(undefined, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) : '–');
  const km = (m) => n1(m / 1000, m < 99950 ? 1 : 0);
  const dur = (s) => { s = Math.round(s); const H = Math.floor(s / 3600), M = Math.floor(s % 3600 / 60); return H ? H + ' h ' + M + ' min' : M ? M + ' min' : s + ' s'; };
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayOf = (ms) => new Date(ms).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  const called = (s) => { if (s.name) return s.name; if (!s.clock) return 'Drive'; const H = new Date(s.start).getHours(); return H < 5 ? 'Night drive' : H < 12 ? 'Morning drive' : H < 17 ? 'Afternoon drive' : H < 21 ? 'Evening drive' : 'Night drive'; };
  const when = (s) => (s.clock ? clock(s.start) : 'date unknown');
  const per100 = (s) => (isN(s.fuel) && s.dist > 1000 ? s.fuel / s.dist * 1e5 : null);
  const fact = (l, v, unit, x) => (v === '–' || v === null || v === undefined ? null : h('div', { class: 'fact' }, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v, unit ? h('small', {}, unit) : ''), x ? h('div', { class: 'x' }, x) : ''));
  const facts = (...f) => h('div', { class: 'facts' }, f.filter(Boolean));
  const fail = (e) => { page.replaceChildren(h('div', { class: 'card empty' }, h('b', {}, 'Couldn\'t load this'), h('p', {}, e.message), h('button', { onclick: go }, 'Try again'))); };
  async function get(p) { const r = await api(p); if (r.error) throw new Error(r.error); return r; }

  /* ---------- grades ---------- */
  const warnings = (a) => (a && a.length ? h('section', { class: 'card alert', role: 'alert' }, a.map((x) => h('p', {}, h('span', { class: 'mark', 'aria-hidden': 'true' }, '!'), x))) : null);
  function report(g, live) {
    if (!g) return h('section', { class: 'card muted' }, 'The grades for this trip are being worked out. Come back in a minute.');
    const row = (i) => {
      const head = [h('span', { class: 'gl' }, i.mark === null ? '–' : i.grade), h('span', { class: 'gn' }, i.name, i.mark === null ? h('small', {}, i.none) : h('span', { class: 'meter', role: 'img', 'aria-label': i.mark + ' out of 100' }, h('i', { style: 'width:' + i.mark + '%' }))), h('span', { class: 'gm' }, i.mark === null ? '' : String(i.mark))];
      if (i.mark === null) return h('div', { class: 'grade none' }, head, i.note ? h('small', {}, i.note) : '');
      return h('details', { class: 'gd' }, h('summary', { class: 'grade' }, head), h('div', { class: 'why' }, i.parts.map((p) => h('div', {}, h('div', { class: 'pr' }, h('b', {}, p.label), h('span', {}, p.value), h('span', { class: 'gm' }, String(p.mark))), p.mark < 80 ? h('small', {}, p.tip) : '')), i.note ? h('small', {}, i.note) : ''));
    };
    return h('section', { class: 'card' }, h('div', { class: 'cap' }, h('h2', {}, live ? 'Grades so far' : 'Grades')), g.mark === null ? '' : h('div', { class: 'overall' }, h('div', { class: 'hero' }, g.grade, h('small', {}, g.mark + ' out of 100')), h('p', {}, g.tip)), h('div', {}, g.items.map(row)),
      h('p', { class: 'note', style: 'font-size:14px' }, 'Tap a grade to see why. Speed never earns marks, and the HUD doesn\'t know the limits. These are guides, not a mechanic\'s inspection.'));
  }

  /* ---------- looking after the car ---------- */
  const LEVEL = { act: ['!', 'See to this'], better: ['↗', 'Worth changing'], good: ['✓', 'Keep it up'] };
  const advice = (i) => h('div', { class: 'adv' }, h('span', { class: 'ic ' + i.level, role: 'img', 'aria-label': LEVEL[i.level][1] }, LEVEL[i.level][0]), h('div', {}, h('b', {}, i.title), h('span', { class: 'area' }, i.area), h('p', {}, i.text)));
  async function carePage() {
    const me = ++seq; $('#busy').textContent = 'Loading…';
    let r; try { r = await get('/api/trips/care'); } catch (e) { if (me === seq) { ($('#back').classList.remove('hidden'), $('#out').classList.add('hidden')); fail(e); } return; } finally { if (me === seq) $('#busy').textContent = ''; }
    if (me !== seq) return;
    $('#title').textContent = document.title = 'Look after your car'; ($('#back').classList.remove('hidden'), $('#out').classList.add('hidden'));
    const groups = ['act', 'better', 'good'].map((l) => [l, r.items.filter((i) => i.level === l)]).filter((g) => g[1].length);
    page.replaceChildren(h('section', { class: 'card' }, h('h2', {}, 'From your driving'), h('p', { class: 'muted' }, r.items.length ? 'Your last ' + r.trips + (r.trips === 1 ? ' trip, ' : ' trips, ') + n1(r.km) + ' km.' : 'After a few drives, this shows what your own trips say.'), groups.map(([l, a]) => h('div', {}, h('h3', {}, LEVEL[l][1]), a.map(advice)))),
      h('div', { class: 'cols' }, h('section', { class: 'card' }, h('h2', {}, 'Good habits for this car'), r.habits.map((i) => h('div', { class: 'adv plain' }, h('div', {}, h('b', {}, i.title), h('span', { class: 'area' }, i.area), h('p', {}, i.text))))),
        h('section', { class: 'card' }, h('h2', {}, 'Upkeep'), h('p', { class: 'muted' }, 'For a 2024 WRX with the CVT. Your warranty and maintenance booklet, and your dealer, go first where they differ.'), h('dl', {}, r.upkeep.map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))))));
    scrollTo(0, 0);
  }

  /* ---------- the list ---------- */
  function outline(p) {
    const s = S('svg', { viewBox: '0 0 68 52', 'aria-hidden': 'true' }); if (!p || p.length < 3) return s;
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, H = Math.max(...ys) - y0 || 1, k = Math.min(60 / w, 44 / H);
    s.append(S('path', { d: p.map((q, i) => (i ? 'L' : 'M') + (34 + (q[0] - x0 - w / 2) * k).toFixed(1) + ' ' + (26 - (q[1] - y0 - H / 2) * k).toFixed(1)).join(''), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    return s;
  }
  async function list(quiet) {
    const me = ++seq; if (!quiet) $('#busy').textContent = 'Loading…';
    let r, tips = null; try { r = await get('/api/trips'); if (r.trips.length) tips = await get('/api/trips/care').catch(() => null); } catch (e) { if (me === seq && !quiet) fail(e); return; } finally { if (me === seq) $('#busy').textContent = ''; }
    if (me !== seq) return;
    $('#title').textContent = 'Trips'; document.title = 'Trips'; $('#back').classList.add('hidden'); $('#out').classList.remove('hidden');
    const from = days ? new Date(new Date().setHours(0, 0, 0, 0) - (days - 1) * 864e5).getTime() : 0, shown = r.trips.filter((t) => !days || t.start >= from || !t.clock), out = [];
    if (r.full) out.push(h('div', { class: 'card err' }, 'The Pi\'s memory card is nearly full, so new trips aren\'t recorded. Delete some trips to make room.'));
    if (r.now) out.push(now(r.now));
    if (phone && r.near === false) out.push(h('p', { class: 'muted', style: 'margin:0 0 14px' }, 'The HUD isn\'t connected. These are the trips saved on this phone.'));
    if (!r.trips.length) { if (!r.now) out.push(h('div', { class: 'card empty' }, h('b', {}, 'No trips yet'), 'Just drive: recording starts with the engine and ends by itself two minutes after you switch it off, or when the Pi loses power.')); page.replaceChildren(...out); return; }
    out.push(h('div', { class: 'filters', role: 'group', 'aria-label': 'Period' }, [[7, '7 days'], [30, '30 days'], [0, 'All']].map(([d, l]) => h('button', { class: d === days ? 'on' : '', 'aria-pressed': d === days, onclick: () => { days = d; list(true); } }, l))));
    if (!shown.length) { out.push(h('div', { class: 'card empty' }, h('b', {}, 'No trips in this period'), 'Choose a longer one above.')); page.replaceChildren(...out); return; }
    const sum = (f) => shown.reduce((a, t) => a + (f(t) || 0), 0), dist = sum((t) => t.dist), withFuel = shown.filter((t) => isN(t.fuel)), fuel = withFuel.reduce((a, t) => a + t.fuel, 0), fd = withFuel.reduce((a, t) => a + t.dist, 0);
    out.push(h('section', { class: 'card' }, h('div', { class: 'hero' }, km(dist), h('small', {}, 'km')),
      facts(fact('Trips', n1(shown.length)), fact('Time driving', dur(sum((t) => t.duration))), withFuel.length ? fact('Fuel', n1(fuel, 1), 'L', withFuel.some((t) => t.fuelEst) ? 'estimated' : '') : null, fd > 1000 ? fact('Average use', n1(fuel / fd * 1e5, 1), 'L/100 km') : null)));
    const dated = shown.filter((t) => t.clock); if (dated.length > 1) out.push(perDay(dated, from));
    const marked = dated.filter((t) => t.grades && t.grades.mark !== null).slice(0, 20).reverse();
    if (marked.length > 2) out.push(bars('Grade per trip', 'out of 100', marked.map((t) => ({ v: t.grades.mark, label: t.grades.grade + ', ' + new Date(t.start).toLocaleDateString([], { day: 'numeric', month: 'short' }), short: new Date(t.start).toLocaleDateString([], { day: 'numeric', month: 'short' }) })), 0, 100));
    { const top = tips ? tips.items.filter((i) => i.level !== 'good').slice(0, 2) : []; out.push(h('section', { class: 'card' }, h('div', { class: 'cap' }, h('h2', {}, 'Look after your car')), top.length ? top.map(advice) : h('p', { class: 'muted' }, 'Nothing in your trips needs changing.'), h('button', { onclick: () => { location.hash = 'care'; } }, 'All tips and upkeep'))); }
    let day = '';
    shown.forEach((t) => {
      const d = t.clock ? dayOf(t.start) : 'Date unknown'; if (d !== day) { day = d; out.push(h('div', { class: 'day' }, d)); }
      out.push(h('button', { class: 'trip', onclick: () => { location.hash = t.id; } }, outline(t.preview), h('div', {}, h('b', {}, called(t)), h('span', {}, when(t) + ' · ' + dur(t.duration) + (isN(per100(t)) ? ' · ' + n1(per100(t), 1) + ' L/100 km' : ''))), h('div', { class: 'km' }, km(t.dist), h('small', {}, ' km'), t.grades && t.grades.mark !== null ? h('div', { class: 'tg' }, h('b', {}, t.grades.grade), t.grades.alerts ? h('span', { class: 'mark', title: 'Something to look at', role: 'img', 'aria-label': 'Something to look at' }, '!') : '') : '')));
    });
    page.replaceChildren(...out);
  }
  function now(t) {
    return h('section', { class: 'card live' }, h('div', { class: 'cap' }, h('span', { class: 'pill ok' }, 'Recording'), h('span', { class: 'grow' }), h('span', { class: 'muted' }, t.car ? (t.gps ? 'Car and phone' : 'Car only: the phone isn\'t sharing its location') : 'Phone only: no answer from the OBD cable')),
      facts(fact('Distance', km(t.dist), 'km'), fact('Time', dur(t.duration)), fact('Speed', n1(t.speed), 'km/h'), isN(t.fuel) ? fact('Fuel', n1(t.fuel, 2), 'L', t.fuelEst ? 'estimated' : '') : null),
      h('div', { class: 'tools', style: 'margin-top:14px' }, h('button', { onclick: () => { location.hash = t.id; } }, 'Look at it so far')));
  }
  function perDay(trips, from) {
    const byMonth = !days && Date.now() - Math.min(...trips.map((t) => t.start)) > 40 * 864e5, slots = [], end = new Date(), d = new Date(days ? from : Math.min(...trips.map((t) => t.start)));
    d.setHours(0, 0, 0, 0); if (byMonth) d.setDate(1);
    while (d <= end && slots.length < 400) { slots.push({ at: d.getTime(), v: 0, n: 0 }); if (byMonth) d.setMonth(d.getMonth() + 1); else d.setDate(d.getDate() + 1); }
    trips.forEach((t) => { const s = slots.filter((x) => x.at <= t.start).pop(); if (s) { s.v += t.dist / 1000; s.n++; } });
    const name = (s) => new Date(s.at).toLocaleDateString([], byMonth ? { month: 'short', year: '2-digit' } : slots.length <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
    return bars('Distance per ' + (byMonth ? 'month' : 'day'), 'km', slots.slice(-31).map((s) => ({ v: s.v, label: name(s), more: s.n + (s.n === 1 ? ' trip' : ' trips') })));
  }

  /* ---------- drawing ---------- */
  /** round numbers for an axis */
  function ticks(lo, hi, n) { if (hi - lo < 1e-9) { hi += 1; lo -= lo ? 1 : 0; } const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), k = [1, 2, 2.5, 5, 10].find((x) => x * p >= raw) * p, out = []; for (let v = Math.floor(lo / k + 1e-9) * k; v < hi + k * 0.999; v += k) out.push(Math.round(v * 1e6) / 1e6); return out; }
  const width = () => Math.max(260, Math.min(page.clientWidth || 360, 1150)), decimals = (t) => Math.max(0, ...t.map((v) => (String(v).split('.')[1] || '').length));
  function bars(title, unit, list, wide, full) {
    const W = (wide || width()), H = 170, L = 40, B = 24, T = 10, max = Math.max(...list.map((x) => x.v)), ys = full ? [0, 50, 100] : ticks(0, max || 1, 3), top = ys[ys.length - 1], y = (v) => T + (H - T - B) * (1 - v / top), slot = (W - L) / list.length, bw = Math.max(2, Math.min(24, slot - 2));
    const read = h('div', { class: 'read' }), svg = S('svg', { viewBox: '0 0 ' + W + ' ' + H, height: H, role: 'group', 'aria-label': title });
    ys.forEach((v) => svg.append(S('line', { x1: L, x2: W, y1: y(v), y2: y(v), stroke: 'var(--grid)' }), S('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, n1(v, decimals(ys)))));
    const peak = list.reduce((a, x, i) => (x.v > list[a].v ? i : a), 0), show = (x) => read.replaceChildren(h('span', {}, h('b', {}, n1(x.v, x.v < 100 && !full ? 1 : 0) + ' ' + unit), ' ' + x.label + (x.more ? ', ' + x.more : '')));
    const every = Math.ceil(list.length / Math.max(2, Math.floor((W - L) / 62)));
    list.forEach((x, i) => {
      const cx = L + slot * (i + 0.5), yy = y(x.v), r = Math.min(4, bw / 2, y(0) - yy);
      const hit = S('rect', { class: 'slot', x: L + slot * i, y: T, width: slot, height: H - T - B, tabindex: 0, role: 'img', 'aria-label': x.label + ': ' + n1(x.v, 1) + ' ' + unit, onpointerenter: () => show(x), onpointerdown: () => show(x), onfocus: () => show(x), onpointerleave: () => show(list[peak]) });
      svg.append(hit); if (x.v > 0) svg.append(S('path', { class: 'bar', 'pointer-events': 'none', d: `M${cx - bw / 2} ${y(0)}V${yy + r}Q${cx - bw / 2} ${yy} ${cx - bw / 2 + r} ${yy}H${cx + bw / 2 - r}Q${cx + bw / 2} ${yy} ${cx + bw / 2} ${yy + r}V${y(0)}Z` }));
      if (i % every === 0) svg.append(S('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, x.short || x.label));
    });
    show(list[peak]);
    return h('section', { class: 'card' }, h('div', { class: 'cap' }, h('h2', {}, title), h('span', { class: 'grow' }), read), svg);
  }

  /* ---------- one trip ---------- */
  async function detail(id, quiet) {
    const me = ++seq; if (!quiet) $('#busy').textContent = 'Loading…';
    let r; try { r = await get('/api/trips/get?id=' + encodeURIComponent(id)); } catch (e) { if (me === seq && !quiet) { ($('#back').classList.remove('hidden'), $('#out').classList.add('hidden')); fail(e); } return; } finally { if (me === seq) $('#busy').textContent = ''; }
    if (me !== seq) return;
    const s = r.summary, st = s.stats, c = r.cols, W = width() >= 864 ? (width() - 32) / 2 : width(), meta = {}; r.keys.forEach((k) => { meta[k.key] = k; });
    $('#title').textContent = called(s); document.title = called(s); ($('#back').classList.remove('hidden'), $('#out').classList.add('hidden'));
    const mx = (k, d) => (st[k] ? n1(st[k].max, d) : '–'), links = [], out = [];

    out.push(h('section', { class: 'card' }, h('div', { class: 'muted' }, s.clock ? dayOf(s.start) + ', ' + clock(s.start) + ' to ' + clock(s.start + s.duration * 1000) : 'The Pi didn\'t know the date on this drive', r.live ? ' · still recording' : ''),
      h('div', { class: 'hero', style: 'margin-top:6px' }, km(s.dist), h('small', {}, 'km')),
      facts(fact('Time', dur(s.duration), '', dur(s.moving) + ' moving'), fact('Average speed', n1(s.moving ? s.dist / s.moving * 3.6 : null), 'km/h', 'while moving'), fact('Top speed', mx('speedTop'), 'km/h'),
        isN(s.fuel) ? fact('Fuel', n1(s.fuel, 2), 'L', s.fuelEst ? 'estimated from the air flow' : '') : null, isN(per100(s)) ? fact('Fuel use', n1(per100(s), 1), 'L/100 km') : null, fact('Stops', n1(s.stops)), isN(s.climb) ? fact('Climbed', n1(s.climb), 'm') : null,
        fact('Highest revs', mx('rpmTop'), 'rpm'), fact('Highest boost', mx('boostTop', 2), 'bar'), fact('Hottest coolant', mx('coolant'), '°C'), fact('Hottest oil', mx('oil'), '°C'),
        st.gDown && st.gDown.min < 0 ? fact('Hardest braking', n1(-st.gDown.min, 2), 'g') : null, st.gUp && st.gUp.max > 0 ? fact('Hardest acceleration', n1(st.gUp.max, 2), 'g') : null, fact('Hardest cornering', mx('gSide', 2), 'g'),
        s.runs[50] ? fact('0 to 50 km/h', n1(s.runs[50], 1), 's', 'best') : null, s.runs[100] ? fact('0 to 100 km/h', n1(s.runs[100], 1), 's', 'best') : null, s.calls ? fact('Co-driver calls', n1(s.calls)) : null)));

    if (r.part) out.push(h('section', { class: 'card muted' }, 'Copied while you were driving, so the last minute or two may be missing. The rest is added the next time the HUD is connected.'));
    const warn = warnings(r.grades && r.grades.alerts); if (warn) out.unshift(warn); out.push(report(r.grades, r.live));
    /* the cursor every graph and the map share */
    const N = r.t.length, whenBox = h('div', { id: 'when', role: 'status' }); let cur = null;
    const idle = () => { whenBox.textContent = 'Slide along a graph to see that moment everywhere.'; };
    const at = (i) => { cur = i === null ? null : Math.max(0, Math.min(N - 1, i)); if (cur === null) idle(); else { const t = r.t[cur]; whenBox.replaceChildren(h('b', {}, s.clock ? clock(s.start + t * 1000) : dur(t)), ' · ' + dur(t) + ' in' + (c.dist && isN(c.dist[cur]) ? ' · ' + n1(c.dist[cur], 1) + ' km' : '') + (c.speed && isN(c.speed[cur]) ? ' · ' + n1(c.speed[cur]) + ' km/h' : '')); } links.forEach((f) => f(cur)); };
    idle();

    if (r.track.length > 2) out.push(map(r, meta, links, at)); else out.push(h('section', { class: 'card muted' }, 'No map for this trip: the phone wasn\'t sharing its location. Turn on Share location in the RallyHUD app.'));
    out.push(whenBox);

    const T = r.t[N - 1] || 1, xt = ticks(0, T / 60, Math.max(2, Math.floor(W / 110))).filter((v) => v <= T / 60);
    /** lines over time: series = [[key, name]], one unit, one axis */
    function lines(title, series, o) {
      o = o || {}; series = series.filter(([k]) => c[k] && c[k].some(isN)); if (!series.length) return null;
      const unit = o.unit !== undefined ? o.unit : meta[series[0][0]].unit, d = o.d === undefined ? 0 : o.d, w = W, H = o.h || 150, L = 44, B = 22, P = 8, all = series.flatMap(([k]) => c[k].filter(isN));
      const lo = Math.min(...all, o.zero === false ? Infinity : 0), hi = Math.max(...all), ys = ticks(lo, hi, 3), y0 = ys[0], y1 = ys[ys.length - 1], x = (i) => L + (w - L - 6) * r.t[i] / T, y = (v) => P + (H - P - B) * (1 - (v - y0) / (y1 - y0));
      const svg = S('svg', { viewBox: '0 0 ' + w + ' ' + H, height: H }), read = h('div', { class: 'read' });
      ys.forEach((v) => svg.append(S('line', { x1: L, x2: w, y1: y(v), y2: y(v), stroke: v === 0 && y0 < 0 ? 'var(--dim)' : 'var(--grid)' }), S('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, n1(v, decimals(ys)))));
      xt.forEach((v, i) => svg.append(S('text', { x: L + (w - L - 6) * v * 60 / T, y: H - 4, 'text-anchor': i ? 'middle' : 'start' }, i ? n1(v, decimals(xt)) : '0 min')));
      const col = (i) => 'var(--s' + (i + 1) + ')';
      series.forEach(([k], j) => {
        let p = '', pen = false, first = null, last = null, fill = ''; const base = y(Math.max(y0, Math.min(y1, 0)));
        c[k].forEach((v, i) => { if (!isN(v)) { if (pen && series.length === 1) fill += 'L' + last + ' ' + base + 'Z'; pen = false; return; } const q = x(i).toFixed(1) + ' ' + y(v).toFixed(1); if (!pen) { first = x(i).toFixed(1); fill += 'M' + first + ' ' + base + 'L' + q; } else fill += 'L' + q; p += (pen ? 'L' : 'M') + q; pen = true; last = x(i).toFixed(1); });
        if (pen) fill += 'L' + last + ' ' + base + 'Z';
        if (series.length === 1 && o.zero !== false) svg.append(S('path', { d: fill, fill: col(j), 'fill-opacity': 0.1 }));
        svg.append(S('path', { d: p, fill: 'none', stroke: col(j), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      });
      const hair = S('line', { y1: P, y2: H - B, stroke: 'var(--dim)', visibility: 'hidden' }), dots = series.map((_, j) => S('circle', { r: 5, fill: col(j), stroke: 'var(--bg)', 'stroke-width': 2, visibility: 'hidden' })); svg.append(hair, ...dots);
      const f = (v) => n1(v, d), tell = (i) => read.replaceChildren(...series.map(([k, name], j) => {
        const v = i === null ? null : c[k][i], a = st[k];
        return h('span', {}, series.length > 1 ? h('i', { class: 'key', style: 'background:' + col(j) }) : '', i === null ? (series.length > 1 ? name : (a ? (o.both ? f(a.min) + ' to ' : 'highest ') : '')) : h('b', {}, isN(v) ? f(v) + ' ' + unit : 'no reading'), i === null ? (series.length > 1 ? '' : a ? h('b', {}, f(a.max) + ' ' + unit) : '') : series.length > 1 ? ' ' + name : '');
      }));
      links.push((i) => { tell(i); const on = i !== null; hair.setAttribute('visibility', on ? 'visible' : 'hidden'); if (on) { hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); } dots.forEach((q, j) => { const v = on ? c[series[j][0]][i] : null; q.setAttribute('visibility', isN(v) ? 'visible' : 'hidden'); if (isN(v)) { q.setAttribute('cx', x(i)); q.setAttribute('cy', y(v)); } }); });
      tell(null);
      const find = (e) => { const b = svg.getBoundingClientRect(), t = ((e.clientX - b.left) / b.width * w - L) / (w - L - 6) * T; let a = 0, z = N - 1; while (z - a > 1) { const m = (a + z) >> 1; if (r.t[m] < t) a = m; else z = m; } at(t - r.t[a] < r.t[z] - t ? a : z); };
      const plot = h('div', { class: 'plot', tabindex: 0, role: 'group', 'aria-label': title + ' over the trip. Left and right arrows move through it.', onpointermove: (e) => { if (e.pointerType === 'mouse' || e.buttons) find(e); }, onpointerdown: find, onpointerleave: (e) => { if (e.pointerType === 'mouse') at(null); }, onkeydown: (e) => { const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -20, PageDown: 20 }[e.key]; if (by) { e.preventDefault(); at((cur === null ? 0 : cur) + by); } else if (e.key === 'Escape') at(null); } }, svg);
      return h('section', { class: 'card' }, h('div', { class: 'cap' }, h('h2', {}, title), h('span', { class: 'grow' }), read), plot);
    }
    const main = [lines('Speed', [['speed']]), lines('Engine speed', [['rpm']]), lines('Boost', [['boost']], { d: 2 }), lines('Accelerator', [['pedal']]),
      lines('Temperatures', [['coolant', 'Coolant'], ['oil', 'Oil'], ['iat', 'Intake air']], { zero: false }), lines('G-force', [['gLong', 'Accelerating (+) and braking (−)'], ['gLat', 'Cornering']], { d: 2 }),
      lines('Fuel use', [['burn']], { d: 1 }), lines('Elevation', [['alt']], { zero: false, both: true }), lines('Air-fuel ratio', [['afr']], { d: 1, zero: false, both: true }), lines('Battery', [['volts']], { d: 1, zero: false, both: true })].filter(Boolean);
    if (r.bands.some(Boolean)) main.push(bars('Time at each speed', 'min', r.bands.map((v, i) => ({ v: v / 60, label: i * 10 + ' to ' + (i * 10 + 9) + ' km/h', short: String(i * 10) })), W));
    if (r.gg.length > 20) main.push(circle(r.gg, W));
    out.push(h('div', { class: 'cols' }, main));

    const used = ['speed', 'rpm', 'boost', 'pedal', 'coolant', 'oil', 'iat', 'gLong', 'gLat', 'burn', 'alt', 'afr', 'volts', 'dist', 'speedTop', 'rpmTop', 'boostTop', 'gUp', 'gDown', 'gSide', 'heading', 'pedalRaw', 'gear', 'runtime'];
    const rest = r.keys.filter((k) => !used.includes(k.key));
    if (rest.length) { const box = h('div', { class: 'cols' }), d = h('details', {}, h('summary', {}, 'All other readings (' + rest.length + ')'), box); d.ontoggle = () => { if (d.open && !box.childNodes.length) box.append(...rest.map((k) => lines(k.label, [[k.key]], { d: /V|λ|bar|L$/.test(k.unit) ? 2 : 0, h: 120, zero: false, both: true })).filter(Boolean)); }; out.push(d); }
    out.push(h('details', {}, h('summary', {}, 'The numbers in a table'), h('div', { class: 'card scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Reading'), ['Lowest', 'Average', 'Highest'].map((x) => h('th', { class: 'num' }, x)), h('th', {}, ''))),
      h('tbody', {}, r.keys.filter((k) => st[k.key]).map((k) => h('tr', {}, h('td', {}, k.label), ['min', 'avg', 'max'].map((x) => h('td', { class: 'num' }, n1(st[k.key][x], Math.abs(st[k.key].max) < 20 ? 2 : 0))), h('td', { class: 'muted' }, k.unit))))))));

    let sureNew = false; const fresh = h('button', { onclick: async () => { if (!sureNew) { sureNew = true; fresh.textContent = 'Forget what was normal until now?'; setTimeout(() => { sureNew = false; fresh.textContent = 'I changed the car'; }, 6000); return; } await api('/api/trips/baseline', {}); note.textContent = 'Done. Boost and fuel are compared with trips from now on.'; fresh.textContent = 'I changed the car'; sureNew = false; } }, 'I changed the car');
    const note = h('div', { class: 'note', role: 'status', style: 'font-size:14px' }), q = '?id=' + encodeURIComponent(id);
    const file = (kind, t) => (phone ? h('button', { onclick: () => phone.save(id, kind) }, t) : h('a', { class: 'btn', href: '/api/trips/' + kind + q, download: 'trip-' + id + '.' + kind }, t));
    let sure = false; const del = h('button', { class: 'danger', onclick: async () => { if (!sure) { sure = true; del.textContent = 'Delete it for good?'; setTimeout(() => { sure = false; del.textContent = 'Delete'; }, 5000); return; } const a = await api('/api/trips/delete', { id }); if (a.error) note.textContent = a.error; else location.hash = ''; } }, 'Delete');
    out.push(h('section', { class: 'card' }, h('div', { class: 'tools' },
      h('button', { onclick: async () => { const name = prompt('Name this trip', s.name); if (name === null) return; const a = await api('/api/trips/rename', { id, name }); if (a.error) note.textContent = a.error; else { s.name = name.trim(); $('#title').textContent = document.title = called(s); } } }, 'Rename'),
      file('csv', 'Save as spreadsheet (CSV)'), r.track.length > 2 ? file('gpx', 'Save the track (GPX)') : '', r.live ? h('button', { onclick: async () => { await api('/api/trips/end', {}); location.hash = ''; } }, 'End this trip now') : del, fresh), note));
    page.replaceChildren(...out); if (!quiet) scrollTo(0, 0); links.forEach((f) => f(null));
  }

  /** the drive seen from above, coloured by what you choose */
  function map(r, meta, links, at) {
    const cv = h('canvas', { id: 'map', role: 'img', 'aria-label': 'Map of the drive' }), pick = h('select', { 'aria-label': 'Colour the track by' }), lo = h('span', { class: 'read' }), hi = h('span', { class: 'read' });
    [['speed', 'Speed'], ['boost', 'Boost'], ['rpm', 'Engine speed'], ['pedal', 'Accelerator'], ['alt', 'Elevation'], ['coolant', 'Coolant'], ['burn', 'Fuel use']].filter(([k]) => r.cols[k]).forEach(([k, n]) => pick.append(h('option', { value: k }, n)));
    const k = Math.cos(r.track[0][0] * Math.PI / 180), P = r.track.map((p) => [p[1] * k, p[0], p[2]]), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let cur = null, base = null, W = 0, H = 0, to = null, z = 1;
    function draw() {
      const g = cv.getContext('2d'), R = Math.min(2, window.devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; if (!W) return; cv.width = W * R; cv.height = H * R; g.scale(R, R);
      z = Math.min((W - 48) / Math.max(x1 - x0, 1e-5), (H - 62) / Math.max(y1 - y0, 1e-5)); to = (p) => [W / 2 + (p[0] - (x0 + x1) / 2) * z, (H - 16) / 2 - (p[1] - (y0 + y1) / 2) * z];
      const key = pick.value, col = r.cols[key] || [], v = col.filter(isN), a = Math.min(...v), b = Math.max(...v), d = b - a < 5 ? 1 : 0; lo.textContent = n1(a, d); hi.textContent = n1(b, d) + ' ' + (meta[key] ? meta[key].unit : '');
      g.lineCap = g.lineJoin = 'round'; g.strokeStyle = C('track'); g.lineWidth = 9; g.beginPath(); P.forEach((p, i) => { const q = to(p); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.stroke();
      g.lineWidth = 5; for (let i = 1; i < P.length; i++) { const x = col[P[i][2]], s = isN(x) && b > a ? (x - a) / (b - a) : 0, m = to(P[i - 1]), n = to(P[i]); g.strokeStyle = RAMP[Math.min(9, Math.floor(s * 10))]; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(n[0], n[1]); g.stroke(); }
      const mark = (p, t, up) => { const q = to(p); g.fillStyle = C('text'); g.strokeStyle = C('bg'); g.lineWidth = 2; g.beginPath(); g.arc(q[0], q[1], 6, 0, 7); g.fill(); g.stroke(); g.font = '600 13px system-ui, sans-serif'; const w = g.measureText(t).width, x = q[0] + w + 16 > W ? q[0] - w - 11 : q[0] + 11, y = q[1] + (up ? -9 : 17); g.lineWidth = 4; g.strokeText(t, x, y); g.fillText(t, x, y); };
      mark(P[0], 'Start', true); mark(P[P.length - 1], r.live ? 'Now' : 'End', false);
      const metre = z / 111195, want = [50, 100, 200, 500, 1000, 2000, 5000, 1e4, 2e4, 5e4, 1e5, 2e5].filter((m) => m * metre < W * 0.35).pop() || 50; g.strokeStyle = C('dim'); g.lineWidth = 1.5; g.beginPath(); g.moveTo(4, H - 10); g.lineTo(4, H - 5); g.lineTo(4 + want * metre, H - 5); g.lineTo(4 + want * metre, H - 10); g.stroke(); g.fillStyle = C('dim'); g.font = '12px system-ui, sans-serif'; g.fillText(want < 1000 ? want + ' m' : want / 1000 + ' km', 9, H - 11);
      base = g.getImageData(0, 0, cv.width, cv.height); dot();
    }
    function dot() { if (!base) return; const g = cv.getContext('2d'); g.putImageData(base, 0, 0); if (cur === null) return; let p = P[0]; for (const q of P) { if (q[2] > cur) break; p = q; } const q = to(p); g.fillStyle = C('accent'); g.strokeStyle = C('text'); g.lineWidth = 2.5; g.beginPath(); g.arc(q[0], q[1], 8, 0, 7); g.fill(); g.stroke(); }
    links.push((i) => { cur = i; dot(); });
    const near = (e) => { if (!to) return; const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = null, bd = 1600; P.forEach((p) => { const q = to(p), d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; best = p[2]; } }); if (best !== null) at(best); else if (e.pointerType === 'mouse') at(null); };
    cv.onpointerdown = near; cv.onpointermove = (e) => { if (e.pointerType === 'mouse' || e.buttons) near(e); };
    pick.onchange = draw; new ResizeObserver(draw).observe(cv);
    return h('section', { class: 'card' }, h('div', { class: 'cap', style: 'align-items:center' }, h('h2', {}, 'Where you drove'), h('span', { class: 'grow' }), pick), cv, h('div', { class: 'cap', style: 'align-items:center;margin:10px 0 0;flex-wrap:nowrap' }, lo, h('div', { class: 'ramp' }), hi));
  }
  /** grip: braking and accelerating against cornering, one dot a second or so */
  function circle(gg, W) {
    const w = W, Z = Math.min(w, 320), R = Z / 2 - 22, m = Math.max(0.3, Math.ceil(Math.max(...gg.map((p) => Math.hypot(p[0], p[1]))) * 10) / 10), svg = S('svg', { viewBox: '0 0 ' + Z + ' ' + Z, height: Z, style: 'max-width:' + Z + 'px;margin:auto;display:block', role: 'img', 'aria-label': 'Grip used: braking and accelerating against cornering, up to ' + m + ' g' }), C = Z / 2;
    [0.5, 1].forEach((k) => svg.append(S('circle', { cx: C, cy: C, r: R * k, fill: 'none', stroke: 'var(--grid)' }), S('text', { x: C + 4, y: C - R * k + 14 }, n1(m * k, 2) + ' g')));
    svg.append(S('line', { x1: C - R, x2: C + R, y1: C, y2: C, stroke: 'var(--grid)' }), S('line', { x1: C, x2: C, y1: C - R, y2: C + R, stroke: 'var(--grid)' }));
    gg.forEach((p) => svg.append(S('circle', { cx: (C + p[0] / m * R).toFixed(1), cy: (C - p[1] / m * R).toFixed(1), r: 3.5, fill: 'var(--s1)', 'fill-opacity': 0.4 })));
    svg.append(S('text', { x: C, y: 13, 'text-anchor': 'middle' }, 'Accelerating'), S('text', { x: C, y: Z - 4, 'text-anchor': 'middle' }, 'Braking'));
    return h('section', { class: 'card' }, h('div', { class: 'cap' }, h('h2', {}, 'Grip used'), h('span', { class: 'grow' }), h('div', { class: 'read' }, 'left and right: cornering')), svg);
  }

  /* ---------- finding the way ---------- */
  function go() { clearInterval(timer); const id = location.hash.slice(1); if (id === 'care') carePage(); else if (id) detail(id); else { list(); timer = setInterval(() => { if (!document.hidden && !page.contains(document.activeElement)) list(true); }, 5000); } }
  $('#back').onclick = () => { location.hash = ''; };
  window.addEventListener('hashchange', go);
  let lastW = innerWidth; window.addEventListener('resize', () => { if (Math.abs(innerWidth - lastW) > 40) { lastW = innerWidth; const id = location.hash.slice(1); if (id === 'care') return; if (id) detail(id, true); else list(true); } });
  api('/api/trips/clock', { time: Date.now() }).catch(() => {}).then(go);          // the Pi has no clock of its own
})();
