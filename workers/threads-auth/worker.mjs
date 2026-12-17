import queue from "./queue.json";
import { ThreadsReplies } from "./replies.mjs";
export { ThreadsReplies };

const API = "https://graph.threads.net/v1.0";
// Owner 5 Dec: resume rewritten personal-blog queue; preserve comment handling.
const POST_QUEUE_PAUSED = false;

async function threads(env, path, method = "GET") {
  const response = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${env.THREADS_ACCESS_TOKEN}` },
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(`Threads HTTP ${response.status}, code ${data.error?.code ?? "unknown"}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

const INSTAGRAM_API = "https://graph.facebook.com/v24.0";

async function instagramRequest(token, path, body) {
  const response = await fetch(INSTAGRAM_API + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}` },
    body,
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json();
  if (!response.ok) {
    const code = Number.isInteger(data.error?.code) ? data.error.code : "unknown";
    const error = new Error(`Instagram HTTP ${response.status}, code ${code}`);
    error.metaStatus = response.status;
    error.metaCode = code;
    throw error;
  }
  return data;
}

async function assignedInstagramAccount(token) {
  const accounts = await instagramRequest(token, "/me/assigned_instagram_accounts?fields=id,username&limit=100");
  const account = accounts.data?.find(item => item.username?.toLowerCase() === "cheerfultima");
  return /^\d+$/.test(String(account?.id)) ? String(account.id) : null;
}

async function createInstagramCarousel(token, accountId, reel) {
  const url = `/${accountId}/media`;
  const children = await Promise.all(reel.imageUrls.map(async imageUrl => {
    const child = await instagramRequest(token, url, new URLSearchParams({
      image_url: imageUrl, is_carousel_item: "true",
    }));
    const childId = String(child.id);
    if (!/^\d+$/.test(childId)) throw new Error("Instagram returned no carousel slide ID");
    return childId;
  }));
  return instagramRequest(token, url, new URLSearchParams({
    media_type: "CAROUSEL", children: children.join(","), caption: reel.caption, is_ai_generated: "true",
  }));
}

async function publishReel(storage, env, reel) {
  const token = env.INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!token) return Response.json({ state: "missing_token" }, { status: 503 });

  const key = `reel:${reel.id}`;
  let receipt = await storage.get(key);
  const isCarousel = Array.isArray(reel.imageUrls);
  const canRetryCreation = current => isCarousel && current?.state === "creating" &&
    Date.now() - current.createdAt >= 10 * 60 * 1000 && current.createAttempts < 3;
  if (receipt && ["creating", "published", "failed"].includes(receipt.state) && !canRetryCreation(receipt)) {
    return Response.json(receipt);
  }

  if (!receipt || canRetryCreation(receipt)) {
    const accountId = await assignedInstagramAccount(token);
    if (!accountId) {
      return Response.json({ state: "account_mismatch" }, { status: 409 });
    }
    const claimed = await storage.transaction(async txn => {
      const current = await txn.get(key);
      if (current && !canRetryCreation(current)) return false;
      await txn.put(key, { state: "creating", createdAt: Date.now(), createAttempts: (current?.createAttempts ?? 0) + 1 });
      return true;
    });
    if (!claimed) return Response.json({ state: "already_claimed" });

    const form = new URLSearchParams(reel.imageUrl
      ? { image_url: reel.imageUrl, caption: reel.caption }
      : { media_type: "REELS", video_url: reel.videoUrl, caption: reel.caption });
    let container;
    try {
      container = isCarousel ? await createInstagramCarousel(token, accountId, reel)
        : await instagramRequest(token, `/${accountId}/media`, form);
    } catch (error) {
      if (isCarousel) {
        await storage.transaction(async txn => {
          const current = await txn.get(key);
          if (current?.state === "creating") {
            await txn.put(key, { ...current, metaCode: error.metaCode ?? null });
          }
        });
      }
      throw error;
    }
    if (!/^\d+$/.test(String(container.id))) throw new Error("Instagram returned no container ID");
    receipt = { state: "processing", containerId: String(container.id), accountId };
    await storage.put(key, receipt);
  }

  const details = await instagramRequest(token, `/${receipt.containerId}?fields=status_code`);
  if (receipt.state === "publishing" && details.status_code === "PUBLISHED") {
    const recent = await instagramRequest(token, `/${receipt.accountId}/media?fields=id,caption,media_type,media_product_type,permalink&limit=25`);
    const match = recent.data?.find(media => media.caption === reel.caption &&
      (isCarousel ? media.media_type === "CAROUSEL_ALBUM" : reel.imageUrl || media.media_product_type === "REELS"));
    if (!match) return Response.json(receipt);
    const published = { state: "published", id: String(match.id), permalink: match.permalink };
    await storage.put(key, published);
    return Response.json(published);
  }
  if (["ERROR", "EXPIRED"].includes(details.status_code)) {
    receipt.state = "failed";
    await storage.put(key, receipt);
    return Response.json(receipt);
  }
  if (details.status_code !== "FINISHED") return Response.json(receipt);

  const claimed = await storage.transaction(async txn => {
    const current = await txn.get(key);
    const canRetry = current?.state === "publishing" &&
      Date.now() - (current.publishAttemptAt ?? 0) >= 10 * 60 * 1000 &&
      (current.publishAttempts ?? 1) < 3;
    if (current?.state !== "processing" && !canRetry) return false;
    await txn.put(key, { ...current, state: "publishing", publishAttemptAt: Date.now(),
      publishAttempts: (current.publishAttempts ?? (canRetry ? 1 : 0)) + 1 });
    return true;
  });
  if (!claimed) return Response.json({ state: "already_claimed" });

  let result;
  try {
    result = await instagramRequest(token, `/${receipt.accountId}/media_publish`,
      new URLSearchParams({ creation_id: receipt.containerId }));
  } catch (error) {
    if (Number.isInteger(error.metaCode)) {
      await storage.transaction(async txn => {
        const current = await txn.get(key);
        if (current?.state === "publishing") {
          await txn.put(key, { ...current, metaCode: error.metaCode });
        }
      });
    }
    throw error;
  }
  if (!/^\d+$/.test(String(result.id))) throw new Error("Instagram returned no published media ID");
  const published = { state: "published", id: String(result.id) };
  await storage.put(key, published);
  if (isCarousel) {
    try {
      const media = await instagramRequest(token, `/${published.id}?fields=permalink`);
      if (media.permalink) {
        published.permalink = media.permalink;
        await storage.put(key, published);
      }
    } catch {
      // Meta can take a moment to expose the link after publication.
    }
  }
  return Response.json(published);
}

async function facebookPage(token, pageId) {
  if (!/^\d+$/.test(pageId ?? "")) return false;
  const page = await instagramRequest(token, "/me?fields=id");
  return String(page.id) === pageId;
}

async function publishFacebookReel(storage, env, reel) {
  const token = env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();
  const pageId = env.FACEBOOK_PAGE_ID?.trim();
  if (!token || !pageId) return Response.json({ state: "missing_page_config" }, { status: 503 });

  const key = `reel:${reel.id}`;
  let receipt = await storage.get(key);
  if (receipt?.state === "submitted" && receipt.pageId === pageId) {
    const video = await instagramRequest(token, `/${receipt.videoId}?fields=status,permalink_url`);
    if (video.permalink_url && video.status?.publishing_phase?.status === "complete") {
      receipt = { ...receipt, state: "published", permalink: video.permalink_url };
      await storage.put(key, receipt);
    }
    return Response.json(receipt);
  }
  if (receipt && receipt.state !== "uploaded") return Response.json(receipt);

  if (!receipt) {
    if (!await facebookPage(token, pageId)) {
      return Response.json({ state: "page_mismatch" }, { status: 409 });
    }
    const claimed = await storage.transaction(async txn => {
      if (await txn.get(key)) return false;
      await txn.put(key, { state: "creating" });
      return true;
    });
    if (!claimed) return Response.json({ state: "already_claimed" });

    const session = await instagramRequest(token, "/me/video_reels", new URLSearchParams({ upload_phase: "start" }));
    const videoId = String(session.video_id);
    if (!/^\d+$/.test(videoId)) throw new Error("Facebook returned no upload ID");
    await storage.put(key, { state: "uploading", videoId, pageId });
    const uploaded = await fetch(`https://rupload.facebook.com/video-upload/v24.0/${videoId}`, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `OAuth ${token}`, file_url: reel.videoUrl },
      signal: AbortSignal.timeout(15000),
    });
    if (!uploaded.ok || (await uploaded.json()).success !== true) {
      throw new Error(`Facebook hosted upload failed (HTTP ${uploaded.status})`);
    }
    receipt = { state: "uploaded", videoId, pageId };
    await storage.put(key, receipt);
  }

  if (receipt.pageId !== pageId) return Response.json({ state: "page_mismatch" }, { status: 409 });
  const claimed = await storage.transaction(async txn => {
    const current = await txn.get(key);
    if (current?.state !== "uploaded") return false;
    await txn.put(key, { ...current, state: "publishing" });
    return true;
  });
  if (!claimed) return Response.json({ state: "already_claimed" });
  const finished = await instagramRequest(token, "/me/video_reels", new URLSearchParams({
    upload_phase: "finish", video_id: receipt.videoId, video_state: "PUBLISHED", description: reel.caption,
  }));
  if (finished.success !== true) throw new Error("Facebook did not accept publication");
  const submitted = { ...receipt, state: "submitted" };
  await storage.put(key, submitted);
  return Response.json(submitted);
}

