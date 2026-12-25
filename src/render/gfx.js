// Graphics switches. Each effect can be turned off by itself, so the old and
// the new look can be compared on the same frame.
//   ?fx=off            the look before this work
//   ?fx=fog,shadow     only these
//   ?nofx=fog          everything but these
import { U } from './glsl.js';

export const FX = ['noise', 'normal', 'rough', 'ao', 'shadow', 'sss', 'refl', 'caust', 'rim', 'fog', 'bloom'];
export const FX_NAMES = {
  noise: 'Procedural noise', normal: 'Normal mapping', rough: 'Roughness mapping', ao: 'Ambient occlusion',
  shadow: 'Soft directional shadows', sss: 'Subsurface scattering', refl: 'Planar reflection', caust: 'Water caustics',
  rim: 'Fresnel rim light', fog: 'Volumetric fog', bloom: 'Emissive bloom',
};

const on = U.uFx.value;
export const gfx = {
  /** Is this effect on? */
  has: (name) => on[FX.indexOf(name)] > 0.5,
  set(name, v) { const i = FX.indexOf(name); if (i >= 0) on[i] = v ? 1 : 0; },
  all(v) { on.fill(v ? 1 : 0); },
  /** Pools only exist in the new look. */
  get water() { return this.has('refl') || this.has('caust'); },
  get any() { return on.some((x) => x > 0.5); },
  /** Flip between the old and the new look. Returns true when the new look is on. */
  toggle() { const v = !this.any; this.all(v); return v; },
};

const Q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
// Phones start without the two costly effects: the fog walk and the second drawing of the world for the mirror.
/** True when the address bar chose the effects. Then nothing is switched off behind the player's back. */
export const forced = Q.has('fx') || Q.has('nofx');
if (!forced && typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) { gfx.set('fog', false); gfx.set('refl', false); }
const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
if (Q.has('fx')) {
  const want = list(Q.get('fx'));
  if (want.length && !['on', 'all', '1'].includes(want[0])) { gfx.all(false); for (const k of want) gfx.set(k, true); }
}
for (const k of list(Q.get('nofx'))) gfx.set(k, false);
