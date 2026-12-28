/**
 * Full address of a path as the visitor's browser knows it.
 *
 * Behind a proxy the server sees requests addressed to itself ("http://localhost:3000"), so a redirect built from
 * `request.url` sends people to their own computer. APP_URL is the public address. `requestUrl` is only the fallback
 * for local development, where the two are the same.
 */
export function publicUrl(path: string, requestUrl: string): string {
  return new URL(path, process.env.APP_URL || requestUrl).toString();
}