async function runReelQueue(env, scheduledTime, platform, config) {
  const entries = JSON.parse(config);
  if (!Array.isArray(entries)) throw new Error("Instagram queue must be an array");

  const ledger = env.THREADS_QUEUE.getByName(platform);
  for (const reel of entries) {
    const age = scheduledTime - Date.parse(reel?.publishAt);
    const mediaUrl = platform === "instagram" ? reel?.imageUrl ?? reel?.videoUrl : reel?.videoUrl;
    const isHttps = value => typeof value === "string" && value.startsWith("https://");
    const hasMedia = platform === "instagram" && Array.isArray(reel?.imageUrls)
      ? reel.imageUrls.length === 5 && new Set(reel.imageUrls).size === 5 && reel.imageUrls.every(isHttps)
      : isHttps(mediaUrl);
    if (!(age >= 0 && age < 8 * 60 * 60 * 1000) || reel.reviewed !== true ||
        typeof reel.id !== "string" || !/^[a-z0-9-]{1,100}$/.test(reel.id) ||
        typeof reel.caption !== "string" || !hasMedia) continue;

    try {
      const response = await ledger.fetch(`https://queue.internal/${platform}-reel`, {
        method: "POST", body: JSON.stringify(reel),
      });
      const result = await response.json();
      console.log(platform, "Reel", reel.id, result.state);
    } catch {
      console.warn(platform, "Reel attempt requires review", reel.id);
    }
  }
}

