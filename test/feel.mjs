// Handling numbers on the flat Meridian, driven like a person would.
import { Vector3 } from 'three';
import { roadPoint } from '../src/world/planet.js';
import { makeCar, placeCar, stepCar } from '../src/sim/car.js';
const dt = 1 / 60, mk = () => { const c = makeCar({ id: 'a' }); const p = new Vector3().fromArray(roadPoint(1)), q = new Vector3().fromArray(roadPoint(1.05)); placeCar(c, p, q.sub(p)); return c; };
let c = mk(), t = 0; c.input.gas = 1; while (c.vel.length() < 50 && t < 9) { stepCar(c, dt); t += dt; } console.log('0 to 50 in', t.toFixed(2), 's');
c.charge = 1; c.input.boost = true; t = 0; while (c.vel.length() < 80 && t < 9) { stepCar(c, dt); t += dt; } console.log('50 to 80 boosting', t.toFixed(2), 's'); while (c.charge > 0) { stepCar(c, dt); t += dt; } console.log('full tank lasts', t.toFixed(2), 's');
const turn = (hop) => { const c = mk(); c.input.gas = 1; for (let i = 0; i < 150; i++) stepCar(c, dt); const f = c.fwd.clone(), v0 = c.vel.length(); let t = 0; c.input.steer = 1; c.input.hop = hop; let vd = 0; let turned = 0; while (turned < Math.PI && t < 8) { stepCar(c, dt); t += dt; turned += Math.abs(c.yaw) * dt; } c.input.steer = 0; c.input.hop = false; const v1 = c.vel.length(); let peak = 0; for (let i = 0; i < 40; i++) { stepCar(c, dt); peak = Math.max(peak, c.vel.length()); } console.log(hop ? 'drift' : 'grip ', '180 turn', t.toFixed(2), `s speed ${v0.toFixed(0)} -> ${v1.toFixed(0)}, after ${peak.toFixed(0)}`); };
turn(false); turn(true);
c = mk(); for (let i = 0; i < 30; i++) stepCar(c, dt); c.input.hop = true; stepCar(c, dt); t = 0; do { stepCar(c, dt); t += dt; } while (!c.grounded && t < 5); console.log('hop air time', t.toFixed(2), 's');
c = mk(); c.input.gas = 1; for (let i = 0; i < 150; i++) stepCar(c, dt); c.input.gas = 0; c.input.brake = 1; t = 0; while (c.vel.dot(c.fwd) > 1 && t < 5) { stepCar(c, dt); t += dt; } console.log('brake to stop', t.toFixed(2), 's');
