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

const INSTAGRAM_API = "https://graph.instagram.com/v24.0";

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
    throw new Error(`Instagram HTTP ${response.status}, code ${code}`);
  }
  return data;
}

async function publishReel(storage, env, reel) {
  const token = env.INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!token) return Response.json({ state: "missing_token" }, { status: 503 });

  const key = `reel:${reel.id}`;
  let receipt = await storage.get(key);
  if (receipt && ["creating", "publishing", "published", "failed"].includes(receipt.state)) {
    return Response.json(receipt);
  }

  if (!receipt) {
    const account = await instagramRequest(token, "/me?fields=user_id,username");
    const accountId = String(account.user_id);
    if (account.username?.toLowerCase() !== "cheerfultima" || !/^\d+$/.test(accountId)) {
      return Response.json({ state: "account_mismatch" }, { status: 409 });
    }
    const claimed = await storage.transaction(async txn => {
      if (await txn.get(key)) return false;
      await txn.put(key, { state: "creating" });
      return true;
    });
    if (!claimed) return Response.json({ state: "already_claimed" });

    const form = new URLSearchParams({
      media_type: "REELS", video_url: reel.videoUrl, caption: reel.caption,
    });
    const container = await instagramRequest(token, `/${accountId}/media`, form);
    if (!/^\d+$/.test(String(container.id))) throw new Error("Instagram returned no container ID");
    receipt = { state: "processing", containerId: String(container.id), accountId };
    await storage.put(key, receipt);
  }

  const details = await instagramRequest(token, `/${receipt.containerId}?fields=status_code`);
  if (["ERROR", "EXPIRED"].includes(details.status_code)) {
    receipt.state = "failed";
    await storage.put(key, receipt);
    return Response.json(receipt);
  }
  if (details.status_code !== "FINISHED") return Response.json(receipt);

  const claimed = await storage.transaction(async txn => {
    const current = await txn.get(key);
    if (current?.state !== "processing") return false;
    await txn.put(key, { ...current, state: "publishing" });
    return true;
  });
  if (!claimed) return Response.json({ state: "already_claimed" });

  const result = await instagramRequest(token, `/${receipt.accountId}/media_publish`,
    new URLSearchParams({ creation_id: receipt.containerId }));
  if (!/^\d+$/.test(String(result.id))) throw new Error("Instagram returned no published media ID");
  const published = { state: "published", id: String(result.id) };
  await storage.put(key, published);
  return Response.json(published);
}

async function runInstagramQueue(env, scheduledTime) {
  const entries = JSON.parse(env.INSTAGRAM_REELS_QUEUE);
  if (!Array.isArray(entries)) throw new Error("Instagram queue must be an array");

  const ledger = env.THREADS_QUEUE.getByName("instagram");
  for (const reel of entries) {
    const age = scheduledTime - Date.parse(reel?.publishAt);
    if (!(age >= 0 && age < 8 * 60 * 60 * 1000) || reel.reviewed !== true ||
        typeof reel.id !== "string" || !/^[a-z0-9-]{1,100}$/.test(reel.id) ||
        typeof reel.caption !== "string" || typeof reel.videoUrl !== "string" ||
        !reel.videoUrl.startsWith("https://")) continue;

    try {
      const response = await ledger.fetch("https://queue.internal/instagram-reel", {
        method: "POST", body: JSON.stringify(reel),
      });
      const result = await response.json();
      console.log("Instagram Reel", reel.id, result.state);
    } catch {
      console.warn("Instagram Reel attempt requires review", reel.id);
    }
  }
}

export class ThreadsQueue {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }

  async fetch(request) {
    if (request.method === "POST" && new URL(request.url).pathname === "/instagram-reel") {
      try {
        return await publishReel(this.storage, this.env, await request.json());
      } catch (error) {
        console.warn("Instagram Reel failed", error.message);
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

export default {
  async scheduled(controller, env, ctx) {
    if (env.INSTAGRAM_REELS_QUEUE) {
      ctx.waitUntil(runInstagramQueue(env, controller.scheduledTime).catch(() => {
        console.warn("Instagram queue configuration could not be read");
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

    if (request.method === "GET" && url.pathname === "/instagram-check") {
      if (!env.INSTAGRAM_ACCESS_TOKEN) return Response.json({ ok: false }, { status: 503, headers });

      const options = {
        headers: { Authorization: `Bearer ${env.INSTAGRAM_ACCESS_TOKEN.trim()}` },
        signal: AbortSignal.timeout(8000),
      };
      try {
        const profile = await fetch("https://graph.instagram.com/v24.0/me?fields=user_id,username", options);
        const account = await profile.json();
        if (!profile.ok) {
          const message = String(account.error?.message ?? "");
          const tokenIssue = /cannot parse|could not parse|malformed/i.test(message) ? "unreadable"
            : /expired/i.test(message) ? "expired"
            : /revoked|invalidat/i.test(message) ? "invalidated"
            : "unspecified";
          let facebookAcceptsToken = null;
          if (account.error?.code === 190 && tokenIssue !== "expired" && tokenIssue !== "invalidated") {
            try {
              const facebook = await fetch("https://graph.facebook.com/v24.0/me?fields=id", {
                ...options, signal: AbortSignal.timeout(5000),
              });
              const facebookProfile = await facebook.json();
              if (facebook.ok && facebookProfile.id) facebookAcceptsToken = true;
              else if (facebookProfile.error?.code === 190) facebookAcceptsToken = false;
            } catch {
              // The Instagram error remains available if the secondary check fails.
            }
          }
          return Response.json({
            ok: false, accountVerified: false, metaStatus: profile.status, tokenIssue, facebookAcceptsToken,
            metaCode: Number.isInteger(account.error?.code) ? account.error.code : null,
            metaSubcode: Number.isInteger(account.error?.error_subcode) ? account.error.error_subcode : null,
          }, { status: 502, headers });
        }
        if (account.username?.toLowerCase() !== "cheerfultima" || !/^\d+$/.test(String(account.user_id))) {
          return Response.json({ ok: false, accountVerified: false }, { status: 502, headers });
        }
        const limit = await fetch(
          `https://graph.instagram.com/v24.0/${account.user_id}/content_publishing_limit?fields=quota_usage,config`,
          options,
        );
        const quota = await limit.json();
        const publishingAccess = limit.ok && Array.isArray(quota.data) && quota.data.length > 0;
        return Response.json({ ok: publishingAccess, accountVerified: true, publishingAccess }, {
          status: publishingAccess ? 200 : 502, headers,
        });
      } catch {
        return Response.json({ ok: false }, { status: 502, headers });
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
