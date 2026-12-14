// Imperative state here belongs exclusively to the painter. No position, angle,
// timer, RNG or radius is ever written back to the game state.
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const flat = Object.freeze({ stretch: 1, height: 1, rise: 0, sway: 0, roll: 0, spin: 0 });

export function createBookMotion() {
  let speed = 0, angle = 0, spring = 0, sway = 0, roll = 0, initialized = false;
  return (player, seconds, reduced) => {
    if (reduced) {
      initialized = false;
      return flat;
    }
    const dt = clamp(seconds || 1 / 60, 1 / 300, .05);
    const nowSpeed = Math.hypot(player.vx || 0, player.vy || 0);
    const nowAngle = player.facing || 0;
    const before = initialized ? speed : 0;
    const turn = initialized ? Math.atan2(Math.sin(nowAngle - angle), Math.cos(nowAngle - angle)) : nowAngle;
    const inertial = Math.max(-.05, Math.min(.075, (nowSpeed - before) * .00032));
    spring = clamp(spring * Math.exp(-dt * 11) + inertial, -.07, .09);
    sway += (clamp(turn * 1.5, -.24, .24) - sway) * (1 - Math.exp(-dt * 18));
    roll = (roll + dt * (.5 + nowSpeed * .034)) % (Math.PI * 2);
    initialized = true;
    speed = nowSpeed;
    angle = nowAngle;
    return {
      stretch: 1 + spring,
      height: 1 - spring * .8,
      rise: Math.sin(roll) * Math.min(1.65, nowSpeed * .006) - Math.abs(spring) * 8,
      sway, roll: sway * .19, spin: roll,
    };
  };
}

// Quadratic funnel. The end point is a visual mouth, not the pickup radius.
export function intakePoint(gem, player, t) {
  const mx = player.x + Math.cos(player.facing) * player.r * .7;
  const my = player.y + Math.sin(player.facing) * player.r * .7;
  const dx = mx - gem.x, dy = my - gem.y;
  const d = Math.hypot(dx, dy) || 1;
  const curl = Math.min(26, d * .25);
  const midX = (gem.x + mx) * .5 - dy / d * curl;
  const midY = (gem.y + my) * .5 + dx / d * curl;
  const inv = 1 - t;
  return { x: inv * inv * gem.x + 2 * inv * t * midX + t * t * mx,
           y: inv * inv * gem.y + 2 * inv * t * midY + t * t * my };
}

export function bookShake(amount, displaySeconds, reduced) {
  if (reduced || !amount) return {x:0,y:0};
  const strength = clamp(amount,0,1) * 3.4;
  return { x:Math.sin(displaySeconds * 107) * strength, y:Math.sin(displaySeconds * 83 + .9) * strength * .59 };
}

// Hold the first contact drawing for ~35 ms. The physical paw timer continues.
export function pawContactTime(age, reduced) {
  if (reduced) return .13;
  const a = Math.max(0,age);
  if (a >= .065 && a <= .10) return .065;
  return a > .10 ? a - .035 : a;
}
