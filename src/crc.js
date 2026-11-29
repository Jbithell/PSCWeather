/**
 * CRC-CCITT as used by the Davis serial protocol (section XII of the manual).
 * Running it over a block that includes its trailing 2 CRC bytes gives 0 if the block is intact.
 */
const table = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let crc = i << 8;
  for (let bit = 0; bit < 8; bit++) {
    crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  table[i] = crc;
}
/**
 * @param {Buffer} buffer
 * @returns {number} 16 bit CRC
 */
const crc16 = (buffer) => {
  let crc = 0;
  for (const byte of buffer) {
    crc = (table[(crc >> 8) ^ byte] ^ (crc << 8)) & 0xffff;
  }
  return crc;
};
module.exports = crc16;
