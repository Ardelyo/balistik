// Weapon selector, compact: one bar shows the selected type and its launcher's readiness; tapping
// it opens a popover with the type grid and a detail strip, which closes again on selection.
// Nuclear types add a yield selector under the bar. Touch targets are ≥ 44 px.
import { MISSILE_TYPES, TYPE_ORDER, LAUNCHERS, ERAS, missileType } from '../game/missileTypes.js';

// side silhouettes (nose to the right), drawn from the type's shape family
function silhouette(spec) {
    const s = {
        liquid: '<path d="M2 9h6l1-2h34l9 3-9 3H9l-1-2H2z"/><path d="M8 7l-4-4h4l3 4zM8 13l-4 4h4l3-4z"/>',
        solid: '<path d="M3 8h40l9 2-9 2H3z"/><path d="M5 8l-2-3h4l2 3zM5 12l-2 3h4l2-3z"/>',
        hgv: '<path d="M3 8h34l2-1h5l9 3-9 3h-5l-2-1H3z"/><path d="M5 8l-2-3h4l2 3zM5 12l-2 3h4l2-3z"/>',
        cruise: '<path d="M6 8.6h38l6 1.4-6 1.4H6z"/><path d="M22 9l6-7h3l-3 7zM6 9l-3-4h3l3 4zM6 11l-3 4h3l3-4z"/>',
        rocket: '<path d="M8 9h34l8 1-8 1H8z"/><path d="M8 9l-4-3h3l3 3zM8 11l-4 3h3l3-3zM38 9l2-2h2l-1 2zM38 11l2 2h2l-1-2z"/>',
    }[spec.model] || '';
    let extra = '';
    if (spec.cluster) extra = '<circle cx="44" cy="4" r="1.3"/><circle cx="48" cy="2.5" r="1.1"/><circle cx="47" cy="6" r="1"/>';
    if (spec.nuclear) extra = '<circle cx="47" cy="4" r="3.2" fill="none" stroke="currentColor" stroke-width="1"/><circle cx="47" cy="4" r="0.9"/>';
    if (spec.penetrator) extra = '<path d="M50 14l3 4h-6z"/>';
    if (spec.thermobaric) extra = '<path d="M46 2c2 1 3 3 1 5 3-1 4-4 2-6z"/>';
    return `<svg viewBox="0 0 54 20" aria-hidden="true" fill="currentColor">${s}${extra}</svg>`;
}

const STAT_ROWS = [['power', 'HULU LEDAK'], ['acc', 'PRESISI'], ['speed', 'KECEPATAN'], ['prep', 'KESIAPAN']];