export class ThreadsQueue {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/instagram-khan-carousels") {
      const posts = await Promise.all(KHAN_INSTAGRAM_CAROUSELS.map(async post => {
        const receipt = await this.storage.get("reel:" + post.id);
        return { id: post.id, publishAt: post.publishAt, state: receipt?.state ?? "queued", permalink: receipt?.permalink ?? null, metaCode: receipt?.metaCode ?? null };
      }));
      return Response.json(posts, { headers: { "Cache-Control": "no-store" } });
    }
    if (request.method === "GET" && path === "/instagram-khan-reels") {
      const reels = await Promise.all([CHARGING_SUBSCRIPTION, ...KHAN_INSTAGRAM_REELS].map(async reel => {
        const receipt = await this.storage.get("reel:" + reel.id);
        return { id: reel.id, publishAt: reel.publishAt, state: receipt?.state ?? "queued",
          permalink: receipt?.permalink ?? null };
      }));
      return Response.json(reels, { headers: { "Cache-Control": "no-store" } });
    }
    if (request.method === "GET" && ["/instagram-first-reel", "/instagram-first-comic", "/instagram-charging-subscription"].includes(path)) {
      const post = path === "/instagram-charging-subscription" ? CHARGING_SUBSCRIPTION
        : path === "/instagram-first-comic" ? FIRST_INSTAGRAM_COMIC : FIRST_INSTAGRAM_REEL;
      const receiptKey = "reel:" + post.id;
      const receipt = await this.storage.get(receiptKey);
      if (receipt?.state === "published" && !receipt.permalink) {
        try {
          const media = await instagramRequest(this.env.INSTAGRAM_ACCESS_TOKEN.trim(), `/${receipt.id}?fields=permalink`);
          if (media.permalink) {
            receipt.permalink = media.permalink;
            await this.storage.put(receiptKey, receipt);
          }
        } catch {
          // Keep the receipt even if the permalink is not available yet.
        }
      }
      return Response.json({ state: receipt?.state ?? (path === "/instagram-first-reel" ? "paused" : "queued"), permalink: receipt?.permalink ?? null, ...(receipt?.metaCode ? { metaCode: receipt.metaCode } : {}) }, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (request.method === "POST" && ["/instagram-reel", "/facebook-reel"].includes(path)) {
      const publish = path === "/facebook-reel" ? publishFacebookReel : publishReel;
      try {
        return await publish(this.storage, this.env, await request.json());
      } catch (error) {
        console.warn("Reel failed", error.message);
        return Response.json({ state: "request_failed" }, { status: 502 });
      }
    }
    if (request.method === "GET") {
      const receipts = await this.storage.list({ prefix: "post:" });
      return Response.json(Array.from(receipts, ([key, value]) => ({
        slot: key.slice(5), id: value.id ?? null, permalink: value.permalink ?? null,
        pending: !value.id,
        attachment: value.attachment ?? null, mediaVerified: value.mediaVerified ?? null,
      })));
    }
    const { post } = await request.json();
    const gif = post.gifAttachment;
    if (gif && (post.imageUrl || !post.gifReviewed || !post.altText ||
        gif.provider !== "GIPHY" || !/^[A-Za-z0-9]+$/.test(gif.gif_id || ""))) {
      return Response.json({ error: "Unreviewed or invalid GIF" }, { status: 400 });
    }
    if (Date.parse(post.publishAt) >= Date.parse("2026-11-26T00:00:00+07:00") && !post.imageUrl && !gif) {
      return Response.json({ error: "Visual required for new Threads posts" }, { status: 400 });
    }
    if (post.imageUrl && (!post.imageReviewed || !post.altText ||
        !post.imageUrl.startsWith("https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/"))) {
      return Response.json({ error: "Unreviewed or invalid image" }, { status: 400 });
    }
    // Owner 8 Dec: story-led drawn Khan; reviewed GIFs retain their transport.
    if (post.imageUrl && Date.parse(post.publishAt) >= Date.parse("2026-12-08T19:00:00+07:00") &&
        (post.visualStyle !== "khan-comic-v1" || post.mascot !== "khan" ||
         post.storyReviewed !== true || typeof post.storyBeat !== "string" ||
         !post.storyBeat.trim() ||
         !/^https:\/\/raw\.githubusercontent\.com\/Peligrim-Bro\/Ok-ok\/[^/]+\/media\/threads\/khan\/[^/?#]+\.(png|jpg|jpeg)$/.test(post.imageUrl))) {
      return Response.json({ error: "Reviewed Khan comic story required" }, { status: 400 });
    }
    const key = `post:${post.id}`;
    const previous = await this.storage.get(key);
    if (previous?.id) return Response.json(previous);

    const recent = await threads(this.env, "/me/threads?fields=id,text,permalink&limit=50");
    const existing = recent.data.find((item) => item.text === post.text);
    if (existing) {
      const receipt = { id: existing.id, permalink: existing.permalink };
      await this.storage.put(key, receipt);
      return Response.json(receipt);
    }

    const claimed = await this.storage.transaction(async (txn) => {
      if (await txn.get(key)) return false;
      await txn.put(key, { attemptedAt: new Date().toISOString() });
      return true;
    });
    if (!claimed) {
      return Response.json({ error: "Previous attempt awaits reconciliation" }, { status: 409 });
    }

    const containerMedia = Boolean(post.imageUrl || gif);
    const query = new URLSearchParams(post.imageUrl
      ? { media_type: "IMAGE", text: post.text, image_url: post.imageUrl, alt_text: post.altText }
      : gif ? { media_type: "TEXT", text: post.text, gif_attachment: JSON.stringify(gif) }
      : { media_type: "TEXT", text: post.text, auto_publish_text: "true" });
    let published;
    try {
      published = await threads(this.env, `/me/threads?${query}`, "POST");
      if (containerMedia) {
        if (!published.id) throw new Error("Threads returned no image container ID");
        await this.storage.put(key, { attemptedAt: new Date().toISOString(), containerId: published.id });
        // Poll readiness without creating a second container or falling back to text.
        let ready = false;
        for (let attempt = 0; attempt < 5; attempt++) {
          const status = await threads(this.env, `/${encodeURIComponent(published.id)}?fields=status,error_message`);
          if (status.status === "FINISHED") { ready = true; break; }
          if (["ERROR", "EXPIRED"].includes(status.status)) throw new Error("Threads image processing failed");
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        if (!ready) throw new Error("Threads image not ready; reconciliation required");
        const publish = new URLSearchParams({ creation_id: published.id });
        published = await threads(this.env, `/me/threads_publish?${publish}`, "POST");
      }
    } catch (error) {
      if (!containerMedia && error.status >= 400 && error.status < 500) await this.storage.delete(key);
      throw error;
    }
    if (!published.id) throw new Error("Threads returned no post ID");

    const receipt = { id: published.id, attachment: post.imageUrl ? "IMAGE" : gif ? "GIF" : "TEXT" };
    await this.storage.put(key, receipt);
    try {
      const details = await threads(this.env, `/${encodeURIComponent(published.id)}?fields=permalink,media_type,media_url,gif_url`);
      receipt.mediaVerified = Boolean(post.imageUrl ? details.media_type === "IMAGE" && details.media_url : gif ? details.gif_url : true);
      if (details.permalink) {
        receipt.permalink = details.permalink;
        await this.storage.put(key, receipt);
      }
    } catch (error) {
      console.warn("Threads permalink lookup failed", post.id, error.message);
    }
    return Response.json(receipt);
  }
}

const CHARGING_SUBSCRIPTION = {
  "id": "charging-subscription-2026-12-14",
  "publishAt": "2026-12-14T07:45:00Z",
  "reviewed": true,
  "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/863f8d3bf0832972ee7e4ddbe8e8a43a8215054a/media/instagram/charging-subscription-silent.mp4",
  "caption": "Зарядка по подписке. Один процент до свободы.\nВымышленный гаджет. Знакомая бизнес-модель.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Гаджеты #Стимпанк"
};

const KHAN_INSTAGRAM_CAROUSELS = [
  {
    "id": "khan-carousel-01-dec26",
    "publishAt": "2026-12-15T13:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/b6467cb359262ed70a09713c9537bdde26b90b4f/media/instagram/khan-carousels/01/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/b6467cb359262ed70a09713c9537bdde26b90b4f/media/instagram/khan-carousels/01/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/b6467cb359262ed70a09713c9537bdde26b90b4f/media/instagram/khan-carousels/01/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/b6467cb359262ed70a09713c9537bdde26b90b4f/media/instagram/khan-carousels/01/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/b6467cb359262ed70a09713c9537bdde26b90b4f/media/instagram/khan-carousels/01/05.jpg"
    ],
    "caption": "Ручная кладь\nЧто вам приходилось надевать на себя, чтобы пройти по весу?\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #РучнаяКладь #Путешествия"
  },
  {
    "id": "khan-carousel-02-dec26",
    "publishAt": "2026-12-15T21:00:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/02/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/02/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/02/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/02/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/02/05.jpg"
    ],
    "caption": "Подушка мечты\nКакой гаджет реально помог вам выспаться?\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #Гаджеты #Сон"
  },
  {
    "id": "khan-carousel-03-dec26",
    "publishAt": "2026-12-16T10:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/03/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/03/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/03/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/03/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/03/05.jpg"
    ],
    "caption": "Умная кружка\nКакой прибор у вас внезапно сменил профессию?\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #Кофе #Гаджеты"
  },
  {
    "id": "khan-carousel-04-dec26",
    "publishAt": "2026-12-16T16:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/04/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/04/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/04/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/04/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/04/05.jpg"
    ],
    "caption": "Дом без шума\nЧто первым делом вы бы выключили в своём умном доме?\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #УмныйДом #ИИ"
  },
  {
    "id": "khan-carousel-06-dec26",
    "publishAt": "2026-12-17T16:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/06/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/06/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/06/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/06/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/06/05.jpg"
    ],
    "caption": "Зонт на автопилоте\nУ кого зонт выполняет свои обязанности вот так?\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #Паттайя #Гаджеты"
  },
  {
    "id": "khan-carousel-07-dec26",
    "publishAt": "2026-12-18T10:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/07/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/07/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/07/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/07/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/07/05.jpg"
    ],
    "caption": "Часы только что поздравили меня с пробежкой. Я даже из гамака не вылез. Листай, там тренер.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #УмныеЧасы #Гаджеты"
  },
  {
    "id": "khan-carousel-08-dec26",
    "publishAt": "2026-12-18T16:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/08/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/08/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/08/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/08/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/08/05.jpg"
    ],
    "caption": "Робот-пылесос отказался выходить. Пришлось организовать премьеру.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #РоботПылесос #УмныйДом"
  },
  {
    "id": "khan-carousel-09-dec26",
    "publishAt": "2026-12-19T10:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/09/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/09/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/09/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/09/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/cf44214543dd91145703361c0afd0a332365e075/media/instagram/khan-carousels/09/05.jpg"
    ],
    "caption": "Идёт тропический ливень. Датчик засухи просит не отвлекать его от работы.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #УмныйДом #Растения"
  },
  {
    "id": "khan-carousel-10-dec26",
    "publishAt": "2026-12-19T16:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/10/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/10/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/10/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/10/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/3c97282ab4c0d1c50101e1d8e5727af893c11f95/media/instagram/khan-carousels/10/05.jpg"
    ],
    "caption": "Навигатор нашёл короткий путь к морю. Осталось решить, кто из нас пролезет.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #Паттайя #Путешествия"
  },
  {
    "id": "khan-carousel-05-dec26",
    "publishAt": "2026-12-17T10:30:00+07:00",
    "reviewed": true,
    "imageUrls": [
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/fd5b8091f76ed496c5afd1b06210ab9d95251fc5/media/instagram/khan-carousels/05/01.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/fd5b8091f76ed496c5afd1b06210ab9d95251fc5/media/instagram/khan-carousels/05/02.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/fd5b8091f76ed496c5afd1b06210ab9d95251fc5/media/instagram/khan-carousels/05/03.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/fd5b8091f76ed496c5afd1b06210ab9d95251fc5/media/instagram/khan-carousels/05/04.jpg",
      "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/fd5b8091f76ed496c5afd1b06210ab9d95251fc5/media/instagram/khan-carousels/05/05.jpg"
    ],
    "caption": "Острый перевод\nКакую дичь вам выдавал переводчик в путешествии?\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #Паттайя #Переводчик"
  }
];

