import { CFG, baseHeight, lerp, windAt, ENV } from '../game/config.js';
const _w = { x: 0, y: 0, z: 0 };
import { audibleRange, LEVELS } from '../engine/audio.js';

// Tactical map: hill-shaded relief, compounds, battery, live tracks, impacts.
const HALF = CFG.MAP_WORLD / 2;

export class TacticalMap {
    constructor(canvas, onPick) {
        this.c = canvas; this.g = canvas.getContext('2d');
        this.onPick = onPick;
        this.bg = this._relief(320);
        this.sweep = 0;
        this.tracks = new Map();
        canvas.addEventListener('click', (e) => {
            const r = canvas.getBoundingClientRect();
            const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
            this.onPick((u - 0.5) * CFG.MAP_WORLD, (v - 0.5) * CFG.MAP_WORLD);
        });
    }

    _relief(N) {
        const c = document.createElement('canvas'); c.width = c.height = N;
        const g = c.getContext('2d'); const img = g.createImageData(N, N);
        const h = (px, py) => baseHeight((px / N - 0.5) * CFG.MAP_WORLD, (py / N - 0.5) * CFG.MAP_WORLD);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            const z = h(x, y);
            const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
            const shade = Math.max(0, Math.min(1, 0.62 - (dx * 0.6 + dy * 0.45) * 0.09));
            const t = Math.max(0, Math.min(1, (z + 45) / 90));
            let r = lerp(52, 128, t), gg = lerp(44, 106, t), b = lerp(30, 70, t);
            const contour = Math.abs(((z + 200) % 8) - 4) < 0.35 ? 0.78 : 1;
            const i = (y * N + x) * 4;
            img.data[i] = r * shade * 1.5 * contour; img.data[i + 1] = gg * shade * 1.5 * contour; img.data[i + 2] = b * shade * 1.5 * contour; img.data[i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        return c;
    }

    resize() {
        const r = this.c.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(1, Math.round(r.width * dpr));
        if (this.c.width !== w) { this.c.width = w; this.c.height = w; }
    }

    _x(x, y, r, col, k) {
        const g = this.g;
        g.strokeStyle = col; g.lineWidth = 1.4 * k;
        g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); g.stroke();
    }

