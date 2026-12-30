'use strict';
/**
 * The garage: what a 2024 WRX (VB) with the CVT needs and when, and working out what's due from what was done.
 * No page in here, so test/test_garage.js can run it. km and mo: whichever comes first. src says where a number is from:
 *   ca  Subaru Canada's maintenance guide and warranty booklet   us  Subaru's US booklet (it prints km too)
 *   om  the 2024 WRX owner's manual                               tip  not Subaru's: common sense for a car in Ontario
 * Where Canada and the US differ, the earlier one is used.
 */
(function (root) {
  const ITEMS = [
    { id: 'oil', name: 'Engine oil and filter', km: 10000, mo: 6, hard: [5000, 3], src: 'ca', hardSrc: 'us', verb: 'Change', set: 'ABCD',
      why: 'The turbo and the bearings live on clean oil. Nothing else you do matters as much.', how: '0W-20 full synthetic (API SP or ILSAC GF-6A), 4.5 L with the filter. Use a new washer on the drain bolt. Check the dipstick afterwards: low to full is 1 litre.' },
    { id: 'rotate', name: 'Tire rotation', km: 10000, mo: 6, src: 'us', verb: 'Rotate', set: 'BCD',
      why: 'All-wheel drive wants four equally worn tires. A difference makes the centre and rear drive work all the time.', how: 'Subaru Canada\'s booklet has it every 20,000 km, the US one at every oil change. Wheel nuts: 120 N·m (89 lb-ft), in a star pattern.' },
    { id: 'nuts', name: 'Wheel nuts, second check', after: ['rotate', 'winteron', 'winteroff'], km: 1000, src: 'om', verb: 'Check',
      why: 'Nuts can settle after the wheels were off. The manual asks for a second check after about 1,000 km.', how: '120 N·m (89 lb-ft), with a torque wrench, on cold wheels.' },
    { id: 'brakes', name: 'Brakes', km: 20000, mo: 12, hard: [10000, 6], src: 'ca', hardSrc: 'us', verb: 'Inspect and clean', set: 'BCD',
      why: 'Ontario salt seizes caliper slides and rusts discs long before the pads are worn.', how: 'Pads, discs, slides and the parking brake, front and rear. A scraping noise when you brake means the pads are finished.' },
    { id: 'under', name: 'Steering, suspension and axle boots', km: 20000, mo: 12, hard: [10000, 6], src: 'us', verb: 'Inspect', set: 'ABCD',
      why: 'A split boot lets the grease out and the salt in. Found early it\'s a cheap fix, found late it\'s an axle.', how: 'Look for torn rubber, grease thrown around and play. Any shop can do it while the car is up.' },
    { id: 'cabin', name: 'Cabin air filter', km: 20000, mo: 12, src: 'us', verb: 'Replace', set: 'BCD',
      why: 'A clogged one fogs the windows up and makes the fan work harder.', how: 'Behind the glove box. A ten-minute job without special tools.' },
    { id: 'air', name: 'Engine air filter', km: 48000, mo: 30, src: 'us', verb: 'Replace', set: 'CD',
      why: 'The turbo pulls a lot of air through it. Look at it once a year, and replace it sooner after gravel roads.', how: 'A dry paper filter: don\'t wash it or blow it out.' },
    { id: 'bfluid', name: 'Brake fluid', km: 48000, mo: 30, hard: [24000, 15], src: 'us', hardSrc: 'us', verb: 'Replace', set: 'CD',
      why: 'It soaks up water over the years, and then boils under hard braking.', how: 'DOT 3 or DOT 4 from a sealed bottle. Subaru Canada\'s booklet has it at 60,000 km or 3 years.' },
    { id: 'belt', name: 'Drive belt', km: 48000, mo: 30, src: 'us', verb: 'Inspect', set: 'CD',
      why: 'It drives the alternator.', how: 'Look for cracks and frayed edges. The timing chain has no service.' },
    { id: 'plugs', name: 'Spark plugs', km: 96000, mo: 60, src: 'us', verb: 'Replace', set: 'D',
      why: 'Worn plugs misfire under boost first.', how: 'NGK SILKFR8A6. They\'re hard to reach on a flat engine, so most people have it done.' },
    { id: 'cvt', name: 'CVT fluid', km: 110000, mo: 66, hard: [40000, 0], src: 'ca', hardSrc: 'us', verb: 'Replace', set: 'D',
      why: 'The chain and pulleys grip through this fluid. It\'s the cheapest care there is for the most expensive part.', how: 'Only Subaru\'s own fluid for this transmission. The level depends on temperature, so leave it to a dealer or a Subaru shop. "Lifetime" fluid isn\'t: Subaru Canada recommends replacing it.' },
    { id: 'diffs', name: 'Front and rear differential oil', km: 110000, mo: 66, hard: [48000, 30], src: 'ca', hardSrc: 'ca', verb: 'Replace', set: 'D',
      why: 'Small amounts of oil that carry all the torque.', how: 'GL-5 75W-90. Front 1.2 L, rear 0.8 L.' },
    { id: 'fuel', name: 'Fuel filter', km: 115000, mo: 72, src: 'us', verb: 'Replace',
      why: 'The direct injection needs clean fuel at very high pressure.', how: 'A dealer job.' },
    { id: 'coolant', name: 'Coolant', km: 220000, mo: 132, next: [120000, 72], src: 'ca', verb: 'Replace',
      why: 'It protects the engine from the inside, not only from frost.', how: 'Subaru Super Coolant, 8.7 L, with Subaru\'s cooling system conditioner. Never mix in another kind.' },
    { id: 'battery', name: 'Battery', mo: 12, src: 'tip', verb: 'Test',
      why: 'Owners of this WRX report batteries going flat after the car sits, and cold makes it worse.', how: 'Free at many parts stores. Best in October. Size 75D23L.' },
    { id: 'align', name: 'Wheel alignment', km: 20000, mo: 12, src: 'tip', verb: 'Check',
      why: 'One good pothole can put it out, and then the tires wear on one edge.', how: 'Sooner if the wheel isn\'t straight or the car pulls to one side.' },
    { id: 'rust', name: 'Rust protection spray', mo: 12, src: 'tip', verb: 'Renew',
      why: 'Road salt is what ends most cars here.', how: 'An oil-based spray every fall, on a clean and dry underside. Have them keep it off the brakes and the rubber.' },
    { id: 'wipers', name: 'Wiper blades', mo: 12, src: 'tip', verb: 'Replace', why: 'The windshield is also your HUD\'s screen.', how: 'Fall is the best time.' },
    { id: 'winteron', name: 'Winter tires on', season: [11, 1], src: 'tip', needs: 'winter', verb: 'Fit', why: 'Summer rubber goes hard once it stays below 7 °C.', how: 'Wheel nuts 120 N·m, and check them again after 1,000 km.' },
    { id: 'winteroff', name: 'Winter tires off', season: [4, 15], src: 'tip', needs: 'winter', verb: 'Take', why: 'Winter rubber wears fast and brakes longer on warm roads.', how: 'Mark where each one was. Wheel nuts 120 N·m.' },
  ];
  const SOURCES = { ca: 'Subaru Canada', us: 'Subaru\'s US booklet', om: '2024 owner\'s manual', tip: 'Our advice, not Subaru\'s', own: 'You added this' };
  const SERVICES = { A: 'every 10 000 km', B: '20 000 and 40 000 km', C: '60 000 km', D: '100 000 km' };

  /** days: how long a tick lasts; 0 for good */
  const LISTS = [
    { id: 'new', name: 'You just bought it', days: 0, items: [
      ['tires', 'See which tires are on it', 'This WRX normally comes with summer tires. A mountain with a snowflake on the side means real winter tires. Without that, get four before you drive it in the snow.'],
      ['history', 'Get the service history', 'Ask the dealer for the printout of everything done to it, with dates and km, and enter it under History. If nobody can prove the last oil change, do one now.'],
      ['owner', 'Put the warranty in your name', 'What\'s left of it goes with the car, but Subaru Canada wants the new owner registered: subaru.ca, any dealer, or 1-800-894-4212. Ask for the date it was first sold: every warranty counts from then.'],
      ['recall', 'Check for recalls', 'Have a dealer run the VIN, or look it up on subaru.ca. Ask about open service bulletins as well.'],
      ['tune', 'Ask if it was ever tuned', 'A dealer can see whether the engine computer was reflashed. Better to know now than at a warranty claim.'],
      ['keys', 'Count the keys', 'You want two, and the wheel lock key if it has locking nuts.'],
      ['spare', 'Look in the trunk', 'Spare (205/50R17, 250 kPa), jack, wheel wrench and tow hook. Pump the spare up: nobody ever does.'],
      ['tread', 'Measure all four tires', 'Same make, model and size, and equally worn. Worn to 1.6 mm is finished.'],
      ['walk', 'Take photos of it', 'Every side, the wheels, the interior and the odometer, with the date. For the insurer, and to see new rust later.'],
      ['insure', 'Tell your insurer', 'About winter tires too: every insurer in Ontario has to offer a discount for them. Tell them about any modification before you make it.'],
      ['book', 'Read three parts of the manual', 'Warning lights, driving tips, and what to do in an emergency.'],
    ] },
    { id: 'month', name: 'Every month', days: 30, items: [
      ['oil', 'Engine oil level', 'Flat ground, engine off for five minutes. Keep it near the full mark; low to full is 1 litre. Every second fill-up if you drive it hard. Little rubbery bits on the dipstick: show a dealer.'],
      ['press', 'Tire pressures, cold', 'With 17 or 18-inch wheels 230 kPa (33 psi) in front and 220 kPa (32 psi) behind, with 19-inch 240 (35) and 220 (32). The sticker in the driver\'s door goes first. They drop when it gets cold.'],
      ['cool', 'Coolant level', 'Engine cold, between LOW and FULL. Never open the cap while it\'s hot.'],
      ['bf', 'Brake fluid level', 'Between MIN and MAX. If it keeps going down, have it looked at.'],
      ['wash', 'Washer fluid', 'Rated for −40 °C in winter.'],
      ['lights', 'Every light', 'Reflections in a garage door do for the brake lights.'],
      ['leak', 'Look where it was parked', 'Clear water is the air conditioning. Anything oily, green or blue isn\'t.'],
    ] },
    { id: 'winter', name: 'Before winter', days: 270, items: [
      ['tires', 'Winter tires on', 'All four, before it stays below 7 °C.'], ['batt', 'Battery tested', 'Before the first real frost.'], ['rust', 'Rust protection sprayed', 'On a dry day, after a good wash underneath.'],
      ['blades', 'Good wiper blades', 'And lift them off the glass before a freezing night.'], ['fluid', 'Winter washer fluid', 'Use up the summer kind first.'], ['kit', 'Winter kit in the trunk', 'Brush, small shovel, blanket, gloves, light, booster pack.'], ['locks', 'Door seals', 'A little silicone keeps them from freezing shut.'],
    ] },
    { id: 'spring', name: 'After winter', days: 270, items: [
      ['wash', 'Wash the underside', 'All the salt, as soon as the roads stay clean.'], ['tires', 'Summer tires on', 'Once it stays above 7 °C.'], ['brakes', 'Have the brakes cleaned', 'Slides and pads, after a winter of salt.'], ['chips', 'Touch up stone chips', 'Before they rust.'], ['align', 'Straight steering wheel?', 'If not, potholes got to it: check the alignment.'],
    ] },
    { id: 'hard', name: 'Before and after a hard drive', days: 1, items: [
      ['oil', 'Oil near the full mark', 'Hard corners move the oil away from the pickup. This is the engine\'s weak point.'], ['temp', 'Oil warm first', 'Below 75 °C stay under 3,500 rpm and off the boost. The Live page shows it.'], ['nuts', 'Wheel nuts tight', '120 N·m.'], ['press', 'Tire pressures', 'Cold, before you leave.'], ['cool', 'A gentle last five minutes', 'So the turbo and the CVT cool down before you switch off.'],
    ] },
  ];

  /** worth getting. when: now, soon, later, tune */
  const BUY = [
    { id: 'winter', when: 'now', name: 'Four winter tires, on their own wheels', text: '235/45R17 on 17-inch wheels is the base WRX\'s own size, and the cheapest good choice. They don\'t fit over the big Brembo brakes of the 19-inch version. Look for the mountain with the snowflake. A second set of wheels saves the good ones from salt, and pays for itself in swaps.' },
    { id: 'gauge', when: 'now', name: 'Tire pressure gauge', text: 'A good digital one. The cheapest thing here, and the one you\'ll use most.' },
    { id: 'boost', when: 'now', name: 'Booster pack', text: 'A lithium one made for a 2.4 L engine. Batteries going flat is a common complaint with this car. Charge it every few months.' },
    { id: 'kit', when: 'now', name: 'Winter kit', text: 'Snow brush, small shovel, blanket, gloves, flashlight, first aid kit, triangle.' },
    { id: 'mats', when: 'now', name: 'Rubber floor mats', text: 'With raised edges, made for the 2022 and later WRX. Salt water ruins carpets, and what\'s under them.' },
    { id: 'power', when: 'now', name: 'A stronger power supply for the HUD', text: 'If the connection report counts power dips, this comes before anything else on the HUD. A 12 V adapter that gives 5 V and 2.5 A or more, and a short, thick micro-USB cable.' },
    { id: 'rust', when: 'soon', name: 'Rust protection', text: 'An oil spray every fall. Skip the electronic boxes.' },
    { id: 'cam', when: 'soon', name: 'Dash cam', text: 'Front and rear. If it also records while parked, it needs a cut-off for low voltage, or it empties the battery.' },
    { id: 'topup', when: 'soon', name: 'A litre of the right oil', text: '0W-20 full synthetic, in the trunk, for topping up.' },
    { id: 'torque', when: 'soon', name: 'Torque wrench and a 19 mm socket', text: 'For the wheel nuts, at 120 N·m. Check the socket on your own nuts first.' },
    { id: 'tender', when: 'soon', name: 'Battery maintainer', text: 'If it sits for a week or more at a time.' },
    { id: 'film', when: 'later', name: 'Paint protection film', text: 'On the front bumper and the hood edge. Get at least a touch-up pen for stone chips.' },
    { id: 'plan', when: 'later', name: 'Subaru Protection Plan', text: 'Subaru\'s own extended warranty. Worth pricing before the first one runs out, if you keep the car stock and long. Weaker value if you tune it.' },
    { id: 'jack', when: 'later', name: 'Floor jack and stands', text: 'If you want to do oil and wheels yourself. Never get under a car that\'s only on a jack.' },
    { id: 'summer', when: 'later', name: 'Good summer tires', text: 'When these are worn. Tires change this car more than any engine part does. Always four at once.' },
    { id: 'wait', when: 'tune', name: 'First: think about the warranty', text: 'A tune can be seen, and damage it causes isn\'t covered. While there\'s warranty left on the engine and the CVT, that\'s the biggest price of a tune.' },
    { id: 'shop', when: 'tune', name: 'A tuner who knows the CVT version', text: 'Most VB parts and tunes are made for the manual. Ask how many CVT cars they\'ve done, and what torque they hold it to.' },
    { id: 'base', when: 'tune', name: 'Do the upkeep first', text: 'Fresh oil, good plugs, 91 octane or better and no fault codes. Record a few trips stock, so you can compare.' },
    { id: 'cvtcare', when: 'tune', name: 'CVT fluid early', text: 'Tuned or driven hard: use the hard-use plan, which replaces it every 40,000 km.' },
  ];
  const WHEN = { now: 'Get these first', soon: 'Soon', later: 'When it suits you', tune: 'If you tune it' };

  const KNOW = [
    ['Sealant in the oil pan', 'Some owners and shops found loose sealant at the oil pickup of this engine, mostly on 2022 cars. Nobody knows how common it is. Keep the oil level up, change it on time, and if the oil pressure light comes on, stop somewhere safe, switch off and have it towed.'],
    ['Whine from the back', 'Some owners hear the rear differential at 70 to 120 km/h. Have it looked at while the powertrain warranty runs.'],
    ['Smell of burning oil', 'Seen at the turbo\'s oil line. A warranty repair, not something to live with.'],
    ['Flat battery', 'If it\'s flat after a few days parked, have the battery and the drain tested under warranty.'],
    ['Fuel', '91 octane. 87 only if there\'s no 91, and then gently.'],
    ['Keep the receipts', 'Name of the shop, VIN, date and km. Without proof of the oil changes Subaru can refuse an engine claim. If you do them yourself, keep the receipts for the oil and the filter.'],
  ];
  const SPECS = [
    ['Engine oil', '0W-20 synthetic, 4.5 L with filter'], ['Fuel', '91 octane, 63 L tank'], ['Tires', '235/45R17, 245/40R18 or 245/35R19'], ['Tire pressure, 17 and 18-inch', 'Front 230 kPa (33 psi), rear 220 kPa (32 psi)'], ['Tire pressure, 19-inch', 'Front 240 kPa (35 psi), rear 220 kPa (32 psi)'],
    ['Spare', '205/50R17, 250 kPa (36 psi)'], ['Wheel nuts', '120 N·m (89 lb-ft)'], ['Coolant', 'Subaru Super Coolant, 8.7 L'], ['CVT fluid', '12.2 L, Subaru\'s own'], ['Front differential', '1.2 L of GL-5 75W-90'], ['Rear differential', '0.8 L of GL-5 75W-90'], ['Brake fluid', 'DOT 3 or DOT 4'], ['Spark plugs', 'NGK SILKFR8A6'], ['Battery', '75D23L'],
  ];
  const WARRANTY = [['Whole car', 36, 60000], ['Engine, CVT and drivetrain', 60, 100000], ['Rust from the inside out', 60, 0]];

  /* ---------- days: 'YYYY-MM-DD', always the phone's own date ---------- */
  const two = (n) => String(n).padStart(2, '0'), iso = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  const day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const days = (a, b) => Math.round((day(b) - day(a)) / 864e5);
  const addDays = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
  /** a month later; the 31st becomes the last day */
  function addMonths(s, n) { const [y, m, d] = s.split('-').map(Number), last = new Date(y, m - 1 + n + 1, 0).getDate(); return iso(new Date(y, m - 1 + n, Math.min(d, last), 12)); }
  const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && iso(day(s)) === s;

  /** when a reading counts from, if only its day is known: trips of that day are already in it */
  const lateOn = (s) => day(s).getTime() + 12 * 36e5 - 1000;
  const readings = (s) => s.odo.concat(s.log.filter((l) => l.km !== null && l.km !== undefined).map((l) => ({ at: l.at || lateOn(l.date), km: l.km, log: l.id })));
  /** the reading that this one can't be true with, or null */
  const conflict = (s, at, km, but) => readings(s).filter((r) => !but || r.log !== but).find((r) => (r.at <= at && r.km > km) || (r.at > at && r.km < km)) || null;

  const blank = () => ({ v: 1, car: null, plan: 'normal', odo: [], log: [], set: {}, own: [], ticks: {}, buy: {}, notes: [], cover: [], next: [] });
  /** a car you just bought: the one thing that's easily forgotten, as the first note */
  function seed(s, today) { if (!s.ticks['new.owner']) s.notes.push({ id: 'owner', title: 'Register the car with Subaru Canada', text: 'So the factory warranty is in your name: subaru.ca, any Subaru dealer, or 1-800-894-4212. Have the VIN and the odometer at hand.', date: addDays(today, 2), done: '', tick: 'new.owner' }); return s; }
  /** a saved or restored file, or null if it isn't one */
  function read(j) {
    if (!j || typeof j !== 'object' || j.v !== 1 || !Array.isArray(j.odo) || !Array.isArray(j.log)) return null;
    const num = (n) => typeof n === 'number' && isFinite(n) && n >= 0, obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}), s = blank(), c = obj(j.car);
    s.car = j.car ? { name: String(c.name || 'My WRX').slice(0, 40), sold: isDay(c.sold) ? c.sold : '', bought: isDay(c.bought) ? c.bought : '' } : null;
    s.plan = j.plan === 'hard' ? 'hard' : 'normal';
    s.odo = j.odo.filter((o) => o && num(o.at) && num(o.km)).map((o) => ({ at: o.at, km: o.km }));
    s.log = j.log.filter((l) => l && isDay(l.date) && Array.isArray(l.items)).map((l, i) => ({ id: String(l.id || 'r' + i), date: l.date, at: num(l.at) ? l.at : lateOn(l.date), km: num(l.km) ? l.km : null, items: l.items.map(String), who: String(l.who || ''), cost: num(l.cost) ? l.cost : null, note: String(l.note || '') }));
    s.own = (Array.isArray(j.own) ? j.own : []).filter((o) => o && o.id && o.name).map((o) => ({ id: String(o.id), name: String(o.name), km: num(o.km) ? o.km : 0, mo: num(o.mo) ? o.mo : 0, once: isDay(o.once) ? o.once : '', from: isDay(o.from) ? o.from : '', fromKm: num(o.fromKm) ? o.fromKm : null }));
    for (const [k, v] of Object.entries(obj(j.set))) s.set[k] = { km: num(obj(v).km) ? v.km : 0, mo: num(obj(v).mo) ? v.mo : 0, off: !!obj(v).off };
    for (const [k, v] of Object.entries(obj(j.ticks))) if (isDay(v)) s.ticks[k] = v;
    for (const [k, v] of Object.entries(obj(j.buy))) if (v === 'got' || v === 'no') s.buy[k] = v;
    const str = (x, n) => (typeof x === 'string' ? x : '').slice(0, n);
    s.notes = (Array.isArray(j.notes) ? j.notes : []).filter((n) => n && n.id && (n.title || n.text)).map((n) => ({ id: String(n.id), title: str(n.title, 80), text: str(n.text, 5000), date: isDay(n.date) ? n.date : '', done: isDay(n.done) ? n.done : '', tick: str(n.tick, 40) }));
    s.cover = (Array.isArray(j.cover) ? j.cover : []).filter((c) => c && c.id && c.name).map((c) => ({ id: String(c.id), kind: c.kind === 'plan' ? 'plan' : 'warranty', name: str(c.name, 60), who: str(c.who, 80), phone: str(c.phone, 40), number: str(c.number, 60), until: isDay(c.until) ? c.until : '', km: num(c.km) ? c.km : null, pay: str(c.pay, 40), text: str(c.text, 5000), items: Array.isArray(c.items) ? c.items.map(String) : [] }));
    return s;
  }
  /** the plan that pays for this job, or undefined */
  const coveredBy = (s, id, odo, today) => s.cover.find((c) => c.kind === 'plan' && c.items.includes(id) && !ended(c, odo, today));
  const ended = (c, odo, today) => (!!c.until && today > c.until) || (c.km !== null && !!odo && odo.km >= c.km);
  /** notes with a day, and coverage that runs out: in the same list as the upkeep */
  function extras(s, odo, today) {
    const out = [];
    for (const n of s.notes) if (n.date && !n.done) { const d = days(today, n.date); out.push({ item: { id: 'note:' + n.id, name: n.title || n.text.slice(0, 60), note: n.id, how: n.text }, int: {}, last: null, km: null, date: n.date, days: d, soonKm: 0, soonDays: 0, state: d <= 0 ? 'over' : 'ok' }); }
    for (const c of s.cover) if ((c.until || c.km !== null) && !ended(c, odo, today)) {
      const r = { item: { id: 'cover:' + c.id, name: c.name + ' ends', cover: c.id, how: 'Have everything that isn\'t right looked at before then.' }, int: {}, last: null, km: c.km, date: c.until || null, soonKm: 2500, soonDays: 60, state: 'ok' };
      if (c.km !== null && odo) r.left = c.km - odo.km; if (c.until) r.days = days(today, c.until); if (r.left <= r.soonKm || r.days <= r.soonDays) r.state = 'soon'; out.push(r);
    }
    return out;
  }

  /** the odometer: the last reading, plus the recorded trips that began after it. drives: [[start in ms, metres], ...] */
  function odometer(s, drives) {
    const all = readings(s); if (!all.length) return null;
    const r = all.reduce((a, b) => (b.at > a.at || (b.at === a.at && b.km > a.km) ? b : a)), since = (drives || []).filter((d) => d[0] > r.at).reduce((n, d) => n + d[1], 0) / 1000;
    return { km: Math.round(r.km + since), read: r, added: Math.round(since) };
  }
  /** km a day, once there's enough to go by */
  function pace(s, odo) {
    if (!odo) return 0; const a = readings(s).reduce((x, y) => (y.at < x.at ? y : x)), n = (Date.now() - a.at) / 864e5;
    return n >= 14 && odo.km > a.km ? (odo.km - a.km) / n : 0;
  }
  const items = (s) => ITEMS.concat(s.own.map((o) => ({ id: o.id, name: o.name, km: o.km, mo: o.mo, once: o.once, from: o.from, fromKm: o.fromKm, src: 'own', verb: 'Do', why: '', how: '' })));
  function interval(s, i) {
    const own = s.set[i.id]; if (own && !own.off && (own.km || own.mo)) return { km: own.km, mo: own.mo, own: true };
    if (s.plan === 'hard' && i.hard) return { km: i.hard[0], mo: i.hard[1], src: i.hardSrc };
    return { km: i.km || 0, mo: i.mo || 0, src: i.src };
  }
  function lastOf(s, id) { return s.log.filter((l) => l.items.includes(id)).reduce((a, b) => (!a || b.date > a.date || (b.date === a.date && (b.km || 0) >= (a.km || 0)) ? b : a), null); }

  /** one item: { state: over|soon|ok|unknown|off, km, date: when it's due, left, days, last } */
  function status(s, i, odo, today) {
    const now = odo ? odo.km : null, last = lastOf(s, i.id), int = interval(s, i), r = { item: i, last, int, km: null, date: null, state: 'ok' };
    if ((s.set[i.id] && s.set[i.id].off) || (i.needs && s.buy[i.needs] !== 'got')) return Object.assign(r, { state: 'off' });
    if (i.after) {
      const t = i.after.map((a) => lastOf(s, a)).filter(Boolean).reduce((a, b) => (!a || b.date > a.date ? b : a), null);
      if (!t || (last && (last.date > t.date || (last.date === t.date && last.id !== t.id && (last.km || 0) > (t.km || 0))))) return Object.assign(r, { state: 'off' });
      if (t.km === null) r.date = addDays(t.date, 21); else r.km = t.km + int.km;
    } else if (i.season) {
      // this season's day, unless it was done around then; a season that passed long ago is no use any more
      const y = Number(today.slice(0, 4)), at = (n) => n + '-' + two(i.season[0]) + '-' + two(i.season[1]); let d = at(y);
      if (days(d, today) > 150) d = at(y + 1); else if (days(today, d) > 215) d = at(y - 1);
      if (last && days(last.date, d) < 90) d = at(Number(d.slice(0, 4)) + 1);
      r.date = d;
    } else if (i.once) { if (last) return Object.assign(r, { state: 'off' }); r.date = i.once; }
    else if (last) {
      const n = i.next && !int.own ? { km: i.next[0], mo: i.next[1] } : int;
      if (n.km && last.km !== null) r.km = last.km + n.km; if (n.mo) r.date = addMonths(last.date, n.mo);
      if (r.km === null && !r.date) r.date = addMonths(last.date, 12);       // no km written down then
    } else if (i.src === 'own') { if (int.km && i.fromKm !== null) r.km = i.fromKm + int.km; if (int.mo && i.from) r.date = addMonths(i.from, int.mo); }
    else {
      // never written down: counted from new, and if that's past, somebody may have done it
      if (int.km) r.km = int.km; if (int.mo && s.car && s.car.sold) r.date = addMonths(s.car.sold, int.mo);
      if (i.src === 'tip' || (r.km !== null && now !== null && now >= r.km) || (r.date && today >= r.date) || (r.km === null && !r.date) || (!(s.car && s.car.sold) && int.mo && int.mo <= 12)) return Object.assign(r, { state: 'unknown', km: null, date: null });
    }
    if (r.km !== null && now !== null) r.left = r.km - now; if (r.date) r.days = days(today, r.date);
    r.soonKm = i.after ? 500 : Math.min(1500, Math.round((int.km || 10000) * 0.15)); r.soonDays = i.after ? 7 : int.mo && int.mo < 4 ? 14 : 30;
    if (r.left <= 0 || r.days <= 0) r.state = 'over'; else if (r.left <= r.soonKm || r.days <= r.soonDays) r.state = 'soon';
    return r;
  }
  const ORDER = { over: 0, soon: 1, unknown: 2, ok: 3, off: 4 };
  /** everything, the most urgent first */
  function plan(s, drives, today) {
    const odo = odometer(s, drives), p = pace(s, odo) || 40, near = (r) => Math.min(r.left === undefined ? 1e9 : r.left / p, r.days === undefined ? 1e9 : r.days);
    return items(s).map((i) => status(s, i, odo, today)).concat(extras(s, odo, today)).sort((a, b) => ORDER[a.state] - ORDER[b.state] || near(a) - near(b));
  }
  /** what the app itself needs for its home screen, reminders and the car's screen */
  const next = (list) => list.filter((r) => r.state !== 'off' && r.state !== 'unknown').map((r) => ({ id: r.item.id, name: r.item.name, km: r.km, date: r.date, soonKm: r.soonKm, soonDays: r.soonDays, how: r.item.how || '' }));
  function ticked(s, list, id, today) { const d = s.ticks[list.id + '.' + id]; return !!d && (!list.days || days(d, today) < list.days); }
  function warranty(s, odo, today) {
    return WARRANTY.map(([name, mo, km]) => { const until = s.car && s.car.sold ? addMonths(s.car.sold, mo) : null, left = until ? days(today, until) : null, kmLeft = km && odo ? km - odo.km : null; return { name, until, km, over: (left !== null && left <= 0) || (kmLeft !== null && kmLeft <= 0), left, kmLeft }; });
  }
  const api = { seed, coveredBy, ended, ITEMS, SOURCES, SERVICES, LISTS, BUY, WHEN, KNOW, SPECS, iso, day, days, addDays, addMonths, isDay, lateOn, readings, conflict, blank, read, odometer, pace, items, interval, lastOf, status, plan, next, ticked, warranty };
  if (typeof module !== 'undefined') module.exports = api; else root.Garage = api;
})(this);