export class WeaponPanel {
    constructor(root, onSelect, onYield) {
        this.root = root;
        this.onSelect = onSelect;
        this.onYield = onYield;
        root.innerHTML = `
            <button id="wpn-cur" aria-haspopup="true" aria-expanded="false" title="Ganti rudal (R)">
                <span id="wpnSil"></span>
                <span class="nm"><b id="wpnCurName"></b><i id="wpnCurSub"></i></span>
                <span id="wpnLaunch"></span>
                <span class="car">▾</span>
            </button>
            <div id="wpn-yield" hidden>
                <span class="k">DAYA LEDAK</span>
                <div class="seg" role="radiogroup" aria-label="Daya ledak"></div>
            </div>
            <div id="wpn-pop" hidden>
                <div id="wpn-eras" role="tablist" aria-label="Era">${ERAS.map(e => `<button role="tab" data-era="${e}">${e}</button>`).join('')}</div>
                <div id="wpn-row" role="radiogroup" aria-label="Tipe rudal">
                    ${TYPE_ORDER.map(id => { const sp = MISSILE_TYPES[id]; return `
                    <button class="wpn" role="radio" data-type="${id}" data-era="${sp.era}" aria-label="${sp.name}">
                        ${silhouette(sp)}<b>${sp.short}</b><i>${sp.role}</i>
                    </button>`; }).join('')}
                </div>
                <div id="wpn-detail">
                    <div id="wpnName"></div>
                    <div id="wpnStats">${STAT_ROWS.map(([k, n]) => `<div class="st"><span>${n}</span><em data-k="${k}">${'<u></u>'.repeat(5)}</em></div>`).join('')}</div>
                    <div id="wpnInfo"></div>
                </div>
            </div>`;
        this.cur = null;
        this.bar = root.querySelector('#wpn-cur');
        this.pop = root.querySelector('#wpn-pop');
        this.buttons = [...root.querySelectorAll('.wpn')];
        this.bar.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
        for (const b of this.buttons) {
            b.addEventListener('click', (e) => { e.stopPropagation(); this.onSelect(b.dataset.type); this.toggle(false); });
            b.addEventListener('pointerenter', () => this._detail(missileType(b.dataset.type)));
            b.addEventListener('pointerleave', () => this.cur && this._detail(this.cur));
        }
        this.eraBtns = [...root.querySelectorAll('#wpn-eras button')];
        for (const b of this.eraBtns) b.addEventListener('click', (e) => { e.stopPropagation(); this.showEra(b.dataset.era); });
        this.pop.addEventListener('click', (e) => e.stopPropagation());
        document.addEventListener('click', () => this.toggle(false));
        document.addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.isOpen) { e.stopPropagation(); this.toggle(false); } }, true);
    }

    // show the cards of one era
    showEra(era) {
        this.era = era;
        for (const b of this.eraBtns) { const on = b.dataset.era === era; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }
        for (const b of this.buttons) b.hidden = b.dataset.era !== era;
    }

    get isOpen() { return !this.pop.hidden; }
    toggle(open = !this.isOpen) {
        this.pop.hidden = !open;
        this.bar.setAttribute('aria-expanded', open);
        this.root.classList.toggle('open', open);
        if (open && this.cur) { this._detail(this.cur); this.showEra(this.cur.era || 'UTAMA'); }
    }

    _detail(sp) {
        const kg = sp.nuclear ? `${this.yieldKt} kt` : `${sp.warhead.W * (sp.cluster ? sp.cluster.count : 1)} kg`;
        this.root.querySelector('#wpnName').innerHTML = `${sp.name} <small>${sp.era && sp.era !== 'UTAMA' ? sp.era + ' · ' : ''}${LAUNCHERS[sp.launcher].name} · ${kg}</small>`;
        for (const em of this.root.querySelectorAll('#wpnStats em')) {
            const v = sp.stats[em.dataset.k];
            [...em.children].forEach((u, i) => u.classList.toggle('f', i < v));
        }
        this.root.querySelector('#wpnInfo').textContent = sp.blurb;
    }

    set(id, yieldKt) {
        const sp = missileType(id);
        if (yieldKt !== undefined) this.yieldKt = yieldKt;
        for (const b of this.buttons) { const on = b.dataset.type === sp.id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); }
        this.root.querySelector('#wpnSil').innerHTML = silhouette(sp);
        this.root.querySelector('#wpnCurName').textContent = sp.name;
        this.root.querySelector('#wpnCurSub').textContent = `${sp.role} · ${LAUNCHERS[sp.launcher].name}`;
        // yield selector for nuclear warheads
        const y = this.root.querySelector('#wpn-yield');
        y.hidden = !sp.nuclear;
        if (sp.nuclear) {
            const seg = y.querySelector('.seg');
            seg.innerHTML = sp.nuclear.yields.map(v => `<button role="radio" data-y="${v}" class="${v === this.yieldKt ? 'on' : ''}" aria-checked="${v === this.yieldKt}">${String(v).replace('.', ',')} kt</button>`).join('');
            for (const b of seg.children) b.addEventListener('click', (e) => { e.stopPropagation(); this.onYield(parseFloat(b.dataset.y)); });
        }
        this.cur = sp;
        this._detail(sp);
    }

    // launcher readiness for the selected type: "KJ-1 · SIAGA 4/4"
    update(battery) {
        if (!this.cur || !battery) return;
        const L = battery.launchersFor(this.cur.id);
        const ready = L.filter(t => /^(TRAVEL|READY|READY_LOW)$/.test(t.state)).length;
        const el = this.root.querySelector('#wpnLaunch');
        const txt = L.length === 1 ? L[0].statusText : `${ready}/${L.length} SIAP`;
        if (el.textContent !== txt) el.textContent = txt;
        el.classList.toggle('busy', ready === 0);
    }
}
