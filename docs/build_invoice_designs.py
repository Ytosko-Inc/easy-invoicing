"""Builds docs/invoice-designs.html: the invoice designs with made-up data."""
import base64, pathlib, re
R = pathlib.Path(__file__).resolve().parents[2]; L = R/'Ytosko-Logo/01-logo'
font = base64.b64encode((R/'Ytosko/public/fonts/space-grotesk-latin.woff2').read_bytes()).decode()
uri = lambda p: 'data:image/svg+xml;base64,' + base64.b64encode((L/p).read_bytes()).decode()
logo, logo_d = uri('horizontal/svg/ytosko-horizontal-full-color.svg'), uri('horizontal/svg/ytosko-horizontal-full-color-dark.svg')
mark, mark_n = uri('emblem/svg/ytosko-emblem-full-color.svg'), uri('emblem/svg/ytosko-emblem-navy.svg')
import io, segno
_b = io.BytesIO(); segno.make('https://inv.ytosko.dev/i/example', error='m').save(_b, kind='svg', border=0, dark='#0F172A', scale=1)
qr = 'data:image/svg+xml;base64,' + base64.b64encode(_b.getvalue()).decode()
items = [('Website design','Landing page and five inner pages','1','£850.00','£850.00'),
         ('Automation setup','Lead form to CRM, with email alerts','7 h','£50.00','£350.00'),
         ('Monthly support','1 to 31 December 2026','1','£120.00','£120.00')]
