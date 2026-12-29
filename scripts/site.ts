import { existsSync, readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { brand } from '../brand';

/**
 * Puts your address and app name into index.html, 404.html, app.html and the files in site/ (robots.txt, sitemap.xml, llms.txt, manifest).
 * The address is `appUrl` in deploy.json when you deploy, and APP_URL in .dev.vars on your computer.
 */
export function site(): Plugin {
  const local = existsSync('.dev.vars') ? /^APP_URL="(.+)"/m.exec(readFileSync('.dev.vars', 'utf8'))?.[1] : null;
  const url: string = process.env.DEPLOY ? JSON.parse(readFileSync('deploy.json', 'utf8')).appUrl : (local ?? 'http://localhost:5170');
  const fill = (text: string) => text.replaceAll('%SITE%', url.replace(/\/+$/, '')).replaceAll('%APP%', brand.appName).replaceAll('%BRAND%', brand.name);
  const read = (name: string) => fill(readFileSync(`site/${name}`, 'utf8')), names = readdirSync('site');
  const types: Record<string, string> = { txt: 'text/plain; charset=utf-8', xml: 'application/xml', webmanifest: 'application/manifest+json' };
  return {
    name: 'site',
    transformIndexHtml: { order: 'pre', handler: fill },
    configureServer: (server) => { server.middlewares.use((req, res, next) => {
      const name = names.find((n) => req.url === `/${n}`); if (!name) return next();
      res.setHeader('content-type', types[name.split('.').pop()!]!); res.end(read(name));
    }); },
    generateBundle() { if (this.environment.name === 'client') for (const fileName of names) this.emitFile({ type: 'asset', fileName, source: read(fileName) }); },
  };
}
