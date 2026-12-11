/**
 * Draws shareable cards on a canvas in the browser (Phase 14).
 * Only what the caller passes is drawn; callers pass public fields only.
 */
import QRCode from "qrcode";

export const CARD_W = 1080;
export const CARD_H = 1350;

const C = {
  dusk: "#2a1c12",
  ground: "#f7efe3",
  sand: "#ecd3ae",
  dune: "#e0bd8c",
  dune2: "#c98f5c",
  terracotta: "#b8461f",
  teal: "#0f6767",
  muted: "#6e5a48",
  white: "#ffffff",
};

export type PersonCardData = {
  kind: "person";
  name: string;
  branch: string | null;
  chips: string[];
  verified: boolean;
  photo: HTMLImageElement | null;
  url: string;
  code: string | null;
};

export type BoardCardData = {
  kind: "board";
  name: string;
  type: string;
  monogram: string;
  blurb: string | null;
  url: string;
  code: string | null;
};

function fontVar(name: string, fallback: string) {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Load an image for drawing. Resolves null if it can't be used on a canvas. */
export function loadImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawScene(ctx: CanvasRenderingContext2D) {
  const sky = ctx.createLinearGradient(0, 0, 0, CARD_H);
  sky.addColorStop(0, "#3b2614");
  sky.addColorStop(0.45, "#b8461f");
  sky.addColorStop(0.75, "#ecd3ae");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // Sun low over the dunes.
  ctx.fillStyle = "rgba(247, 239, 227, 0.85)";
  ctx.beginPath();
  ctx.arc(820, 900, 120, 0, Math.PI * 2);
  ctx.fill();
  // Two dune ridges.
  const dune = (y: number, color: string, amp: number, phase: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, CARD_H);
    ctx.lineTo(0, y);
    for (let x = 0; x <= CARD_W; x += 20) ctx.lineTo(x, y + Math.sin(x / 210 + phase) * amp);
    ctx.lineTo(CARD_W, CARD_H);
    ctx.closePath();
    ctx.fill();
  };
  dune(960, C.dune2, 36, 0.6);
  dune(1060, C.dune, 28, 2.1);
}

/** The luggage tag body, with its punched hole and string. Returns the content box. */
function drawTag(ctx: CanvasRenderingContext2D) {
  const x = 90;
  const y = 120;
  const w = CARD_W - 180;
  const h = 1110;
  // String.
  ctx.strokeStyle = C.ground;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(CARD_W / 2, 0);
  ctx.bezierCurveTo(CARD_W / 2 - 60, 60, CARD_W / 2 + 40, 110, CARD_W / 2, 170);
  ctx.stroke();
  // Card with clipped top corners, like a tag.
  ctx.save();
  ctx.shadowColor = "rgba(42, 28, 18, 0.35)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = C.ground;
  ctx.beginPath();
  ctx.moveTo(x + 110, y);
  ctx.lineTo(x + w - 110, y);
  ctx.lineTo(x + w, y + 110);
  ctx.lineTo(x + w, y + h - 28);
  ctx.quadraticCurveTo(x + w, y + h, x + w - 28, y + h);
  ctx.lineTo(x + 28, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - 28);
  ctx.lineTo(x, y + 110);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Eyelet.
  ctx.fillStyle = C.sand;
  ctx.beginPath();
  ctx.arc(CARD_W / 2, y + 60, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3b2614";
  ctx.beginPath();
  ctx.arc(CARD_W / 2, y + 60, 16, 0, Math.PI * 2);
  ctx.fill();
  return { x: x + 70, y: y + 130, w: w - 140, bottom: y + h };
}

async function drawQr(ctx: CanvasRenderingContext2D, url: string, x: number, y: number, size: number) {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const cell = Math.floor(size / n);
  const off = Math.floor((size - cell * n) / 2);
  ctx.fillStyle = C.white;
  roundRect(ctx, x - 18, y - 18, size + 36, size + 36, 20);
  ctx.fill();
  ctx.fillStyle = C.dusk;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.data[r * n + c]) ctx.fillRect(x + off + c * cell, y + off + r * cell, cell, cell);
    }
  }
}

