'use strict';
/**
 * Looking after the car: what the recorded trips say about how it's used, and Subaru's upkeep for a 2024 WRX with the
 * CVT (its maintenance schedule and owner's manual; the booklet in the glove box goes first where they differ).
 */
const f = (x) => x.toFixed(0), plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
/** list: the sums of the trips, newest first. level: 'act' (see to it), 'better' (a habit worth changing), 'good' */
function care(list) {
    const L = list.slice(0, 30), car = L.filter((m) => m.car > 60), sum = (a, k) => a.reduce((x, m) => x + (m[k] || 0), 0), km = sum(L, 'dist'), n = car.length, items = [];
    const add = (area, level, title, text) => items.push({ area, level, title, text }), per100 = (x) => x / Math.max(km, 20) * 100;
    if (n) {
        const last = car[0];
        if (last.light || last.codes) add('Engine', 'act', 'Have the fault codes read', (last.light ? 'The check engine light was on' : 'The car had a fault code stored') + ' on your last trip. Don\'t drive hard until you know what it is. If the light flashes, ease off and stop as soon as it\'s safe.');
        const trims = car.filter((m) => m.trimN > 60).slice(0, 5).map((m) => m.trim / m.trimN), t = trims.length ? trims.reduce((x, y) => x + y, 0) / trims.length : 0;
        if (Math.abs(t) > 10) add('Engine', 'act', 'Have the fuel mixture checked', 'The engine has been correcting its fuel by ' + (t > 0 ? '+' : '−') + f(Math.abs(t)) + '% lately. ' + (t > 0 ? 'It runs lean: air leaks and a dirty air flow sensor are the usual causes.' : 'It runs rich: a clogged air filter or a leaking injector can do that.'));
        const lowV = car.slice(0, 5).filter((m) => m.voltN > 60 && m.low / m.voltN > 0.2).length; if (lowV > 1) add('Electrics', 'act', 'Test the battery and alternator', 'The voltage was low on ' + lowV + ' of your last ' + plural(Math.min(5, n), 'trip') + '. A weak battery strands you first on a cold morning.');
        const hot = car.filter((m) => m.coolant >= 110).length; if (hot) add('Engine', 'act', 'Find out why it runs hot', 'The coolant went past 110 °C on ' + plural(hot, 'trip') + '. Check the level with the engine cold, and never open the cap while it\'s hot.');

        const known = car.filter((m) => m.coldKnown), cold = known.filter((m) => m.coldHard > 5);
        if (cold.length) add('Engine', 'better', 'Let the oil warm up first', 'You pushed it before the oil was warm on ' + cold.length + ' of ' + plural(known.length, 'trip') + '. Stay under 3,500 rpm and off the boost until the oil reaches 75 °C. That usually takes longer than the coolant. No need to idle: drive off gently.');
        else if (known.length > 2) add('Engine', 'good', 'Warming up', 'You leave it gentle until the oil is warm. That saves more wear than almost anything else.');
        const lug = car.filter((m) => m.lug > 10); if (lug.length > 1) add('Engine', 'better', 'Don\'t ask for full boost at low revs', 'High boost under 2,000 rpm happened on ' + plural(lug.length, 'trip') + '. Turbo engines with direct injection can fire too early like that, which can break pistons. Press the throttle progressively, or shift down with the paddle first.');
        const red = car.filter((m) => m.red > 5); if (red.length > 1) add('Engine', 'better', 'Stay just off the redline', 'You held it at the redline on ' + plural(red.length, 'trip') + '. Power falls off up there anyway.');
        const oil = car.filter((m) => m.oil >= 120).length; if (oil) add('Engine', 'better', 'Cool it down after hard driving', 'The oil went past 120 °C on ' + plural(oil, 'trip') + '. Drive the last few minutes gently, so the turbo and the oil cool before you switch off.');
        const short = car.filter((m) => m.dist < 10 && m.cold0 !== null && m.cold0 < 50 && Math.max(m.oil || 0, m.oil === null ? m.coolant || 0 : 0) < 80);
        if (short.length >= 3 && short.length / n > 0.25) add('Engine', 'better', 'Change the oil more often', short.length + ' of ' + plural(n, 'trip') + ' ended before the oil got hot. Fuel and water then stay in it. Subaru counts repeated short trips in the cold as severe use: about every 5,000 km or 3 months. A 20-minute drive now and then helps too.');
        if (n > 2 && !items.some((i) => i.level === 'act')) add('Engine', 'good', 'Readings', 'Temperatures, fuel correction and charging have all been normal.');
    }
    if (L.length > 2) {
        const la = per100(sum(L, 'launches')), br = per100(sum(L, 'brakes')), co = per100(sum(L, 'corners'));
        if (la > 12) add('Drivetrain', 'better', 'Easier starts', 'About ' + f(la) + ' hard starts per 100 km. Full-throttle starts put the most stress on the CVT\'s chain, the differentials and the axles. Roll away first, then press on.'); else add('Drivetrain', 'good', 'Starts', 'You pull away gently, which the CVT and the differentials like.');
        if (br > 10) add('Brakes and tires', 'better', 'Brake earlier', 'About ' + f(br) + ' hard stops per 100 km. Braking earlier and softer makes pads, discs and tires last longer.'); else add('Brakes and tires', 'good', 'Braking', 'Few hard stops: your pads and discs will last.');
        if (co > 15) add('Brakes and tires', 'better', 'Watch the tire shoulders', 'You corner hard about ' + f(co) + ' times per 100 km. Check the outer edges of the front tires, and rotate them on time so all four wear alike.');
    }
    const order = { act: 0, better: 1, good: 2 }; items.sort((a, b) => order[a.level] - order[b.level]);
    return { trips: L.length, km: Math.round(km), items, habits: [
        { area: 'Drivetrain', title: 'Stop fully before changing between D and R', text: 'The CVT\'s clutches take the shock otherwise.' },
        { area: 'Drivetrain', title: 'Don\'t hold it with brake and throttle together', text: 'It heats the CVT fluid within seconds. If you\'re stuck in snow, dig out rather than spin the wheels for long.' },
        { area: 'Drivetrain', title: 'Four tires that match', text: 'Same size, type and brand, and equally worn. The all-wheel drive has to work against any difference. Replace all four together, winter tires too.' },
        { area: 'Engine', title: 'Use 91 octane', text: 'Subaru asks for 91 for this engine. Regular is only for when there is no 91, and then drive gently.' },
        { area: 'Engine', title: 'Check the oil level every few fill-ups', text: 'Hard driving uses some oil. Running low is much worse for a turbo engine than changing it late.' },
        { area: 'Electrics', title: 'A long drive now and then', text: 'Short winter trips never fully charge the battery.' },
    ], upkeep: [
        ['Oil and filter', 'every 10,000 km or 6 months; about 5,000 km or 3 months with many short winter trips'],
        ['Tire rotation', 'every 10,000 km or 6 months'],
        ['Brake fluid', 'every 48,000 km or 30 months'],
        ['Differential oil', 'replaced every 110,000 km or 66 months; every 48,000 km with hard use'],
        ['CVT fluid', 'replaced every 110,000 km or 66 months; every 40,000 km with hard use'],
        ['Spark plugs', 'every 96,000 km or 5 years'],
    ] };
}
module.exports = { care };
