export function hasMp3FrameHeader(audio) {
  let offset = 0;
  if (audio.toString('ascii', 0, 3) === 'ID3') {
    if (audio.length < 10 || audio.subarray(6, 10).some((byte) => byte & 0x80)) return false;
    const tagSize = audio.subarray(6, 10).reduce((size, byte) => (size << 7) | byte, 0);
    const footerSize = audio[3] === 4 && (audio[5] & 0x10) ? 10 : 0;
    offset = 10 + tagSize + footerSize;
  }
  if (audio.length - offset < 24) return false;
  const [sync, versionAndLayer, rateAndSample] = audio.subarray(offset, offset + 3);
  const bitRateIndex = rateAndSample >> 4;
  return sync === 0xff && (versionAndLayer & 0xe0) === 0xe0 && (versionAndLayer & 0x18) !== 0x08
    && (versionAndLayer & 0x06) === 0x02 && bitRateIndex > 0 && bitRateIndex < 15 && (rateAndSample & 0x0c) !== 0x0c;
}
