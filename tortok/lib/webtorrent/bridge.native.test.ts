// Unit tests for the bridge: its read-ahead (which bytes it reads, and that
// it settles however the stream ends) and how it paces what it serves. Real
// sockets need a device; the end-to-end tests cover those. Run with
// `npm test`.

jest.mock('react-native-tcp-socket', () => ({
  __esModule: true,
  default: {
    // The bridge's connection handler is kept, for tests to hand it a socket.
    createServer: (onConnection: unknown) => {
      (globalThis as { __bridgeConnect?: unknown }).__bridgeConnect = onConnection;
      return {
        listen: (_options: unknown, listening: () => void) => listening(),
        address: () => ({ port: 4321 }),
        close: () => {},
      };
    },
  },
}));

import { readAhead, registerTorrent } from './bridge.native';
import type { Torrent, TorrentFile } from './types';

const INFO_HASH = 'a'.repeat(40);

type Listener = (arg?: unknown) => void;

/** A torrent file whose one read stream the test drives by hand. */
function fakeFile(length: number) {
  const listeners: Record<string, Listener> = {};
  const opened: { start?: number; end?: number }[] = [];
  let destroyed = false;
  let paused = false;
  let resumes = 0;
  const emit = (event: string, arg?: unknown) => listeners[event]?.(arg);
  const file: TorrentFile = {
    name: 'clip.mp4',
    path: 'clip.mp4',
    length,
    createReadStream: (opts) => {
      opened.push(opts ?? {});
      const stream = {
        on: (event: string, cb: Listener) => {
          listeners[event] = cb;
          return stream;
        },
        pause: () => { paused = true; },
        resume: () => {
          paused = false;
          resumes++;
        },
        // As streamx does: destroying a stream closes it, with no error.
        destroy: () => {
          destroyed = true;
          emit('close');
        },
      };
      return stream;
    },
  };
  return { file, opened, emit, isDestroyed: () => destroyed, isPaused: () => paused, resumes: () => resumes };
}

/** A socket the bridge is handed. It takes a write when the test acknowledges it. */
function fakeSocket() {
  const listeners: Record<string, Listener[]> = {};
  const written: { bytes: number; taken: (err?: Error) => void }[] = [];
  let head = '';
  let destroyed = false;
  const sock = {
    on: (event: string, cb: Listener) => {
      (listeners[event] ??= []).push(cb);
      return sock;
    },
    // The response head is a string with no callback; the rest are pieces of the file.
    write: (data: string | Uint8Array, _encoding?: unknown, taken?: (err?: Error) => void) => {
      if (typeof data === 'string') head += data;
      else written.push({ bytes: data.length, taken: taken ?? (() => {}) });
      return true;
    },
    end: () => {},
    destroy: () => { destroyed = true; },
  };
  const emit = (event: string, arg?: unknown) => [...(listeners[event] ?? [])].forEach((cb) => cb(arg));
  return { sock, emit, written, head: () => head, isDestroyed: () => destroyed };
}

/** Connect a socket to the bridge and ask it for a URL's path. */
function request(url: string) {
  const socket = fakeSocket();
  (globalThis as unknown as { __bridgeConnect: (sock: unknown) => void }).__bridgeConnect(socket.sock);
  socket.emit('data', `GET ${new URL(url).pathname} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`);
  return socket;
}

/** Register a one-file torrent and return its bridge URL with the fake file's controls. */
async function registered(length = 1_000_000) {
  const fake = fakeFile(length);
  const url = await registerTorrent({ infoHash: INFO_HASH, files: [fake.file] } as unknown as Torrent);
  return { url, ...fake };
}

const bytes = (n: number) => ({ length: n });

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

test('the bridge URL names the torrent and its file on this device', async () => {
  const { url } = await registered();
  expect(url).toBe(`http://127.0.0.1:4321/${INFO_HASH}/clip.mp4`);
});

test('reads the first bytes of the file and resolves with how many came', async () => {
  const { url, opened, emit } = await registered();
  const read = readAhead(url, 4096, new AbortController().signal);
  expect(opened).toEqual([{ start: 0, end: 4095 }]);
  emit('data', bytes(3000));
  emit('data', bytes(1096));
  emit('end');
  emit('close');
  await expect(read).resolves.toBe(4096);
});

