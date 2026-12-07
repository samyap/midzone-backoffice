// Cloudflare Pages Function: POST /api/places
// Searches Google Maps (Places API "Text Search (New)") for businesses.
// The Google key lives ONLY here, as the encrypted Cloudflare secret GOOGLE_PLACES_KEY.
// The whole site (including this function) is behind Cloudflare Access.

const FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber',
  'places.internationalPhoneNumber', 'places.websiteUri', 'places.rating', 'places.userRatingCount',
  'places.businessStatus', 'places.googleMapsUri', 'places.primaryTypeDisplayName', 'nextPageToken',
].join(',');

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export async function onRequestPost({ request, env }) {
  // Cloudflare Access adds this header after a successful login. No header = request did not pass the login.
  if (!request.headers.get('Cf-Access-Jwt-Assertion') && env.REQUIRE_ACCESS !== 'false') {
    return json({ error: 'not_logged_in', message: 'Please log in through Cloudflare Access.' }, 401);
  }
  if (!env.GOOGLE_PLACES_KEY) {
    return json({ error: 'not_configured', message: 'Google key not set. Add GOOGLE_PLACES_KEY in Cloudflare Pages → Settings → Variables and Secrets.' }, 503);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request', message: 'Invalid JSON.' }, 400); }
  const query = String(body.query || '').trim().slice(0, 120);
  const pageToken = body.pageToken ? String(body.pageToken).slice(0, 2000) : undefined;
  if (query.length < 3) return json({ error: 'bad_request', message: 'Type a business type and area, e.g. "bakery in Cheras".' }, 400);

  const g = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_PLACES_KEY, 'X-Goog-FieldMask': FIELDS },
    body: JSON.stringify({ textQuery: query, regionCode: 'MY', languageCode: 'en', pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
  });
  const data = await g.json().catch(() => ({}));
  if (!g.ok) {
    const msg = data?.error?.message || `Google returned ${g.status}`;
    const quota = g.status === 429 || /quota|exhausted/i.test(msg);
    return json({ error: quota ? 'quota' : 'google_error', message: quota ? 'Daily search limit reached (free-tier safety cap). Try again tomorrow.' : msg }, quota ? 429 : 502);
  }
  const places = (data.places || []).map(p => ({
    placeId: p.id,
    name: p.displayName?.text || '',
    address: p.formattedAddress || '',
    phone: p.nationalPhoneNumber || '',
    phoneIntl: p.internationalPhoneNumber || '',
    website: p.websiteUri || '',
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? 0,
    status: p.businessStatus || '',
    mapsUrl: p.googleMapsUri || '',
    category: p.primaryTypeDisplayName?.text || '',
  }));
  return json({ places, nextPageToken: data.nextPageToken || null });
}

export const onRequest = () => json({ error: 'method_not_allowed' }, 405);
