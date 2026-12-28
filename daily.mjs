// Runs once a day in GitHub Actions: saves the news headlines, then sends the push notification.
import { readFile, writeFile } from 'node:fs/promises';
const FEEDS = [['The Hacker News', 'https://feeds.feedburner.com/TheHackersNews'], ['BleepingComputer', 'https://www.bleepingcomputer.com/feed/'], ['SecurityWeek', 'https://www.securityweek.com/feed/'], ['Krebs on Security', 'https://krebsonsecurity.com/feed/']];
const KEV = 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json';
const get = async u => { const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 daily-vulnerabilities' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error('HTTP ' + r.status); return r; };
const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => names[n]).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
export const parse = (xml, source, now) => [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([i]) => {
  const f = t => text(i.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? '');
  return { title: f('title').slice(0, 200), url: f('link'), source, time: Date.parse(f('pubDate')) };
}).filter(x => x.title && x.url.startsWith('https://') && now - x.time < 864e5 && !/webinar|sponsored|\bdeal\b|% off/i.test(x.title));
const score = t => [[/exploit|zero-day|0-day|under attack/i, 4], [/CVE-|flaw|vulnerab|patch/i, 3], [/breach|ransomware/i, 2], [/azure|aws|cloud|linux|windows|microsoft|kubernetes|docker|cisco|fortinet|vmware/i, 2]].reduce((n, [r, p]) => n + (r.test(t) ? p : 0), 0);
const amman = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman' }).format(d);

export async function main() {
  const now = Date.now(), failed = [];
  const old = await readFile('news.json', 'utf8').then(JSON.parse).catch(() => null);
  const news = (await Promise.all(FEEDS.map(([s, u]) => get(u).then(r => r.text()).then(x => parse(x, s, now)).catch(e => { console.log(s, 'could not be read:', e.message); failed.push(s); return []; })))).flat();
  const items = news.sort((a, b) => score(b.title) - score(a.title) || b.time - a.time).slice(0, 8).map(({ title, url, source }) => ({ title, url, source }));
  let recent = old?.recent ?? [], fresh = [];
  try {
    const all = (await (await get(KEV)).json()).vulnerabilities, since = d => amman(now - d * 864e5);
    const r = all.filter(v => v.dateAdded >= since(14));
    fresh = r.filter(v => old ? !recent.includes(v.cveID) : v.dateAdded >= since(1));
    recent = r.map(v => v.cveID);
  } catch (e) { console.log('CISA list could not be read:', e.message); failed.push('CISA'); }
  await writeFile('news.json', JSON.stringify({ date: amman(now), failed, items, recent }, null, 1) + '\n');
  const who = [...new Set(fresh.map(v => v.vendorProject))];
  const body = [failed.includes('CISA') ? 'The exploited list could not be checked today.' : fresh.length ? `${fresh.length} new exploited ${fresh.length === 1 ? 'flaw' : 'flaws'}: ${who.slice(0, 3).join(', ')}${who.length > 3 ? ' and more' : ''}.` : 'No new exploited flaws.', items[0] && `Top news: ${items[0].title}`].filter(Boolean).join('\n');
  console.log(body);
  return { title: 'Daily vulnerabilities report', body };
}
export async function push(msg, secret, webpush) {
  const devices = secret.split('\n').map(s => s.trim()).filter(Boolean);
  if (!devices.length) return console.log('No phone set up yet: the PUSH_DEVICES secret is empty.');
  let bad = 0;
  for (const [i, line] of devices.entries()) try {
    const d = JSON.parse(line);
    const r = await webpush.sendNotification(d.sub, JSON.stringify(msg), { TTL: 43200, urgency: 'high', vapidDetails: { subject: 'https://fadyjeb.github.io/daily-vulnerabilities/', publicKey: d.pub, privateKey: d.key } });
    console.log(`Device ${i + 1}: sent (${r.statusCode})`);
  } catch (e) { bad++; console.log(`Device ${i + 1}: not sent (${e.statusCode ?? 'the saved code is not valid'}). If this repeats, set up alerts again on that phone.`); }
  if (bad) process.exitCode = 1;
}
if (process.argv[2] === 'news') await writeFile('/tmp/msg.json', JSON.stringify(await main()));
if (process.argv[2] === 'push') await push(JSON.parse(await readFile('/tmp/msg.json', 'utf8')), process.env.PUSH_DEVICES ?? '', (await import('web-push')).default);
