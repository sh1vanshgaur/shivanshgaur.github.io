// Daily Grind: real coffee footage, one clip per chapter, set in a plate beside
// the copy. The film opens full-screen, settles into its frame as the work
// begins, and opens out again for the last word. Scroll dissolves from clip to
// clip between sections; the footage runs in slow motion at rest and picks up
// as you scroll; and the page around the plate takes its light from the frame.
(() => {
  const body = document.body,
    root = document.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const phone = matchMedia("(max-width: 720px)");
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const $ = (id) => document.getElementById(id);
  const chapters = [
    { id: "top", num: "I.", name: "The order" },
    { id: "roast", num: "II.", name: "The roast" },
    { id: "grind", num: "III.", name: "The grind" },
    { id: "extract", num: "IV.", name: "The extraction" },
    { id: "about", num: "V.", name: "The first sip" },
  ];
  // A slow camera on each shot: scale and vertical drift (% of the frame) across
  // its time on screen. x shifts the subject clear of the copy, and only applies
  // while the shot fills the screen.
  const moves = [
    { from: [1.03, -0.5], to: [1.09, 0.5] },
    { from: [1.05, 1], to: [1.13, -1.5] },
    { from: [1.05, 0], to: [1.12, -1.5], flip: true },
    { from: [1.03, 1], to: [1.09, -1] },
    { from: [1.04, -1.5], to: [1.16, -1], x: 7 },
  ];
  const stageEl = document.querySelector(".stage");
  const slot = document.querySelector(".plate-slot");
  const backdrop = document.querySelector(".stage-backdrop");
  const ambient = document.querySelector(".ambient");
  const shots = [...document.querySelectorAll(".shot")];
  const segments = [...document.querySelectorAll(".reel-track a")];
  const inners = [...document.querySelectorAll(".chapter-inner")];
  const caption = document.querySelector(".caption");
  const shade = document.querySelector(".stage-shade");
  const header = document.querySelector(".site-header");
  const timecode = $("timecode");
  const LAST = chapters.length - 1,
    END = LAST + 0.7; // the contact section, where the film opens out again
  const FADE = 0.9; // seconds each clip takes to dissolve back into its first frame

  let anchors = [],
    progress = 0,
    active = -1,
    raf = 0,
    last = 0,
    idle = 0,
    frame = 0,
    captionTimer = 0,
    headerY = scrollY,
    scrolled = 0,
    speed = 0,
    rate = 1,
    bleed = 1,
    plate = { x: 0, y: 0, w: 1, h: 1 },
    view = { w: 1, h: 1 },
    box = { x: 0, y: 0, w: 1, h: 1 },
    boxKey = "";

  // ---------- Footage ----------
  const reels = shots.map((shot, i) => {
    const video = shot.querySelector("video");
    const base = video.dataset.src;
    // The first frame doubles as the backdrop the clip dissolves into at its loop point.
    shot.style.backgroundImage = `url(${base}.webp)`;
    video.muted = true;
    const reel = { shot, video, base, src: base + ".mp4", move: moves[i], loaded: false, on: false, opacity: 0, o: 1, still: null };
    video.addEventListener("ended", () => {
      video.currentTime = 0;
      if (playing(reel)) video.play().catch(() => {});
    });
    return reel;
  });
  const canPlay = () => !motion.matches && !saveData && !document.hidden;
  const playing = (r) => r.on && canPlay();

  function runFootage() {
    reels.forEach((r, i) => {
      // Fetch a clip once it's within reach, so only the nearby ones load.
      if (!r.loaded && canPlay() && Math.abs(progress - i) < 1.3) {
        r.loaded = true;
        r.video.preload = "auto";
        r.video.src = r.src;
      }
      const v = r.video;
      if (r.loaded) {
        if (playing(r) && v.paused) v.play().catch(() => {});
        else if (!playing(r) && !v.paused) v.pause();
      }
      if (!r.on || !r.loaded) return;
      // Dissolve into the first frame as the clip runs out, then restart on that same frame.
      const left = v.duration ? v.duration - v.currentTime : FADE;
      const o = v.seeking || v.readyState < 2 ? 0 : Math.min(1, left / FADE);
      if (Math.abs(o - r.o) > 0.004 || (o === 0) !== (r.o === 0)) v.style.opacity = (r.o = o).toFixed(3);
      if (Math.abs(v.playbackRate - rate) > 0.04) v.playbackRate = rate;
    });
    const v = reels[active] && reels[active].video;
    const t = v && v.currentTime ? v.currentTime : 0;
    const text = `00:${String(Math.floor(t)).padStart(2, "0")}:${String(Math.floor((t % 1) * 24)).padStart(2, "0")}`;
    if (timecode.textContent !== text) timecode.textContent = text;
  }

  // The room's light: whatever is on screen, drawn tiny, blurred up by CSS.
  const glow = ambient.getContext("2d", { alpha: false });
  ambient.width = 24;
  ambient.height = 14;
  function light(force) {
    if (!force && frame % 4) return;
    glow.globalAlpha = 1;
    glow.fillStyle = "#120c09";
    glow.fillRect(0, 0, 24, 14);
    reels.forEach((r) => {
      if (!r.on) return;
      if (!r.still) {
        r.still = new Image();
        r.still.onload = () => light(true);
        r.still.src = r.base + ".webp";
      }
      if (r.still.complete && r.still.naturalWidth) {
        glow.globalAlpha = r.opacity;
        glow.drawImage(r.still, 0, 0, 24, 14);
      }
      if (r.loaded && r.video.readyState >= 2 && r.o > 0) {
        glow.globalAlpha = r.opacity * r.o;
        glow.drawImage(r.video, 0, 0, 24, 14);
      }
    });
  }

  // ---------- Scroll mapping ----------
  // Scroll positions where each chapter's copy comes to rest: centred beside the
  // plate, or on phones, just below the band.
  function focusY(i) {
    if (i === 0) return 0;
    const r = document.querySelector(`#${chapters[i].id} .chapter-inner`).getBoundingClientRect();
    const rest = phone.matches ? plate.y + plate.h + 28 : innerHeight / 2 - r.height / 2;
    return Math.max(0, r.top + scrollY - rest);
  }
  function measure() {
    const r = slot.getBoundingClientRect();
    plate = { x: r.left, y: r.top, w: r.width, h: r.height };
    view = { w: root.clientWidth, h: innerHeight };
    anchors = chapters.map((_, i) => ({ y: focusY(i), p: i }));
    anchors.push({ y: root.scrollHeight - innerHeight, p: END });
    for (let i = 1; i < anchors.length; i++)
      anchors[i].y = Math.max(anchors[i].y, anchors[i - 1].y + 1);
    boxKey = "";
  }
  // Smootherstep between anchors: the shot holds while its section is read
  // and moves on in the gaps between sections.
  function progressAt(y) {
    if (y <= anchors[0].y) return 0;
    for (let i = 1; i < anchors.length; i++) {
      const a = anchors[i - 1],
        b = anchors[i];
      if (y <= b.y) {
        const f = (y - a.y) / (b.y - a.y);
        if (motion.matches) return f < 0.5 ? a.p : b.p;
        return a.p + (b.p - a.p) * f * f * f * (f * (f * 6 - 15) + 10);
      }
    }
    return END;
  }

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const smooth = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

  // Full screen for the opening and the close, a framed plate for the work between.
  function placeStage() {
    bleed = Math.max(1 - smooth(0.01, 0.36, progress), smooth(LAST + 0.08, END - 0.04, progress));
    const k = 1 - bleed;
    box = {
      x: plate.x * k,
      y: plate.y * k,
      w: plate.w + (view.w - plate.w) * bleed,
      h: plate.h + (view.h - plate.h) * bleed,
    };
    const key = `${box.x.toFixed(1)} ${box.y.toFixed(1)} ${box.w.toFixed(1)} ${box.h.toFixed(1)}`;
    if (key === boxKey) return;
    boxKey = key;
    const s = stageEl.style;
    s.left = box.x + "px";
    s.top = box.y + "px";
    s.width = box.w + "px";
    s.height = box.h + "px";
    s.borderRadius = (3 * k).toFixed(2) + "px";
    s.setProperty("--framed", k.toFixed(3));
    backdrop.style.opacity = k.toFixed(3);
  }

  function frameShots() {
    const still = motion.matches;
    reels.forEach((r, i) => {
      // Each shot dissolves in over the one before it.
      const opacity = i === 0 ? 1 : smooth(i - 0.72, i - 0.28, progress);
      const covered = i < LAST && progress >= i + 0.72;
      r.on = opacity > 0 && !covered;
      r.opacity = opacity;
      r.shot.style.opacity = opacity.toFixed(3);
      r.shot.style.visibility = r.on ? "visible" : "hidden";
      if (!r.on) return;
      const m = r.move;
      const u = still ? 0.5 : clamp01((progress - i + 0.72) / (i === LAST ? 1.42 : 1.44));
      const s = m.from[0] + (m.to[0] - m.from[0]) * u;
      const y = m.from[1] + (m.to[1] - m.from[1]) * u;
      const x = phone.matches ? 0 : (m.x || 0) * bleed;
      r.shot.style.transform = `translate3d(${x.toFixed(3)}%, ${y.toFixed(3)}%, 0) scale(${(m.flip ? -s : s).toFixed(4)}, ${s.toFixed(4)})`;
    });
  }

  function paint() {
    frame++;
    const index = Math.max(0, Math.min(LAST, Math.round(progress)));
    if (index !== active) {
      active = index;
      body.dataset.act = String(index);
      const c = chapters[index];
      // Cross-fade the caption rather than snapping it.
      clearTimeout(captionTimer);
      caption.classList.add("is-changing");
      captionTimer = setTimeout(() => {
        $("caption-num").textContent = c.num;
        $("caption-name").textContent = c.name;
        caption.classList.remove("is-changing");
      }, 260);
      segments.forEach((el, i) =>
        i === index ? el.setAttribute("aria-current", "step") : el.removeAttribute("aria-current"),
      );
    }
    segments.forEach((el, i) => {
      const f = i === LAST ? clamp01(progress - i + 1) : clamp01(progress - i + 0.5);
      el.style.setProperty("--fill", (f * 100).toFixed(2) + "%");
    });
    placeStage();
    frameShots();
    runFootage();
    light(motion.matches);
    stage();
  }

  // Copy steps aside as it leaves the top of the screen, and the shade over the
  // footage is there only while copy sits on it (when it fills the screen).
  // Reads before writes.
  function stage() {
    const vh = innerHeight;
    const rects = inners.map((el) => el.getBoundingClientRect());
    caption.classList.toggle("is-done", rects.at(-1).top < vh * 0.55);
    const exits = rects.map((r) => clamp01((r.bottom - vh * 0.1) / (vh * 0.32)));
    shade.style.opacity = bleed.toFixed(3);
    if (motion.matches) return;
    inners.forEach((el, i) => el.style.setProperty("--exit", exits[i].toFixed(3)));
  }

  function tick(now) {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
    last = now;
    const target = progressAt(scrollY);
    const settling = Math.abs(target - progress) > 0.0004;
    if (motion.matches) progress = target;
    else progress += (target - progress) * (1 - Math.exp(-dt * 5));
    // Scrolling winds the footage forward; at rest it eases back to slow motion.
    speed += (scrolled / dt - speed) * (1 - Math.exp(-dt * 4));
    scrolled = 0;
    rate = 1 + Math.min(1.6, speed / 1100);
    // At rest only the footage moves, so half the frame rate is plenty here.
    idle = settling || rate > 1.05 ? 0 : idle + 1;
    if (idle < 2 || idle % 2 === 0) paint();
    if (canPlay() || settling) schedule();
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function wake() {
    if (!raf) last = 0;
    schedule();
  }

  // In-page links land where a chapter's copy is centred.
  const targets = { top: 0, roast: 1, work: 1, grind: 2, extract: 3, about: 4 };
  document.addEventListener("click", (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey) return;
    const id = link.getAttribute("href").slice(1);
    const dest = document.getElementById(id);
    if (!dest) return;
    e.preventDefault();
    measure();
    const top = id in targets ? anchors[targets[id]].y : dest.getBoundingClientRect().top + scrollY;
    scrollTo({ top, behavior: motion.matches ? "instant" : "smooth" });
    const heading = dest.querySelector("h1, h2:not(.sr-only), h3") || dest;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    history.replaceState(null, "", id === "top" ? location.pathname : "#" + id);
  });

  // Section copy rises in as it arrives.
  inners.forEach((inner) =>
    inner.querySelectorAll(".reveal, .lines").forEach((el, i) => {
      el.style.setProperty("--i", i);
      el.querySelectorAll(".line > span").forEach((line, l) => line.style.setProperty("--l", l));
    }),
  );
  const reveal = new IntersectionObserver(
    (entries) =>
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          reveal.unobserve(entry.target);
        }
      }),
    { rootMargin: "0px 0px -12% 0px" },
  );
  document.querySelectorAll(".chapter").forEach((el) => reveal.observe(el));

  // Grain for the page and fibre for the paper, drawn once.
  function noiseTile(size, paint) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d"),
      img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) paint(img.data, i);
    ctx.putImageData(img, 0, 0);
    return `url(${c.toDataURL("image/png")})`;
  }
  root.style.setProperty(
    "--grain",
    noiseTile(220, (d, i) => {
      const v = Math.random();
      const light = v > 0.5;
      d[i] = d[i + 1] = d[i + 2] = light ? 255 : 0;
      d[i + 3] = Math.abs(v - 0.5) * (light ? 46 : 70);
    }),
  );
  root.style.setProperty(
    "--paper-grain",
    noiseTile(180, (d, i) => {
      const v = Math.random();
      d[i] = 92;
      d[i + 1] = 70;
      d[i + 2] = 48;
      d[i + 3] = v > 0.985 ? 60 : v * 16;
    }),
  );

  let lastY = scrollY;
  addEventListener(
    "scroll",
    () => {
      const y = scrollY;
      scrolled += Math.abs(y - lastY);
      lastY = y;
      if (Math.abs(y - headerY) > 6) {
        header.classList.toggle("is-tucked", y > headerY && y > innerHeight * 0.4);
        headerY = y;
      }
      wake();
    },
    { passive: true },
  );
  const remeasure = () => {
    measure();
    paint();
    wake();
  };
  addEventListener("resize", remeasure);
  new ResizeObserver(remeasure).observe(document.querySelector("main"));
  document.addEventListener("visibilitychange", () => {
    runFootage();
    if (!document.hidden) wake();
  });
  motion.addEventListener("change", () => {
    inners.forEach((el) => el.style.removeProperty("--exit"));
    runFootage();
    wake();
  });

  measure();
  progress = progressAt(scrollY);
  paint();
  wake();
})();
