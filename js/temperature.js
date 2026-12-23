/**
 * Forge temperature system foundation.
 * Tracks normalized thermal level (0..100), ambient cooling, and bellows heat input.
 */

export class TemperatureSystem {
  constructor({
    min = 0,
    max = 100,
    initial = 35,
    coolRate = 5.5,
  } = {}) {
    this.min = min;
    this.max = max;
    this.initial = initial;
    this.coolRate = coolRate;
    this.value = initial;
  }

  get normalized() {
    const span = this.max - this.min;
    if (span <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, (this.value - this.min) / span));
  }

  addHeat(amount) {
    this.value = Math.max(this.min, Math.min(this.max, this.value + amount));
    return this.value;
  }

  update(dt) {
    const safeDt = Math.max(0, dt);
    this.value = Math.max(this.min, this.value - this.coolRate * safeDt);
  }

  reset() {
    this.value = this.initial;
  }

  isColdOut() {
    return this.value <= this.min;
  }

  isOverheated() {
    return this.value >= this.max;
  }

  render(ctx, width, height) {
    const barWidth = 220;
    const barHeight = 10;
    const x = width * 0.5 - barWidth * 0.5;
    const y = height - 46;
    const ratio = this.normalized;

    ctx.save();

    // Brass backing plate
    ctx.fillStyle = 'rgba(10, 29, 46, 0.82)';
    ctx.strokeStyle = 'rgba(212, 161, 69, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 10, y - 8, barWidth + 20, barHeight + 16, 8);
    ctx.fill();
    ctx.stroke();

    // Inner track
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(x, y, barWidth, barHeight, 5);
    ctx.fill();

    // Forge gradient fill
    if (ratio > 0) {
      const fillWidth = Math.max(6, barWidth * ratio);
      const grad = ctx.createLinearGradient(x, y, x + barWidth, y);
      grad.addColorStop(0, '#3c8dbc');
      grad.addColorStop(0.45, '#d4a145');
      grad.addColorStop(0.78, '#f28b30');
      grad.addColorStop(1, '#d94e1f');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, fillWidth, barHeight, 5);
      ctx.fill();
    }

    ctx.restore();
  }
}
