/**
 * Player compass token foundation.
 * Handles movement inside the cartographer chart bounds and pointer-facing needle.
 */

export class Player {
  constructor(x, y, { radius = 22, speed = 290 } = {}) {
    this.startX = x;
    this.startY = y;
    this.x = x;
    this.y = y;
    this.radius = radius;
    this.speed = speed;
    this.vx = 0;
    this.vy = 0;
    this.angle = -Math.PI / 2;
  }

  reset(x = this.startX, y = this.startY) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.angle = -Math.PI / 2;
  }

  update(dt, input, bounds) {
    const safeDt = Math.max(0, dt);
    let moveX = 0;
    let moveY = 0;

    if (input.keys.has('ArrowLeft') || input.keys.has('KeyA')) moveX -= 1;
    if (input.keys.has('ArrowRight') || input.keys.has('KeyD')) moveX += 1;
    if (input.keys.has('ArrowUp') || input.keys.has('KeyW')) moveY -= 1;
    if (input.keys.has('ArrowDown') || input.keys.has('KeyS')) moveY += 1;

    if (moveX !== 0 && moveY !== 0) {
      const inv = 1 / Math.SQRT2;
      moveX *= inv;
      moveY *= inv;
    }

    this.vx = moveX * this.speed;
    this.vy = moveY * this.speed;

    this.x += this.vx * safeDt;
    this.y += this.vy * safeDt;

    const minX = bounds.x + this.radius;
    const maxX = bounds.x + bounds.width - this.radius;
    const minY = bounds.y + this.radius;
    const maxY = bounds.y + bounds.height - this.radius;

    this.x = Math.max(minX, Math.min(maxX, this.x));
    this.y = Math.max(minY, Math.min(maxY, this.y));

    if (input.pointer.active) {
      const dx = input.pointer.x - this.x;
      const dy = input.pointer.y - this.y;
      if (dx * dx + dy * dy > 9) {
        this.angle = Math.atan2(dy, dx);
      }
    } else if (moveX !== 0 || moveY !== 0) {
      this.angle = Math.atan2(moveY, moveX);
    }
  }

  render(ctx, pressure = 0) {
    const scale = 1 + pressure * 0.14;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(scale, scale);

    // Subtle ground shadow
    ctx.beginPath();
    ctx.arc(0, 4, this.radius + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20, 14, 8, 0.28)';
    ctx.fill();

    // Outer brass bezel
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#0d2538';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#d4a145';
    ctx.stroke();

    // Inner dial ring
    ctx.beginPath();
    ctx.arc(0, 0, this.radius - 5, 0, Math.PI * 2);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(245, 209, 120, 0.75)';
    ctx.stroke();

    // Rotating compass needle
    ctx.rotate(this.angle);

    // Forge-tipped north needle
    ctx.beginPath();
    ctx.moveTo(this.radius - 4, 0);
    ctx.lineTo(-4, -5.5);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-4, 5.5);
    ctx.closePath();
    ctx.fillStyle = '#f28b30';
    ctx.fill();

    // Tail needle
    ctx.beginPath();
    ctx.moveTo(-(this.radius - 7), 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fillStyle = '#e8d5b0';
    ctx.fill();

    // Center pin
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#f5d178';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#6e4914';
    ctx.stroke();

    ctx.restore();
  }
}