    // war overlay: our air defence, inbound tracks with their predicted impact, interceptors,
    // and the enemy launchers revealed by their launch flash
    _war(w, k, pulse) {
        const g = this.g, S = this.c.width;
        g.font = `${5.5 * k}px ui-monospace, monospace`;
        for (const s of w.sites) {
            const [x, y] = this.w2m(s.x, s.z);
            if (!s.alive) { this._x(x, y, 3.5 * k, 'rgba(255,60,40,0.9)', k); continue; }
            g.fillStyle = s.n ? '#7dc8ff' : 'rgba(125,200,255,0.4)';
            g.beginPath(); g.moveTo(x, y - 4 * k); g.lineTo(x + 3.5 * k, y + 2.5 * k); g.lineTo(x - 3.5 * k, y + 2.5 * k); g.closePath(); g.fill();
            g.fillText(`${s.name} ${s.n}/4`, x + 5 * k, y + 2 * k);
        }
        for (const gun of w.guns) {
            const [x, y] = this.w2m(gun.x, gun.z);
            if (!gun.alive) { this._x(x, y, 2.5 * k, 'rgba(255,60,40,0.9)', k); continue; }
            g.fillStyle = gun.firing ? '#ffd27a' : '#7dc8ff';
            g.beginPath(); g.arc(x, y, (gun.firing ? 3 : 2) * k, 0, Math.PI * 2); g.fill();
        }
        for (const t of w.threats) {
            const [x, y] = this.w2m(t.x, t.z);
            if (w.radarOn) {
                const [ix, iy] = this.w2m(t.ix, t.iz);
                g.setLineDash([2 * k, 2.5 * k]);
                g.strokeStyle = t.defended ? 'rgba(255,70,50,0.75)' : 'rgba(255,200,120,0.35)'; g.lineWidth = 1 * k;
                g.beginPath(); g.moveTo(x, y); g.lineTo(ix, iy); g.stroke(); g.setLineDash([]);
                this._x(ix, iy, 3.2 * k, t.defended ? `rgba(255,60,40,${0.6 + 0.4 * pulse})` : 'rgba(255,200,120,0.5)', k);
                if (t.defended) { g.fillStyle = 'rgba(255,120,100,0.95)'; g.fillText(`${Math.max(0, t.tti).toFixed(0)}s`, ix + 5 * k, iy - 3 * k); }
            }
            // symbol by class: drones small dots, unknown objects a question mark
            if (w.radarOn) {
                g.fillStyle = t.unknown ? 'rgba(220,220,220,0.9)' : 'rgba(255,90,60,0.95)';
                if (t.unknown) g.fillText('?', x - 1.5 * k, y + 2 * k);
                else { g.beginPath(); g.arc(x, y, (t.cls === 'drone' ? 1.2 : 2) * k, 0, Math.PI * 2); g.fill(); }
                if (t.jammed) { g.fillStyle = 'rgba(255,210,120,0.8)'; g.fillText('≈', x + 3 * k, y - 2 * k); }
            }
            if (t.engaged) { g.strokeStyle = 'rgba(125,200,255,0.9)'; g.lineWidth = 1 * k; g.beginPath(); g.arc(x, y, 5 * k, 0, Math.PI * 2); g.stroke(); }
        }
        for (const r of w.rounds) {
            const [x, y] = this.w2m(r.x, r.z);
            g.fillStyle = '#bfe6ff'; g.beginPath(); g.arc(x, y, 1.6 * k, 0, Math.PI * 2); g.fill();
        }
        for (const d of w.detections) {
            if (d.dead) continue;
            const [x, y] = this.w2m(d.x, d.z);
            const fresh = d.age < 12 && !d.moved;
            const a = fresh ? 0.6 + 0.4 * pulse : 0.45;
            const r = (fresh ? 5 : 4) * k;
            g.strokeStyle = `rgba(255,59,31,${a})`; g.fillStyle = fresh ? `rgba(255,59,31,${0.35 * a})` : 'rgba(0,0,0,0)';
            g.lineWidth = 1.4 * k;
            g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill(); g.stroke();
            g.fillStyle = `rgba(255,140,120,${a})`;
            g.fillText(fresh ? `PELUNCUR ${Math.round(d.age)}s` : `POSISI LAMA ${Math.round(d.age)}s`, x + 7 * k, y + 2 * k);
        }
        for (const e of w.deadEnemy) { const [x, y] = this.w2m(e.x, e.z); this._x(x, y, 3.5 * k, 'rgba(40,40,40,0.95)', k); }
        const P = w.plus;
        if (P) {
            for (const L of P.lasers) {
                const [x, y] = this.w2m(L.x, L.z);
                if (!L.alive) { this._x(x, y, 3 * k, 'rgba(255,60,40,0.9)', k); continue; }
                g.fillStyle = L.over ? '#ffb040' : '#9fe0ff'; g.fillRect(x - 2.5 * k, y - 2.5 * k, 5 * k, 5 * k);
                if (L.firing && L.tx !== undefined) { const [tx, ty] = this.w2m(L.tx, L.tz); g.strokeStyle = 'rgba(160,225,255,0.9)'; g.lineWidth = 1 * k; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke(); }
            }
            for (const d of P.own) {
                const [x, y] = this.w2m(d.x, d.z), [ax, ay] = this.w2m(d.ax, d.az);
                g.strokeStyle = 'rgba(110,255,150,0.35)'; g.setLineDash([1.5 * k, 2 * k]); g.beginPath(); g.arc(ax, ay, 90 / 3000 * S * 1, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
                g.fillStyle = d.attack ? '#ffffff' : '#6dff96'; g.beginPath(); g.moveTo(x, y - 3 * k); g.lineTo(x + 2.5 * k, y + 2 * k); g.lineTo(x - 2.5 * k, y + 2 * k); g.closePath(); g.fill();
            }
            for (const st of P.stuns) {
                const [x, y] = this.w2m(st.x, st.z);
                g.strokeStyle = `rgba(190,170,255,${0.4 + 0.3 * pulse})`; g.lineWidth = 1.2 * k;
                g.beginPath(); g.arc(x, y, st.r / 3000 * S, 0, Math.PI * 2); g.stroke();
                g.fillStyle = 'rgba(200,185,255,0.9)'; g.fillText('EMP', x - 6 * k, y);
            }
            if (P.jam) {
                const [x, y] = this.w2m(P.jam.x, P.jam.z);
                g.strokeStyle = `rgba(255,210,120,${0.25 + 0.2 * pulse})`; g.setLineDash([3 * k, 3 * k]); g.lineWidth = 1 * k;
                g.beginPath(); g.arc(x, y, P.jam.r / 3000 * S, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
            }
        }
        if (!w.radarOn) {
            g.fillStyle = 'rgba(255,60,40,0.85)'; g.font = `${7 * k}px ui-monospace, monospace`;
            g.textAlign = 'center'; g.fillText(w.radarDead ? 'RADAR HANCUR · TIDAK ADA PREDIKSI' : 'RADAR DIMATIKAN · TIDAK ADA PREDIKSI', S / 2, S - 8 * k); g.textAlign = 'left';
        }
    }

    w2m(x, z) { const S = this.c.width; return [(x / HALF * 0.5 + 0.5) * S, (z / HALF * 0.5 + 0.5) * S]; }

    draw(dt, state) {
        this.resize();
        const g = this.g, S = this.c.width, k = S / 240;
        g.drawImage(this.bg, 0, 0, S, S);
        g.fillStyle = 'rgba(8,10,8,0.28)'; g.fillRect(0, 0, S, S);
        // grid
        g.strokeStyle = 'rgba(255,176,64,0.08)'; g.lineWidth = 1;
        for (let i = 1; i < 10; i++) { const v = i / 10 * S; g.beginPath(); g.moveTo(v, 0); g.lineTo(v, S); g.moveTo(0, v); g.lineTo(S, v); g.stroke(); }
        // range rings from battery
        const [bx, by] = this.w2m(state.battery.x, state.battery.z);
        g.strokeStyle = 'rgba(255,176,64,0.22)'; g.setLineDash([3 * k, 4 * k]);
        g.font = `${7 * k}px ui-monospace, monospace`; g.fillStyle = 'rgba(255,176,64,0.5)';
        for (const R of [500, 1000, 1500]) {
            const r = R / CFG.MAP_WORLD * S;
            g.beginPath(); g.arc(bx, by, r, 0, Math.PI * 2); g.stroke();
            g.fillText(`${(R * CFG.DISPLAY_SCALE / 1000).toFixed(0)}km`, bx + r * 0.71 + 2, by - r * 0.71);
        }
        g.setLineDash([]);
        // radar sweep
        this.sweep = (this.sweep + dt * 1.4) % (Math.PI * 2);
        if (g.createConicGradient) {
            const cg = g.createConicGradient(this.sweep, bx, by);
            cg.addColorStop(0, 'rgba(255,176,64,0.16)'); cg.addColorStop(0.08, 'rgba(255,176,64,0)'); cg.addColorStop(1, 'rgba(255,176,64,0)');
            g.fillStyle = cg; g.beginPath(); g.arc(bx, by, S * 0.75, 0, Math.PI * 2); g.fill();
        }
        // structures
        const mission = state.mission;
        const pulse = 0.5 + 0.5 * Math.sin(this.sweep * 4);
        for (const comp of state.compounds) {
            const [cx, cy] = this.w2m(comp.x, comp.z);
            g.fillStyle = comp.own ? 'rgba(140,205,255,0.9)' : comp.civilian ? 'rgba(120,235,150,0.75)' : 'rgba(255,220,170,0.55)'; g.font = `${6.5 * k}px ui-monospace, monospace`;
            g.fillText(comp.own ? comp.name : comp.civilian ? `${comp.name} · SIPIL` : comp.name, cx + 9 * k, cy - 7 * k);
            for (const s of comp.structures) {
                const [x, y] = this.w2m(s.center.x, s.center.z);
                const w = Math.max(2 * k, s.size.x / CFG.MAP_WORLD * S), h = Math.max(2 * k, s.size.z / CFG.MAP_WORLD * S);
                // open mission objectives: pulsing red bracket around the structure
                if (mission && mission.isOpenTarget(s)) {
                    const r = Math.max(w, h) / 2 + 3 * k + pulse * 1.5 * k;
                    g.strokeStyle = `rgba(255,59,31,${0.55 + 0.45 * pulse})`; g.lineWidth = 1.3 * k;
                    g.strokeRect(x - r, y - r, r * 2, r * 2);
                }
                if (s.own) g.fillStyle = s.alive ? (s.damaged ? 'rgba(255,200,90,0.9)' : 'rgba(140,205,255,0.95)') : 'rgba(255,50,30,0.85)';
                else if (s.civilian) g.fillStyle = s.alive ? (s.damaged ? 'rgba(255,200,90,0.9)' : 'rgba(120,235,150,0.9)') : 'rgba(255,50,30,0.85)';
                else g.fillStyle = s.alive ? (s.damaged ? 'rgba(255,170,60,0.9)' : 'rgba(220,225,215,0.85)') : 'rgba(255,50,30,0.85)';
                if (s.alive) g.fillRect(x - w / 2, y - h / 2, w, h);
                else { g.strokeStyle = g.fillStyle; g.lineWidth = 1.2 * k; g.beginPath(); g.moveTo(x - 2 * k, y - 2 * k); g.lineTo(x + 2 * k, y + 2 * k); g.moveTo(x + 2 * k, y - 2 * k); g.lineTo(x - 2 * k, y + 2 * k); g.stroke(); }
            }
        }
        // wind rose (top right): surface wind solid, wind aloft dashed; arrows point downwind
        {
            const cx = S - 22 * k, cy = 22 * k, R = 15 * k;
            g.strokeStyle = 'rgba(255,176,64,0.35)'; g.lineWidth = 1 * k;
            g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
            g.fillStyle = 'rgba(255,176,64,0.6)'; g.font = `${5.5 * k}px ui-monospace, monospace`; g.textAlign = 'center';
            g.fillText('U', cx, cy - R - 2 * k);
            for (const [hh, dash, col] of [[10, [], '255,220,150'], [700, [2 * k, 2 * k], '140,200,255']]) {
                windAt(hh, state.time || 0, _w, 0, 0);
                const sp = Math.hypot(_w.x, _w.z); if (sp < 0.05) continue;
                const L = Math.min(1, sp / 25) * R * 0.95 + 3 * k, ux = _w.x / sp, uz = _w.z / sp;
                g.strokeStyle = `rgba(${col},0.9)`; g.setLineDash(dash); g.lineWidth = 1.4 * k;
                g.beginPath(); g.moveTo(cx - ux * L * 0.5, cy - uz * L * 0.5); g.lineTo(cx + ux * L * 0.5, cy + uz * L * 0.5); g.stroke();
                g.setLineDash([]);
                const hx = cx + ux * L * 0.5, hy = cy + uz * L * 0.5;
                g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx - ux * 4 * k - uz * 2.5 * k, hy - uz * 4 * k + ux * 2.5 * k); g.lineTo(hx - ux * 4 * k + uz * 2.5 * k, hy - uz * 4 * k - ux * 2.5 * k); g.closePath();
                g.fillStyle = `rgba(${col},0.9)`; g.fill();
            }
            windAt(10, state.time || 0, _w, 0, 0);
            g.fillStyle = 'rgba(255,220,150,0.85)';
            g.fillText(`${Math.hypot(_w.x, _w.z).toFixed(0)} m/s`, cx, cy + R + 7 * k);
            g.textAlign = 'left';
        }
        // nuclear effect rings: preview around the selected aim point, live rings around a burst
        // (the shock front's ground position is drawn as it runs outward)
        const ringSet = (o, live) => {
            const [nx, ny] = this.w2m(o.x, o.z);
            g.font = `${5.5 * k}px ui-monospace, monospace`;
            for (const rg of o.info.rings) {
                const r = rg.r / CFG.MAP_WORLD * S; if (r < 1) continue;
                g.setLineDash(live ? [] : [3 * k, 3 * k]); g.lineWidth = (live ? 1.3 : 1) * k;
                g.strokeStyle = `rgba(${rg.col},${live ? 0.85 : 0.6})`;
                g.fillStyle = `rgba(${rg.col},${live ? 0.07 : 0.035})`;
                g.beginPath(); g.arc(nx, ny, r, 0, Math.PI * 2); g.fill(); g.stroke();
                g.fillStyle = `rgba(${rg.col},0.9)`;
                g.fillText(rg.kPa ? `${(rg.kPa / 6.895).toFixed(0)} psi` : 'TERMAL', nx + r * 0.71 + 2, ny - r * 0.71);
            }
            g.setLineDash([]);
            const fr = o.info.fireball / CFG.MAP_WORLD * S;
            g.fillStyle = 'rgba(255,240,200,0.8)'; g.beginPath(); g.arc(nx, ny, Math.max(1.5 * k, fr), 0, Math.PI * 2); g.fill();
            if (live && o.front > 0 && o.front < o.info.rings[3].r * 1.5) {
                g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2 * k;
                g.beginPath(); g.arc(nx, ny, o.front / CFG.MAP_WORLD * S, 0, Math.PI * 2); g.stroke();
            }
        };
        if (state.nukePreview) ringSet(state.nukePreview, false);
        for (const n of state.nukes || []) ringSet(n, true);
        // missile tracks
        const live = new Set();
        for (const m of state.missiles) {
            live.add(m.id);
            let tr = this.tracks.get(m.id); if (!tr) { tr = []; this.tracks.set(m.id, tr); }
            const [x, y] = this.w2m(m.pos.x, m.pos.z);
            if (!tr.length || Math.hypot(tr[tr.length - 1][0] - x, tr[tr.length - 1][1] - y) > 1.5) tr.push([x, y]);
            g.strokeStyle = m.enemy ? 'rgba(255,70,50,0.7)' : 'rgba(255,200,120,0.55)'; g.lineWidth = 1 * k; g.beginPath();
            tr.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.stroke();
            g.fillStyle = m.enemy ? '#ff3b1f' : m.phase === 'BOOST' ? '#ffd27a' : (m.heat > 0.2 ? '#ff6a30' : '#ffffff');
            g.beginPath(); g.arc(x, y, 2.2 * k, 0, Math.PI * 2); g.fill();
        }
        for (const id of this.tracks.keys()) if (!live.has(id)) this.tracks.delete(id);
        // acoustic footprint of each blast: inside the inner ring the peak level exceeds
        // 140 dB (hearing damage), inside the outer ring 120 dB (threshold of pain)
        for (const e of state.impacts) {
            const [x, y] = this.w2m(e.x, e.z), u = 1 - e.life / 4;
            const lvl = LEVELS.explosion + 20 * Math.log10(Math.max(0.05, e.S));
            g.setLineDash([2 * k, 2.5 * k]); g.lineWidth = 1 * k;
            g.font = `${6 * k}px ui-monospace, monospace`;
            for (const [db, col] of [[120, '120,200,255'], [140, '255,120,255']]) {
                const r = audibleRange(lvl, db) / CFG.MAP_WORLD * S * Math.min(1, u * 4);
                g.strokeStyle = `rgba(${col},${0.55 * (1 - u * 0.7)})`;
                g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
                if (e.S >= 0.9 && r > 12 * k) { g.fillStyle = `rgba(${col},${0.7 * (1 - u * 0.7)})`; g.fillText(`${db} dB`, x + r * 0.71 + 2, y + r * 0.71); }
            }
            g.setLineDash([]);
        }
        // impacts
        for (const e of state.impacts) {
            const [x, y] = this.w2m(e.x, e.z), u = 1 - e.life / 4;
            g.strokeStyle = `rgba(255,90,40,${1 - u})`; g.lineWidth = 1.5 * k;
            g.beginPath(); g.arc(x, y, (4 + u * 16) * k * Math.sqrt(e.S), 0, Math.PI * 2); g.stroke();
        }
        // target reticle
        if (state.target) {
            const [x, y] = this.w2m(state.target.x, state.target.z);
            g.strokeStyle = '#ff3b1f'; g.lineWidth = 1.4 * k;
            g.beginPath(); g.arc(x, y, 7 * k, 0, Math.PI * 2); g.stroke();
            g.beginPath(); g.moveTo(x - 13 * k, y); g.lineTo(x - 4 * k, y); g.moveTo(x + 4 * k, y); g.lineTo(x + 13 * k, y);
            g.moveTo(x, y - 13 * k); g.lineTo(x, y - 4 * k); g.moveTo(x, y + 4 * k); g.lineTo(x, y + 13 * k); g.stroke();
            g.setLineDash([2 * k, 3 * k]); g.strokeStyle = 'rgba(255,59,31,0.5)';
            g.beginPath(); g.moveTo(bx, by); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
        }
        // battery
        for (const tel of state.tels) {
            const [x, y] = this.w2m(tel.x, tel.z);
            if (tel.dead) { this._x(x, y, 3 * k, 'rgba(255,60,40,0.9)', k); continue; }
            g.fillStyle = '#ffb040'; g.fillRect(x - 2.5 * k, y - 2.5 * k, 5 * k, 5 * k);
        }
        if (state.war) this._war(state.war, k, pulse);
        // camera wedge
        const [px, py] = this.w2m(state.cam.x, state.cam.z);
        g.save(); g.translate(px, py); g.rotate(-state.camYaw);
        g.fillStyle = 'rgba(110,255,150,0.16)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 26 * k, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45); g.closePath(); g.fill();
        g.strokeStyle = '#6dff96'; g.lineWidth = 1.5 * k; g.beginPath(); g.moveTo(0, -6 * k); g.lineTo(4 * k, 4 * k); g.lineTo(0, 2 * k); g.lineTo(-4 * k, 4 * k); g.closePath(); g.stroke();
        g.restore();
    }
}