function drawFooter(ctx: CanvasRenderingContext2D, box: { x: number; w: number; bottom: number }, data: { kind: string; url: string; code: string | null }, body: string, display: string, qrCaption: string) {
  const qrSize = 300;
  const qy = box.bottom - qrSize - 90;
  // Perforation line above the stub.
  ctx.strokeStyle = C.dune;
  ctx.setLineDash([14, 12]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(box.x - 70, qy - 60);
  ctx.lineTo(box.x + box.w + 70, qy - 60);
  ctx.stroke();
  ctx.setLineDash([]);
  return drawQr(ctx, data.url, box.x, qy, qrSize).then(() => {
    const tx = box.x + qrSize + 60;
    const tw = box.w - qrSize - 60;
    ctx.fillStyle = C.muted;
    ctx.font = `400 30px ${body}`;
    let ty = qy + 30;
    for (const l of wrap(ctx, qrCaption, tw, 4)) {
      ctx.fillText(l, tx, ty);
      ty += 42;
    }
    if (data.code) {
      ty += 20;
      ctx.fillStyle = C.terracotta;
      ctx.font = `700 26px ${body}`;
      ctx.fillText(data.kind === "board" ? "Join code" : "Live code", tx, ty);
      ctx.font = `700 64px ${display}`;
      ctx.fillText(data.code.replace(/(\d{3})(\d{3})/, "$1 $2"), tx, ty + 70);
    }
    ctx.fillStyle = C.teal;
    ctx.font = `700 30px ${display}`;
    ctx.fillText("BITStag", tx, qy + qrSize + 4);
  });
}

export async function drawCard(canvas: HTMLCanvasElement, data: PersonCardData | BoardCardData) {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  if (typeof document !== "undefined" && document.fonts) await document.fonts.ready;
  const display = fontVar("--font-display", "sans-serif");
  const body = fontVar("--font-body", "sans-serif");
  ctx.textBaseline = "alphabetic";
  drawScene(ctx);
  const box = drawTag(ctx);

  // Portrait or monogram.
  const size = 220;
  const px = box.x;
  const py = box.y + 20;
  ctx.save();
  roundRect(ctx, px, py, size, size, data.kind === "person" ? size / 2 : 36);
  ctx.clip();
  if (data.kind === "person" && data.photo) {
    const img = data.photo;
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, px, py, size, size);
  } else {
    ctx.fillStyle = data.kind === "person" ? C.sand : C.teal;
    ctx.fillRect(px, py, size, size);
    ctx.fillStyle = data.kind === "person" ? C.terracotta : C.white;
    ctx.font = `700 96px ${display}`;
    ctx.textAlign = "center";
    const mono =
      data.kind === "person"
        ? data.name
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() ?? "")
            .join("")
        : data.monogram;
    ctx.fillText(mono, px + size / 2, py + size / 2 + 34);
    ctx.textAlign = "left";
  }
  ctx.restore();

  // Name and lines beside / below the portrait.
  const tx = px + size + 44;
  const tw = box.w - size - 44;
  ctx.fillStyle = C.terracotta;
  ctx.font = `700 28px ${body}`;
  ctx.fillText(data.kind === "person" ? (data.verified ? "BITS Pilani, verified student" : "BITS Pilani") : data.type, tx, py + 44);
  ctx.fillStyle = C.dusk;
  ctx.font = `700 68px ${display}`;
  let ny = py + 120;
  for (const l of wrap(ctx, data.name, tw, 2)) {
    ctx.fillText(l, tx, ny);
    ny += 74;
  }

  let y = py + size + 80;
  if (data.kind === "person") {
    if (data.branch) {
      ctx.fillStyle = C.muted;
      ctx.font = `400 36px ${body}`;
      for (const l of wrap(ctx, data.branch, box.w, 2)) {
        ctx.fillText(l, box.x, y);
        y += 48;
      }
      y += 16;
    }
    if (data.chips.length) {
      ctx.fillStyle = C.dusk;
      ctx.font = `700 28px ${body}`;
      ctx.fillText("Open to", box.x, y);
      y += 24;
      ctx.font = `400 28px ${body}`;
      let cx = box.x;
      let rows = 0;
      for (const chip of data.chips) {
        const w = ctx.measureText(chip).width + 44;
        if (cx + w > box.x + box.w) {
          cx = box.x;
          y += 66;
          rows += 1;
          if (rows === 2) break;
        }
        ctx.fillStyle = C.sand;
        roundRect(ctx, cx, y, w, 52, 26);
        ctx.fill();
        ctx.fillStyle = C.dusk;
        ctx.fillText(chip, cx + 22, y + 36);
        cx += w + 14;
      }
    }
  } else if (data.blurb) {
    ctx.fillStyle = C.muted;
    ctx.font = `400 34px ${body}`;
    for (const l of wrap(ctx, data.blurb, box.w, 4)) {
      ctx.fillText(l, box.x, y);
      y += 48;
    }
  }

  const caption =
    data.kind === "person"
      ? data.code
        ? "Scan to open my BITStag. The code below links us until I refresh it."
        : "Scan to open my BITStag. Ask me for my code to link."
      : data.code
        ? "Scan to open this board on BITStag and join with the code below."
        : "Scan to follow this board on BITStag.";
  await drawFooter(ctx, box, data, body, display, caption);
}