const KHAN_INSTAGRAM_REELS = [
  {
    "id": "khan-december-02-camera",
    "publishAt": "2026-12-14T21:30:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/02-camera.mp4",
    "caption": "Камера, которая следит слишком старательно\nКупил камеру для двери. Дверь вроде бы пока ни при чём.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #УмныйДом #Камеры"
  },
  {
    "id": "khan-december-03-drone",
    "publishAt": "2026-12-15T12:30:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/03-drone.mp4",
    "caption": "Бесшумная доставка\nКофе прилетел. Тишина задерживается. Сатира про доставку дронами.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Дроны #Кофе"
  },
  {
    "id": "khan-december-04-ai-fish",
    "publishAt": "2026-12-15T19:00:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/04-ai-fish.mp4",
    "caption": "Рыба мечты\nИИ улучшил улов. Рыбак говорит, что и сам так умеет.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #ИИ #Рыбалка"
  },
  {
    "id": "khan-december-05-workspaces",
    "publishAt": "2026-12-16T12:30:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/05-workspaces.mp4",
    "caption": "Рабочий режим\nКогда у рабочего стола настроение бодрее, чем у тебя.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Гаджеты #Работа"
  },
  {
    "id": "khan-december-06-ai-coffee",
    "publishAt": "2026-12-16T19:00:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/06-ai-coffee.mp4",
    "caption": "ИИ и ложка кофе\nСатира. Спросил у ИИ про кофе. Получил повод выключить большой свет.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #ИИ #Технологии"
  },
  {
    "id": "khan-december-07-sunset",
    "publishAt": "2026-12-17T12:30:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/07-sunset.mp4",
    "caption": "Закат на максималках\nВ игре сел аккумулятор. За окном ещё работает.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Игры #Гаджеты"
  },
  {
    "id": "khan-december-08-folders",
    "publishAt": "2026-12-17T19:00:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/08-folders.mp4",
    "caption": "Сорок семь важных папок\nЗакрепил всё важное. Теперь попробуй найти важное.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Продуктивность #Технологии"
  },
  {
    "id": "khan-december-09-notifications",
    "publishAt": "2026-12-18T12:30:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/09-notifications.mp4",
    "caption": "Попросил телефон посылать меньше уведомлений. Часы и ноутбук уже в курсе.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Гаджеты #Уведомления"
  },
  {
    "id": "khan-december-10-screen-protector",
    "publishAt": "2026-12-18T19:00:00+07:00",
    "reviewed": true,
    "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/a2d27bbcb49d150fdc4a2967c1b027a43a619f53/media/instagram/10-screen-protector.mp4",
    "caption": "Я клеил стекло в ванной, после душа, с фонариком. Пылинка просто пришла.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Смартфоны #Гаджеты"
  }
];

