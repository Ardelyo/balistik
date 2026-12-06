// Ties missile types to their model builders and flight classes, and owns the flying rounds.
import { missileType } from './missileTypes.js';
import { Missile, buildBallisticModel } from './missile.js';
import { CruiseMissile, buildCruiseModel } from './cruise.js';
import { GlideMissile } from './glide.js';

export function buildModel(typeId) {
    const spec = missileType(typeId);
    return spec.kind === 'cruise' ? buildCruiseModel(spec) : buildBallisticModel(spec);
}

export class MissileManager {
    constructor(scene, lights) { this.scene = scene; this.lights = lights; this.list = []; }
    launch(model, worldMatrix, target, launcherPos) {
        const k = model.spec.kind;
        const Cls = k === 'cruise' ? CruiseMissile : k === 'glide' ? GlideMissile : Missile;
        const m = new Cls(this.scene, model, worldMatrix, target, this.lights, launcherPos);
        this.list.push(m);
        return m;
    }
    update(dt, t, hooks) {
        for (const m of this.list) if (m.alive || m.booster) {
            if (m.alive) m.update(dt, t, hooks);
            else if (m.booster) m._updateBooster(dt, t, hooks);
        }
        this.list = this.list.filter(m => m.alive || m.booster);
    }
    get flying() { return this.list.filter(m => m.alive); }
}
