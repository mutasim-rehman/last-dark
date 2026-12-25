# LAST DARK

An online car game on a tiny planet where daylight kills.

**Play:** https://mutasim-rehman.github.io/last-dark/

![LAST DARK](public/og.jpg)

## How a round works

1. **Dark is safe.** Sunlight cooks your car. The night keeps moving round the planet and keeps shrinking.
2. **Light is fuel.** Boost only refills in sunlight, so you have to skim the dawn to go fast.
3. **Stones cast real shade.** Caught in the open? Park behind one. The shade shrinks as the sun climbs.
4. **Burning is not the end.** You come back on fire and join the sun's side. Burn a runner at close range and you take their place in the dark.
5. **The eclipse.** At 92 seconds the night starts to collapse and the moon's shadow lands somewhere ahead. Everyone has to cross open daylight to reach it. The last car in the dark wins.

A round lasts about two and a half minutes. Bots fill empty seats, so there is always a game.

## Worlds

Each world is a difficulty level with its own planet, sky and colours.

| World | Level | What changes |
|---|---|---|
| Lumen | Easy | A wide night, a slow burn and stones everywhere to hide behind. |
| Meridian | Normal | The original. |
| Cinder | Hard | A red giant, a small fast night, quick burns and little shade. |

Pressing Drive puts you with other players who picked the same world.

## Cars

Six cars, eight paints. Use the arrows in the menu to pick one, and drag the car to turn it. The choice is looks only: every car drives the same.

## Playing with friends

Press **Play with friends**. That opens a private world and copies its invite link. Send the link to your friends. Only people with the link or its six-letter code can get in, and the world never shows up for strangers who press Drive. Your friends play on the world you picked.

## Controls

| | Keyboard | Gamepad | Phone |
|---|---|---|---|
| Steer, gas, brake | WASD or arrows | Left stick, triggers | Drag on the left, gas is automatic |
| Boost | Shift or left mouse | A or RB | Boost |
| Hop, hold to drift | Space | B or LB | Hop |
| Flare | E, F or right mouse | X or Y | Flare |

A flare spends 45% of your light. It throws everyone nearby, ideally into the sun.

## How it is built

- **Worlds.** Three planets, each built from noise in code when you pick it. The physics and the graphics read the same height grid, so wheels touch what you see.
- **Sun.** The night, the sun and the eclipse are a pure function of the round's seed and clock. Every player computes the same sky, so none of it needs sending. The round also names its world, so everyone builds the same planet.
- **Multiplayer.** Supabase Realtime finds players, carries the round and passes the handshakes. Car positions then go straight from browser to browser over WebRTC, which means players in the same world can see each other's IP address. If two browsers cannot connect directly, they fall back to the Supabase relay. Nothing is stored: a world exists only while someone is in it.
- **Authority.** Each browser owns its own car. The longest-connected player also runs the bots and calls the end of the round. If they leave, the next player takes over.
- **Art and sound.** No image, model or audio files. Shaders draw everything, and Web Audio synthesises every sound.

The trade-off: with no game server, a determined cheater can lie about their own car, and could fake messages inside a world they have joined. Nothing is stored, so the damage ends when the round does.

## Run it

```
npm install
npm run dev          # http://127.0.0.1:5199
npm test             # physics, sky and full bot rounds
```

Multiplayer works from your own machine too, because the dev server talks to the same Supabase project. With the dev server running:

```
node test/mp.mjs               # three real browsers in one world
node test/mp.mjs nortc         # the same, forced onto the relay fallback
node test/noserver.mjs         # no network: Drive must still start a game
node test/balance.mjs 8        # plays bot rounds and prints how they went
```

To use your own Supabase project, put its address and publishable key in `src/net/config.js`. The free plan is enough, and no tables are needed.
