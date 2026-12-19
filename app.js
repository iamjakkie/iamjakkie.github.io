(() => {
  const cv = document.getElementById('scope');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const el = (id) => document.getElementById(id);
  const rTracks = el('r-tracks'), rCells = el('r-cells');
  const rResidual = el('r-residual'), rRate = el('r-rate');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const HEX_SIZE = 28;
  const HEX_H = HEX_SIZE * 2;
  const HEX_W = Math.sqrt(3) * HEX_SIZE;
  const COLS = Math.ceil(W / HEX_W) + 2;
  const ROWS = Math.ceil(H / (HEX_H * 0.75)) + 2;

  let paused = reduce;
  let last = performance.now();
  let showGrid = true, showObs = true, showTracks = true;

  const cells = new Map();
  const tracks = [];
  const observations = [];
  let obsCount = 0, obsWindow = [];

  function hexKey(col, row) { return `${col},${row}`; }

  function hexCenter(col, row) {
    const x = col * HEX_W + (row % 2 === 1 ? HEX_W / 2 : 0);
    const y = row * HEX_H * 0.75;
    return [x - HEX_W, y - HEX_H * 0.5];
  }

  function pixelToHex(px, py) {
    const approxRow = Math.round((py + HEX_H * 0.5) / (HEX_H * 0.75));
    const offset = approxRow % 2 === 1 ? HEX_W / 2 : 0;
    const approxCol = Math.round((px + HEX_W - offset) / HEX_W);
    return [approxCol, approxRow];
  }

  function drawHex(cx, cy, size, fill, stroke) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 3 * i - Math.PI / 6;
      const x = cx + size * Math.cos(angle);
      const y = cy + size * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  class Track {
    constructor() {
      this.x = Math.random() * W;
      this.y = Math.random() * H;
      this.vx = (Math.random() - 0.5) * 60;
      this.vy = (Math.random() - 0.5) * 60;
      this.history = [];
      this.rawHistory = [];
      this.age = 0;
      this.maxAge = 8 + Math.random() * 12;
      this.lastObs = 0;
      this.obsInterval = 0.08 + Math.random() * 0.12;
    }

    update(dt) {
      if (paused) return;
      this.age += dt;

      this.vx += (Math.random() - 0.5) * 40 * dt;
      this.vy += (Math.random() - 0.5) * 40 * dt;
      const speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
      if (speed > 80) {
        this.vx = (this.vx / speed) * 80;
        this.vy = (this.vy / speed) * 80;
      }

      this.x += this.vx * dt;
      this.y += this.vy * dt;

      if (this.x < 0) { this.x = 0; this.vx = Math.abs(this.vx); }
      if (this.x > W) { this.x = W; this.vx = -Math.abs(this.vx); }
      if (this.y < 0) { this.y = 0; this.vy = Math.abs(this.vy); }
      if (this.y > H) { this.y = H; this.vy = -Math.abs(this.vy); }

      this.history.push({ x: this.x, y: this.y, t: performance.now() });
      if (this.history.length > 60) this.history.shift();

      this.lastObs += dt;
      if (this.lastObs >= this.obsInterval) {
        this.lastObs = 0;
        const noise = 12 + Math.random() * 8;
        const rawX = this.x + (Math.random() - 0.5) * noise * 2;
        const rawY = this.y + (Math.random() - 0.5) * noise * 2;
        this.rawHistory.push({ x: rawX, y: rawY, t: performance.now() });
        observations.push({ x: rawX, y: rawY, t: performance.now(), fade: 1 });
        obsCount++;

        const [col, row] = pixelToHex(rawX, rawY);
        const key = hexKey(col, row);
        cells.set(key, (cells.get(key) || 0) + 1);
      }
      if (this.rawHistory.length > 30) this.rawHistory.shift();

      return this.age < this.maxAge;
    }

    residual() {
      if (this.rawHistory.length === 0) return 0;
      const last = this.rawHistory[this.rawHistory.length - 1];
      const dx = last.x - this.x;
      const dy = last.y - this.y;
      return Math.sqrt(dx * dx + dy * dy);
    }

    draw() {
      if (showTracks && this.history.length > 1) {
        ctx.beginPath();
        ctx.moveTo(this.history[0].x, this.history[0].y);
        for (let i = 1; i < this.history.length; i++) {
          ctx.lineTo(this.history[i].x, this.history[i].y);
        }
        ctx.strokeStyle = '#ff7a45';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(this.x, this.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#ff7a45';
        ctx.fill();
      }

      if (showObs && this.rawHistory.length > 1) {
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.moveTo(this.rawHistory[0].x, this.rawHistory[0].y);
        for (let i = 1; i < this.rawHistory.length; i++) {
          ctx.lineTo(this.rawHistory[i].x, this.rawHistory[i].y);
        }
        ctx.strokeStyle = 'rgba(239, 236, 228, 0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  function spawnTrack() {
    if (tracks.length < 6) {
      tracks.push(new Track());
    }
  }

  function decayCells(dt) {
    for (const [key, val] of cells) {
      const newVal = val * Math.exp(-0.3 * dt);
      if (newVal < 0.01) cells.delete(key);
      else cells.set(key, newVal);
    }
  }

  function drawGrid() {
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const [cx, cy] = hexCenter(col, row);
        if (cx < -HEX_SIZE || cx > W + HEX_SIZE || cy < -HEX_SIZE || cy > H + HEX_SIZE) continue;

        const key = hexKey(col, row);
        const intensity = cells.get(key) || 0;

        if (intensity > 0) {
          const alpha = Math.min(0.6, intensity * 0.08);
          drawHex(cx, cy, HEX_SIZE - 1, `rgba(232, 72, 12, ${alpha})`, null);
        }

        if (showGrid) {
          drawHex(cx, cy, HEX_SIZE - 1, null, 'rgba(239, 236, 228, 0.12)');
        }
      }
    }
  }

  function drawObservations(dt) {
    if (!showObs) return;
    for (let i = observations.length - 1; i >= 0; i--) {
      const obs = observations[i];
      obs.fade -= dt * 0.8;
      if (obs.fade <= 0) {
        observations.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 236, 228, ${obs.fade * 0.6})`;
      ctx.fill();
    }
  }

  function updateReadouts() {
    rTracks.textContent = tracks.length;

    let activeCells = 0;
    for (const val of cells.values()) {
      if (val > 0.1) activeCells++;
    }
    rCells.textContent = activeCells;

    let totalResidual = 0;
    for (const t of tracks) {
      totalResidual += t.residual();
    }
    const meanResidual = tracks.length > 0 ? totalResidual / tracks.length : 0;
    rResidual.textContent = `${meanResidual.toFixed(1)} m`;

    const now = performance.now();
    obsWindow = obsWindow.filter(t => now - t < 1000);
    const rate = obsWindow.length;
    rRate.textContent = `${rate} obs/s`;
    rRate.className = rate > 20 ? 'ok' : rate > 5 ? 'warn' : '';
  }

  function step(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;

    ctx.fillStyle = '#0f1113';
    ctx.fillRect(0, 0, W, H);

    if (!paused) {
      decayCells(dt);

      if (Math.random() < dt * 0.5 && tracks.length < 6) {
        spawnTrack();
      }

      for (let i = tracks.length - 1; i >= 0; i--) {
        if (!tracks[i].update(dt)) {
          tracks.splice(i, 1);
        }
      }

      const beforeObs = obsCount;
      for (const t of tracks) { /* observations added in update */ }
      const newObs = obsCount - beforeObs;
      for (let i = 0; i < newObs; i++) {
        obsWindow.push(now);
      }
    }

    drawGrid();
    drawObservations(dt);

    for (const t of tracks) {
      t.draw();
    }

    updateReadouts();
    requestAnimationFrame(step);
  }

  el('tog-grid').addEventListener('change', (e) => { showGrid = e.target.checked; });
  el('tog-obs').addEventListener('change', (e) => { showObs = e.target.checked; });
  el('tog-tracks').addEventListener('change', (e) => { showTracks = e.target.checked; });

  const pauseBtn = el('pause');
  function syncPause() {
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
    pauseBtn.setAttribute('aria-pressed', String(paused));
  }
  pauseBtn.addEventListener('click', () => { paused = !paused; syncPause(); });

  el('reset').addEventListener('click', () => {
    tracks.length = 0;
    observations.length = 0;
    cells.clear();
    obsCount = 0;
    obsWindow = [];
    if (paused) { paused = false; syncPause(); }
    for (let i = 0; i < 3; i++) spawnTrack();
  });

  if (reduce) {
    for (let i = 0; i < 3; i++) spawnTrack();
    for (let j = 0; j < 100; j++) {
      for (const t of tracks) t.update(0.05);
    }
  } else {
    for (let i = 0; i < 3; i++) spawnTrack();
  }

  syncPause();
  requestAnimationFrame((t) => { last = t; step(t); });
})();
