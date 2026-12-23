/**
 * Linked hearth forge stations and aggregate temperature system.
 *
 * Supports:
 * - Multiple independent forge stations ("hearths") connected to the bellows
 * - Individual temperature values, gauges, safe zones, and warning indicators
 * - Furnace structure rendering, animated layered flames, and molten metal glow
 * - Backward-compatible TemperatureSystem API for Phase 1 consumers
 */

import { drawBrassRivet, drawWarningTriangle } from './effects.js';

export class Hearth {
  constructor(config = {}, index = 0) {
    this.id = config.id ?? `hearth-${index + 1}`;
    this.label = config.label ?? `Forge ${index + 1}`;
    this.x = Number.isFinite(config.x) ? config.x : 240 + index * 800;
    this.y = Number.isFinite(config.y) ? config.y : 420;

    this.min = 0;
    this.max = 100;
    this.initialTemp = config.initialTemp ?? 50;
    this.temp = this.initialTemp;

    this.safeMin = config.safeMin ?? 42;
    this.safeMax = config.safeMax ?? 74;
    this.warningLow = config.warningLow ?? 28;
    this.warningHigh = config.warningHigh ?? 86;

    this.coolRate = config.coolRate ?? 3.4;
    this.efficiency = config.efficiency ?? 1.0;

    this.intakeGlow = 0; // Flashes warm when receiving bellows air
    this.seed = (index + 1) * 1.73;
    this.time = 0;
  }

  get normalized() {
    return Math.max(0, Math.min(1, (this.temp - this.min) / (this.max - this.min)));
  }

  getStatus() {
    if (this.temp <= this.warningLow || this.temp >= this.warningHigh) {
      return 'critical';
    }
    if (this.temp < this.safeMin) {
      return 'cold';
    }
    if (this.temp > this.safeMax) {
      return 'warm';
    }
    return 'safe';
  }

  addHeat(amount) {
    const applied = amount * this.efficiency;
    this.temp = Math.max(this.min, Math.min(this.max, this.temp + applied));
    if (applied > 0) {
      this.intakeGlow = Math.min(1, this.intakeGlow + Math.min(0.85, applied * 0.08));
    }
    return this.temp;
  }

  update(dt, env = {}) {
    const safeDt = Math.max(0, dt);
    this.time += safeDt;

    // Environmental influence: colder ambient temp & wind accelerate cooling
    const ambientFactor = Number.isFinite(env.ambientTemp)
      ? 1 + Math.max(-0.25, (28 - env.ambientTemp) * 0.02)
      : 1;
    const windFactor = 1 + (env.windIntensity ?? 0) * 0.28;
    const phaseFactor = env.thermalPhase === 'contraction' ? 1.18 : 0.86;

    const effectiveCool = this.coolRate * ambientFactor * windFactor * phaseFactor;
    this.temp = Math.max(this.min, this.temp - effectiveCool * safeDt);
    this.intakeGlow = Math.max(0, this.intakeGlow - safeDt * 2.2);
  }

  reset() {
    this.temp = this.initialTemp;
    this.intakeGlow = 0;
  }

