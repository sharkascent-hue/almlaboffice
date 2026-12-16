/* Storage for ALM Lab HQ: one private JSON file per document.
   On Vercel this is a private Blob store; on a developer machine (HQ_LOCAL_DIR) it is plain files. */
import { get, put, del, head, BlobPreconditionFailedError, BlobNotFoundError } from '@vercel/blob';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const PREFIX = 'hq/';
const localDir = () => process.env.HQ_LOCAL_DIR || '';
export const storageReady = () => !!(localDir() || process.env.BLOB_READ_WRITE_TOKEN);

export class Conflict extends Error {}

/** Returns { data, etag } or null when the document does not exist yet.
    Pass forWrite when the etag will guard a save: it is then taken from the store's own record of the file.
    (The etag on a download can differ once the file is big enough to be compressed in transit, and a save
    guarded by that one is always refused.) The record is read first, so the content is never older than the etag. */
export async function readDoc(name, forWrite) {
  if (localDir()) {
    try {
      const txt = await fs.readFile(path.join(localDir(), name + '.json'), 'utf8');
      return { data: JSON.parse(txt), etag: crypto.createHash('sha1').update(txt).digest('hex') };
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  let r, meta = null;
  try {
    if (forWrite) meta = await head(PREFIX + name + '.json');
    r = await get(PREFIX + name + '.json', { access: 'private', useCache: false });
  } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; }
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const txt = await new Response(r.stream).text();
  return { data: JSON.parse(txt), etag: meta ? meta.etag : r.blob.etag, downloadEtag: r.blob.etag };
}

/** Writes a document. With `etag`, fails with Conflict if someone else saved in between. */
export async function writeDoc(name, data, etag) {
  const txt = JSON.stringify(data);
  if (localDir()) {
    const file = path.join(localDir(), name + '.json');
    if (etag) {
      const cur = await readDoc(name);
      if (cur && cur.etag !== etag) throw new Conflict();
    }
    await fs.mkdir(localDir(), { recursive: true });
    await fs.writeFile(file, txt);
    return;
  }
  try {
    await put(PREFIX + name + '.json', txt, {
      access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true,
      cacheControlMaxAge: 60, ...(etag ? { ifMatch: etag } : {}),
    });
  } catch (e) { if (e instanceof BlobPreconditionFailedError) throw new Conflict(); throw e; }
}

export async function deleteDoc(name) {
  if (localDir()) { await fs.rm(path.join(localDir(), name + '.json'), { force: true }); return; }
  try { await del(PREFIX + name + '.json'); } catch (e) { if (!(e instanceof BlobNotFoundError)) throw e; }
}

/** Read, change, save — retried if another save landed in between. `change(data)` may return false to skip saving. */
export async function updateDoc(name, fallback, change) {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 150 * attempt));
    const cur = await readDoc(name, true);
    const data = cur ? cur.data : fallback();
    const out = await change(data);
    if (out === false) return data;
    try { await writeDoc(name, data, cur ? cur.etag : undefined); return data; }
    catch (e) {
      if (!(e instanceof Conflict)) throw e;
      console.warn('save conflict', name, 'attempt', attempt, 'etag', cur && cur.etag, 'download etag', cur && cur.downloadEtag);
    }
  }
  throw new Error('Could not save after several tries');
}
