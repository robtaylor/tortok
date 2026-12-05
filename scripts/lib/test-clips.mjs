// scripts/lib/test-clips.mjs
//
// The five Big Buck Bunny test clips (CC-BY 3.0, see
// test-content/clips/CREDITS.md) and the one way their torrents are built.
// upload-test-clips.mjs and seed-fixtures.mjs both use it, so the
// infohashes in the records always match the clips on R2.

import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

// Pinned exactly in the root package.json: another create-torrent version
// could build different torrents, and so different infohashes, for the
// clips already published.
import createTorrent from 'create-torrent';
import parseTorrent, { toMagnetURI } from 'parse-torrent';

export const CONTENT_DIR = new URL('../../test-content/', import.meta.url).pathname;
export const CLIPS_DIR = path.join(CONTENT_DIR, 'clips');

// The origin the clips are uploaded to and checked on. Each video is at
// <origin>/v/<infohash> (Decision 0028).
export const PUBLIC_URL = (process.env.CONTENT_ORIGIN_URL ?? 'https://content.tortok.net').replace(/\/+$/, '');

// The piece size of new uploads (Decision 0028). It is part of the info
// dictionary, so changing it changes every clip's infohash.
export const PIECE_LENGTH = 256 * 1024;

// Must match test-content/make-test-clips.sh output.
export const CLIPS = [
  { name: 'bbb-01', title: 'Big Buck Bunny — opening shot' },
  { name: 'bbb-02', title: 'Big Buck Bunny — butterfly scene' },
  { name: 'bbb-03', title: 'Big Buck Bunny — the chase' },
  { name: 'bbb-04', title: 'Big Buck Bunny — squirrel tricks' },
  { name: 'bbb-05', title: 'Big Buck Bunny — finale' },
];
export const CLIP_META = { durationMs: 20_000, width: 608, height: 1080, tags: ['bbb', 'test'] };

export function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

/** Local file paths for a clip. Throws if one is missing. */
export function clipFiles(clip) {
  const clipPath = path.join(CLIPS_DIR, `${clip.name}.mp4`);
  const posterPath = path.join(CONTENT_DIR, 'posters', `${clip.name}.jpg`);
  for (const f of [clipPath, posterPath]) if (!fs.existsSync(f)) throw new Error(`missing input file ${f}`);
  return { clipPath, posterPath };
}

/** Where a video is kept on any origin or mirror: its infohash (Decision 0028). */
export const videoKey = (infoHash) => `v/${infoHash}`;
export const videoUrl = (infoHash, origin = PUBLIC_URL) => `${origin}/${videoKey(infoHash)}`;

/**
 * Build a clip's single-file torrent. It names no tracker and no webseed:
 * a record names its video by hash alone, and the AppView supplies every
 * source (Decision 0028). create-torrent adds public trackers when given
 * none, so the empty list is explicit. No `name:` option, so the name stays
 * the file's basename. Returns the .torrent bytes, infohash and magnet.
 */
export async function buildClipTorrent(clipPath) {
  const torrentBuf = await promisify(createTorrent)(clipPath, { announceList: [], urlList: [], pieceLength: PIECE_LENGTH });
  const parsed = await parseTorrent(torrentBuf);
  if (parsed.announce?.length || parsed.urlList?.length || parsed.pieceLength !== PIECE_LENGTH) {
    throw new Error(`${clipPath}: torrent names a host, or has the wrong piece size`);
  }
  // Built from the hash and name alone, the magnet names no host either.
  const magnet = toMagnetURI({ infoHash: parsed.infoHash, name: parsed.name });
  return { torrentBuf, infoHash: parsed.infoHash, magnet };
}
