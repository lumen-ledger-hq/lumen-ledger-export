const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** CRC16-XModem, as used by Stellar StrKey encoding. */
export function crc16(data: Uint8Array): number {
  let crc = 0x0000;
  for (const byte of data) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function decodeBase32(input: string): Uint8Array | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of input) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/**
 * Validate a Stellar public account address ("G..." StrKey).
 * Checks length, alphabet, version byte and the CRC16 checksum, so typos
 * are caught before any network request is made.
 * Secret keys ("S...") are rejected on purpose: this tool is read-only and
 * must never be given a secret key.
 */
export function isValidAccountAddress(address: string): boolean {
  if (typeof address !== "string" || address.length !== 56) return false;
  if (!address.startsWith("G")) return false;
  const decoded = decodeBase32(address);
  if (!decoded || decoded.length !== 35) return false;
  // Version byte for ed25519 public keys is 0x30 ('G' after base32 encoding).
  if (decoded[0] !== 0x30) return false;
  const payload = decoded.subarray(0, 33);
  const expected = crc16(payload);
  const actual = decoded[33] | (decoded[34] << 8); // little-endian checksum
  return expected === actual;
}

export function assertValidAccountAddress(address: string): void {
  if (address?.startsWith("S")) {
    throw new Error(
      "That looks like a Stellar secret key (starts with 'S'). Never share or enter secret keys. " +
        "This tool is read-only and only needs a public address starting with 'G'.",
    );
  }
  if (!isValidAccountAddress(address)) {
    throw new Error(
      `Invalid Stellar account address: ${JSON.stringify(address)}. ` +
        "Expected a 56-character public address starting with 'G' with a valid checksum.",
    );
  }
}
