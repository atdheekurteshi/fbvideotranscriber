import { lookup } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';

/** Conservative public-unicast policy; never permit local or special-use targets. */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113));
  }
  if (isIP(address) === 6) {
    // Global unicast only. Reject mapped IPv4, translation/tunnel ranges,
    // IETF special assignments and documentation space, including 3fff::/20.
    const parts = address.toLowerCase().split(':');
    const first = parseInt(parts[0], 16);
    const second = parseInt(parts[1] || '0', 16);
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 &&
      !(first === 0x2001 && (second <= 0x1ff || second === 0xdb8)) &&
      !(first === 0x3fff && second <= 0xfff);
  }
  return false;
}

export function validatePublicUrl(input: string | URL): URL {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password ||
      (url.port && url.port !== '443')) throw new Error('Only public HTTPS URLs on port 443 are allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || host.endsWith('.') || host === 'localhost' || host.endsWith('.localhost') ||
      host.endsWith('.local') || (!isIP(host) && !host.includes('.')) ||
      (isIP(host) && !isPublicAddress(host))) throw new Error('URL destination is not public');
  url.hash = '';
  return url;
}

export async function resolvePublicAddress(host: string, resolver = lookup) {
  const addresses = await resolver(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) {
    throw new Error('URL resolves to a non-public destination');
  }
  return addresses[0];
}

type Options = { headers?: Record<string, string>; signal: AbortSignal };

/** Pin the validated DNS answer at connection time; TLS still verifies the hostname. */
export function requestPublicUrl(url: URL, options: Options, resolveAddress = resolvePublicAddress): Promise<Response> {
  return new Promise((resolve, reject) => {
    // Node supports this socket option; some Node 22 RequestOptions typings omit it.
    const requestOptions: https.RequestOptions & { autoSelectFamily: false } = {
      method: 'GET', agent: false, autoSelectFamily: false, signal: options.signal,
      headers: { ...options.headers, 'Accept-Encoding': 'identity' },
      lookup(host, _options, callback) {
        resolveAddress(host).then(
          item => callback(null, item.address, item.family),
          error => callback(error, '', 4));
      },
    };
    const req = https.request(url, requestOptions, res => {
      const status = res.statusCode || 502;
      const headers = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      // Do not silently interpret compressed bytes as page text or media.
      if (headers.has('content-encoding') && headers.get('content-encoding') !== 'identity') {
        res.destroy(); reject(new Error('Compressed downloads are not supported')); return;
      }
      if ([204, 205, 304].includes(status)) {
        res.resume(); resolve(new Response(null, { status, headers }));
      } else {
        resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers }));
      }
    });
    req.on('error', reject);
    req.end();
  });
}

/** Every hop gets a fresh policy check and pinned connection; one caller deadline. */
export async function fetchPublicUrl(input: string, options: Options, transport = requestPublicUrl): Promise<Response> {
  let url = validatePublicUrl(input);
  for (let redirects = 0; ; redirects++) {
    options.signal.throwIfAborted();
    const response = await transport(url, options);
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) throw new Error('Redirect destination is missing');
    if (redirects >= 5) throw new Error('Too many redirects');
    url = validatePublicUrl(new URL(location, url));
  }
}
