// Singleton WebTorrent client with refcounted torrent management.
//
// Gated on EXPO_PUBLIC_USE_P2P — set to '0' to disable. Enabled by default.
// When disabled, all exports are no-ops and no WebTorrent code is loaded.

import type { ChunkStoreCtor, Torrent, WebTorrentClient, WebTorrentCtor } from './types';
import { destroyBridge, registerTorrent, unregisterTorrent } from './bridge';
import { infoHashOf } from './magnet';
import type { TorrentPlayback } from '@/lib/api';

const P2P_ENABLED = process.env.EXPO_PUBLIC_USE_P2P !== '0';

/** Grace period before removing an unreferenced torrent (prevents scroll thrashing). */
const RELEASE_GRACE_MS = 5_000;

// ---------------------------------------------------------------------------
// Lazy singleton
// ---------------------------------------------------------------------------

let client: WebTorrentClient | null = null;
let MemoryChunkStore: ChunkStoreCtor | null = null;
let initPromise: Promise<boolean> | null = null;

type ParseTorrent = (torrentFile: Uint8Array) => Promise<{ infoHash: string }>;
let parseTorrent: ParseTorrent | null = null;

/**
 * True if a .torrent file is the one the record signed: its info hash is the
 * magnet's (Decision 0020 item 2). The .torrent comes from the AppView, so it
 * is checked before anything is added; one that isn't the record's would
 * announce and fetch under another hash.
 */
async function isSignedTorrent(torrentFile: Uint8Array, magnetLink: string): Promise<boolean> {
  const signed = infoHashOf(magnetLink);
  if (!signed || !parseTorrent) return false;
  try {
    return (await parseTorrent(torrentFile)).infoHash === signed;
  } catch {
    return false;
  }
}

/** One-shot init: polyfills → WebTorrent + chunk store. Returns false on failure. */
function ensureClient(): Promise<boolean> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      await import('@/lib/webtorrent/polyfills');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const wtMod = require('webtorrent');
      const WT = (wtMod?.default ?? wtMod) as WebTorrentCtor;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const storeMod = require('memory-chunk-store');
      MemoryChunkStore = (storeMod?.default ?? storeMod) as ChunkStoreCtor;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ptMod = require('parse-torrent');
      parseTorrent = (ptMod?.default ?? ptMod) as ParseTorrent;

      client = new WT();
      client.on('error', (e: unknown) => {
        console.warn('[webtorrent] client error:', e);
      });
      return true;
    } catch (e) {
      console.warn('[webtorrent] init failed:', e);
      return false;
    }
  })();

  return initPromise;
}

// ---------------------------------------------------------------------------
// Torrent refcount map
// ---------------------------------------------------------------------------

type ManagedTorrent = {
  torrent: Torrent;
  bridgeUrl: string;
  refCount: number;
  graceTimer: ReturnType<typeof setTimeout> | null;
};

/** Keyed by magnet link. */
const managed = new Map<string, ManagedTorrent>();

/** In-flight requestUrl promises — prevents duplicate `client.add()` when two
 *  VideoItems (active + adjacent) mount simultaneously for the same magnet. */
const pending = new Map<string, Promise<string | null>>();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Request a bridge URL for a torrent. Bumps refcount if the torrent is
 * already active; otherwise adds it to the client and registers it with the
 * bridge. Returns `null` if P2P is disabled or any step fails.
 *
 * When `torrentFileUrl` is provided, the .torrent file is fetched and passed
 * directly to `client.add(buffer)` — this skips the ~6s magnet resolution
 * round-trip (no tracker/peer needed for metadata). Falls back to magnet
 * resolution if the fetch fails. The AppView's extra webseeds and trackers
 * (`sources`, Decision 0022) are added to the torrent's own.
 *
 * Torrents are keyed by magnet link, which `release()` takes.
 */
export async function requestUrl(playback: TorrentPlayback): Promise<string | null> {
  if (!P2P_ENABLED) return null;
  const { magnetLink } = playback;

  // Fast path: torrent already managed
  const existing = managed.get(magnetLink);
  if (existing) {
    existing.refCount++;
    if (existing.graceTimer) {
      clearTimeout(existing.graceTimer);
      existing.graceTimer = null;
    }
    return existing.bridgeUrl;
  }

  // Dedup: if another caller is already adding this magnet, piggyback on it
  const inflight = pending.get(magnetLink);
  if (inflight) {
    const url = await inflight;
    // Bump refcount for this additional consumer
    const entry = managed.get(magnetLink);
    if (entry) {
      entry.refCount++;
      if (entry.graceTimer) {
        clearTimeout(entry.graceTimer);
        entry.graceTimer = null;
      }
    }
    return url;
  }

  const p = doAdd(playback);
  pending.set(magnetLink, p);
  p.finally(() => pending.delete(magnetLink));
  return p;
}

