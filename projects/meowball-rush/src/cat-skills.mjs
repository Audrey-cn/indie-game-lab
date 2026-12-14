// One technique per run. Charges live on the run, never on a shared cat or track.
export const techniques = {
  witch_black: "星盘 · 弹射中预示落点和距离",
  ginger_scarf: "蓄势 · 挡下锤击后推杆冲出",
  starbell_dream: "星拍 · 3 秒内连吃星糖加速",
  ragdoll_sakura: "软着陆 · 中落差免晕免弹跳",
  calico_mint: "冰爪 · 逆向推杆在冰上急刹",
  cloud_explorer: "借风 · 在支线风口边缘搭上气流",
  phantom_tuxedo: "擦险 · 贴边后迅速切回中线冲刺",
  tuxedo_goggles: "滑翔 · 离台保速，反推可刹车",
  aurora_queen: "星冠 · 每关出发前任选一种技巧",
};

function thrust(b, x, z, gain) {
  const n = Math.hypot(x, z);
  if (n < .01) return false;
  b.vx += x / n * gain;
  b.vz += z / n * gain;
  b.boostFlash = Math.max(b.boostFlash || 0, .4);
  return true;
}

export function createTechnique(catId, choice) {
  const id = catId === 'aurora_queen' ? choice : catId;
  if (!Object.prototype.hasOwnProperty.call(techniques, id) || id === 'aurora_queen') throw new Error('Select a cat technique');
  let chargedUntil, lastCandy, edgeUntil, edgeRoute, cooldown, launchSpeed, note, until;
  function reset() {
    chargedUntil = lastCandy = edgeUntil = cooldown = until = -Infinity;
    edgeRoute = null;
    launchSpeed = 0;
  }
  function signal(now, text) {
    note = text;
    until = now + .75;
  }
  reset();
  return {
    id, reset,
    message: now => now < until ? note : '',
    // Enlarge only optional shortcuts' intake, never a mandatory lift or a landing.
    // The original launch velocity/target and the authored track are unchanged.
    windCourse(track) {
      if (id !== 'cloud_explorer') return track;
      const props = track.props.map(p => p.type === 'wind_cloud' && p.optional && p.target
        ? { ...p, r: (p.r || 1.2) + .85 } : p);
      return { ...track, props };
    },
    forecast(b) {
      const a = b.launchAssist;
      if (id !== 'witch_black' || !a) return null;
      const t = a.duration;
      return { x:a.start.x + a.velocity.vx*t,
        y:a.start.y + a.velocity.vy*t - 13*t*t - b.r, z:a.start.z + a.velocity.vz*t };
    },
    impact(now) {
      if (id !== 'ginger_scarf') return 1;
      chargedUntil = now + 2;
      signal(now, '蓄势 · 落地推杆');
      return .78;
    },
    pickup(b, now) {
      if (id !== 'starbell_dream') return;
      const gap = now - lastCandy;
      lastCandy = now;
      if (gap > 0 && gap <= 3 && thrust(b, b.vx, b.vz, 2.1)) signal(now, '星拍 · 连糖冲刺');
    },
    soften(impact, now) {
      if (id !== 'ragdoll_sakura' || impact <= 3.2 || impact > 15) return false;
      signal(now, '樱花 · 软着陆');
      return true;
    },
    step(b, surface, x, z, dt, now) {
      const push = Math.hypot(x, z);
      const speed = Math.hypot(b.vx, b.vz);
      const along = b.vx * x + b.vz * z;
      if (id === 'tuxedo_goggles') {
        if (b.grounded) launchSpeed = speed;
        else if (along < 0 || b.dizzyTimer > 0 || b.hammerHitCd > 0) launchSpeed = 0;
        else if (launchSpeed > 2 && speed < launchSpeed && speed > .1) {
          thrust(b, b.vx, b.vz, launchSpeed - speed);
          signal(now, '滑翔 · 离台保速');
        }
      } else if (id === 'ginger_scarf' && b.grounded && now < chargedUntil && push > 3) {
        chargedUntil = -Infinity;
        thrust(b, x, z, 2.6);
        signal(now, '蓄势 · 反冲');
      } else if (id === 'calico_mint' && (surface?.kind === 'ice' || surface?.kind === 'ice_ramp')
        && push > 3 && along < -push * speed * .35) {
        thrust(b, x, z, Math.min(-along / push, 12 * dt * Math.min(push / 18, 1)));
        signal(now, '冰爪 · 反刹');
      } else if (id === 'phantom_tuxedo') {
        if (!surface?.route || speed < 3 || now < cooldown || b.dizzyTimer > 0) {
          edgeRoute = null;
          return;
        }
        const { lateral, halfWidth, leftWidth = halfWidth, rightWidth = halfWidth, route } = surface;
        const width = (lateral < 0 ? leftWidth : rightWidth) - b.r;
        const margin = width - Math.abs(lateral);
        if (width > .5 && margin >= 0 && margin < .22) {
          edgeUntil = now + 1.15;
          edgeRoute = route;
          signal(now, '擦险 · 切回中线');
        } else if (edgeRoute === route && now < edgeUntil && Math.abs(lateral) < width * .35
          && push > 3 && along > 0 && b.vx*surface.tx + b.vz*surface.tz > 2) {
          thrust(b, surface.tx, surface.tz, 2.4);
          cooldown = now + 2;
          signal(now, '怪盗 · 擦险冲刺');
        }
      }
    },
  };
}
