/**
 * Shared self-contained URL payload compression & shareable prototype URL utilities.
 * Works identically in Node.js (Express) and Browser (Vite/React) with zero external deps.
 */

const KEY_STR_URI_SAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';

const baseReverseDic = new Map<string, number>();
for (let i = 0; i < KEY_STR_URI_SAFE.length; i++) {
  baseReverseDic.set(KEY_STR_URI_SAFE.charAt(i), i);
}

function lzCompress(
  uncompressed: string,
  bitsPerChar: number,
  getCharFromInt: (a: number) => string
): string {
  if (uncompressed == null) return '';
  let i: number;
  let value: number;
  const contextDictionary: Record<string, number> = Object.create(null);
  const contextDictionaryToCreate: Record<string, boolean> = Object.create(null);
  let contextC = '';
  let contextWC = '';
  let contextW = '';
  let contextEnlargeIn = 2;
  let contextDictSize = 3;
  let contextNumBits = 2;
  const contextData: string[] = [];
  let contextDataVal = 0;
  let contextDataPosition = 0;

  for (let ii = 0; ii < uncompressed.length; ii += 1) {
    contextC = uncompressed.charAt(ii);
    if (!(contextC in contextDictionary)) {
      contextDictionary[contextC] = contextDictSize++;
      contextDictionaryToCreate[contextC] = true;
    }

    contextWC = contextW + contextC;
    if (contextWC in contextDictionary) {
      contextW = contextWC;
    } else {
      if (contextW in contextDictionaryToCreate) {
        if (contextW.charCodeAt(0) < 256) {
          for (i = 0; i < contextNumBits; i++) {
            contextDataVal = contextDataVal << 1;
            if (contextDataPosition === bitsPerChar - 1) {
              contextDataPosition = 0;
              contextData.push(getCharFromInt(contextDataVal));
              contextDataVal = 0;
            } else {
              contextDataPosition++;
            }
          }
          value = contextW.charCodeAt(0);
          for (i = 0; i < 8; i++) {
            contextDataVal = (contextDataVal << 1) | (value & 1);
            if (contextDataPosition === bitsPerChar - 1) {
              contextDataPosition = 0;
              contextData.push(getCharFromInt(contextDataVal));
              contextDataVal = 0;
            } else {
              contextDataPosition++;
            }
            value = value >> 1;
          }
        } else {
          value = 1;
          for (i = 0; i < contextNumBits; i++) {
            contextDataVal = (contextDataVal << 1) | value;
            if (contextDataPosition === bitsPerChar - 1) {
              contextDataPosition = 0;
              contextData.push(getCharFromInt(contextDataVal));
              contextDataVal = 0;
            } else {
              contextDataPosition++;
            }
            value = 0;
          }
          value = contextW.charCodeAt(0);
          for (i = 0; i < 16; i++) {
            contextDataVal = (contextDataVal << 1) | (value & 1);
            if (contextDataPosition === bitsPerChar - 1) {
              contextDataPosition = 0;
              contextData.push(getCharFromInt(contextDataVal));
              contextDataVal = 0;
            } else {
              contextDataPosition++;
            }
            value = value >> 1;
          }
        }
        contextEnlargeIn--;
        if (contextEnlargeIn === 0) {
          contextEnlargeIn = Math.pow(2, contextNumBits);
          contextNumBits++;
        }
        delete contextDictionaryToCreate[contextW];
      } else {
        value = contextDictionary[contextW];
        for (i = 0; i < contextNumBits; i++) {
          contextDataVal = (contextDataVal << 1) | (value & 1);
          if (contextDataPosition === bitsPerChar - 1) {
            contextDataPosition = 0;
            contextData.push(getCharFromInt(contextDataVal));
            contextDataVal = 0;
          } else {
            contextDataPosition++;
          }
          value = value >> 1;
        }
      }
      contextEnlargeIn--;
      if (contextEnlargeIn === 0) {
        contextEnlargeIn = Math.pow(2, contextNumBits);
        contextNumBits++;
      }
      contextDictionary[contextWC] = contextDictSize++;
      contextW = String(contextC);
    }
  }

  if (contextW !== '') {
    if (contextW in contextDictionaryToCreate) {
      if (contextW.charCodeAt(0) < 256) {
        for (i = 0; i < contextNumBits; i++) {
          contextDataVal = contextDataVal << 1;
          if (contextDataPosition === bitsPerChar - 1) {
            contextDataPosition = 0;
            contextData.push(getCharFromInt(contextDataVal));
            contextDataVal = 0;
          } else {
            contextDataPosition++;
          }
        }
        value = contextW.charCodeAt(0);
        for (i = 0; i < 8; i++) {
          contextDataVal = (contextDataVal << 1) | (value & 1);
          if (contextDataPosition === bitsPerChar - 1) {
            contextDataPosition = 0;
            contextData.push(getCharFromInt(contextDataVal));
            contextDataVal = 0;
          } else {
            contextDataPosition++;
          }
          value = value >> 1;
        }
      } else {
        value = 1;
        for (i = 0; i < contextNumBits; i++) {
          contextDataVal = (contextDataVal << 1) | value;
          if (contextDataPosition === bitsPerChar - 1) {
            contextDataPosition = 0;
            contextData.push(getCharFromInt(contextDataVal));
            contextDataVal = 0;
          } else {
            contextDataPosition++;
          }
          value = 0;
        }
        value = contextW.charCodeAt(0);
        for (i = 0; i < 16; i++) {
          contextDataVal = (contextDataVal << 1) | (value & 1);
          if (contextDataPosition === bitsPerChar - 1) {
            contextDataPosition = 0;
            contextData.push(getCharFromInt(contextDataVal));
            contextDataVal = 0;
          } else {
            contextDataPosition++;
          }
          value = value >> 1;
        }
      }
      contextEnlargeIn--;
      if (contextEnlargeIn === 0) {
        contextEnlargeIn = Math.pow(2, contextNumBits);
        contextNumBits++;
      }
      delete contextDictionaryToCreate[contextW];
    } else {
      value = contextDictionary[contextW];
      for (i = 0; i < contextNumBits; i++) {
        contextDataVal = (contextDataVal << 1) | (value & 1);
        if (contextDataPosition === bitsPerChar - 1) {
          contextDataPosition = 0;
          contextData.push(getCharFromInt(contextDataVal));
          contextDataVal = 0;
        } else {
          contextDataPosition++;
        }
        value = value >> 1;
      }
    }
    contextEnlargeIn--;
    if (contextEnlargeIn === 0) {
      contextEnlargeIn = Math.pow(2, contextNumBits);
      contextNumBits++;
    }
  }

  value = 2;
  for (i = 0; i < contextNumBits; i++) {
    contextDataVal = (contextDataVal << 1) | (value & 1);
    if (contextDataPosition === bitsPerChar - 1) {
      contextDataPosition = 0;
      contextData.push(getCharFromInt(contextDataVal));
      contextDataVal = 0;
    } else {
      contextDataPosition++;
    }
    value = value >> 1;
  }

  while (true) {
    contextDataVal = contextDataVal << 1;
    if (contextDataPosition === bitsPerChar - 1) {
      contextData.push(getCharFromInt(contextDataVal));
      break;
    } else {
      contextDataPosition++;
    }
  }

  return contextData.join('');
}