  render(ctx, isTargeted = false, isHovered = false) {
    const x = this.x;
    const y = this.y;
    const ratio = this.normalized;
    const status = this.getStatus();
    const flicker = Math.sin(this.time * 9.5 + this.seed) * 0.5 +
      Math.cos(this.time * 14.3 + this.seed * 1.4) * 0.5;

    ctx.save();
    ctx.translate(x, y);

    // Target highlight halo when compass needle aims toward this hearth
    if (isTargeted || isHovered) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 78 + Math.sin(this.time * 5) * 3, 0, Math.PI * 2);
      ctx.strokeStyle = isTargeted ? 'rgba(245, 209, 120, 0.72)' : 'rgba(124, 196, 232, 0.78)';
      ctx.lineWidth = isTargeted ? 2.5 : 2;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.restore();
    }

    // Dynamic ambient furnace firelight pool onto parchment
    const glowRadius = 90 + ratio * 65 + this.intakeGlow * 28;
    const glowAlpha = 0.14 + ratio * 0.26 + this.intakeGlow * 0.18;
    const lightGrad = ctx.createRadialGradient(0, -6, 12, 0, -6, glowRadius);
    lightGrad.addColorStop(0, `rgba(255, 168, 56, ${glowAlpha.toFixed(3)})`);
    lightGrad.addColorStop(0.55, `rgba(217, 78, 31, ${(glowAlpha * 0.45).toFixed(3)})`);
    lightGrad.addColorStop(1, 'rgba(217, 78, 31, 0)');
    ctx.fillStyle = lightGrad;
    ctx.beginPath();
    ctx.arc(0, -6, glowRadius, 0, Math.PI * 2);
    ctx.fill();

    // Base cast shadow
    ctx.fillStyle = 'rgba(20, 12, 6, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 56, 62, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stone pedestal base
    const stoneGrad = ctx.createLinearGradient(-56, 36, 56, 56);
    stoneGrad.addColorStop(0, '#5a4e42');
    stoneGrad.addColorStop(0.5, '#3b332c');
    stoneGrad.addColorStop(1, '#26201b');
    ctx.fillStyle = stoneGrad;
    ctx.strokeStyle = '#1e1610';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-58, 32, 116, 24, 6);
    ctx.fill();
    ctx.stroke();

    // Upper chimney collar
    const copperGrad = ctx.createLinearGradient(-34, -68, 34, -44);
    copperGrad.addColorStop(0, '#8d5528');
    copperGrad.addColorStop(0.45, '#d48b48');
    copperGrad.addColorStop(1, '#6f3e1b');
    ctx.fillStyle = copperGrad;
    ctx.beginPath();
    ctx.roundRect(-30, -66, 60, 20, 5);
    ctx.fill();
    ctx.strokeStyle = '#3d220f';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Main riveted furnace dome body
    const bodyGrad = ctx.createLinearGradient(-52, -48, 52, 36);
    bodyGrad.addColorStop(0, '#5d473a');
    bodyGrad.addColorStop(0.32, '#3d2f28');
    bodyGrad.addColorStop(0.75, '#2a211d');
    bodyGrad.addColorStop(1, '#4b3325');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#b97b3c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-48, 34);
    ctx.lineTo(-48, -14);
    ctx.quadraticCurveTo(-48, -50, 0, -52);
    ctx.quadraticCurveTo(48, -50, 48, -14);
    ctx.lineTo(48, 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Copper reinforcement strap & specular brass rivets
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-46, -16);
    ctx.lineTo(46, -16);
    ctx.stroke();
    for (const rx of [-36, -18, 0, 18, 36]) {
      drawBrassRivet(ctx, rx, -16, 2.3);
    }

    // Subtle hot metal inner-arch glow rim when hearth is fired
    if (ratio > 0.35) {
      ctx.strokeStyle = `rgba(255, 160, 62, ${((ratio - 0.35) * 0.55).toFixed(3)})`;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(0, 4, 32, Math.PI, 0, false);
      ctx.stroke();
    }

    // Furnace firebox archway
    ctx.fillStyle = '#140c08';
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-30, 32);
    ctx.lineTo(-30, 4);
    ctx.arc(0, 4, 30, Math.PI, 0, false);
    ctx.lineTo(30, 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing molten metal hearth bed
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-28, 30);
    ctx.lineTo(-28, 4);
    ctx.arc(0, 4, 28, Math.PI, 0, false);
    ctx.lineTo(28, 30);
    ctx.closePath();
    ctx.clip();

    const bedGrad = ctx.createRadialGradient(0, 30, 2, 0, 24, 38);
    if (ratio < 0.15) {
      bedGrad.addColorStop(0, '#4f3a2e');
      bedGrad.addColorStop(1, '#1a110c');
    } else if (status === 'critical' && this.temp >= this.warningHigh) {
      bedGrad.addColorStop(0, '#fff4b8');
      bedGrad.addColorStop(0.55, '#ff731d');
      bedGrad.addColorStop(1, '#661408');
    } else {
      bedGrad.addColorStop(0, '#ffd076');
      bedGrad.addColorStop(0.55, '#e86a24');
      bedGrad.addColorStop(1, '#4a180c');
    }
    ctx.fillStyle = bedGrad;
    ctx.fillRect(-30, -28, 60, 62);

    // Animated layered flames inside firebox
    if (ratio > 0.08) {
      const flameHeight = 14 + ratio * 34 + this.intakeGlow * 12 + flicker * 4;
      this._drawFlameTongue(ctx, -12, 30, 12, flameHeight * 0.72, '#e6511e', flicker * 2);
      this._drawFlameTongue(ctx, 11, 30, 12, flameHeight * 0.78, '#f06e21', -flicker * 2.2);
      this._drawFlameTongue(ctx, 0, 30, 16, flameHeight, '#ff9c2a', flicker * 1.6);
      this._drawFlameTongue(ctx, 0, 30, 9, flameHeight * 0.62, '#ffe89c', -flicker * 1.2);

      const shimmerAlpha = 0.08 + ratio * 0.14 + this.intakeGlow * 0.12;
      ctx.strokeStyle = `rgba(255, 237, 175, ${shimmerAlpha.toFixed(3)})`;
      ctx.lineWidth = 1.2;
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * 10, 14);
        ctx.quadraticCurveTo(
          i * 10 + Math.sin(this.time * 6 + i) * 5,
          -6,
          i * 10 + Math.sin(this.time * 4.2 + i * 2) * 7,
          -28 - ratio * 8
        );
        ctx.stroke();
      }
    }

    // Iron furnace grate bars
    ctx.strokeStyle = 'rgba(26, 18, 12, 0.78)';
    ctx.lineWidth = 2.6;
    for (const gx of [-15, 0, 15]) {
      ctx.beginPath();
      ctx.moveTo(gx, -2);
      ctx.lineTo(gx, 32);
      ctx.stroke();
    }
    ctx.restore();

    // Vertical brass temperature gauge on outer side of the forge
    const gaugeSide = x < 640 ? -1 : 1;
    this._renderGauge(ctx, gaugeSide * 66, -42, 16, 86, status);

    // Warning indicator beacon atop chimney
    this._renderBeacon(ctx, 0, -76, status);

    // Triangular warning sigil beside furnace when critical
    if (status === 'critical') {
      const sigilPulse = 0.5 + 0.5 * Math.sin(this.time * 9);
      const sigilX = x < 640 ? 48 : -48;
      drawWarningTriangle(ctx, sigilX, -52, 12, sigilPulse);
    }

    // Station nameplate beneath pedestal
    ctx.fillStyle = 'rgba(9, 24, 38, 0.88)';
    ctx.strokeStyle = isTargeted
      ? '#f5d178'
      : isHovered
        ? '#7cc4e8'
        : 'rgba(212, 161, 69, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-58, 62, 116, 22, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f6ecd3';
    ctx.font = '700 11px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${this.label.toUpperCase()} · ${Math.round(this.temp)}°`, 0, 73);

    ctx.restore();
  }

  _drawFlameTongue(ctx, cx, baseY, width, height, color, sway) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx - width * 0.5, baseY);
    ctx.quadraticCurveTo(
      cx - width * 0.65,
      baseY - height * 0.45,
      cx + sway,
      baseY - height
    );
    ctx.quadraticCurveTo(
      cx + width * 0.65,
      baseY - height * 0.45,
      cx + width * 0.5,
      baseY
    );
    ctx.closePath();
    ctx.fill();
  }

  _renderGauge(ctx, gx, gy, width, height, status) {
    const innerX = gx - width * 0.5 + 3;
    const innerW = width - 6;
    const innerY = gy + 4;
    const innerH = height - 8;

    // Brass housing
    ctx.fillStyle = '#0a1f31';
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(gx - width * 0.5, gy, width, height, 6);
    ctx.fill();
    ctx.stroke();

    // Safe temperature band highlight behind fill
    const safeTop = innerY + innerH * (1 - this.safeMax / this.max);
    const safeBottom = innerY + innerH * (1 - this.safeMin / this.max);
    ctx.fillStyle = 'rgba(72, 187, 120, 0.24)';
    ctx.fillRect(innerX - 1, safeTop, innerW + 2, safeBottom - safeTop);

    // Safe zone brass ticks
    ctx.strokeStyle = '#7de2a3';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx - width * 0.5 - 3, safeTop);
    ctx.lineTo(gx + width * 0.5 + 3, safeTop);
    ctx.moveTo(gx - width * 0.5 - 3, safeBottom);
    ctx.lineTo(gx + width * 0.5 + 3, safeBottom);
    ctx.stroke();

    // Mercury/ember fill
    const fillH = innerH * this.normalized;
    const fillY = innerY + innerH - fillH;
    const fillColor = status === 'critical'
      ? (this.temp >= this.warningHigh ? '#ff4f2e' : '#4a9cd4')
      : status === 'safe'
        ? '#f2a93b'
        : status === 'cold'
          ? '#6eb5df'
          : '#f0712c';

    ctx.fillStyle = fillColor;
    ctx.beginPath();
    ctx.roundRect(innerX, fillY, innerW, Math.max(2, fillH), 3);
    ctx.fill();

    // Bulb accent at base
    ctx.beginPath();
    ctx.arc(gx, gy + height + 1, 7, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  _renderBeacon(ctx, bx, by, status) {
    const pulse = 0.5 + 0.5 * Math.sin(this.time * (status === 'critical' ? 10 : 3.2));
    let color = '#58c98b'; // Safe
    if (status === 'cold') color = '#5eaad9';
    else if (status === 'warm') color = '#f2a230';
    else if (status === 'critical') color = '#ff4b2b';

    // Halo glow
    ctx.beginPath();
    ctx.arc(bx, by, status === 'critical' ? 11 + pulse * 5 : 8 + pulse * 2, 0, Math.PI * 2);
    ctx.fillStyle = status === 'critical'
      ? `rgba(255, 75, 43, ${(0.28 + pulse * 0.35).toFixed(3)})`
      : status === 'safe'
        ? 'rgba(88, 201, 139, 0.24)'
        : 'rgba(242, 162, 48, 0.28)';
    ctx.fill();

    // Lamp dome
    ctx.beginPath();
    ctx.arc(bx, by, 6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

export class TemperatureSystem {
  constructor({
    min = 0,
    max = 100,
    initial = 49,
    coolRate = 3.5,
    hearths = [],
  } = {}) {
    this.min = min;
    this.max = max;
    this.initial = initial;
    this.coolRate = coolRate;
    this.hearths = [];
    this.configureHearths(hearths);
  }

  configureHearths(configs = []) {
    if (Array.isArray(configs) && configs.length > 0) {
      this.hearths = configs.map((cfg, idx) => new Hearth(cfg, idx));
    } else {
      this.hearths = [
        new Hearth({ id: 'hearth-default', label: 'Main Forge', x: 640, y: 420, initialTemp: this.initial, coolRate: this.coolRate }, 0),
      ];
    }
  }

  get value() {
    return this.getAverageTemperature();
  }

  getAverageTemperature() {
    if (this.hearths.length === 0) {
      return this.initial;
    }
    let sum = 0;
    for (const hearth of this.hearths) {
      sum += hearth.temp;
    }
    return sum / this.hearths.length;
  }

  get normalized() {
    const span = this.max - this.min;
    if (span <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, (this.value - this.min) / span));
  }

  getSafeCount() {
    return this.hearths.filter((h) => h.getStatus() === 'safe').length;
  }

  getTargetedHearth(originX, originY, aimAngle) {
    if (this.hearths.length === 0) {
      return null;
    }
    let best = this.hearths[0];
    let bestDot = -Infinity;
    const ax = Math.cos(aimAngle);
    const ay = Math.sin(aimAngle);

    for (const hearth of this.hearths) {
      const dx = hearth.x - originX;
      const dy = hearth.y - originY;
      const len = Math.hypot(dx, dy) || 1;
      const dot = (dx / len) * ax + (dy / len) * ay;
      if (dot > bestDot) {
        bestDot = dot;
        best = hearth;
      }
    }
    return best;
  }

  addHeat(amount) {
    for (const hearth of this.hearths) {
      hearth.addHeat(amount);
    }
    return this.value;
  }

  distributeAirflow(baseAmount, originX, originY, aimAngle) {
    const targeted = this.getTargetedHearth(originX, originY, aimAngle);
    for (const hearth of this.hearths) {
      // Targeted hearth receives full directed draft; linked hearths share ambient back-pressure
      const share = hearth === targeted ? 1.0 : 0.42;
      hearth.addHeat(baseAmount * share);
    }
    return targeted;
  }

  update(dt, env = {}) {
    for (const hearth of this.hearths) {
      hearth.update(dt, env);
    }
  }

  reset() {
    for (const hearth of this.hearths) {
      hearth.reset();
    }
  }

  isColdOut() {
    return this.hearths.length > 0 && this.hearths.every((h) => h.temp <= this.min);
  }

  isOverheated() {
    return this.hearths.length > 0 && this.hearths.some((h) => h.temp >= this.max);
  }

  renderHearths(ctx, targetedId = null, hoveredId = null) {
    for (const hearth of this.hearths) {
      hearth.render(ctx, hearth.id === targetedId, hearth.id === hoveredId);
    }
  }

  // Preserved helper for single-bar overlay compatibility if needed
  render(ctx, width, height) {
    const barWidth = 220;
    const barHeight = 8;
    const x = width * 0.5 - barWidth * 0.5;
    const y = height - 44;
    const ratio = this.normalized;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 29, 46, 0.8)';
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x - 10, y - 6, barWidth + 20, barHeight + 12, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(x, y, barWidth, barHeight, 4);
    ctx.fill();

    if (ratio > 0) {
      const grad = ctx.createLinearGradient(x, y, x + barWidth, y);
      grad.addColorStop(0, '#3c8dbc');
      grad.addColorStop(0.48, '#d4a145');
      grad.addColorStop(0.78, '#f28b30');
      grad.addColorStop(1, '#d94e1f');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(6, barWidth * ratio), barHeight, 4);
      ctx.fill();
    }
    ctx.restore();
  }
}
