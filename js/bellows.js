/**
 * Bellows system foundation.
 * Manages pump cooldown, pressure intensity, and visual pulse waves.
 */

export class Bellows {
  constructor({ cooldown = 0.22, heatPerPump = 14 } = {}) {
    this.cooldownDuration = cooldown;
    this.heatPerPump = heatPerPump;
    this.cooldownTimer = 0;
    this.pressure = 0;
    this.pulses = [];
  }

  canPump() {
    return this.cooldownTimer <= 0;
  }

  pump(x, y) {
    if (!this.canPump()) {
      return false;
    }

    this.cooldownTimer = this.cooldownDuration;
    this.pressure = 1;
    this.pulses.push({
      x,
      y,
      radius: 20,
      maxRadius: 120,
      alpha: 0.9,
    });
    return true;
  }

  update(dt) {
    const safeDt = Math.max(0, dt);
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - safeDt);
    }

    this.pressure = Math.max(0, this.pressure - safeDt * 3.4);

    for (let i = this.pulses.length - 1; i >= 0; i -= 1) {
      const pulse = this.pulses[i];
      pulse.radius += safeDt * 240;
      pulse.alpha = Math.max(0, 1 - pulse.radius / pulse.maxRadius);
      if (pulse.radius >= pulse.maxRadius) {
        this.pulses.splice(i, 1);
      }
    }
  }

  reset() {
    this.cooldownTimer = 0;
    this.pressure = 0;
    this.pulses = [];
  }

  render(ctx) {
    if (this.pulses.length === 0) {
      return;
    }

    ctx.save();
    for (const pulse of this.pulses) {
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, pulse.radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(242, 139, 48, ${(pulse.alpha * 0.8).toFixed(3)})`;
      ctx.lineWidth = 2.5 + pulse.alpha * 2.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, Math.max(4, pulse.radius * 0.72), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(245, 209, 120, ${(pulse.alpha * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.restore();
  }
}
