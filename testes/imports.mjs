/** Abre uma página e segue os imports dela, como o navegador faz. Devolve o que o servidor não entregou. */
export async function missing(page) {
  const start = new URL(page);
  const [pending, seen, lost] = [[start], new Set(), []];
  while (pending.length) {
    const url = pending.pop();
    if (url.origin !== start.origin || seen.has(url.href)) continue;
    seen.add(url.href);
    const response = await fetch(url);
    if (!response.ok) { lost.push(url.pathname); continue; }
    if (!/javascript|html/.test(response.headers.get('content-type'))) continue;
    const text = await response.text();
    for (const [, path] of text.matchAll(/(?:^\s*import .*?from |^\s*import |^\s*export .*? from |<script[^>]* src=|<link[^>]* href=)["']([^"']+)["']/gm)) pending.push(new URL(path, url));
  }
  return { lost, seen: [...seen].map((href) => new URL(href).pathname) };
}