function lzDecompress(
  length: number,
  resetValue: number,
  getNextValue: (index: number) => number
): string | null {
  const dictionary: string[] = [];
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;
  let entry = '';
  const result: string[] = [];
  let i: number;
  let w: string;
  let bits = 0;
  let resb: number;
  let maxpower = Math.pow(2, 2);
  let power = 1;
  let c: string;
  const data = { val: getNextValue(0), position: resetValue, index: 1 };

  for (i = 0; i < 3; i += 1) {
    dictionary[i] = String(i);
  }

  while (power !== maxpower) {
    resb = data.val & data.position;
    data.position >>= 1;
    if (data.position === 0) {
      data.position = resetValue;
      data.val = getNextValue(data.index++);
    }
    bits |= (resb > 0 ? 1 : 0) * power;
    power <<= 1;
  }

  const next = bits;
  switch (next) {
    case 0:
      bits = 0;
      maxpower = Math.pow(2, 8);
      power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) {
          data.position = resetValue;
          data.val = getNextValue(data.index++);
        }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      c = String.fromCharCode(bits);
      break;
    case 1:
      bits = 0;
      maxpower = Math.pow(2, 16);
      power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) {
          data.position = resetValue;
          data.val = getNextValue(data.index++);
        }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      c = String.fromCharCode(bits);
      break;
    case 2:
      return '';
    default:
      return null;
  }

  dictionary[3] = c;
  w = c;
  result.push(c);

  while (true) {
    if (data.index > length) {
      return null;
    }

    bits = 0;
    maxpower = Math.pow(2, numBits);
    power = 1;
    while (power !== maxpower) {
      resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = resetValue;
        data.val = getNextValue(data.index++);
      }
      bits |= (resb > 0 ? 1 : 0) * power;
      power <<= 1;
    }

    let cc = bits;
    switch (cc) {
      case 0:
        bits = 0;
        maxpower = Math.pow(2, 8);
        power = 1;
        while (power !== maxpower) {
          resb = data.val & data.position;
          data.position >>= 1;
          if (data.position === 0) {
            data.position = resetValue;
            data.val = getNextValue(data.index++);
          }
          bits |= (resb > 0 ? 1 : 0) * power;
          power <<= 1;
        }
        dictionary[dictSize++] = String.fromCharCode(bits);
        cc = dictSize - 1;
        enlargeIn--;
        break;
      case 1:
        bits = 0;
        maxpower = Math.pow(2, 16);
        power = 1;
        while (power !== maxpower) {
          resb = data.val & data.position;
          data.position >>= 1;
          if (data.position === 0) {
            data.position = resetValue;
            data.val = getNextValue(data.index++);
          }
          bits |= (resb > 0 ? 1 : 0) * power;
          power <<= 1;
        }
        dictionary[dictSize++] = String.fromCharCode(bits);
        cc = dictSize - 1;
        enlargeIn--;
        break;
      case 2:
        return result.join('');
    }

    if (enlargeIn === 0) {
      enlargeIn = Math.pow(2, numBits);
      numBits++;
    }

    if (dictionary[cc]) {
      entry = dictionary[cc];
    } else if (cc === dictSize) {
      entry = w + w.charAt(0);
    } else {
      return null;
    }
    result.push(entry);

    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn--;

    w = entry;

    if (enlargeIn === 0) {
      enlargeIn = Math.pow(2, numBits);
      numBits++;
    }
  }
}

