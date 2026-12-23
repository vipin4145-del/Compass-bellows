/**
 * Player navigator token.
 * Moves smoothly within the chart bounds and acts as an aiming bearing marker
 * for the central azimuth compass and bellows direction.
 */

export class Player {
  constructor(x, y, { radius = 16, speed = 320 } = {}) {
    this.startX = x;
    this.startY = y;
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.speed = speed;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.movedByKeys = false;
  }

  reset(x = this.startX, y = this.startY) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.movedByKeys = false;
  }

  update(dt, input, bounds) {
    const safeDt = Math.max(0, dt);
    let moveX = 0;
    let moveY = 0;

    if (input.keys.has('ArrowLeft') || input.keys.has('KeyA')) moveX -= 1;
    if (input.keys.has('ArrowRight') || input.keys.has('KeyD')) moveX += 1;
    if (input.keys.has('ArrowUp') || input.keys.has('KeyW')) moveY -= 1;
    if (input.keys.has('ArrowDown') || input.keys.has('KeyS')) moveY += 1;

    if (moveX !== 0 || moveY !== 0) {
      this.movedByKeys = true;
      if (moveX !== 0 && moveY !== 0) {
        const inv = 1 / Math.SQRT2;
        moveX *= inv;
        moveY *= inv;
      }
      this.angle = Math.atan2(moveY, moveX);
    }

    this.vx = moveX * this.speed;
    this.vy = moveY * this.speed;

    this.x += this.vx * safeDt;
    this.y += this.vy * safeDt;

    const minX = bounds.x + this.radius + 8;
    const maxX = bounds.x + bounds.width - this.radius - 8;
    const minY = bounds.y + this.radius + 8;
    const maxY = bounds.y + bounds.height - this.radius - 8;

    this.x = Math.max(minX, Math.min(maxX, this.x));
    this.y = Math.max(minY, Math.min(maxY, this.y));
  }

  render(ctx, pressure = 0) {
    const pulse = 1 + pressure * 0.18;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(pulse, pulse);

    // Subtle brass navigator reticle ring
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(245, 209, 120, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cardinal sighting ticks
    ctx.strokeStyle = '#d4a145';
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (this.radius - 5), Math.sin(a) * (this.radius - 5));
      ctx.lineTo(Math.cos(a) * (this.radius + 4), Math.sin(a) * (this.radius + 4));
      ctx.stroke();
    }

    // Glowing brass center pip
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = pressure > 0.2 ? '#ff9d3b' : '#f5d178';
    ctx.fill();
    ctx.strokeStyle = '#3b240b';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }
}
