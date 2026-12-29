/** Unit codes to try for a name, best first: "Bank of Asia" -> BOA, "Harbour Goods" -> HAR, HAG, HARB... */
export function unitIdeas(name: string): string[] {
  const words = name.normalize('NFD').replace(/\p{M}|['’.]/gu, '').toUpperCase().split(/[^A-Z]+/).filter(Boolean), [a = '', b = ''] = words, all = words.join('');
  if (all.length < 2) return [];
  const ideas = [words.length > 2 ? words.map((w) => w[0]).join('').slice(0, 5) : '', a.slice(0, 3), all.slice(0, 3), b && a.slice(0, 2) + b[0], all.slice(0, 4), all.slice(0, 5), ...[...all.slice(3, 12)].map((x) => all.slice(0, 2) + x)];
  return [...new Set(ideas)].filter((x) => x.length > 1 && x !== 'NEW').slice(0, 12);
}