/** Fetch a .torrent file and return it as a Uint8Array, or null on failure. */
async function fetchTorrentFile(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      console.warn('[webtorrent] .torrent fetch failed:', url, res.status);
      return null;
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    console.warn('[webtorrent] .torrent fetch failed:', url);
    return null;
  }
}

async function doAdd({ magnetLink, torrentFileUrl, sources }: TorrentPlayback): Promise<string | null> {
  const ok = await ensureClient();
  if (!ok || !client || !MemoryChunkStore) return null;

  // Prefer .torrent buffer (instant resolution) over magnet (6s round-trip)
  let torrentId: string | Uint8Array = magnetLink;
  if (torrentFileUrl) {
    const buf = await fetchTorrentFile(torrentFileUrl);
    // A .torrent that isn't the record's is dropped for the magnet.
    if (buf && await isSignedTorrent(buf, magnetLink)) torrentId = buf;
    else if (buf) console.warn('[webtorrent] .torrent is not the record\'s; using the magnet:', torrentFileUrl);
  }

  try {
    const torrent = await new Promise<Torrent>((resolve, reject) => {
      const opts = { store: MemoryChunkStore!, announce: sources.trackers, urlList: sources.webseeds };
      const t = client!.add(torrentId, opts, (torrent: Torrent) => {
        resolve(torrent);
      });
      t.on('error', (e: unknown) => reject(e));
    });

    // Wait for the first piece before handing the URL to the video player.
    // Without this, the bridge serves an empty stream and the player errors.
    if (torrent.progress === 0) {
      await new Promise<void>((resolve, reject) => {
        const onDownload = () => { cleanup(); resolve(); };
        const onError = (e: unknown) => { cleanup(); reject(e); };
        const timeout = setTimeout(() => { cleanup(); resolve(); }, 15_000);
        function cleanup() {
          torrent.removeListener('download', onDownload);
          torrent.removeListener('error', onError);
          clearTimeout(timeout);
        }
        torrent.on('download', onDownload);
        torrent.on('error', onError);
      });
    }

    // Log P2P offload ratio once download completes.
    const logOffload = () => {
      const wsBytes = torrent.wires
        .filter((w) => w.type === 'webSeed')
        .reduce((sum, w) => sum + w.downloaded, 0);
      const p2pBytes = torrent.wires
        .filter((w) => w.type !== 'webSeed')
        .reduce((sum, w) => sum + w.downloaded, 0);
      const total = wsBytes + p2pBytes;
      const p2pPct = total > 0 ? Math.round((p2pBytes / total) * 100) : 0;
      console.log(
        `[webtorrent] offload: ${p2pPct}% P2P (${p2pBytes}B) / ${100 - p2pPct}% webseed (${wsBytes}B) | ${torrent.numPeers} peers`,
      );
    };
    if (torrent.progress === 1) {
      logOffload();
    } else {
      torrent.on('done', logOffload);
    }

    const bridgeUrl = await registerTorrent(torrent);

    managed.set(magnetLink, {
      torrent,
      bridgeUrl,
      refCount: 1,
      graceTimer: null,
    });

    return bridgeUrl;
  } catch (e) {
    console.warn('[webtorrent] requestUrl failed:', e);
    return null;
  }
}

/**
 * Release a reference to a magnet link. When refcount hits 0, a grace timer
 * starts — if not re-requested within RELEASE_GRACE_MS, the torrent is
 * removed from the client and unregistered from the bridge.
 */
export function release(magnetLink: string): void {
  const entry = managed.get(magnetLink);
  if (!entry) return;

  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.refCount > 0) return;

  // Clear any existing grace timer to prevent leaked timers from double-release
  if (entry.graceTimer) {
    clearTimeout(entry.graceTimer);
  }
  entry.graceTimer = setTimeout(() => {
    // Re-check: might have been re-requested during the grace period
    if (entry.refCount > 0) return;

    unregisterTorrent(entry.torrent.infoHash);
    managed.delete(magnetLink);

    if (client) {
      // destroyStore: true ensures memory-chunk-store releases its piece buffers
      client.remove(entry.torrent, { destroyStore: true }, (err?: Error) => {
        if (err) console.warn('[webtorrent] remove error:', err);
      });
    }
  }, RELEASE_GRACE_MS);
}

/** Tear down everything: all torrents, bridge server, WebTorrent client. */
export function destroyClient(): void {
  for (const [magnet, entry] of managed) {
    if (entry.graceTimer) clearTimeout(entry.graceTimer);
    managed.delete(magnet);
  }
  destroyBridge();
  if (client) {
    client.destroy();
    client = null;
    initPromise = null;
  }
}
