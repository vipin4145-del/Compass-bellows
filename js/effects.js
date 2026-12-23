/**
 * Reusable atmospheric particles and decorative drawing helpers.
 * Memory-bounded particle pools driven strictly by delta time.
 */

const MAX_SMOKE = 48;
const MAX_SPARKS = 60;

export function drawBrassRivet(ctx, x, y, radius = 2.4) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#f5d178';
  ctx.fill();
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = '#5c3c11';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x - radius * 0.28, y - radius * 0.28, radius * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 250, 224, 0.8)';
  ctx.fill();
  ctx.restore();
}

export function drawCornerFiligree(ctx, x, y, size, flipX = 1, flipY = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX, flipY);

  ctx.strokeStyle = '#d4a145';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(0, 6);
  ctx.quadraticCurveTo(0, 0, 6, 0);
  ctx.lineTo(size, 0);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(78, 56, 36, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(6, size * 0.72);
  ctx.quadraticCurveTo(6, 6, size * 0.72, 6);
  ctx.stroke();

  drawBrassRivet(ctx, 8, 8, 2.8);
  ctx.restore();
}

export function drawWarningTriangle(ctx, x, y, size = 12, pulse = 0) {
  ctx.save();
  ctx.translate(x, y);
  const scale = 1 + pulse * 0.14;
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.92, size * 0.75);
  ctx.lineTo(-size * 0.92, size * 0.75);
  ctx.closePath();
  ctx.fillStyle = '#3e140a';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#f5d178';
  ctx.stroke();

  ctx.strokeStyle = '#ff9c2a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.35);
  ctx.lineTo(0, size * 0.18);
  ctx.stroke();

  ctx.fillStyle = '#ffe89c';
  ctx.beginPath();
  ctx.arc(0, size * 0.44, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export class EffectsSystem {
  constructor(width = 1280, height = 720) {
    this.width = width;
    this.height = height;

    this.smoke = [];
    this.sparks = [];
    this.embers = this._initEmbers(26);
    this.windStreaks = this._initWindStreaks(18);
    this.stormClouds = this._initStormClouds(5);
    this.smokeTimer = 0;
  }

  _initEmbers(count) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        size: 1.2 + Math.random() * 2.2,
        speedY: 14 + Math.random() * 24,
        driftPhase: Math.random() * Math.PI * 2,
        alpha: 0.22 + Math.random() * 0.48,
      });
    }
    return out;
  }

  _initWindStreaks(count) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        x: 60 + Math.random() * (this.width - 120),
        y: 80 + Math.random() * (this.height - 140),
        len: 28 + Math.random() * 44,
        speed: 55 + Math.random() * 85,
        alpha: 0.08 + Math.random() * 0.14,
      });
    }
    return out;
  }

  _initStormClouds(count) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push({
        x: (i / count) * this.width,
        y: 84 + (i % 2) * 32,
        rx: 95 + (i % 3) * 28,
        ry: 32 + (i % 2) * 14,
        speed: 14 + (i % 3) * 6,
      });
    }
    return out;
  }

  emitForgeSparks(x, y, count = 6) {
    for (let i = 0; i < count; i += 1) {
      if (this.sparks.length >= MAX_SPARKS) {
        this.sparks.shift();
      }
      const angle = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
      const speed = 50 + Math.random() * 90;
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 22,
        y: y - 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.35,
        size: 1.6 + Math.random() * 2.2,
      });
    }
  }

  reset() {
    this.smoke = [];
    this.sparks = [];
    this.smokeTimer = 0;
  }

  update(dt, elapsedTime, environment, hearths, motionScale = 1) {
    const safeDt = Math.max(0, dt);
    const windSpeedX = Math.cos(environment.windDirection ?? 0.4) * (environment.windIntensity ?? 0.2) * 75;

    // 1. Floating forge embers
    for (const e of this.embers) {
      e.y -= e.speedY * motionScale * safeDt;
      e.x += (Math.sin(elapsedTime * 2 + e.driftPhase) * 14 + windSpeedX * 0.6) * motionScale * safeDt;
      if (e.y < 62) {
        e.y = this.height - 38;
        e.x = 70 + Math.random() * (this.width - 140);
      }
      if (e.x < 40) e.x = this.width - 40;
      if (e.x > this.width - 40) e.x = 40;
    }

    // 2. Hearth chimney smoke plumes (scaled by active temperature)
    this.smokeTimer += safeDt;
    if (this.smokeTimer >= (motionScale < 0.5 ? 0.55 : 0.22)) {
      this.smokeTimer = 0;
      for (const h of hearths) {
        if (h.normalized > 0.18 && this.smoke.length < MAX_SMOKE) {
          this.smoke.push({
            x: h.x + (Math.random() - 0.5) * 18,
            y: h.y - 68,
            vx: windSpeedX * 0.45 + (Math.random() - 0.5) * 12,
            vy: -(24 + h.normalized * 20),
            radius: 6 + Math.random() * 4,
            grow: 14 + Math.random() * 10,
            life: 0,
            maxLife: 1.5 + Math.random() * 0.8,
            alpha: 0.16 + h.normalized * 0.12,
          });
        }
      }
    }

    for (let i = this.smoke.length - 1; i >= 0; i -= 1) {
      const p = this.smoke[i];
      p.life += safeDt;
      p.x += p.vx * motionScale * safeDt;
      p.y += p.vy * motionScale * safeDt;
      p.radius += p.grow * safeDt;
      if (p.life >= p.maxLife) {
        this.smoke.splice(i, 1);
      }
    }

    // 3. Hot sparks bursting from bellows drafts
    for (let i = this.sparks.length - 1; i >= 0; i -= 1) {
      const s = this.sparks[i];
      s.life += safeDt;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      s.vy += 120 * safeDt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
      }
    }

    // 4. Wind streaks
    for (const w of this.windStreaks) {
      const dir = windSpeedX >= 0 ? 1 : -1;
      const mult = 0.4 + (environment.windIntensity ?? 0.2) * 1.4;
      w.x += dir * w.speed * mult * motionScale * safeDt;
      if (w.x > this.width + 60) {
        w.x = -w.len - 20;
        w.y = 84 + Math.random() * (this.height - 150);
      } else if (w.x < -w.len - 60) {
        w.x = this.width + 20;
        w.y = 84 + Math.random() * (this.height - 150);
      }
    }

    // 5. Storm clouds
    if (environment.declinationStorm?.active) {
      for (const c of this.stormClouds) {
        c.x += c.speed * motionScale * safeDt;
        if (c.x - c.rx > this.width + 40) {
          c.x = -c.rx - 40;
        }
      }
    }
  }

  renderSmoke(ctx) {
    if (this.smoke.length === 0) return;
    ctx.save();
    for (const p of this.smoke) {
      const fade = Math.max(0, 1 - p.life / p.maxLife);
      ctx.fillStyle = `rgba(68, 56, 48, ${(p.alpha * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  renderSparks(ctx) {
    if (this.sparks.length === 0) return;
    ctx.save();
    for (const s of this.sparks) {
      const fade = Math.max(0, 1 - s.life / s.maxLife);
      ctx.fillStyle = `rgba(255, 214, 118, ${fade.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * (0.5 + fade * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  renderWind(ctx, windIntensity = 0.2) {
    if (windIntensity <= 0.08) return;
    const vis = Math.min(1, windIntensity * 1.15);
    ctx.save();
    ctx.lineCap = 'round';
    for (const w of this.windStreaks) {
      ctx.strokeStyle = `rgba(110, 168, 196, ${(w.alpha * vis).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(w.x, w.y);
      ctx.quadraticCurveTo(w.x + w.len * 0.5, w.y - 3, w.x + w.len, w.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderStormClouds(ctx, environment) {
    if (!environment.declinationStorm?.active) return;
    const alpha = 0.16 + (environment.declinationStorm.intensity ?? 0.3) * 0.22;
    ctx.save();
    for (const c of this.stormClouds) {
      const grad = ctx.createRadialGradient(c.x, c.y, 12, c.x, c.y, c.rx);
      grad.addColorStop(0, `rgba(20, 44, 68, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(20, 44, 68, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(102, 156, 184, ${Math.min(0.24, alpha * 0.48).toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(c.x - c.rx * 0.55, c.y + c.ry * 0.12);
      ctx.quadraticCurveTo(c.x, c.y - c.ry * 0.4, c.x + c.rx * 0.55, c.y + c.ry * 0.1);
      ctx.stroke();
    }
    ctx.restore();
  }

  renderEmbers(ctx, avgNormalized = 0.5) {
    const heatScale = 0.45 + avgNormalized * 0.75;
    ctx.save();
    for (const e of this.embers) {
      ctx.fillStyle = `rgba(255, 190, 92, ${(e.alpha * heatScale * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