const FIRST_INSTAGRAM_COMIC = {
  "id": "smart-socket-comic-2026-12-14",
  "publishAt": "2026-12-14T06:30:00Z",
  "reviewed": true,
  "imageUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/614a48b97d502badef071948b377002a926c08aa/media/instagram/khan-smart-socket-comic.jpg",
  "caption": "Хан: Да с…\nЕва: Поздравляю. Тебя переиграла розетка.\n\nOK-OK.click · NOMADARO @ThaiWalletBot\n#ХанБезФильтров #OKOKclick #NOMADARO #Стимпанк #УмныйДом"
};

const FIRST_INSTAGRAM_REEL = {
  "id": "smart-socket-2026-12-14",
  "publishAt": "2026-12-14T06:00:00Z",
  "reviewed": true,
  "videoUrl": "https://raw.githubusercontent.com/Peligrim-Bro/Ok-ok/2bd75a37b298f35ecf8abe0ec3c75ad58e1065a8/media/instagram/khan-smart-socket.mp4",
  "caption": "Попросил умную розетку выключить свет. Она выбрала обновиться. 😏\n\nOK-OK.click · NOMADARO в Telegram: @ThaiWalletBot\n#ХанБезФильтров #NOMADARO #OKOKclick #Стимпанк #УмныйДом"
};

