import { BYTES_PER_SECOND, EXCERPT_SECONDS } from "../services/trackCutter";

/** Quadros MPEG-1 Layer III, 128 kbps, 44,1 kHz, em dois canais, do começo ao fim: o que dá para emendar no ar. */
export function isBroadcastMp3(audio: Buffer): boolean {
  if (audio.length < 10 * BYTES_PER_SECOND || audio.length > (EXCERPT_SECONDS + 1) * BYTES_PER_SECOND) return false;
  let at = 0;
  while (at < audio.length) {
    const [sync, version, rate, mode] = audio.subarray(at, at + 4);
    // 0xFB: MPEG-1 Layer III sem CRC; 0x90/0x92: 128 kbps a 44,1 kHz, sem e com o byte de ajuste; modo 3 é mono.
    if (sync !== 0xff || version !== 0xfb || rate === undefined || mode === undefined || (rate & 0xfc) !== 0x90 || mode >= 0xc0) return false;
    at += rate & 2 ? 418 : 417;
  }
  return at === audio.length;
}
