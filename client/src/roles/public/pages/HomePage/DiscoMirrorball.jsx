import { useEffect, useRef } from 'react';
import './DiscoMirrorball.css';

// Seeded pseudo-random helper so mirror tiles, flecks & beams stay consistent and natural
function seeded(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

// Glamour club palette: mostly silver with soft touches of pink, violet, cyan & warm gold
const TINT_PALETTE = [
  [244, 246, 255], // pure silver
  [226, 232, 248], // cool silver
  [255, 165, 222], // soft pink
  [185, 158, 255], // soft violet
  [145, 242, 255], // soft cyan
  [255, 228, 148], // warm gold
];

const BEAM_COLORS = [
  'rgba(235, 240, 255, 0.085)',
  'rgba(255, 79, 184, 0.075)',
  'rgba(123, 77, 255, 0.085)',
  'rgba(53, 230, 255, 0.075)',
  'rgba(255, 216, 77, 0.06)',
];

// Pre-build curved latitude rows of mirror facets (fewer/narrower toward poles & edges)
function buildTiles() {
  const rows = 16;
  const tiles = [];
  const latMin = -Math.PI * 0.46;
  const latMax = Math.PI * 0.46;
  const dLat = (latMax - latMin) / rows;
  let id = 1;

  for (let r = 0; r < rows; r++) {
    const lat0 = latMin + r * dLat + dLat * 0.05;
    const lat1 = latMin + (r + 1) * dLat - dLat * 0.05;
    const latMid = (lat0 + lat1) * 0.5;
    const cols = Math.max(8, Math.round(32 * Math.cos(latMid)));
    const dLon = (Math.PI * 2) / cols;
    const rowOffset = (r % 2) * (dLon * 0.5);

    for (let c = 0; c < cols; c++) {
      const lon0 = c * dLon + rowOffset + dLon * 0.05;
      const lon1 = (c + 1) * dLon + rowOffset - dLon * 0.05;
      const lonMid = (lon0 + lon1) * 0.5;

      // Subtle per-tile tilt gives authentic facet-by-facet glinting
      const jx = (seeded(id * 3.1) - 0.5) * 0.14;
      const jy = (seeded(id * 5.7) - 0.5) * 0.14;
      const baseTone = 0.8 + seeded(id * 11.3) * 0.2;
      const colorRoll = seeded(id * 17.9);
      let tint = TINT_PALETTE[0];
      if (colorRoll > 0.82) tint = TINT_PALETTE[5]; // warm gold
      else if (colorRoll > 0.68) tint = TINT_PALETTE[4]; // cyan
      else if (colorRoll > 0.54) tint = TINT_PALETTE[2]; // pink
      else if (colorRoll > 0.40) tint = TINT_PALETTE[3]; // violet
      else if (colorRoll > 0.22) tint = TINT_PALETTE[1]; // cool silver

      const tintMix = colorRoll > 0.40 ? 0.34 + seeded(id * 23.1) * 0.22 : 0.12;
      const glintPhase = seeded(id * 29.3) * Math.PI * 2;
      const glintSpeed = 0.22 + seeded(id * 31.7) * 0.28;

      tiles.push({
        lat0,
        lat1,
        latMid,
        lon0,
        lon1,
        lonMid,
        jx,
        jy,
        baseTone,
        tint,
        tintMix,
        glintPhase,
        glintSpeed,
      });
      id++;
    }
  }
  return tiles;
}

const TILES = buildTiles();

// Pre-build drifting ambient light flecks cast by the mirrorball across the entire hero
function buildFlecks(count) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const r = seeded(i * 19.3 + 7);
    let tint = TINT_PALETTE[0];
    if (r > 0.8) tint = TINT_PALETTE[5]; // warm gold
    else if (r > 0.62) tint = TINT_PALETTE[4]; // cyan
    else if (r > 0.44) tint = TINT_PALETTE[2]; // pink
    else if (r > 0.28) tint = TINT_PALETTE[3]; // violet

    list.push({
      bandY: 0.04 + seeded(i * 13.7) * 0.92,
      baseX: seeded(i * 7.3),
      speed: 0.008 + seeded(i * 29.1) * 0.015, // slow, graceful sweep across hero
      w: 3.5 + seeded(i * 37.3) * 7.5,
      h: 2.2 + seeded(i * 41.9) * 4.2,
      angle: (seeded(i * 43.1) - 0.5) * 0.5,
      waveAmp: 0.01 + seeded(i * 53.7) * 0.025,
      waveFreq: 0.22 + seeded(i * 59.3) * 0.3,
      phase: seeded(i * 67.1) * Math.PI * 2,
      alpha: 0.12 + seeded(i * 71.9) * 0.20,
      depth: 0.35 + seeded(i * 83.3) * 0.65,
      tint,
    });
  }
  return list;
}