test('reads no further than the file goes', async () => {
  const { url, opened, emit } = await registered(100);
  const read = readAhead(url, 4096, new AbortController().signal);
  expect(opened).toEqual([{ start: 0, end: 99 }]);
  emit('data', bytes(100));
  emit('close');
  await expect(read).resolves.toBe(100);
});

test('rejects a URL nothing is registered at', async () => {
  await registered();
  await expect(readAhead(`http://127.0.0.1:4321/${'b'.repeat(40)}/clip.mp4`, 4096, new AbortController().signal))
    .rejects.toThrow('nothing registered');
});

test('an abort destroys the stream and rejects', async () => {
  const { url, emit, isDestroyed } = await registered();
  const abort = new AbortController();
  const read = readAhead(url, 4096, abort.signal);
  emit('data', bytes(1000));
  abort.abort();
  expect(isDestroyed()).toBe(true);
  await expect(read).rejects.toThrow('aborted');
});

test('a signal already aborted opens no stream', async () => {
  const { url, opened } = await registered();
  const abort = new AbortController();
  abort.abort();
  await expect(readAhead(url, 4096, abort.signal)).rejects.toThrow('aborted');
  expect(opened).toEqual([]);
});

test('a stream closed under it, as when the torrent is removed, resolves with what was read', async () => {
  const { url, emit } = await registered();
  const read = readAhead(url, 4096, new AbortController().signal);
  emit('data', bytes(1000));
  emit('close');
  await expect(read).resolves.toBe(1000);
});

test("rejects with the stream's error", async () => {
  const { url, emit } = await registered();
  const read = readAhead(url, 4096, new AbortController().signal);
  emit('error', new Error('piece failed its hash'));
  emit('close');
  await expect(read).rejects.toThrow('piece failed its hash');
});

describe('serving a request', () => {
  const sizes = (written: { bytes: number }[]) => written.map((w) => w.bytes);

  test('sends the head, then each piece once the socket has taken the one before', async () => {
    const { url, opened, emit, isPaused } = await registered(100);
    const socket = request(url);
    expect(opened).toEqual([{ start: 0, end: 99 }]);
    expect(socket.head()).toMatch(/^HTTP\/1\.1 200 OK\r\n[\s\S]*Content-Length: 100\r\n/);

    emit('data', new Uint8Array(60));
    expect(sizes(socket.written)).toEqual([60]);
    expect(isPaused()).toBe(true);

    socket.written[0].taken();
    expect(isPaused()).toBe(false);
    emit('data', new Uint8Array(40));
    expect(sizes(socket.written)).toEqual([60, 40]);
  });

  test('writes a large piece 16 KB at a time, and reads on once after the last', async () => {
    const { url, emit, isPaused, resumes } = await registered();
    const socket = request(url);
    emit('data', new Uint8Array(40_000));
    expect(sizes(socket.written)).toEqual([16_384]);

    socket.written[0].taken();
    expect(sizes(socket.written)).toEqual([16_384, 16_384]);
    socket.written[1].taken();
    expect(sizes(socket.written)).toEqual([16_384, 16_384, 7_232]);
    expect(isPaused()).toBe(true);
    expect(resumes()).toBe(0);

    socket.written[2].taken();
    expect(isPaused()).toBe(false);
    expect(resumes()).toBe(1);
  });

  test('the player hanging up destroys the stream, and nothing more is written', async () => {
    const { url, emit, isDestroyed, resumes } = await registered();
    const socket = request(url);
    emit('data', new Uint8Array(40_000));
    socket.emit('close');
    expect(isDestroyed()).toBe(true);

    socket.written[0].taken(); // an acknowledgement that arrives after the close
    expect(sizes(socket.written)).toEqual([16_384]);
    expect(resumes()).toBe(0);
  });

  test('a write that fails ends the request', async () => {
    const { url, emit } = await registered();
    const socket = request(url);
    emit('data', new Uint8Array(40_000));
    socket.written[0].taken(new Error('EPIPE'));
    expect(socket.isDestroyed()).toBe(true);
    expect(sizes(socket.written)).toEqual([16_384]);
  });
});
