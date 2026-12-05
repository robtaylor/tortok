import { infoHashOf } from './magnet';

const HASH = '5ebce679021ed7bed6bc59bbdc35276c03a3fd04';

describe('infoHashOf', () => {
  it('reads the hash from a magnet that names no host', () => {
    expect(infoHashOf(`magnet:?xt=urn:btih:${HASH}&dn=bbb-01.mp4`)).toBe(HASH);
  });

  it('reads it wherever it sits, in either case', () => {
    expect(infoHashOf(`magnet:?dn=x&xt=urn:btih:${HASH.toUpperCase()}`)).toBe(HASH);
  });

  it('gives null for a magnet without a hex hash', () => {
    expect(infoHashOf('magnet:?dn=x')).toBeNull();
    expect(infoHashOf(`magnet:?xt=urn:btih:${HASH}0`)).toBeNull();
    expect(infoHashOf('magnet:?xt=urn:btih:CNIWZSQCD3L33VV4LG53YNJHNQB2H7IE')).toBeNull();
  });
});