function projectSpherePoint(lat, lon, R, cx, cy) {
  const cosLat = Math.cos(lat);
  return {
    x: cx + R * cosLat * Math.sin(lon),
    y: cy - R * Math.sin(lat),
    z: cosLat * Math.cos(lon),
  };
}

function drawFourPointStar(ctx, x, y, size, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
  g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.32, 'rgba(255, 248, 255, 0.45)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, size, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-size * 0.9, 0);
  ctx.lineTo(size * 0.9, 0);
  ctx.moveTo(0, -size * 0.9);
  ctx.lineTo(0, size * 0.9);
  ctx.stroke();
  ctx.restore();
}

function drawMirrorballFrame(ctx, w, h, time, lx, ly) {
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.5;
  const isCompact = w < 150;
  const R = isCompact ? 42 : 54;
  const chainTopY = 0;
  const chainEndY = isCompact ? 34 : 52;
  const ballCy = chainEndY + 8 + R;

  // Very gentle pendulum sway around top ceiling anchor
  const swayAngle = Math.sin(time * 0.58) * 0.024 + lx * 0.012;
  const rotLon = time * 0.24; // ~26s full slow continuous turn

  ctx.save();
  ctx.translate(cx, chainTopY);
  ctx.rotate(swayAngle);
  ctx.translate(-cx, -chainTopY);

  // Thin metallic hanging chain (alternating front/side oval links)
  const linkStep = 5.5;
  for (let y = chainTopY; y < chainEndY; y += linkStep) {
    const idx = Math.round(y / linkStep);
    ctx.strokeStyle = idx % 2 === 0 ? 'rgba(230, 235, 255, 0.82)' : 'rgba(155, 162, 200, 0.65)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    if (idx % 2 === 0) {
      ctx.ellipse(cx, y + 3, 1.9, 3.3, 0, 0, Math.PI * 2);
    } else {
      ctx.moveTo(cx, y);
      ctx.lineTo(cx, y + 5.2);
    }
    ctx.stroke();
  }

  // Swivel ring + polished silver cap collar
  ctx.strokeStyle = '#d9dff2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, chainEndY + 2, 4.2, 0, Math.PI * 2);
  ctx.stroke();

  const capGrad = ctx.createLinearGradient(cx - 12, chainEndY + 5, cx + 12, chainEndY + 5);
  capGrad.addColorStop(0, '#4f4e74');
  capGrad.addColorStop(0.45, '#f2f4ff');
  capGrad.addColorStop(0.7, '#99a0c8');
  capGrad.addColorStop(1, '#363556');
  ctx.fillStyle = capGrad;
  ctx.beginPath();
  ctx.ellipse(cx, chainEndY + 8.5, 12, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft outer halo glow behind sphere
  const halo = ctx.createRadialGradient(cx, ballCy, R * 0.6, cx, ballCy, R * 1.48);
  halo.addColorStop(0, 'rgba(195, 185, 255, 0.24)');
  halo.addColorStop(0.45, 'rgba(255, 115, 200, 0.10)');
  halo.addColorStop(0.72, 'rgba(53, 230, 255, 0.06)');
  halo.addColorStop(1, 'rgba(11, 10, 38, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, ballCy, R * 1.48, 0, Math.PI * 2);
  ctx.fill();

  // Dark metallic core sphere (shows as crisp grout between mirror tiles)
  const core = ctx.createRadialGradient(
    cx - R * 0.34 + lx * 8,
    ballCy - R * 0.38 + ly * 6,
    R * 0.06,
    cx,
    ballCy,
    R
  );
  core.addColorStop(0, '#3a3a64');
  core.addColorStop(0.55, '#151433');
  core.addColorStop(1, '#08071a');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, ballCy, R, 0, Math.PI * 2);
  ctx.fill();

  // Club lights (subtle shift from pointer/finger movement, zero sudden jumps)
  const keyX = -0.36 + lx * 0.28;
  const keyY = 0.56 - ly * 0.2;
  const keyZ = 0.74;
  const keyLen = Math.hypot(keyX, keyY, keyZ);

  const pinkX = 0.68 - lx * 0.18;
  const pinkY = -0.18 + ly * 0.16;
  const pinkZ = 0.62;
  const pinkLen = Math.hypot(pinkX, pinkY, pinkZ);

  const cyanX = -0.72 + lx * 0.2;
  const cyanY = -0.22 - ly * 0.12;
  const cyanZ = 0.58;
  const cyanLen = Math.hypot(cyanX, cyanY, cyanZ);

  const glints = [];

  // Render curved rows of individual mirror tiles
  for (let i = 0; i < TILES.length; i++) {
    const t = TILES[i];
    const lonMid = t.lonMid + rotLon;
    const cosMid = Math.cos(lonMid);
    if (cosMid <= -0.08) continue;

    const p0 = projectSpherePoint(t.lat0, t.lon0 + rotLon, R, cx, ballCy);
    const p1 = projectSpherePoint(t.lat0, t.lon1 + rotLon, R, cx, ballCy);
    const p2 = projectSpherePoint(t.lat1, t.lon1 + rotLon, R, cx, ballCy);
    const p3 = projectSpherePoint(t.lat1, t.lon0 + rotLon, R, cx, ballCy);

    const avgZ = (p0.z + p1.z + p2.z + p3.z) * 0.25;
    if (avgZ <= 0.02) continue;

    // Normal vector with slight facet wobble
    const cosLat = Math.cos(t.latMid);
    const nx = cosLat * Math.sin(lonMid) + t.jx;
    const ny = Math.sin(t.latMid) + t.jy;
    const nz = cosLat * cosMid;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const nnx = nx / nLen;
    const nny = ny / nLen;
    const nnz = nz / nLen;

    // Directional lighting (specular + diffuse)
    const dotKey = Math.max(0, (nnx * keyX + nny * keyY + nnz * keyZ) / keyLen);
    const dotPink = Math.max(0, (nnx * pinkX + nny * pinkY + nnz * pinkZ) / pinkLen);
    const dotCyan = Math.max(0, (nnx * cyanX + nny * cyanY + nnz * cyanZ) / cyanLen);

    const specKey = Math.pow(dotKey, 10);
    const specPink = Math.pow(dotPink, 6);
    const specCyan = Math.pow(dotCyan, 6);

    // Smooth, natural glint pulse as facets catch the club spotlights
    const softWave = 0.5 + 0.5 * Math.sin(time * t.glintSpeed + t.glintPhase);
    const glint = Math.pow(dotKey, 4) * Math.pow(softWave, 7) * 0.9;

    // Depth limb darkening so the ball clearly reads as a 3D sphere
    const limb = Math.pow(Math.min(1, avgZ), 0.72);
    const ambient = 0.14 + dotKey * 0.52;

    let rr = (210 * ambient + t.tint[0] * t.tintMix * 0.55) * t.baseTone;
    let gg = (216 * ambient + t.tint[1] * t.tintMix * 0.55) * t.baseTone;
    let bb = (238 * ambient + t.tint[2] * t.tintMix * 0.55) * t.baseTone;

    // Add coloured club reflections + silver specular highlights
    rr += specKey * 255 + specPink * 225 + specCyan * 75 + glint * 245;
    gg += specKey * 252 + specPink * 68 + specCyan * 210 + glint * 242;
    bb += specKey * 255 + specPink * 165 + specCyan * 235 + glint * 255;

    rr = Math.min(255, Math.round(rr * limb));
    gg = Math.min(255, Math.round(gg * limb));
    bb = Math.min(255, Math.round(bb * limb));

    ctx.fillStyle = `rgb(${rr}, ${gg}, ${bb})`;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fill();

    // Collect top soft glint positions for gentle star-flares
    if ((specKey > 0.55 || glint > 0.6) && avgZ > 0.35 && glints.length < 5) {
      glints.push({
        x: (p0.x + p1.x + p2.x + p3.x) * 0.25,
        y: (p0.y + p1.y + p2.y + p3.y) * 0.25,
        strength: Math.min(1, specKey * 0.8 + glint * 0.7),
      });
    }
  }

  // Subtle rim reflection & spherical shading glaze for authentic glass depth
  const glaze = ctx.createRadialGradient(
    cx - R * 0.3,
    ballCy - R * 0.32,
    R * 0.08,
    cx,
    ballCy,
    R
  );
  glaze.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  glaze.addColorStop(0.55, 'rgba(123, 77, 255, 0.02)');
  glaze.addColorStop(0.88, 'rgba(8, 7, 26, 0.28)');
  glaze.addColorStop(1, 'rgba(5, 4, 18, 0.52)');
  ctx.fillStyle = glaze;
  ctx.beginPath();
  ctx.arc(cx, ballCy, R, 0, Math.PI * 2);
  ctx.fill();

  // Gentle rim light kissing the top edge
  ctx.strokeStyle = 'rgba(220, 232, 255, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, ballCy, R - 0.6, Math.PI * 1.12, Math.PI * 1.88);
  ctx.stroke();

  // Draw soft glints over the sphere
  for (let i = 0; i < glints.length; i++) {
    const g = glints[i];
    drawFourPointStar(ctx, g.x, g.y, 7 + g.strength * 9, g.strength * 0.72);
  }

  ctx.restore();
}