export default {
  async scheduled(controller, env, ctx) {
    const comicAge = controller.scheduledTime - Date.parse(FIRST_INSTAGRAM_COMIC.publishAt);
    if (comicAge >= 0 && comicAge < 8 * 60 * 60 * 1000) {
      ctx.waitUntil(runReelQueue(env, controller.scheduledTime, "instagram", JSON.stringify([FIRST_INSTAGRAM_COMIC])).catch(() => {
        console.warn("Instagram comic queue could not be read");
      }));
    }
    const subscriptionAge = controller.scheduledTime - Date.parse(CHARGING_SUBSCRIPTION.publishAt);
    if (subscriptionAge >= 0 && subscriptionAge < 8 * 60 * 60 * 1000) {
      ctx.waitUntil(runReelQueue(env, controller.scheduledTime, "instagram", JSON.stringify([CHARGING_SUBSCRIPTION])).catch(() => {
        console.warn("Charging Subscription Reel could not be queued");
      }));
    }
    const dueKhanReels = KHAN_INSTAGRAM_REELS.filter(reel => {
      const age = controller.scheduledTime - Date.parse(reel.publishAt);
      return age >= 0 && age < 8 * 60 * 60 * 1000;
    });
    if (dueKhanReels.length) {
      ctx.waitUntil(runReelQueue(env, controller.scheduledTime, "instagram", JSON.stringify(dueKhanReels)).catch(() => {
        console.warn("Khan Instagram Reel queue could not be read");
      }));
    }
    const dueCarousels = KHAN_INSTAGRAM_CAROUSELS.filter(post => {
      const age = controller.scheduledTime - Date.parse(post.publishAt);
      return age >= 0 && age < 8 * 60 * 60 * 1000;
    });
    if (dueCarousels.length) {
      ctx.waitUntil(runReelQueue(env, controller.scheduledTime, "instagram", JSON.stringify(dueCarousels)).catch(() => {
        console.warn("Khan Instagram carousel queue could not be read");
      }));
    }
    if (env.INSTAGRAM_REELS_QUEUE) {
      ctx.waitUntil(runReelQueue(env, controller.scheduledTime, "instagram", env.INSTAGRAM_REELS_QUEUE).catch(() => {
        console.warn("Instagram queue configuration could not be read");
      }));
    }
    if (env.FACEBOOK_REELS_QUEUE) {
      ctx.waitUntil(runReelQueue(env, controller.scheduledTime, "facebook", env.FACEBOOK_REELS_QUEUE).catch(() => {
        console.warn("Facebook queue configuration could not be read");
      }));
    }
    // Independent failure domain: reply processing cannot stop the post queue.
    // Owner21Nov: comments only at09:00,15:00,21:00 Asia/Bangkok.
    // Keep the existing cron for comment checks while the old post queue is paused.
    const time = new Date(controller.scheduledTime);
    if ([2, 8, 14].includes(time.getUTCHours()) && time.getUTCMinutes() === 0) {
      ctx.waitUntil((async () => {
        const result = await env.THREADS_REPLIES.getByName("production").fetch("https://replies.internal/tick", { method: "POST" });
        if (!result.ok) console.warn("Threads reply tick failed", result.status);
      })());
    }
    if (POST_QUEUE_PAUSED) return;
    const due = queue.filter((post) => {
      const age = controller.scheduledTime - Date.parse(post.publishAt);
      return age >= 0 && age < 8 * 60 * 60 * 1000;
    });
    const ledger = env.THREADS_QUEUE.getByName("production");
    for (const post of due) {
      const response = await ledger.fetch("https://queue.internal/publish", {
        method: "POST",
        body: JSON.stringify({ post }),
      });
      const receipt = await response.json();
      if (!response.ok) throw new Error(`Threads slot ${post.id}: ${receipt.error}`);
      console.log("Threads receipt", post.id, receipt);
    }
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

    if (request.method === "GET" && url.pathname === "/media-status") {
      return Response.json({ visualRequired: true, imageStyle: "khan-comic-v1", mascot: "khan", queuePaused: POST_QUEUE_PAUSED, upcoming: (POST_QUEUE_PAUSED ? [] : queue).filter(p => Date.parse(p.publishAt) > Date.now()).map(p => ({
        id: p.id, publishAt: p.publishAt, attachment: p.imageUrl ? "IMAGE" : p.gifAttachment ? "GIF" : "TEXT",
        visualStyle: p.visualStyle ?? null, mascot: p.mascot ?? null, storyReviewed: p.storyReviewed ?? false,
      })) }, { headers });
    }

    if (["/telegram-review", "/reply-setup"].includes(url.pathname) && request.method === "POST") {
      const expected = env.THREADS_REVIEW_WEBHOOK_SECRET;
      const supplied = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (!expected || supplied.length !== expected.length) return new Response("Forbidden", { status: 403, headers });
      let difference = 0;
      for (let i = 0; i < expected.length; i++) difference |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
      if (difference) return new Response("Forbidden", { status: 403, headers });
      if (url.pathname === "/reply-setup") {
        return env.THREADS_REPLIES.getByName("production").fetch("https://replies.internal/activate", { method: "POST" });
      }
      const body = await request.text();
      if (body.length > 65536) return new Response("Too large", { status: 413, headers });
      return env.THREADS_REPLIES.getByName("production").fetch("https://replies.internal/update", { method: "POST", body });
    }

    if (request.method === "GET" && url.pathname === "/reply-status") {
      const result = await env.THREADS_REPLIES.getByName("production").fetch("https://replies.internal/status");
      return new Response(result.body, { status: result.status, headers: { ...headers, "Content-Type": "application/json" } });
    }

    if (url.pathname === "/callback") {
      if (url.searchParams.has("error")) {
        return new Response("Threads authorization failed.", { status: 400, headers });
      }
      if (!url.searchParams.get("code")) {
        return new Response("Missing authorization code.", { status: 400, headers });
      }
      return new Response("Threads authorization received. Return to ChatGPT.", { headers });
    }

    if (request.method === "GET" && url.pathname === "/delivery-status") {
      const ledger = env.THREADS_QUEUE.getByName("production");
      const response = await ledger.fetch("https://queue.internal/receipts");
      return Response.json({ receipts: await response.json() }, { headers });
    }

    if (request.method === "GET" && ["/instagram-first-reel", "/instagram-first-comic", "/instagram-charging-subscription", "/instagram-khan-reels", "/instagram-khan-carousels"].includes(url.pathname)) {
      const ledger = env.THREADS_QUEUE.getByName("instagram");
      return ledger.fetch("https://queue.internal" + url.pathname);
    }

    if (request.method === "GET" && url.pathname === "/facebook-check") {
      const token = env.FACEBOOK_PAGE_ACCESS_TOKEN?.trim();
      const pageId = env.FACEBOOK_PAGE_ID?.trim();
      if (!token || !pageId) return Response.json({ pageVerified: false, configured: false }, { status: 503, headers });
      try {
        const pageVerified = await facebookPage(token, pageId);
        return Response.json({ pageVerified, configured: true }, { status: pageVerified ? 200 : 502, headers });
      } catch (error) {
        return Response.json({ pageVerified: false, configured: true, metaCode: error.metaCode }, { status: 502, headers });
      }
    }

    if (request.method === "GET" && url.pathname === "/instagram-check") {
      const token = env.INSTAGRAM_ACCESS_TOKEN?.trim();
      const status = { login: "unified", ok: false, accountVerified: false, publishingAccess: false };
      if (!token) return Response.json(status, { status: 503, headers });

      try {
        const accountId = await assignedInstagramAccount(token);
        if (!accountId) return Response.json(status, { status: 502, headers });
        status.accountVerified = true;
        const quota = await instagramRequest(token, `/${accountId}/content_publishing_limit?fields=quota_usage,config`);
        status.publishingAccess = Array.isArray(quota.data) && quota.data.length > 0;
        status.ok = status.publishingAccess;
        return Response.json(status, { status: status.ok ? 200 : 502, headers });
      } catch (error) {
        return Response.json({ ...status, metaStatus: error.metaStatus, metaCode: error.metaCode }, {
          status: 502, headers,
        });
      }
    }

    if (request.method === "GET" && url.pathname === "/threads-check") {
      if (!env.THREADS_ACCESS_TOKEN) {
        return Response.json({ ok: false, reason: "missing_secret" }, { status: 503, headers });
      }
      try {
        const profile = await fetch("https://graph.threads.net/v1.0/me?fields=id", {
          headers: { Authorization: `Bearer ${env.THREADS_ACCESS_TOKEN}` },
          signal: AbortSignal.timeout(8000),
        });
        const data = await profile.json();
        if (!profile.ok || !data.id) {
          return Response.json({ ok: false, metaStatus: profile.status, metaCode: data.error?.code }, {
            status: 502, headers,
          });
        }
        return Response.json({ ok: true }, { headers });
      } catch {
        return Response.json({ ok: false, reason: "request_failed" }, { status: 502, headers });
      }
    }

    return new Response("OKOK Threads OAuth endpoint ready.", { headers });
  },
};
