/* Facebook sign-in for ALM Lab HQ. /api/meta?start=1 sends the owner to Facebook; Facebook sends them back here with a code. */
import crypto from 'node:crypto';
import { storageReady } from './_lib/store.js';
import { loadAuth, isSignedIn } from './_lib/auth.js';
import { SCOPES, metaReady, sign, signedOk, finishConnect } from './_lib/meta.js';

const back = (res, msg) => { res.statusCode = 302; res.setHeader('Location', '/#/social' + (msg ? '?m=' + encodeURIComponent(msg) : '')); res.setHeader('Cache-Control', 'no-store'); res.end(); };

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const redirectUri = 'https://' + host + '/api/meta';
  try {
    if (!storageReady()) return back(res, 'Storage is not connected.');
    const auth = await loadAuth();
    // Coming back from Facebook the browser does not send the HQ cookie (it is SameSite=Strict, and this is a
    // cross-site navigation). The signed, 15-minute state proves the trip was started by the signed-in owner.
    const returning = url.searchParams.has('code') || url.searchParams.has('error');
    if (!returning && !isSignedIn(req, auth)) return back(res, 'Sign in to the HQ first.');
    if (returning && !auth) return back(res, 'Sign in to the HQ first.');
    if (!metaReady()) return back(res, 'Add META_APP_ID and META_APP_SECRET in Vercel first.');
    if (url.searchParams.get('start')) {
      const nonce = Date.now() + '.' + crypto.randomBytes(8).toString('hex');
      const state = nonce + '.' + sign(auth.secret, nonce);
      const fb = new URL('https://www.facebook.com/' + (process.env.META_GRAPH_VERSION || 'v23.0') + '/dialog/oauth');
      fb.searchParams.set('client_id', process.env.META_APP_ID);
      fb.searchParams.set('redirect_uri', redirectUri);
      fb.searchParams.set('state', state);
      // Facebook Login for Business apps can use a saved "configuration" instead of a list of permissions.
      if (process.env.META_CONFIG_ID) fb.searchParams.set('config_id', process.env.META_CONFIG_ID);
      else fb.searchParams.set('scope', SCOPES.join(','));
      fb.searchParams.set('response_type', 'code');
      res.statusCode = 302; res.setHeader('Location', fb.toString()); return res.end();
    }
    if (url.searchParams.get('error')) return back(res, 'Facebook sign-in was cancelled.');
    const code = url.searchParams.get('code'), state = url.searchParams.get('state') || '';
    const parts = state.split('.'); const nonce = parts.slice(0, 2).join('.'), sig = parts[2];
    if (!code || !signedOk(auth.secret, nonce, sig) || Date.now() - Number(parts[0]) > 15 * 60 * 1000) return back(res, 'That sign-in link expired. Try again.');
    const doc = await finishConnect(code, redirectUri);
    const ig = doc.pages.filter(p => p.ig).length;
    return back(res, `Connected ${doc.pages.length} Facebook Page${doc.pages.length === 1 ? '' : 's'} and ${ig} Instagram account${ig === 1 ? '' : 's'}.`);
  } catch (e) {
    console.error('meta connect error', e.message, e.meta);
    return back(res, 'Facebook said: ' + String(e.message).slice(0, 200));
  }
}