export function compressPrototypePayload(input: string): string {
  if (!input) return '';
  return lzCompress(input, 6, (a) => KEY_STR_URI_SAFE.charAt(a));
}

export function decompressPrototypePayload(input: string): string | null {
  if (!input) return '';
  const cleaned = input.trim().replace(/ /g, '+');
  try {
    return lzDecompress(cleaned.length, 32, (index) => {
      return baseReverseDic.get(cleaned.charAt(index)) ?? 0;
    });
  } catch {
    return null;
  }
}

/**
 * Rewrites relative `/assets/...` paths inside prototype HTML to absolute `<origin>/assets/...`
 * so sandboxed `srcdoc` frames and cross-tab shared previews load industry imagery reliably
 * without breaking internal `#anchor` links.
 */
export function normalizePrototypeAssetsForOrigin(html: string, origin?: string): string {
  const source = String(html || '');
  const cleanOrigin = String(origin || '').replace(/\/+$/, '');
  if (!cleanOrigin || !source) return source;
  return source
    .replace(/(\b(?:src|href|poster)\s*=\s*["'])\/assets\//gi, `$1${cleanOrigin}/assets/`)
    .replace(/(\burl\(\s*["']?)\/assets\//gi, `$1${cleanOrigin}/assets/`);
}

const MAX_SHARE_HASH_CHARS = 48000;

export function buildShareablePrototypeUrl(
  missionId: string,
  htmlContent?: string | null,
  origin?: string
): string {
  const cleanId = String(missionId || 'preview').trim() || 'preview';
  const cleanOrigin = String(
    origin || (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  ).replace(/\/+$/, '');
  const basePath = `${cleanOrigin}/prototype/${encodeURIComponent(cleanId)}`;
  const rawHtml = typeof htmlContent === 'string' ? htmlContent.trim() : '';
  if (rawHtml.length < 120) {
    return basePath;
  }
  const normalizedHtml = cleanOrigin ? normalizePrototypeAssetsForOrigin(rawHtml, cleanOrigin) : rawHtml;
  const compressed = compressPrototypePayload(normalizedHtml);
  if (!compressed || compressed.length > MAX_SHARE_HASH_CHARS) {
    return basePath;
  }
  return `${basePath}#p=${compressed}`;
}

export function isValidPrototypeHtml(content?: string | null): boolean {
  const trimmed = String(content || '').trim();
  if (trimmed.length < 120) return false;
  return /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(trimmed);
}

/**
 * ES5-compatible browser decoder for Express preview shell fallback hydration.
 */
export const BROWSER_PROTOTYPE_DECOMPRESSOR_JS = `
function decompressPhoenixPayload(input) {
  if (!input) return null;
  var keyStr = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$";
  var rev = {};
  for (var i = 0; i < keyStr.length; i++) rev[keyStr.charAt(i)] = i;
  var cleaned = String(input).replace(/\\s+/g, "").replace(/ /g, "+");
  var length = cleaned.length;
  var resetValue = 32;
  var dictionary = ["0", "1", "2"];
  var enlargeIn = 4, dictSize = 4, numBits = 3, entry = "", result = [];
  var w, bits = 0, resb, maxpower = 4, power = 1, c;
  var data = { val: rev[cleaned.charAt(0)] || 0, position: resetValue, index: 1 };
  while (power !== maxpower) {
    resb = data.val & data.position;
    data.position >>= 1;
    if (data.position === 0) { data.position = resetValue; data.val = rev[cleaned.charAt(data.index++)] || 0; }
    bits |= (resb > 0 ? 1 : 0) * power;
    power <<= 1;
  }
  switch (bits) {
    case 0:
      bits = 0; maxpower = 256; power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) { data.position = resetValue; data.val = rev[cleaned.charAt(data.index++)] || 0; }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      c = String.fromCharCode(bits);
      break;
    case 1:
      bits = 0; maxpower = 65536; power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) { data.position = resetValue; data.val = rev[cleaned.charAt(data.index++)] || 0; }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      c = String.fromCharCode(bits);
      break;
    case 2:
      return "";
    default:
      return null;
  }
  dictionary[3] = c;
  w = c;
  result.push(c);
  while (true) {
    if (data.index > length) return null;
    bits = 0; maxpower = Math.pow(2, numBits); power = 1;
    while (power !== maxpower) {
      resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) { data.position = resetValue; data.val = rev[cleaned.charAt(data.index++)] || 0; }
      bits |= (resb > 0 ? 1 : 0) * power;
      power <<= 1;
    }
    var cc = bits;
    if (cc === 0) {
      bits = 0; maxpower = 256; power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) { data.position = resetValue; data.val = rev[cleaned.charAt(data.index++)] || 0; }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      dictionary[dictSize++] = String.fromCharCode(bits);
      cc = dictSize - 1;
      enlargeIn--;
    } else if (cc === 1) {
      bits = 0; maxpower = 65536; power = 1;
      while (power !== maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position === 0) { data.position = resetValue; data.val = rev[cleaned.charAt(data.index++)] || 0; }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      dictionary[dictSize++] = String.fromCharCode(bits);
      cc = dictSize - 1;
      enlargeIn--;
    } else if (cc === 2) {
      return result.join("");
    }
    if (enlargeIn === 0) { enlargeIn = Math.pow(2, numBits); numBits++; }
    if (dictionary[cc]) entry = dictionary[cc];
    else if (cc === dictSize) entry = w + w.charAt(0);
    else return null;
    result.push(entry);
    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn--;
    w = entry;
    if (enlargeIn === 0) { enlargeIn = Math.pow(2, numBits); numBits++; }
  }
}
`;