function drawBeamsFrame(ctx, w, h, time, lx, ly) {
  ctx.clearRect(0, 0, w, h);
  const originX = w * 0.5;
  const originY = w < 560 ? 84 : 114;
  const len = Math.max(w, h) * 1.15;

  const angles = [-1.05, -0.52, -0.05, 0.48, 0.98];
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (let i = 0; i < angles.length; i++) {
    const sway = Math.sin(time * (0.14 + i * 0.03) + i * 1.7) * 0.075;
    const shift = lx * 0.06 + ly * 0.025;
    const a = Math.PI * 0.5 + angles[i] + sway + shift;
    const spread = 0.085 + (i % 2) * 0.03;

    const x1 = originX + Math.cos(a - spread) * len;
    const y1 = originY + Math.sin(a - spread) * len;
    const x2 = originX + Math.cos(a + spread) * len;
    const y2 = originY + Math.sin(a + spread) * len;

    const grad = ctx.createLinearGradient(
      originX,
      originY,
      originX + Math.cos(a) * len * 0.85,
      originY + Math.sin(a) * len * 0.85
    );
    grad.addColorStop(0, BEAM_COLORS[i]);
    grad.addColorStop(0.55, BEAM_COLORS[i].replace(/0\.0\d+/, '0.03'));
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawFlecksFrame(ctx, w, h, time, lx, ly, flecks) {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (let i = 0; i < flecks.length; i++) {
    const f = flecks[i];
    // Continuous horizontal drift wrapping smoothly around edges
    const prog = (f.baseX + time * f.speed + lx * 0.035 * f.depth + 2) % 1.16;
    const x = (prog - 0.08) * w;
    const y = (f.bandY + Math.sin(time * f.waveFreq + f.phase) * f.waveAmp + ly * 0.025 * f.depth) * h;

    // Gentle breathing opacity (no fast flashing)
    const breathe = 0.55 + 0.45 * Math.sin(time * (0.35 + f.depth * 0.25) + f.phase * 1.4);
    const alpha = f.alpha * breathe;

    // Fade gently near outer left/right edges
    const edgeFade = Math.min(1, Math.max(0, Math.min(x / 70, (w - x) / 70)));
    const finalAlpha = alpha * edgeFade;
    if (finalAlpha < 0.02) continue;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(f.angle);

    const [r, g, b] = f.tint;
    const rad = Math.max(f.w, f.h) * 1.5;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
    grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${finalAlpha.toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${(finalAlpha * 0.42).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

    ctx.fillStyle = grad;
    ctx.scale(1, f.h / f.w);
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Glamorous, natural 3D hanging mirrorball + faint background beams + drifting flecks.
 * Uses GPU-light 2D canvas projection; pauses when off screen or tab hidden;
 * renders a crisp still frame when prefers-reduced-motion is enabled.
 */
export function useHeroDiscoCanvas({ heroRef, ballCanvasRef, beamsCanvasRef, flecksCanvasRef, tabVisible }) {
  const pointerTarget = useRef({ x: 0, y: 0 });
  const pointerSmooth = useRef({ x: 0, y: 0 });

  function setPointerNormalized(nx, ny) {
    pointerTarget.current.x = Math.max(-1, Math.min(1, nx));
    pointerTarget.current.y = Math.max(-1, Math.min(1, ny));
  }

  useEffect(() => {
    const heroEl = heroRef.current;
    const ballCanvas = ballCanvasRef.current;
    const beamsCanvas = beamsCanvasRef.current;
    const flecksCanvas = flecksCanvasRef.current;
    if (!heroEl || !ballCanvas || !beamsCanvas || !flecksCanvas) return undefined;

    const ballCtx = ballCanvas.getContext('2d');
    const beamsCtx = beamsCanvas.getContext('2d');
    const flecksCtx = flecksCanvas.getContext('2d');
    if (!ballCtx || !beamsCtx || !flecksCtx) return undefined;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    let inView = true;
    let rafId = 0;
    let lastTs = 0;
    let simTime = 4.2; // pleasant initial glint composition

    let ballW = 180;
    let ballH = 196;
    let stageW = heroEl.clientWidth || window.innerWidth;
    let stageH = heroEl.clientHeight || 680;
    let flecks = buildFlecks(stageW < 600 ? 44 : 80);

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      stageW = heroEl.clientWidth || window.innerWidth;
      stageH = heroEl.clientHeight || 680;
      const compact = stageW < 560;

      ballW = compact ? 132 : 180;
      ballH = compact ? 152 : 204;
      ballCanvas.width = Math.round(ballW * dpr);
      ballCanvas.height = Math.round(ballH * dpr);
      ballCanvas.style.width = `${ballW}px`;
      ballCanvas.style.height = `${ballH}px`;
      ballCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      beamsCanvas.width = Math.round(stageW * dpr);
      beamsCanvas.height = Math.round(stageH * dpr);
      beamsCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      flecksCanvas.width = Math.round(stageW * dpr);
      flecksCanvas.height = Math.round(stageH * dpr);
      flecksCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      flecks = buildFlecks(stageW < 600 ? 44 : 80);
    }

    function renderFrame() {
      const { x, y } = pointerSmooth.current;
      drawBeamsFrame(beamsCtx, stageW, stageH, simTime, x, y);
      drawMirrorballFrame(ballCtx, ballW, ballH, simTime, x, y);
      drawFlecksFrame(flecksCtx, stageW, stageH, simTime, x, y, flecks);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    }

    function tick(ts) {
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      simTime += dt;

      // Subtle damped light shift following mouse or finger drag (no sudden spins)
      const lerp = 1 - Math.exp(-dt * 3.5);
      pointerSmooth.current.x += (pointerTarget.current.x - pointerSmooth.current.x) * lerp;
      pointerSmooth.current.y += (pointerTarget.current.y - pointerSmooth.current.y) * lerp;

      renderFrame();
      rafId = window.requestAnimationFrame(tick);
    }

    function syncRunning() {
      if (reducedMotion || !inView || !tabVisible) {
        stopLoop();
        renderFrame();
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    }

    resize();
    renderFrame();

    const ro = new ResizeObserver(() => {
      resize();
      renderFrame();
    });
    ro.observe(heroEl);

    const io = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        syncRunning();
      },
      { threshold: 0.01 }
    );
    io.observe(heroEl);

    const handleMotionChange = (e) => {
      reducedMotion = e.matches;
      syncRunning();
    };
    reducedMotionQuery.addEventListener('change', handleMotionChange);

    syncRunning();

    return () => {
      stopLoop();
      ro.disconnect();
      io.disconnect();
      reducedMotionQuery.removeEventListener('change', handleMotionChange);
    };
  }, [heroRef, ballCanvasRef, beamsCanvasRef, flecksCanvasRef, tabVisible]);

  return { setPointerNormalized };
}
