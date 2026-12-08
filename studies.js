// Small live drawings on each order ticket, inked in the ticket's own palette.
// Each runs only while it is on screen, and holds a finished frame for reduced motion.
(() => {
  const paused = () => document.body.classList.contains("motion-paused");
  const INK = "#2b1f18",
    SOFT = "#7a6250",
    RUST = "#a2421d",
    PAPER = "#eadabb";
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16),
      pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, t));
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  }
  function rng(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  // Shared harness: sizing for device pixels, visibility, frame loop.
  function study(figure, make) {
    const canvas = figure.querySelector("canvas"),
      ctx = canvas.getContext("2d"),
      readout = figure.querySelector("[data-readout]");
    const s = { canvas, ctx, w: 0, h: 0, readout, visible: false };
    const api = make(s);
    let raf = 0,
      last = 0;
    function size() {
      const r = canvas.getBoundingClientRect(),
        dpr = Math.min(devicePixelRatio || 1, 2);
      if (!r.width) return;
      s.w = r.width;
      s.h = r.height;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      api.resize?.();
      if (paused()) api.settle?.();
      api.draw(0);
    }
    function frame(now) {
      raf = 0;
      if (!s.visible || document.hidden || paused()) return;
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      api.step(dt);
      api.draw(dt);
      if (s.visible && !paused() && !document.hidden) raf = requestAnimationFrame(frame);
    }
    s.start = () => {
      if (paused()) {
        api.settle?.();
        api.draw(0);
        return;
      }
      if (!raf && s.visible && !document.hidden) {
        last = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    new ResizeObserver(size).observe(canvas);
    new IntersectionObserver(([e]) => {
      s.visible = e.isIntersecting;
      s.start();
    }).observe(canvas);
    document.addEventListener("visibilitychange", s.start);
    document.addEventListener("portfolio-motion", s.start);
    size();
  }

  // ---------------------------------------------------------------------------
  // 1. Neural cellular automata: a heart grows from one seed cell, and regrows
  //    wherever it's erased. (A hand-written growth rule, drawn to look like
  //    the trained model's behaviour.)
  function cells(s) {
    const COLS = 64,
      ROWS = 36,
      N = COLS * ROWS;
    const target = new Float32Array(N),
      tone = new Array(N),
      alive = new Float32Array(N),
      next = new Float32Array(N);
    const random = rng(17);
    const cx = COLS / 2,
      cy = ROWS / 2,
      seed = Math.round(cy) * COLS + Math.round(cx);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const u = (x - cx) / 12.4;
        const v = (cy - y) / 11.2;
        const boundary = (u*u + v*v - 1)**3 - u*u*v**3;
        if (boundary > 0) continue;
        const i = y * COLS + x;
        target[i] = 1;
        tone[i] = mixHex("#69988e", "#e9f6c7", clamp(.45 + .23*v - .14*u + .39*(random()-.5)));
      }
    }
    let steps = 0,
      acc = 0,
      idle = 0,
      dragging = false;
    alive.set(target);

    function grow() {
      steps++;
      let complete = true;
      for (let i = 0; i < N; i++) {
        const x = i % COLS,
          y = (i / COLS) | 0;
        let n = 0;
        if (x > 0) n = Math.max(n, alive[i - 1]);
        if (x < COLS - 1) n = Math.max(n, alive[i + 1]);
        if (y > 0) n = Math.max(n, alive[i - COLS]);
        if (y < ROWS - 1) n = Math.max(n, alive[i + COLS]);
        const a = alive[i];
        if (target[i]) {
          // Stochastic updates, like the model's random cell firing.
          next[i] = n > 0.45 && Math.random() < 0.5 ? Math.min(1, a + 0.34) : a;
          if (next[i] < 0.99) complete = false;
        } else {
          // A faint halo of over-growth that the rule keeps pruning back.
          next[i] = n > 0.8 && Math.random() < 0.025 ? 0.35 : a * 0.8;
        }
      }
      alive.set(next);
      if (!alive.some((a, i) => target[i] && a > 0.45)) alive[seed] = 1;
      return complete;
    }
    function erase(px, py, r) {
      for (let i = 0; i < N; i++) {
        const x = i % COLS,
          y = (i / COLS) | 0;
        if ((x - px) ** 2 + (y - py) ** 2 < r * r) alive[i] = 0;
      }
      idle = 0;
    }
    function toCell(e) {
      const r = s.canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * COLS, ((e.clientY - r.top) / r.height) * ROWS];
    }
    s.canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      s.canvas.setPointerCapture(e.pointerId);
      erase(...toCell(e), 4.2);
      s.start();
    });
    s.canvas.addEventListener("pointermove", (e) => dragging && erase(...toCell(e), 4.2));
    s.canvas.addEventListener("keydown", (e) => {
      if (e.code !== "Space" && e.key !== "Enter") return;
      e.preventDefault();
      erase(cx + 3, cy + 1, 4.2);
      s.start();
    });
    const stop = () => (dragging = false);
    s.canvas.addEventListener("pointerup", stop);
    s.canvas.addEventListener("pointercancel", stop);

    return {
      settle() {
        for (let i = 0; i < N; i++) alive[i] = target[i];
        s.readout.textContent = "grown from one seed";
      },
      step(dt) {
        acc += dt;
        let complete = false;
        while (acc > 1 / 18) {
          acc -= 1 / 18;
          complete = grow();
        }
        idle += dt;
        // Left alone once it has grown, it takes damage on its own and heals.
        if (complete && idle > 2.6 && !dragging) {
          const a = random() * Math.PI * 2;
          erase(cx + Math.cos(a) * 7, cy + Math.sin(a) * 9, 5 + random() * 3);
        }
        s.readout.textContent = `step ${String(steps).padStart(4, "0")}${complete ? " · stable" : " · growing"}`;
      },
      draw() {
        const { ctx, w, h } = s;
        ctx.clearRect(0, 0, w, h);
        const cw = w / COLS,
          ch = h / ROWS,
          gap = Math.max(0.6, cw * 0.12);
        ctx.fillStyle = "#c2e3cd32";
        for (let y = 0; y < ROWS; y++)
          for (let x = 0; x < COLS; x++) ctx.fillRect(x * cw + cw / 2 - 0.5, y * ch + ch / 2 - 0.5, 1, 1);
        for (let i = 0; i < N; i++) {
          const a = alive[i];
          if (a < 0.02) continue;
          const x = i % COLS,
            y = (i / COLS) | 0;
          ctx.globalAlpha = Math.min(1, a);
          ctx.fillStyle = target[i] ? tone[i] : RUST;
          ctx.fillRect(x * cw + gap / 2, y * ch + gap / 2, cw - gap, ch - gap);
        }
        ctx.globalAlpha = 1;
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 2. Delta Lake layout: the same records, laid out three ways. A query for one
  //    value range only has to open the files whose min/max overlap it.
  function delta(s) {
    const R = 192,
      random = rng(5);
    const values = Array.from({ length: R }, () => random());
    const order = values.map((_, i) => i);
    const shuffled = [...order].sort(() => random() - 0.5);
    const sorted = [...order].sort((a, b) => values[a] - values[b]);
    const LO = 0.58,
      HI = 0.71;
    // [files across, files down, records across a file, records down a file, assignment]
    const layouts = [
      { name: "small files", cols: 12, rows: 4, rx: 2, ry: 2, seq: order },
      { name: "after OPTIMIZE", cols: 6, rows: 2, rx: 4, ry: 4, seq: shuffled },
      { name: "after Z-ORDER", cols: 6, rows: 2, rx: 4, ry: 4, seq: sorted },
    ];
    let geo = [],
      phase = 0,
      t = 0;
    const HOLD = 3.6,
      MOVE = 1.3;
    const pos = values.map(() => ({ x: 0, y: 0 }));

    function build() {
      const padX = s.w * 0.06,
        top = s.h * 0.2,
        bottom = s.h * 0.08,
        gutter = Math.max(4, s.w * 0.012);
      geo = layouts.map((L) => {
        const fw = (s.w - padX * 2 - gutter * (L.cols - 1)) / L.cols,
          fh = (s.h - top - bottom - gutter * (L.rows - 1)) / L.rows;
        const per = L.rx * L.ry,
          files = [],
          at = new Array(R);
        for (let f = 0; f < L.cols * L.rows; f++) {
          const fx = padX + (f % L.cols) * (fw + gutter),
            fy = top + Math.floor(f / L.cols) * (fh + gutter);
          const members = L.seq.slice(f * per, f * per + per);
          const vs = members.map((m) => values[m]);
          const min = Math.min(...vs),
            max = Math.max(...vs);
          files.push({ x: fx, y: fy, w: fw, h: fh, read: max >= LO && min <= HI });
          members.forEach((m, k) => {
            at[m] = {
              x: fx + ((k % L.rx) + 0.5) * (fw / L.rx),
              y: fy + (Math.floor(k / L.rx) + 0.5) * (fh / L.ry),
            };
          });
        }
        return { files, at, read: files.filter((f) => f.read).length };
      });
    }

    return {
      resize: build,
      settle() {
        phase = 2;
        t = MOVE + 1;
      },
      step(dt) {
        t += dt;
        if (t > MOVE + HOLD) {
          t = 0;
          phase = (phase + 1) % layouts.length;
        }
      },
      draw() {
        const { ctx, w, h } = s;
        if (!geo.length) build();
        ctx.clearRect(0, 0, w, h);
        const prev = geo[(phase + layouts.length - 1) % layouts.length],
          cur = geo[phase];
        const m = ease(clamp(t / MOVE)),
          settled = t >= MOVE;
        // Files: outline the previous layout fading out, the new one fading in.
        const scan = clamp((t - MOVE) / 0.9);
        ctx.lineWidth = 1;
        for (const [g, alpha, live] of [
          [prev, 1 - m, false],
          [cur, m, true],
        ]) {
          if (alpha < 0.01) continue;
          g.files.forEach((f, i) => {
            const lit = live && settled && f.read && i / g.files.length <= scan + 0.001;
            ctx.globalAlpha = alpha;
            ctx.setLineDash(lit ? [] : [3, 3]);
            ctx.strokeStyle = lit ? RUST : "#2b1f1840";
            ctx.fillStyle = lit ? "#a2421d14" : "#f4e8d080";
            ctx.fillRect(f.x, f.y, f.w, f.h);
            ctx.strokeRect(f.x + 0.5, f.y + 0.5, f.w - 1, f.h - 1);
          });
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        // Records travel between layouts.
        const r = Math.max(1.4, Math.min(cur.files[0].w / 9, s.h / 60));
        values.forEach((v, i) => {
          const a = prev.at[i],
            b = cur.at[i];
          const lift = Math.sin(m * Math.PI) * (6 + (i % 7));
          pos[i].x = lerp(a.x, b.x, m);
          pos[i].y = lerp(a.y, b.y, m) - lift;
          const hit = v >= LO && v <= HI;
          ctx.fillStyle = hit ? RUST : mixHex("#cfae82", "#3a2116", v);
          ctx.beginPath();
          ctx.arc(pos[i].x, pos[i].y, hit ? r * 1.15 : r, 0, Math.PI * 2);
          ctx.fill();
        });
        // Header: the query and the value scale.
        const fs = Math.max(9, Math.min(12, w / 38));
        ctx.font = `${fs}px Plex, monospace`;
        ctx.textBaseline = "middle";
        ctx.fillStyle = INK;
        ctx.fillText("WHERE value BETWEEN .58 AND .71", w * 0.06, h * 0.09);
        const sx = w * 0.62,
          sw = w * 0.32,
          sy = h * 0.09;
        const grad = ctx.createLinearGradient(sx, 0, sx + sw, 0);
        grad.addColorStop(0, "#cfae82");
        grad.addColorStop(1, "#3a2116");
        ctx.fillStyle = grad;
        ctx.fillRect(sx, sy - 2, sw, 4);
        ctx.fillStyle = RUST;
        ctx.fillRect(sx + sw * LO, sy - 5, sw * (HI - LO), 10);
        if (settled) {
          const total = cur.files.length,
            shown = Math.round(scan * cur.read);
          s.readout.textContent = `${layouts[phase].name} · files opened ${shown} / ${total}`;
        } else s.readout.textContent = `rewriting files…`;
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 3. Bug triage: reports stream in from three trackers, an agent fuses
  //    duplicates, and a ranked queue says what to fix next.
  function triage(s) {
    const sources = ["JIRA", "GITHUB", "BUGZILLA"];
    const issues = [
      { label: "login crash", w: 5 },
      { label: "export times out", w: 4 },
      { label: "null in parser", w: 3 },
      { label: "stale cache", w: 2 },
      { label: "typo in docs", w: 1 },
    ];
    const tones = ["#7a2f17", "#a2421d", "#b8743f", "#8a6a4e", "#bfa686"];
    const random = rng(41);
    let tickets = [],
      queue = [],
      spawn = 0,
      seen = 0,
      pulse = 0,
      flash = null;

    function pick() {
      const total = issues.reduce((a, b) => a + b.w, 0);
      let r = random() * total;
      return issues.findIndex((it) => (r -= it.w) < 0);
    }
    function reset() {
      tickets = [];
      queue = [];
      seen = 0;
    }
    function arrive(kind) {
      seen++;
      pulse = 1;
      const row = queue.find((q) => q.kind === kind);
      if (row) {
        row.count++;
        flash = { kind, t: 1 };
      } else queue.push({ kind, count: 1, y: queue.length, appear: 0 });
      queue.sort((a, b) => b.count - a.count || a.kind - b.kind);
    }
    // Open mid-shift, so the queue already has something in it.
    for (let i = 0; i < 7; i++) arrive(pick());
    queue.forEach((q, i) => ((q.y = i), (q.appear = 1)));
    pulse = 0;
    flash = null;
    function layout() {
      const { w, h } = s;
      return {
        srcX: w * 0.04,
        srcY: sources.map((_, i) => h * (0.28 + i * 0.27)),
        node: { x: w * 0.47, y: h * 0.55 },
        qx: w * 0.6,
        qy: h * 0.2,
        rowH: h * 0.145,
      };
    }

    return {
      settle() {
        reset();
        for (let i = 0; i < 26; i++) arrive(pick());
        flash = null;
        queue.forEach((q, i) => ((q.y = i), (q.appear = 1)));
      },
      step(dt) {
        spawn -= dt;
        if (spawn <= 0) {
          spawn = 0.32 + random() * 0.38;
          tickets.push({ src: Math.floor(random() * 3), kind: pick(), t: 0, lane: random() - 0.5 });
        }
        tickets.forEach((k) => (k.t += dt / 1.9));
        tickets = tickets.filter((k) => {
          if (k.t < 1) return true;
          arrive(k.kind);
          return false;
        });
        queue.forEach((q, i) => {
          q.y += (i - q.y) * Math.min(1, dt * 7);
          q.appear = Math.min(1, q.appear + dt * 2.5);
        });
        pulse = Math.max(0, pulse - dt * 2.2);
        if (flash) flash.t -= dt * 1.4;
        if (flash && flash.t <= 0) flash = null;
        if (seen > 46) reset();
      },
      draw() {
        const { ctx, w, h } = s;
        const L = layout();
        ctx.clearRect(0, 0, w, h);
        const fs = Math.max(8.5, Math.min(11.5, w / 42));
        ctx.font = `${fs}px Plex, monospace`;
        ctx.textBaseline = "middle";
        // Channels from each tracker into the agent.
        ctx.lineWidth = 1;
        L.srcY.forEach((y, i) => {
          ctx.strokeStyle = "#2b1f1826";
          ctx.beginPath();
          ctx.moveTo(L.srcX, y + fs);
          ctx.bezierCurveTo(w * 0.27, y + fs, w * 0.3, L.node.y, L.node.x, L.node.y);
          ctx.stroke();
          ctx.fillStyle = SOFT;
          ctx.fillText(sources[i], L.srcX, y - fs * 0.2);
        });
        // Tickets in flight.
        tickets.forEach((k) => {
          const y0 = L.srcY[k.src] + fs,
            e = k.t;
          const u = 1 - e;
          const x = u * u * u * L.srcX + 3 * u * u * e * (w * 0.27) + 3 * u * e * e * (w * 0.3) + e * e * e * L.node.x;
          const y = u * u * u * y0 + 3 * u * u * e * y0 + 3 * u * e * e * L.node.y + e * e * e * L.node.y + k.lane * 4 * u;
          const tw = Math.max(9, w * 0.026),
            th = tw * 0.62;
          ctx.globalAlpha = clamp(k.t * 6) * clamp((1 - k.t) * 8);
          ctx.fillStyle = "#f7efde";
          ctx.fillRect(x - tw / 2, y - th / 2, tw, th);
          ctx.fillStyle = tones[k.kind];
          ctx.fillRect(x - tw / 2, y - th / 2, tw * 0.3, th);
          ctx.strokeStyle = "#2b1f1840";
          ctx.strokeRect(x - tw / 2 + 0.5, y - th / 2 + 0.5, tw - 1, th - 1);
        });
        ctx.globalAlpha = 1;
        // The agent.
        const nr = Math.max(9, w * 0.028);
        ctx.strokeStyle = RUST;
        ctx.globalAlpha = 0.35 * pulse;
        ctx.beginPath();
        ctx.arc(L.node.x, L.node.y, nr + 10 * (1 - pulse), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(L.node.x, L.node.y, nr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f4e8d0";
        ctx.textAlign = "center";
        ctx.fillText("AI", L.node.x, L.node.y + 0.5);
        ctx.textAlign = "left";
        // Out to the ranked queue.
        ctx.strokeStyle = "#2b1f1840";
        ctx.beginPath();
        ctx.moveTo(L.node.x + nr, L.node.y);
        ctx.lineTo(L.qx - w * 0.02, L.node.y);
        ctx.stroke();
        ctx.fillStyle = SOFT;
        ctx.fillText("FIX NEXT", L.qx, L.qy - L.rowH * 0.55);
        const max = Math.max(1, ...queue.map((q) => q.count)),
          barW = w * 0.36;
        queue.forEach((q) => {
          const y = L.qy + q.y * L.rowH + L.rowH * 0.3;
          const hot = flash && flash.kind === q.kind ? flash.t : 0;
          ctx.globalAlpha = q.appear;
          ctx.fillStyle = INK;
          ctx.fillText(issues[q.kind].label, L.qx, y - fs * 0.45);
          ctx.fillStyle = "#2b1f1814";
          ctx.fillRect(L.qx, y + fs * 0.35, barW, 3);
          ctx.fillStyle = tones[q.kind];
          ctx.fillRect(L.qx, y + fs * 0.35, barW * (q.count / max) * q.appear, 3);
          ctx.textAlign = "right";
          ctx.fillStyle = hot ? mixHex("#5d4838", "#a2421d", hot) : SOFT;
          ctx.fillText((hot > 0 ? "merged " : "") + "×" + q.count, L.qx + barW, y - fs * 0.45);
          ctx.textAlign = "left";
        });
        ctx.globalAlpha = 1;
        const unique = queue.length;
        s.readout.textContent = `${seen} reports in · ${unique} unique · ${seen - unique} duplicates merged`;
      },
    };
  }

  const kinds = { cells, delta, triage };
  const begin = () =>
    document.querySelectorAll(".study[data-study]").forEach((figure) => {
      const make = kinds[figure.dataset.study];
      if (make) study(figure, make);
    });
  // Canvas text uses the page's mono face; wait for it so labels don't jump.
  Promise.race([
    document.fonts?.load("11px Plex") ?? Promise.resolve(),
    new Promise((r) => setTimeout(r, 1500)),
  ])
    .catch(() => {})
    .then(begin);
})();
