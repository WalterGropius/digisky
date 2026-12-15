// Approximate location from the request's IP address, resolved by Vercel's
// edge network (no third-party lookup, nothing stored).

export function locationFromHeaders(h: Headers) {
  const lat = parseFloat(h.get('x-vercel-ip-latitude') ?? '');
  const lon = parseFloat(h.get('x-vercel-ip-longitude') ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const decode = (v: string | null) => {
    if (!v) return undefined;
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  return {
    lat,
    lon,
    city: decode(h.get('x-vercel-ip-city')),
    region: decode(h.get('x-vercel-ip-country-region')),
    country: h.get('x-vercel-ip-country') ?? undefined,
    timezone: h.get('x-vercel-ip-timezone') ?? undefined,
  };
}

export function GET(request: Request): Response {
  const loc = locationFromHeaders(request.headers);
  return Response.json(loc ?? { error: 'Location unavailable' }, {
    status: loc ? 200 : 404,
    headers: {
      'cache-control': 'private, no-store',
      'access-control-allow-origin': '*',
    },
  });
}