/** The card as a PNG file, or null if the browser refuses (for example a tainted canvas). */
export function cardFile(canvas: HTMLCanvasElement, filename: string): Promise<File | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b ? new File([b], filename, { type: "image/png" }) : null), "image/png");
    } catch {
      resolve(null);
    }
  });
}

export type RecapCardData = {
  year: number;
  links: number;
  branches: number;
  hostels: number;
  intros: number;
  topTag: string | null;
};

/** The year-in-links image: counts only, never other people's names. */
export async function drawRecapCard(canvas: HTMLCanvasElement, r: RecapCardData) {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  if (typeof document !== "undefined" && document.fonts) await document.fonts.ready;
  const display = fontVar("--font-display", "sans-serif");
  const body = fontVar("--font-body", "sans-serif");
  drawScene(ctx);
  const box = drawTag(ctx);
  ctx.fillStyle = C.terracotta;
  ctx.font = `700 30px ${body}`;
  ctx.fillText(`My year in links, ${r.year - 1}–${String(r.year).slice(2)}`, box.x, box.y + 20);
  ctx.fillStyle = C.dusk;
  ctx.font = `700 200px ${display}`;
  ctx.fillText(String(r.links), box.x - 8, box.y + 230);
  ctx.font = `700 52px ${display}`;
  ctx.fillText(r.links === 1 ? "new link" : "new links", box.x, box.y + 300);

  const tiles: [string, string][] = [
    [String(r.branches), r.branches === 1 ? "branch reached" : "branches reached"],
    [String(r.hostels), r.hostels === 1 ? "bhawan reached" : "bhawans reached"],
    [String(r.intros), r.intros === 1 ? "introduction" : "introductions"],
  ];
  const tw = (box.w - 40) / 3;
  tiles.forEach(([n, label], i) => {
    const x = box.x + i * (tw + 20);
    const y = box.y + 360;
    ctx.fillStyle = C.sand;
    roundRect(ctx, x, y, tw, 220, 24);
    ctx.fill();
    ctx.fillStyle = C.teal;
    ctx.font = `700 96px ${display}`;
    ctx.fillText(n, x + 24, y + 110);
    ctx.fillStyle = C.dusk;
    ctx.font = `400 28px ${body}`;
    wrap(ctx, label, tw - 48, 2).forEach((l, j) => ctx.fillText(l, x + 24, y + 160 + j * 34));
  });

  if (r.topTag) {
    ctx.fillStyle = C.muted;
    ctx.font = `400 36px ${body}`;
    ctx.fillText("Where I met most people:", box.x, box.y + 680);
    ctx.fillStyle = C.terracotta;
    ctx.font = `700 64px ${display}`;
    ctx.fillText(r.topTag, box.x, box.y + 760);
  }
  ctx.fillStyle = C.teal;
  ctx.font = `700 40px ${display}`;
  ctx.fillText("BITStag", box.x, box.bottom - 70);
}