rows = ''.join(f'<tr><td><b>{a}</b><span>{b}</span></td><td>{q}</td><td>{p}</td><td>{t}</td></tr>' for a,b,q,p,t in items)
table = f'<table><thead><tr><th>Description</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead><tbody>{rows}</tbody></table>'
sums = '<div class="sum"><div><span>Subtotal</span><span>£1,320.00</span></div><div><span>Discount</span><span>-£120.00</span></div><div><span>Tax (0%)</span><span>£0.00</span></div><div class="t"><span>Total due</span><span>£1,200.00</span></div></div>'
frm = '<section><h3>From</h3><b>Ytosko</b><br>Saiki Sarkar<br>Your street address<br>Sylhet, Bangladesh<br>ytosko@ytosko.dev<br>Tax ID: your number</section>'
to = '<section><h3>Billed to</h3><div class="cl"><div><b>Example Studio</b><br>Alex Morgan<br>12 Sample Street<br>London SE1 0AA<br>United Kingdom</div></div></section>'
det = '<section><h3>Details</h3><dl><dt>Issued</dt><dd>29 Dec 2026</dd><dt>Due</dt><dd>12 Jan 2027</dd><dt>Terms</dt><dd>14 days</dd><dt>Your PO</dt><dd>PO-1042</dd><dt>Currency</dt><dd>GBP</dd></dl></section>'
pay = '<section><h3>How to pay</h3><dl><dt>Account name</dt><dd>Saiki Sarkar</dd><dt>Account number</dt><dd>0000 0000 0000</dd><dt>Bank</dt><dd>Example Bank PLC, Sample Branch</dd><dt>SWIFT</dt><dd>XXXXBDDH</dd><dt>Routing</dt><dd>000000000</dd><dt>Reference</dt><dd class="ref">INV-2026-014</dd></dl></section>'
foot = f'<footer><img src="{qr}" alt="QR code for the online invoice"><div><b>View or download this invoice online</b><br>Scan the code, or use the link in your email.</div><div class="ty"><b>Thank you for your business.</b><br>www.ytosko.dev</div></footer>'
# made-up client logos in the shapes clients really upload
svg = lambda w,h,x: 'data:image/svg+xml;base64,' + base64.b64encode(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{x}</svg>'.encode()).decode()
wide = svg(330,60,'<path d="M4 30a26 26 0 0 1 52 0zM4 34h52a26 26 0 0 1-52 0z" fill="#0F766E"/><text x="72" y="41" font-family="Georgia,serif" font-size="33" fill="#134E4A">Example Studio</text>')
square = svg(80,80,'<rect width="80" height="80" rx="18" fill="#B45309"/><path d="M22 56V24l36 32V24" fill="none" stroke="#fff" stroke-width="9"/>')
tall = svg(90,110,'<path d="M45 4 84 40 45 76 6 40z" fill="#7C3AED"/><text x="45" y="103" text-anchor="middle" font-family="Arial" font-weight="700" font-size="21" fill="#4C1D95">SAMPLE</text>')
def header(client):
    c = f'<img class="cli" src="{client}" alt="Client logo">' if client.startswith('data:') else f'<b class="nm">{client}</b>' if client else ''
    x = '<svg class="x" viewBox="0 0 12 12" aria-label="and"><path d="M1 1 11 11M11 1 1 11" stroke="#64748B" stroke-width="1.5"/></svg>' if client else ''
    return f'<header><div class="pair"><img class="own" src="{logo}" alt="Ytosko">{x}{c}</div><div class="r"><b>Invoice</b>INV-2026-014</div></header>'
css = """@font-face{font-family:SG;src:url(data:font/woff2;base64,%s) format("woff2");font-weight:300 700}
*{box-sizing:border-box;margin:0}body{font:400 13.5px/1.6 SG,sans-serif;color:#475569;background:#D9E0E8;padding:36px;font-variant-numeric:tabular-nums}
.set{display:flex;gap:44px;flex-wrap:wrap;justify-content:center}.w>h2{font-size:20px;font-weight:600;margin-bottom:12px;color:#0F172A}
.p{width:794px;height:1123px;background:#fff;position:relative;overflow:hidden}
b,h3,dd{color:#0F172A}b{font-weight:600}h3{font-size:15px;font-weight:600;margin-bottom:8px}section>b,.cl b{font-size:14.5px}
.three{display:grid;grid-template-columns:1fr 1.15fr .95fr;gap:30px}.cl{display:flex;justify-content:space-between;gap:12px}.cl i{width:44px;height:44px;border-radius:9px;background:#0F766E;color:#fff;font-style:normal;font-weight:600;font-size:15px;display:grid;place-items:center;flex:none}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 16px}dd{margin:0;font-weight:500}.three dd{text-align:right}.ref{font-weight:700}
table{width:100%%;border-collapse:collapse;margin-top:34px}th{text-align:left;font-weight:500;padding:0 0 9px;border-bottom:2px solid #0F172A}td{padding:13px 0;vertical-align:top;border-bottom:1px solid #E2E8F0;color:#0F172A}
td b{font-size:15px;display:block}td span{color:#475569}th:nth-child(n+2),td:nth-child(n+2){text-align:right;width:96px;white-space:nowrap}td:nth-child(n+2){font-size:15px}td:last-child{font-weight:600}
.end{display:grid;grid-template-columns:1fr 258px;gap:50px;margin-top:26px}.sum div{display:flex;justify-content:space-between;padding:3px 0}.sum .t{color:#0F172A;font-weight:700;font-size:22px;align-items:baseline;border-top:3px solid #0284C7;margin-top:9px;padding-top:10px}
footer{position:absolute;left:64px;right:64px;bottom:40px;display:flex;align-items:center;gap:16px;border-top:1px solid #E2E8F0;padding-top:18px}footer img{width:58px;height:58px}.ty{margin-left:auto;text-align:right}
.a{padding:56px 64px}.a header{display:flex;justify-content:space-between;align-items:center;padding-bottom:26px;margin-bottom:36px;position:relative;border-bottom:2px solid #E2E8F0}.a header:after{content:"";position:absolute;left:0;bottom:-2px;width:98px;height:2px;background:#0284C7}.pair{display:flex;align-items:center;gap:20px;min-width:0}.own{height:38px;flex:none}.x{width:13px;height:13px;flex:none}.cli{max-height:42px;max-width:190px;width:auto;height:auto;min-height:0;object-fit:contain;display:block}.nm{font-size:20px;max-width:230px;line-height:1.2}.r{text-align:right;font-size:15px;flex:none}.r b{font-size:28px;display:block;line-height:1.2}
.tests{width:794px;display:grid;gap:22px;align-content:start}.tests>div{background:#fff;padding:34px 64px 8px}.tests p{font-size:14px;color:#0F172A;margin-bottom:6px}.tests .a{padding:0}.tests header{margin-bottom:26px!important}
.wm{position:absolute;width:470px;left:162px;top:400px;opacity:.022}
.hd{height:304px;background:#0F172A;position:relative;padding:50px 64px}.sp{position:absolute;inset:0}.hd img.lg{height:46px;display:block;position:relative}.hd .no{position:relative;margin-top:66px;color:#fff;font-size:34px;font-weight:600;line-height:1.15}.hd .no span{display:block;font-size:19px;font-weight:500;color:#CBD5E1;margin-top:6px}
.amt{position:absolute;left:471px;top:33px;width:238px;height:238px;border-radius:50%%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.amt img{height:28px;margin-bottom:10px}.amt b{font-size:36px;line-height:1.2;letter-spacing:-.02em}
.bd{padding:36px 64px}""" % font
body = f'<div class="three">{frm}{to}{det}</div>{table}<div class="end">{pay}{sums}</div>'

RED, GREEN, DARK, GREY = '#E00000', '#047857', '#8B0000', '#475569'
def line(k, c, left, right, full):
    end = f'background:{c};border-color:{c}' if full else 'border-color:#94A3B8'
    return f'<div class="ln"><i style="width:{100 if full else 0}%;background:{c}"></i><u style="left:0;background:{c};border-color:{c}"></u><u style="left:100%;{end}"></u></div><div class="lb"><span>{left}</span><b style="color:{c}">{k}</b><span>{right}</span></div>'
def band(k, c, text): return f'<div class="band" style="background:{c}"><b>{k}</b><span>{text}</span></div>'
work = [('Website design','Landing page and five inner pages',1,850),('Automation setup','Lead form to CRM, with email alerts',7,50),('Monthly support','1 to 31 December 2026',1,120),('Booking page','Calendar, reminders and time zones',1,240),('Product photos','Resized and compressed, 60 images',60,2),('Blog setup','Categories, search and RSS',1,180),('Contact form','Spam protection and email copy',1,75),
 ('Analytics','Events for forms and calls',1,90),('Search setup','Titles, descriptions and sitemap',1,160),('Speed work','Images, fonts and caching',4,50),('Email templates','Welcome, receipt and reminder',3,60),('CRM fields','Lead source and deal stage',2,50),('Chatbot','Answers from your help pages',1,420),('Staff training','Two online sessions',2,70),('Data import','2,400 contacts, cleaned',1,150),('Payment page','Bank details and references',1,110),('Privacy page','Layout only, text from you',1,40),('Backups','Daily, kept for 30 days',1,60),
 ('Uptime checks','Alerts by email',1,45),('Domain and DNS','Website and email records',1,55),('Bug fixes','After launch',3,50),('Handover notes','How to edit every page',1,80)]
m = lambda v: ('-' if v<0 else '') + f'£{abs(v):,.2f}'
sub = sum(q*p for _,_,q,p in work); disc = 200; tot = sub-disc
def tbl(part): return '<table><thead><tr><th>Description</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead><tbody>' + ''.join(f'<tr><td><b>{a}</b><span>{b}</span></td><td>{q}</td><td>{m(p)}</td><td>{m(q*p)}</td></tr>' for a,b,q,p in part) + '</tbody></table>'
sumz = f'<div class="sum"><div><span>Subtotal (22 items)</span><span>{m(sub)}</span></div><div><span>Discount</span><span>{m(-disc)}</span></div><div><span>Tax (0%)</span><span>£0.00</span></div><div class="t"><span>Total due</span><span>{m(tot)}</span></div></div>'
pg = lambda n,note: f'<div class="pgn"><span>{note}</span><span>Page {n} of 3</span></div>'
wm = f'<img class="wm" src="{mark_n}" alt="">'
P1 = f'<div class="p a">{wm}{header(wide).replace("<header>","<header class=nol>")}{line("Unpaid",RED,"Sent 29 Dec 2026","Due 12 Jan 2027",False)}<div class="three">{frm}{to}{det.replace("<dt>Currency</dt><dd>GBP</dd>", "<dt>Currency</dt><dd>GBP</dd><dt>Total due</dt><dd class=ref>" + m(tot) + "</dd>")}</div>{tbl(work[:6])}{pg(1,"Continues on page 2")}</div>'
P2 = f'<div class="p a">{wm}{tbl(work[6:17])}{pg(2,"Continues on page 3")}</div>'
P3 = f'<div class="p a">{wm}{tbl(work[17:])}<div class="end">{pay}{sumz}</div>{foot.replace("<footer>",chr(60)+"footer class=up>")}{pg(3,"ytosko@ytosko.dev")}</div>'
due = m(tot)
BD = band("Unpaid",RED,due+" due by 12 January 2027")
det3 = det.replace("<dt>Currency</dt><dd>GBP</dd>", "<dt>Currency</dt><dd>GBP</dd><dt>Total due</dt><dd class=ref>" + due + "</dd>")
B1 = f'<div class="p a top">{wm}{BD}{header(wide)}<div class="three">{frm}{to}{det3}</div>{tbl(work[:7])}{pg(1,"Continues on page 2")}</div>'
B2 = P2.replace('class="p a"','class="p a top"').replace(wm,wm+BD).replace(tbl(work[6:17]),tbl(work[7:18]))
B3 = P3.replace('class="p a"','class="p a top"').replace(wm,wm+BD).replace(tbl(work[17:]),tbl(work[18:]))
st = (('Unpaid',RED,'Sent 29 Dec 2026','Due 12 Jan 2027',False,due+' due by 12 January 2027'),('Overdue',DARK,'Sent 29 Dec 2026','Was due 12 Jan 2027',False,due+' was due on 12 January 2027'),('Paid in full',GREEN,'Sent 29 Dec 2026','Paid 8 Jan 2027',True,due+' received on 8 January 2027'),('Cancelled',GREY,'Sent 29 Dec 2026','Cancelled 5 Jan 2027',False,'Nothing to pay'))
S = '<div class="st">' + ''.join(f'<div>{line(k,c,l,r,f)}</div><div class="bd2">{band(k.replace(" in full",""),c,t)}</div>' for k,c,l,r,f,t in st) + '</div>'
css += """.a header.nol{border:0;padding-bottom:22px;margin-bottom:0}.a header.nol:after{display:none}.ln{height:4px;border-radius:4px;background:#E2E8F0;position:relative;margin:0 8px}.ln i{position:absolute;left:0;top:0;height:4px;border-radius:4px}.ln u{position:absolute;top:-6px;width:16px;height:16px;margin-left:-8px;border-radius:50%;background:#fff;border:4px solid}
.lb{display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;margin:12px 0 32px}.lb b{font-size:19px}.lb span:last-child{text-align:right}
.band{height:46px;padding:10px 64px;display:flex;align-items:center;justify-content:space-between;color:#fff;font-size:15px}.band b{color:#fff;font-size:17px}.top{padding-top:70px}.a.top header{padding-bottom:18px;margin-bottom:28px}.top .band{position:absolute;inset:0 0 auto}
.st{width:1632px;display:grid;grid-template-columns:794px 794px;gap:14px 44px}.st>div{background:#fff;height:92px;padding:28px 64px 0}.st>.bd2{padding:0;display:grid;align-items:center}
.wm+table{margin-top:0}.band+table{margin-top:14px}
.pgn{position:absolute;left:64px;right:64px;bottom:34px;display:flex;justify-content:space-between;font-size:13px}footer.up{bottom:78px}"""
html = f'<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Ytosko invoice</title><style>{css}</style><div class="set">' + ''.join(f'<div class="w"><h2>{t}</h2>{h}</div>' for t,h in (('Style 1, payment line: page 1',P1),('Page 2',P2),('Page 3',P3))) + ''.join(f'<div class="w"><h2>{t}</h2>{h}</div>' for t,h in (('Style 2, top band: page 1',B1),('Page 2',B2),('Page 3',B3))) + f'<div class="w"><h2>Every status in both styles</h2>{S}</div></div></html>'
(pathlib.Path(__file__).parent/'invoice-designs.html').write_text(html, encoding='utf-8')
