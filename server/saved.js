'use strict';
/** Saved routes: one JSON file each in ~/.carhud/routes. They're followed as they are: leaving one doesn't replan it. */
const fs = require('fs');
const path = require('path');
const { haversine } = require('./phone/nav');

const FLIP = { left: 'right', right: 'left' };
class Saved {
    constructor(dir) { this.dir = dir; }
    _file(id) { if (!/^[a-z0-9-]{1,80}$/.test(String(id))) throw new Error('no such route'); return path.join(this.dir, id + '.json'); }
    _read(id) { try { return JSON.parse(fs.readFileSync(this._file(id), 'utf8')); } catch (e) { throw new Error('no such route'); } }
    list() {
        let f = []; try { f = fs.readdirSync(this.dir); } catch (e) { /* none yet */ }
        return f.filter((x) => x.endsWith('.json')).map((x) => { try { const r = this._read(x.slice(0, -5)); return { id: x.slice(0, -5), name: r.name, km: Math.round(r.route.distance / 100) / 10 }; } catch (e) { return null; } })
            .filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    }
    save(name, route) {
        name = String(name || '').trim().slice(0, 60);
        if (!name) throw new Error('give the route a name');
        const c = route && Array.isArray(route.coords) ? route.coords.filter((p) => Array.isArray(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90 && p[0] !== null && p[1] !== null) : [];
        if (c.length < 2) throw new Error('no route to save');
        let d = 0; for (let i = 1; i < c.length; i++) d += haversine(c[i - 1], c[i]);
        const end = c[c.length - 1], id = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'route').slice(0, 60) + '-' + Math.abs(Math.round(d)).toString(36);
        const r = { name, route: { dest: { name, lat: end[1], lon: end[0] }, coords: c, distance: Math.round(d), duration: route.duration || Math.round(d / 15), steps: route.steps || [], fixed: true } };
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(this._file(id), JSON.stringify(r));
        return { id, name, km: Math.round(d / 100) / 10 };
    }
    load(id) { return this._read(id).route; }
    /** the same road the other way: turns swap sides, their street names no longer fit */
    reversed(r) {
        const c = r.coords.slice().reverse(), end = c[c.length - 1];
        return Object.assign({}, r, { coords: c, dest: { name: r.dest.name + ' (reversed)', lat: end[1], lon: end[0] },
            steps: (r.steps || []).filter((s) => !/depart|arrive/.test(s.type)).reverse().map((s) => ({ type: 'turn', modifier: String(s.modifier || '').replace(/left|right/, (m) => FLIP[m]), name: '', location: s.location })) });
    }
    remove(id) { try { fs.unlinkSync(this._file(id)); } catch (e) { throw new Error('no such route'); } }
}
module.exports = { Saved };
