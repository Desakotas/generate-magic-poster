// index.ts
import "https://deno.land/x/dotenv@v3.2.2/load.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.44.2";
import { createCanvas, loadImage } from "https://deno.land/x/canvas@v1.4.2/mod.ts";
import { openai } from "./openai.ts";
import { encode as b64encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";
const RAW_CUTOUT_URL = "https://cutout-service-820962808352.us-east1.run.app/cutout";
const STORAGE_BASE_URL = "https://wylauehmanqusddtxlrg.supabase.co/storage/v1/object/public/posterimages/Images";
const EVENT_BACKGROUNDS = {
  newyear: `${STORAGE_BASE_URL}/background/newyear.jpg`,
  thanksgiving: `${STORAGE_BASE_URL}/background/thanksgiving.jpg`,
  valentine: `${STORAGE_BASE_URL}/background/valentine.jpg`,
  default: `${STORAGE_BASE_URL}/background/default.jpg`
};
const EVENT_TEXTS = {
  newyear: {
    title: "Happy New Year!",
    subtitle: "Wishing you joy and success!"
  },
  thanksgiving: {
    title: "Happy Thanksgiving!",
    subtitle: "Grateful for you"
  },
  valentine: {
    title: "Happy Valentine's Day!",
    subtitle: "With all my love"
  },
  default: {
    title: "Special Greetings!",
    subtitle: "Thinking of you"
  }
};
const AVAILABLE_ELEMENTS = [
  "action_dolls.png",
  "arts_crafts.png",
  "building_construction.png",
  "educational_stem.png",
  "games_puzzles.png",
  "outdoor_sports.png",
  "plush_stuffed.png",
  "pretend_play.png",
  "vehicles_remote.png"
];
function getEventType(eventName) {
  if (!eventName) return "default";
  const s = eventName.toLowerCase();
  if (s.includes("new year")) return "newyear";
  if (s.includes("thanksgiving")) return "thanksgiving";
  if (s.includes("valentine")) return "valentine";
  return "default";
}
function normalizeCutoutUrl(raw) {
  const base = (raw || "").trim().replace(/\/+$/, "");
  return /\/cutout$/.test(base) ? base : `${base}/cutout`;
}
async function cutoutImageBytes(srcUrl, size = 512) {
  const url = normalizeCutoutUrl(RAW_CUTOUT_URL);
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort("edge-timeout"), 25_000);
  let resp;
  try {
    console.log("Requesting cutout for:", srcUrl);
    resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        src: srcUrl,
        size
      }),
      signal: controller.signal
    });
  } finally{
    clearTimeout(timer);
  }
  if (!resp.ok) {
    const text = await resp.text().catch(()=>"");
    throw new Error(`cutout failed: ${resp.status} ${text}`);
  }
  const ct = resp.headers.get("content-type") || "";
  if (!/image\/png/i.test(ct)) {
    const preview = await resp.text().catch(()=>"");
    throw new Error(`cutout returned non-png: ${ct} ${preview.slice(0, 300)}`);
  }
  const bytes = new Uint8Array(await resp.arrayBuffer());
  console.log("Cutout response size:", bytes.length, "bytes");
  return bytes;
}
Deno.serve(async (req)=>{
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !supabaseKey) throw new Error("Missing required environment variables");
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: authHeader
        }
      }
    });
    const { giftName = "", eventName = "", imageUrl = "" } = await req.json();
    const prompt = `
      Available filenames: ${AVAILABLE_ELEMENTS.join(", ")}.
      Based on the gift name "${giftName}", choose exactly two filenames that best match.
      Respond with a JSON array of two strings, e.g. ["bunny.png","flower.png"].
    `.trim();
    const chatRes = await openai.chat.completions.create({
      model: "gpt-3.5-turbo",
      messages: [
        {
          role: "user",
          content: prompt
        }
      ]
    });
    let top2;
    try {
      const arr = JSON.parse(chatRes.choices[0].message.content ?? "[]");
      top2 = Array.isArray(arr) && arr.length === 2 ? arr : AVAILABLE_ELEMENTS.slice(0, 2);
    } catch  {
      top2 = AVAILABLE_ELEMENTS.slice(0, 2);
    }
    const CARD_W = 618;
    const CARD_H = 852;
    const canvas = createCanvas(CARD_W, CARD_H);
    const ctx = canvas.getContext("2d");
    const PAGE_BG = "#f5f0e8";
    const GUTTER_FILL = "#efe3d3";
    const CELL_FILL = "rgba(255, 249, 241, 1)";
    const eventType = getEventType(eventName);
    // Draw background
    try {
      const bgImg = await loadImage(EVENT_BACKGROUNDS[eventType]);
      ctx.drawImage(bgImg, 0, 0, CARD_W, CARD_H);
    } catch  {
      ctx.fillStyle = PAGE_BG;
      ctx.fillRect(0, 0, CARD_W, CARD_H);
    }
    // Draw text
    const { title, subtitle } = EVENT_TEXTS[eventType];
    const TITLE_X = 68;
    const TITLE_Y = 140;
    const SUBTITLE_OFFSET = 38;
    ctx.fillStyle = "#322";
    ctx.textAlign = "left";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = "30px serif";
    ctx.fillText(title, TITLE_X, TITLE_Y);
    ctx.font = "20px serif";
    ctx.fillText(subtitle, TITLE_X, TITLE_Y + SUBTITLE_OFFSET);
    // Define grid layout
    const H_GAP = 12;
    const V_GAP = 12;
    const PANEL_PAD = 12;
    const TOP_W1 = 172, TOP_W2 = 172, TOP_W3 = 115;
    const TOP_H = 192;
    const TOP_TOTAL_W = TOP_W1 + H_GAP + TOP_W2 + H_GAP + TOP_W3;
    const GRID_TOP_Y = TITLE_Y + SUBTITLE_OFFSET + 80;
    const GRID_LEFT_X = Math.round((CARD_W - TOP_TOTAL_W) / 2);
    const topLeft = {
      x: GRID_LEFT_X,
      y: GRID_TOP_Y,
      w: TOP_W1,
      h: TOP_H
    };
    const topMid = {
      x: GRID_LEFT_X + TOP_W1 + H_GAP,
      y: GRID_TOP_Y,
      w: TOP_W2,
      h: TOP_H
    };
    const topRight = {
      x: GRID_LEFT_X + TOP_W1 + H_GAP + TOP_W2 + H_GAP,
      y: GRID_TOP_Y,
      w: TOP_W3,
      h: TOP_H
    };
    const BOT_W1 = 251, BOT_W2 = 217.39;
    const BOT_H = 280;
    const botY = GRID_TOP_Y + TOP_H + V_GAP;
    const bottomLeft = {
      x: GRID_LEFT_X,
      y: botY,
      w: BOT_W1,
      h: BOT_H
    };
    const bottomRight = {
      x: GRID_LEFT_X + BOT_W1 + H_GAP,
      y: botY,
      w: BOT_W2,
      h: BOT_H
    };
    // Draw panel background
    const panelLeft = Math.min(topLeft.x, bottomLeft.x) - PANEL_PAD;
    const panelTop = Math.min(topLeft.y, bottomLeft.y) - PANEL_PAD;
    const panelRight = Math.max(topRight.x + topRight.w, bottomRight.x + bottomRight.w) + PANEL_PAD;
    const panelBottom = Math.max(topLeft.y + TOP_H, bottomLeft.y + BOT_H) + PANEL_PAD;
    ctx.fillStyle = GUTTER_FILL;
    ctx.fillRect(panelLeft, panelTop, panelRight - panelLeft, panelBottom - panelTop);
    // Draw cell backgrounds
    const cells = [
      topLeft,
      topMid,
      topRight,
      bottomLeft,
      bottomRight
    ];
    ctx.fillStyle = CELL_FILL;
    cells.forEach((c)=>ctx.fillRect(Math.round(c.x), Math.round(c.y), Math.round(c.w), Math.round(c.h)));
    // Draw user image with cutout
    if (imageUrl) {
      try {
        console.log("Processing user image:", imageUrl);
        const cutoutPng = await cutoutImageBytes(imageUrl, 512);
        const base64 = b64encode(cutoutPng);
        const dataUrl = `data:image/png;base64,${base64}`;
        const userImg = await loadImage(dataUrl);
        console.log("User image loaded:", userImg.width, "x", userImg.height);
        const c = bottomLeft;
        // Fill white background first to handle transparency
        ctx.save();
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(c.x, c.y, c.w, c.h);
        // Calculate aspect-preserving dimensions
        const imgAspect = userImg.width / userImg.height;
        const cellAspect = c.w / c.h;
        let drawW = c.w;
        let drawH = c.h;
        let drawX = c.x;
        let drawY = c.y;
        if (imgAspect > cellAspect) {
          // Image is wider, fit by width
          drawH = c.w / imgAspect;
          drawY = c.y + (c.h - drawH) / 2;
        } else {
          // Image is taller, fit by height
          drawW = c.h * imgAspect;
          drawX = c.x + (c.w - drawW) / 2;
        }
        // Draw with proper composite operation
        ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(userImg, drawX, drawY, drawW, drawH);
        ctx.restore();
        console.log("Image drawn at:", drawX, drawY, drawW, "x", drawH);
      } catch (e) {
        console.error("Failed to process user image:", e.message);
        // Draw error indicator
        ctx.save();
        ctx.fillStyle = "#FF6B6B";
        ctx.font = "14px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const c = bottomLeft;
        ctx.fillText("Image failed", c.x + c.w / 2, c.y + c.h / 2);
        ctx.restore();
      }
    }
    // Draw element images
    const elementBase = `${STORAGE_BASE_URL}/elements/`;
    const elementTargets = [
      topLeft,
      topMid,
      topRight,
      bottomRight
    ];
    for(let i = 0; i < elementTargets.length; i++){
      try {
        const name = top2[i % top2.length];
        const img = await loadImage(elementBase + name);
        const c = elementTargets[i];
        const padding = 20;
        const maxW = c.w - padding * 2;
        const maxH = c.h - padding * 2;
        const size = Math.min(maxW, maxH);
        const imgX = Math.round(c.x + (c.w - size) / 2);
        const imgY = Math.round(c.y + (c.h - size) / 2);
        ctx.drawImage(img, imgX, imgY, size, size);
      } catch (e) {
        console.warn("Failed to load element:", e.message);
      }
    }
    // Convert to PNG and return
    const png = canvas.toBuffer("image/png");
    const b64 = b64encode(png);
    return new Response(JSON.stringify({
      image: b64
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store"
      }
    });
  } catch (err) {
    console.error("Edge function error:", err?.message || err);
    return new Response(JSON.stringify({
      error: err?.message || "unknown"
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    });
  }
});
