/**
 * Mechanical bellows machine visuals and behavior.
 *
 * Features:
 * - Ribbed leather air bladder with smooth expansion & compression animation
 * - Hinged wooden/brass paddles and mechanical pivot linkage
 * - Manifold pressure dial reacting to pump strokes
 * - Expanding air pulse waves & airflow gust streaks traveling through connected pipes
 */

const DEFAULT_PRESSURE_SETTINGS = Object.freeze({
  maximumPressure: 100,
  compressionStrength: 48,
  airflowStrength: 1,
  refillSpeed: 5.4,
  pressureDecayRate: 30,
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class Bellows {
  constructor({
    x = 640,
    y = 548,
    cooldown = 0.22,
    heatPerPump = 14,
    pressureSettings = {},
  } = {}) {
    this.x = x;
    this.y = y;
    this.width = 186;
    this.height = 104;

    this.cooldownDuration = cooldown;
    this.heatPerPump = heatPerPump;
    this.cooldownTimer = 0;

    // 0 = fully expanded (inhaled), 1 = fully compressed (exhaling/pumping)
    this.compression = 0;
    this.compressionVelocity = 0;
    this.currentPressure = 0;
    this.airflowOutput = 0;
    this._airflowEmissionTimer = 0;
    this.held = false;
    this.hovered = false;

    this.pulses = [];
    this.airStreaks = [];
    this.pipePackets = [];
    this.configurePressure(pressureSettings);
  }

  configurePressure(settings = {}) {
    const config = { ...DEFAULT_PRESSURE_SETTINGS, ...settings };
    for (const key of Object.keys(DEFAULT_PRESSURE_SETTINGS)) {
      if (!Number.isFinite(config[key]) || config[key] <= 0) {
        throw new RangeError(`Bellows ${key} must be a finite positive number.`);
      }
    }

    this.maximumPressure = config.maximumPressure;
    this.compressionStrength = config.compressionStrength;
    this.airflowStrength = config.airflowStrength;
    this.refillSpeed = config.refillSpeed;
    this.pressureDecayRate = config.pressureDecayRate;
    this.currentPressure = clamp(this.currentPressure, 0, this.maximumPressure);
    this._updateAirflowOutput();
  }

  get pressure() {
    return this.currentPressure / this.maximumPressure;
  }

  get airflowRatio() {
    return this.airflowStrength > 0
      ? clamp(this.airflowOutput / this.airflowStrength, 0, 1)
      : 0;
  }

  get status() {
    if (this.held) {
      return this.pressure >= 0.95 ? 'FULL' : 'COMPRESSING';
    }
    return this.currentPressure > 1 ? 'REFILLING' : 'LOW';
  }

  _updateAirflowOutput() {
    const releaseFactor = this.held ? 1 : 0.25;
    this.airflowOutput = clamp(this.pressure * this.airflowStrength * releaseFactor, 0, this.airflowStrength);
  }

  setPosition(x, y) {
    this.x = x;
    this.y = y;
  }

  containsPoint(px, py) {
    const dx = Math.abs(px - this.x);
    const dy = Math.abs(py - this.y);
    return dx <= this.width * 0.56 && dy <= this.height * 0.62;
  }

  canPump() {
    return this.cooldownTimer <= 0;
  }

  setHeld(held) {
    this.held = Boolean(held);
    this._updateAirflowOutput();
  }

  /**
   * Triggers a mechanical compression stroke and dispatches visual airflow packets
   * toward connected hearth positions.
   */
  pump(pulseX = this.x, pulseY = this.y, targets = []) {
    if (!this.canPump()) {
      return false;
    }

    this.cooldownTimer = this.cooldownDuration;

    // Radial forge-air pulse around the bellows nozzle
    this.pulses.push({
      x: pulseX,
      y: pulseY,
      radius: 26,
      maxRadius: 138,
      alpha: 0.9,
    });

    const flowRatio = this.airflowRatio;
    const streakCount = Math.ceil(flowRatio * 4);
    for (const side of [-1, 1]) {
      for (let i = 0; i < streakCount; i += 1) {
        this.airStreaks.push({
          x: this.x + side * 78,
          y: this.y - 6 + (Math.random() - 0.5) * 16,
          vx: side * (160 + Math.random() * 110) * (0.55 + flowRatio * 0.75),
          vy: -30 + (Math.random() - 0.5) * 40,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.16,
          len: 14 + Math.random() * 14,
          strength: flowRatio,
        });
      }
    }

    this._spawnAirflowPackets(targets, flowRatio);

    return true;
  }

  _spawnAirflowPackets(targets, flowRatio) {
    if (flowRatio <= 0.02 || !targets.length) {
      return;
    }

    const particlesPerTarget = Math.ceil(flowRatio * 2);
    for (const target of targets) {
      for (let i = 0; i < particlesPerTarget; i += 1) {
        this.pipePackets.push({
          startX: this.x + (target.x < this.x ? -82 : 82),
          startY: this.y - 6,
          endX: target.x + (target.x < this.x ? 46 : -46),
          endY: target.y + 18,
          progress: i * 0.06,
          speed: (target.isTargeted ? 2.45 : 1.9) * (0.55 + flowRatio * 0.85),
          size: (target.isTargeted ? 7.5 : 5) * (0.45 + flowRatio * 0.55),
          strength: flowRatio,
          strong: Boolean(target.isTargeted),
        });
      }
    }
  }

  update(dt, _thermalPhase = 'expansion', targets = []) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;

    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - safeDt);
    }

    const targetCompression = this.held ? 1 : 0;
    const response = this.held ? 10 : this.refillSpeed;
    const previousCompression = this.compression;
    const smoothing = 1 - Math.exp(-response * safeDt);
    this.compression = clamp(
      this.compression + (targetCompression - this.compression) * smoothing,
      0,
      1
    );
    this.compressionVelocity = safeDt > 0
      ? (this.compression - previousCompression) / safeDt
      : 0;

    if (this.held) {
      const pressureGain = this.compressionStrength * this.compression * safeDt;
      this.currentPressure = clamp(
        this.currentPressure + pressureGain,
        0,
        this.maximumPressure
      );
    } else {
      this.currentPressure = clamp(
        this.currentPressure - this.pressureDecayRate * safeDt,
        0,
        this.maximumPressure
      );
    }
    this._updateAirflowOutput();

    this._airflowEmissionTimer = Math.max(0, this._airflowEmissionTimer - safeDt);
    if (this.airflowRatio > 0.04 && targets.length > 0) {
      if (this._airflowEmissionTimer <= 0) {
        this._spawnAirflowPackets(targets, this.airflowRatio);
        this._airflowEmissionTimer = 0.28 - this.airflowRatio * 0.16;
      }
    } else {
      this._airflowEmissionTimer = 0;
    }

    for (let i = this.pulses.length - 1; i >= 0; i -= 1) {
      const pulse = this.pulses[i];
      pulse.radius += safeDt * 250;
      pulse.alpha = Math.max(0, 1 - pulse.radius / pulse.maxRadius);
      if (pulse.radius >= pulse.maxRadius) {
        this.pulses.splice(i, 1);
      }
    }

    for (let i = this.airStreaks.length - 1; i >= 0; i -= 1) {
      const s = this.airStreaks[i];
      s.life += safeDt;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      if (s.life >= s.maxLife) {
        this.airStreaks.splice(i, 1);
      }
    }

    for (let i = this.pipePackets.length - 1; i >= 0; i -= 1) {
      const p = this.pipePackets[i];
      p.progress += p.speed * safeDt;
      if (p.progress >= 1) {
        this.pipePackets.splice(i, 1);
      }
    }
  }

  reset() {
    this.cooldownTimer = 0;
    this.compression = 0;
    this.compressionVelocity = 0;
    this.currentPressure = 0;
    this.airflowOutput = 0;
    this._airflowEmissionTimer = 0;
    this.held = false;
    this.pulses = [];
    this.airStreaks = [];
    this.pipePackets = [];
  }

  /**
   * Renders travelling airflow packets along the curved copper ducts connecting
   * the bellows manifold to the forge hearths.
   */
  renderPipeAirflow(ctx) {
    if (this.pipePackets.length === 0) {
      return;
    }

    ctx.save();
    for (const pkt of this.pipePackets) {
      const t = pkt.progress;
      const midX = (pkt.startX + pkt.endX) * 0.5;
      const ctrlY = Math.max(pkt.startY, pkt.endY) + 34;

      // Quadratic Bezier point matching drawCopperConduits in game.js
      const inv = 1 - t;
      const px = inv * inv * pkt.startX + 2 * inv * t * midX + t * t * pkt.endX;
      const py = inv * inv * pkt.startY + 2 * inv * t * ctrlY + t * t * pkt.endY;

      const glow = ctx.createRadialGradient(px, py, 1, px, py, pkt.size * 2.4);
      if (pkt.strong) {
        glow.addColorStop(0, `rgba(255, 224, 138, ${(0.95 * pkt.strength).toFixed(3)})`);
        glow.addColorStop(0.5, `rgba(242, 139, 48, ${(0.65 * pkt.strength).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(242, 139, 48, 0)');
      } else {
        glow.addColorStop(0, `rgba(245, 209, 120, ${(0.72 * pkt.strength).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(212, 161, 69, 0)');
      }

      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(px, py, pkt.size * 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pkt.strong ? '#fff2c2' : '#f5d178';
      ctx.beginPath();
      ctx.arc(px, py, pkt.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  render(ctx, time = 0) {
    // Draw pulse rings behind machine
    if (this.pulses.length > 0) {
      ctx.save();
      for (const pulse of this.pulses) {
        ctx.beginPath();
        ctx.arc(pulse.x, pulse.y, pulse.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(242, 139, 48, ${(pulse.alpha * 0.72).toFixed(3)})`;
        ctx.lineWidth = 2 + pulse.alpha * 2.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    const squeeze = this.compression * 22;
    const breath = (1 - this.compression) * Math.sin(time * 2.6) * 2.2;
    const bladderHalfW = 70 + this.compression * 6;
    const topY = -36 + squeeze + breath * 0.5;
    const botY = 34 - squeeze * 0.45;

    ctx.save();
    ctx.translate(this.x, this.y);

    // Subtle ground shadow
    ctx.fillStyle = 'rgba(20, 12, 6, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 48, 98 + this.compression * 6, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hover / ready glow ring
    if (this.hovered || this.pressure > 0.25) {
      ctx.strokeStyle = `rgba(245, 209, 120, ${(this.hovered ? 0.48 : this.pressure * 0.45).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-102, -52, 204, 108, 18);
      ctx.stroke();
    }

    // Left & right brass manifold nozzles
    for (const side of [-1, 1]) {
      const nozzleGrad = ctx.createLinearGradient(side * 66, -18, side * 90, 8);
      nozzleGrad.addColorStop(0, '#78461e');
      nozzleGrad.addColorStop(0.5, '#d48d48');
      nozzleGrad.addColorStop(1, '#5e3415');
      ctx.fillStyle = nozzleGrad;
      ctx.strokeStyle = '#331c0b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(side < 0 ? -92 : 66, -17, 26, 22, 4);
      ctx.fill();
      ctx.stroke();

      // Collar ring
      ctx.fillStyle = '#d4a145';
      ctx.fillRect(side < 0 ? -90 : 84, -19, 6, 26);
    }

    // Ribbed leather air bladder (accordion pleats expand & compress)
    const pleatCount = 4;
    for (let i = 0; i < pleatCount; i += 1) {
      const t = i / pleatCount;
      const py1 = topY + (botY - topY) * t;
      const py2 = topY + (botY - topY) * ((i + 1) / pleatCount);
      const bulge = (i % 2 === 0 ? 1 : -0.7) * (6 + this.compression * 8);

      const leatherGrad = ctx.createLinearGradient(-bladderHalfW, py1, bladderHalfW, py2);
      leatherGrad.addColorStop(0, '#5f321b');
      leatherGrad.addColorStop(0.5, i % 2 === 0 ? '#8c4c29' : '#6c381f');
      leatherGrad.addColorStop(1, '#4d2614');

      ctx.fillStyle = leatherGrad;
      ctx.strokeStyle = '#2d160b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-bladderHalfW, py1);
      ctx.quadraticCurveTo(-bladderHalfW - bulge, (py1 + py2) * 0.5, -bladderHalfW, py2);
      ctx.lineTo(bladderHalfW, py2);
      ctx.quadraticCurveTo(bladderHalfW + bulge, (py1 + py2) * 0.5, bladderHalfW, py1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Bottom anchor wood/brass paddle
    const woodGrad = ctx.createLinearGradient(-84, botY, 84, botY + 18);
    woodGrad.addColorStop(0, '#6e4522');
    woodGrad.addColorStop(0.5, '#a16b34');
    woodGrad.addColorStop(1, '#583519');
    ctx.fillStyle = woodGrad;
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-82, botY - 2, 164, 18, 7);
    ctx.fill();
    ctx.stroke();

    // Top movable wood/brass paddle with handle bar
    ctx.fillStyle = woodGrad;
    ctx.beginPath();
    ctx.roundRect(-80, topY - 14, 160, 16, 7);
    ctx.fill();
    ctx.stroke();

    // Mechanical piston linkage handle
    const handleY = topY - 26;
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-24, topY - 14);
    ctx.lineTo(-18, handleY);
    ctx.moveTo(24, topY - 14);
    ctx.lineTo(18, handleY);
    ctx.stroke();

    ctx.fillStyle = '#e8b95b';
    ctx.strokeStyle = '#5c3c11';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(-34, handleY - 5, 68, 10, 5);
    ctx.fill();
    ctx.stroke();

    // Brass rivets on paddles
    for (const rx of [-66, -42, 42, 66]) {
      ctx.fillStyle = '#f5d178';
      ctx.beginPath();
      ctx.arc(rx, topY - 6, 2.1, 0, Math.PI * 2);
      ctx.arc(rx, botY + 7, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center brass pressure dial gauge
    const dialY = (topY + botY) * 0.5;
    ctx.fillStyle = '#0b2236';
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, dialY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Dial arc ticks
    for (let i = 0; i <= 6; i += 1) {
      const a = Math.PI * 0.78 + (i / 6) * Math.PI * 1.44;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 13, dialY + Math.sin(a) * 13);
      ctx.lineTo(Math.cos(a) * 16.5, dialY + Math.sin(a) * 16.5);
      ctx.strokeStyle = i >= 5 ? '#f26a2e' : 'rgba(245, 209, 120, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Pressure needle
    const needleAngle = Math.PI * 0.78 + Math.min(1, this.pressure) * Math.PI * 1.44;
    ctx.beginPath();
    ctx.moveTo(0, dialY);
    ctx.lineTo(Math.cos(needleAngle) * 13.5, dialY + Math.sin(needleAngle) * 13.5);
    ctx.strokeStyle = this.pressure > 0.6 ? '#ff731d' : '#f5d178';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, dialY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#f5d178';
    ctx.fill();

    // Nameplate
    ctx.fillStyle = 'rgba(9, 24, 38, 0.88)';
    ctx.strokeStyle = this.hovered ? '#f5d178' : 'rgba(212, 161, 69, 0.65)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.roundRect(-72, 56, 144, 21, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f6ecd3';
    ctx.font = '700 10.5px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BELLOWS · SPACE / CLICK', 0, 66.5);

    ctx.restore();

    // Airflow wind streaks shooting out of nozzles
    if (this.airStreaks.length > 0) {
      ctx.save();
      for (const s of this.airStreaks) {
        const alpha = Math.max(0, 1 - s.life / s.maxLife);
        const dir = s.vx >= 0 ? 1 : -1;
        ctx.strokeStyle = `rgba(255, 226, 152, ${(alpha * s.strength * 0.78).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - dir * s.len, s.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
