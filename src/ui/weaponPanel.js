// Weapon selector: a 3×2 grid of type cards (silhouette, name, role), a detail strip with the
// selected type's stats and its launcher's readiness. Touch targets are ≥ 44 px.
import { MISSILE_TYPES, TYPE_ORDER, LAUNCHERS, missileType } from '../game/missileTypes.js';

// side silhouettes (nose to the right), drawn from the type's shape family
function silhouette(spec) {
    const s = {
        liquid: '<path d="M2 9h6l1-2h34l9 3-9 3H9l-1-2H2z"/><path d="M8 7l-4-4h4l3 4zM8 13l-4 4h4l3-4z"/>',
        solid: '<path d="M3 8h40l9 2-9 2H3z"/><path d="M5 8l-2-3h4l2 3zM5 12l-2 3h4l2-3z"/>',
        hgv: '<path d="M3 8h34l2-1h5l9 3-9 3h-5l-2-1H3z"/><path d="M5 8l-2-3h4l2 3zM5 12l-2 3h4l2-3z"/>',
        cruise: '<path d="M6 8.6h38l6 1.4-6 1.4H6z"/><path d="M22 9l6-7h3l-3 7zM6 9l-3-4h3l3 4zM6 11l-3 4h3l3-4z"/>',
        rocket: '<path d="M8 9h34l8 1-8 1H8z"/><path d="M8 9l-4-3h3l3 3zM8 11l-4 3h3l3-3zM38 9l2-2h2l-1 2zM38 11l2 2h2l-1-2z"/>',
    }[spec.model] || '';
    const cluster = spec.cluster ? '<circle cx="44" cy="4" r="1.3"/><circle cx="48" cy="2.5" r="1.1"/><circle cx="47" cy="6" r="1"/>' : '';
    return `<svg viewBox="0 0 54 20" aria-hidden="true" fill="currentColor">${s}${cluster}</svg>`;
}

const STAT_ROWS = [['power', 'HULU LEDAK'], ['acc', 'PRESISI'], ['speed', 'KECEPATAN'], ['prep', 'KESIAPAN']];

export class WeaponPanel {
    constructor(root, onSelect) {
        this.root = root;
        this.onSelect = onSelect;
        root.innerHTML = `
            <div id="wpn-head"><span class="k">PERSENJATAAN</span><span id="wpnLaunch"></span></div>
            <div id="wpn-row" role="radiogroup" aria-label="Tipe rudal">
                ${TYPE_ORDER.map(id => { const sp = MISSILE_TYPES[id]; return `
                <button class="wpn" role="radio" data-type="${id}" aria-label="${sp.name}">
                    ${silhouette(sp)}<b>${sp.short}</b><i>${sp.role}</i>
                </button>`; }).join('')}
            </div>
            <div id="wpn-detail">
                <div id="wpnName"></div>
                <div id="wpnStats">${STAT_ROWS.map(([k, n]) => `<div class="st"><span>${n}</span><em data-k="${k}">${'<u></u>'.repeat(5)}</em></div>`).join('')}</div>
                <div id="wpnInfo"></div>
            </div>`;
        this.buttons = [...root.querySelectorAll('.wpn')];
        for (const b of this.buttons) b.addEventListener('click', () => this.onSelect(b.dataset.type));
    }

    set(id) {
        const sp = missileType(id);
        for (const b of this.buttons) { const on = b.dataset.type === sp.id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
        this.root.querySelector('#wpnName').innerHTML = `${sp.name} <small>${LAUNCHERS[sp.launcher].name} · ${sp.warhead.W * (sp.cluster ? sp.cluster.count : 1)} kg</small>`;
        for (const em of this.root.querySelectorAll('#wpnStats em')) {
            const v = sp.stats[em.dataset.k];
            [...em.children].forEach((u, i) => u.classList.toggle('f', i < v));
        }
        this.root.querySelector('#wpnInfo').textContent = sp.blurb;
        this.cur = sp;
    }

    // launcher readiness for the selected type: "KJ-1 · SIAGA 4/4"
    update(battery) {
        if (!this.cur || !battery) return;
        const L = battery.launchersFor(this.cur.id);
        const ready = L.filter(t => /^(TRAVEL|READY|READY_LOW)$/.test(t.state)).length;
        const el = this.root.querySelector('#wpnLaunch');
        const txt = L.length === 1 ? `${L[0].name} · ${L[0].statusText}` : `${LAUNCHERS[this.cur.launcher].name} · ${ready}/${L.length} SIAP`;
        if (el.textContent !== txt) el.textContent = txt;
        el.classList.toggle('busy', ready === 0);
    }
}
