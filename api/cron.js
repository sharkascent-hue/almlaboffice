/* Daily job (Vercel Cron): refresh ad numbers from Meta and publish any scheduled posts that are due. */
import { storageReady, writeDoc } from './_lib/store.js';
import { loadAuth } from './_lib/auth.js';
import { loadMeta } from './_lib/meta.js';
import { syncAds } from './_lib/adsync.js';
import { publishDue } from './social.js';

export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  const want = process.env.CRON_SECRET || '';
  if (!want || req.headers.authorization !== 'Bearer ' + want) { res.statusCode = 401; return res.end('Not allowed'); }
  const out = { at: new Date().toISOString() };
  try {
    if (!storageReady()) throw new Error('No storage');
    const auth = await loadAuth(), meta = await loadMeta();
    if (meta && meta.userToken) { try { out.ads = await syncAds(meta.userToken); } catch (e) { out.adsError = e.message; } } else out.ads = 'not connected';
    if (auth) { try { out.posts = await publishDue(req, auth); } catch (e) { out.postsError = e.message; } }
    await writeDoc('cron', out);
  } catch (e) { out.error = e.message; }
  res.statusCode = 200; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
}
