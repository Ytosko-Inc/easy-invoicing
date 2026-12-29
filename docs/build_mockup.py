"""Builds docs/mockup.html (desktop mockup, one self-contained file) from mockup.css, mockup.js and docs/logos."""
import base64, io, json, pathlib, runpy
from PIL import Image
D = pathlib.Path(__file__).parent; g = runpy.run_path(str(D/'build_invoice_designs.py')); R = g['R']
f = lambda n: 'data:font/woff2;base64,' + base64.b64encode((R/f'Ytosko/public/fonts/{n}-latin.woff2').read_bytes()).decode()
from PIL import ImageChops
SYMBOL = {'ab-bank':(0,.25),'bangladesh-krishi-bank':(0,.33),'bengal-commercial-bank':(0,.35),'bkash':(.6,1),'city-bank':(0,.62,0,.6),'dutch-bangla-bank':(0,.29),'global-islami-bank':(0,.38),'habib-bank':(0,.27),'hsbc':(0,.55),'meghna-bank':(.82,1,0,.75),'mercantile-bank':(0,.14,.5,.9),'modhumoti-bank':(0,.35,0,.75),'ncc-bank':(0,.33),'nrb-bank':(0,.17),'nrbc-bank':(0,.21),'one-bank':(0,.21),'prime-bank':(0,.2),'shimanto-bank':(0,.24),'southeast-bank':(0,.2),'state-bank-of-india':(0,.36),'uttara-bank':(.3,.7,0,.62)}   # part of a wide logo to show, as x0,x1,y0,y1
def trim(i): return i.crop(ImageChops.difference(i, Image.new('RGB', i.size, 'white')).convert('L').point(lambda v: 255 if v > 14 else 0).getbbox() or (0,0)+i.size)
def logo(p):
    i = Image.open(p).convert('RGBA'); w = Image.new('RGBA', i.size, 'white'); w.alpha_composite(i); i = trim(w.convert('RGB'))
    if s := SYMBOL.get(p.stem):
        x0,x1,y0,y1 = (*s,0,1)[:4]; i = trim(i.crop((round(x0*i.width),round(y0*i.height),round(x1*i.width),round(y1*i.height))))
    k = 124/max(i.size); i = i.resize((max(1,round(i.width*k)),max(1,round(i.height*k))), Image.LANCZOS); t = Image.new('RGB',(160,160),'white'); t.paste(i,((160-i.width)//2,(160-i.height)//2))
    b = io.BytesIO(); t.save(b,'WEBP',quality=88); return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()
banks = sorted(l.split('|')[0] for l in (D/'banks.txt').read_text(encoding='utf-8').splitlines() if l)
import hashlib, re, html as H
# The owner's real signature (it has phone numbers, so the built page is never committed): Ytosko-Logo/07-email-signature
SIGF = (D.parents[1]/'Ytosko-Logo/07-email-signature/html-signature/ytosko-signature.html').read_text(encoding='utf-8'); sg = SIGF.replace('\r\n', '\n'); un = lambda t: H.unescape(t).replace('\xa0', ' ')
rows = re.findall(r'letter-spacing:1\.5px[^>]*>([^<]+)</td><td[^>]*><a href="[^"]*"[^>]*>([^<]+)</a>(?:<span[^>]*> &middot; ([^<]+)</span>)?', sg); links = re.findall(r'<a href="([^"]+)" style="color:#0284C7[^>]*>([^<]+)</a>', sg)
sig0 = {'tile':re.search(r'<img src="([^"]+)" width="88"', sg)[1], 'name':re.search(r'border-bottom:3px[^>]*>([^<]+)<', sg)[1], 'line':re.sub(r'\s+', ' ', un(re.search(r'letter-spacing:2px[^>]*>([^<]+)<', sg)[1])), 'email':rows[0][1], 'phones':[[a, x, n] for a, x, n in rows[1:]],
        'meet':[un(links[0][1]).replace(' \u2192', ''), links[0][0]], 'site':[links[1][1], links[1][0]], 'social':[[n, u, i, u] for u, i, n in re.findall(r'<a href="([^"]+)"><img src="([^"]+)" width="19" height="19" alt="([^"]+)"', sg)]}
data = {'SIG0':sig0,'SIGFILE':sg,'BUILD':hashlib.sha1((D/'mockup.js').read_bytes() + (D/'mockup.css').read_bytes()).hexdigest()[:10],'PAPER':g['css'],'LOGO':g['logo'],'LOGO_D':g['logo_d'],'MARK':g['mark_n'],'MARK_W':g['uri']('emblem/svg/ytosko-emblem-white.svg'),'QR':g['qr'],'BANKS':banks,'LOGOS':{p.stem:logo(p) for p in sorted((D/'logos').glob('*.webp'))}}
fonts = f'@font-face{{font-family:SG;src:url({f("space-grotesk")}) format("woff2");font-weight:300 700}}@font-face{{font-family:Inter;src:url({f("inter")}) format("woff2");font-weight:100 900}}'
js = 'const ' + ','.join(f'{k}={json.dumps(v)}' for k,v in data.items()).replace('</','<\\/') + ';\n' + (D/'mockup.js').read_text(encoding='utf-8')
html = f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=1440"><title>Ytosko Invoice, desktop mockup</title><style>{fonts}\n{(D/"mockup.css").read_text(encoding="utf-8")}</style></head><body><div class="app"><aside><img src="{g["logo"]}" alt="Ytosko"></aside><main id="main"></main></div><dialog id="dlg"></dialog><dialog id="dlg2"></dialog><div id="login"></div><div id="toast" role="status"></div><script>{js}</script></body></html>'
for n in ('mockup.html','index.html'): (D/n).write_text(html, encoding='utf-8')   # index.html is what the local preview server shows
print(len(html)//1024,'KB', len(data['LOGOS']),'logos; without one:',[b for b in banks if ''.join(c if c.isalnum() else '-' for c in b.lower()).replace('--','-').strip('-') not in data['LOGOS']])
