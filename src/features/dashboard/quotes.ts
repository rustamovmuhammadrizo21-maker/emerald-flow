/**
 * Daily quotes. Only sayings with a known source are kept — the many
 * misattributed "quotes" that circulate online (e.g. "We are what we
 * repeatedly do", often credited to Aristotle) are deliberately left out.
 * Older public-domain translations are used where they exist.
 */
export interface Quote {
  text: string;
  author: string;
  source: string;
}

const ARISTOTLE: Quote[] = [
  { text: 'For the things we have to learn before we can do them, we learn by doing them.', author: 'Aristotle', source: 'Nicomachean Ethics, Book II' },
  { text: 'One swallow does not make a summer, nor does one fine day; similarly one day or a short time does not make a man blessed and happy.', author: 'Aristotle', source: 'Nicomachean Ethics, Book I' },
  { text: 'We become just by doing just acts, temperate by doing temperate acts, brave by doing brave acts.', author: 'Aristotle', source: 'Nicomachean Ethics, Book II' },
  { text: 'Without friends no one would choose to live, though he had all other goods.', author: 'Aristotle', source: 'Nicomachean Ethics, Book VIII' },
  { text: 'The roots of education are bitter, but the fruit is sweet.', author: 'Aristotle', source: 'as reported by Diogenes Laërtius' },
];

const KAFKA: Quote[] = [
  { text: 'A book must be the axe for the frozen sea within us.', author: 'Franz Kafka', source: 'Letter to Oskar Pollak, 1904' },
  { text: 'From a certain point onward there is no longer any turning back. That is the point that must be reached.', author: 'Franz Kafka', source: 'The Zürau Aphorisms' },
  { text: 'There are two cardinal human sins from which all the others derive: impatience and indolence.', author: 'Franz Kafka', source: 'The Zürau Aphorisms' },
  { text: 'Anyone who keeps the ability to see beauty never grows old.', author: 'Franz Kafka', source: 'Conversations with Kafka (Gustav Janouch)' },
];

const DOSTOEVSKY: Quote[] = [
  { text: 'Above all, don’t lie to yourself.', author: 'Fyodor Dostoevsky', source: 'The Brothers Karamazov' },
  { text: 'The secret of man’s being is not only to live but to have something to live for.', author: 'Fyodor Dostoevsky', source: 'The Brothers Karamazov' },
  { text: 'Man is a mystery. It needs to be unravelled, and if you spend your whole life unravelling it, don’t say that you’ve wasted time.', author: 'Fyodor Dostoevsky', source: 'Letter to his brother Mikhail, 1839' },
  { text: 'Taking a new step, uttering a new word, is what people fear most.', author: 'Fyodor Dostoevsky', source: 'Crime and Punishment' },
  { text: 'To go wrong in one’s own way is better than to go right in someone else’s.', author: 'Fyodor Dostoevsky', source: 'Crime and Punishment' },
  { text: 'Love all God’s creation, the whole and every grain of sand in it.', author: 'Fyodor Dostoevsky', source: 'The Brothers Karamazov' },
];

const RUMI: Quote[] = [
  { text: 'Listen to the reed, how it tells a tale, complaining of separations.', author: 'Jalaluddin Rumi', source: 'Masnavi, Book I' },
  { text: 'Everyone who is left far from his source wishes back the time when he was united with it.', author: 'Jalaluddin Rumi', source: 'Masnavi, Book I' },
  { text: 'Seek not water — get thirst, so that water may gush forth from above and below.', author: 'Jalaluddin Rumi', source: 'Masnavi, Book III' },
  { text: 'Sell your cleverness and buy bewilderment.', author: 'Jalaluddin Rumi', source: 'Masnavi, Book IV' },
  { text: 'Patience is the key to joy.', author: 'Jalaluddin Rumi', source: 'Masnavi, Book I' },
];

const ALI: Quote[] = [
  { text: 'The worth of every person lies in what they do well.', author: 'Imam Ali', source: 'Nahj al-Balagha' },
  { text: 'Opportunity passes like the clouds, so seize the good ones.', author: 'Imam Ali', source: 'Nahj al-Balagha' },
  { text: 'The tongue of the wise is behind his heart, and the heart of the fool is behind his tongue.', author: 'Imam Ali', source: 'Nahj al-Balagha' },
  { text: 'There is no wealth like wisdom, no poverty like ignorance, no inheritance like good manners, and no support like consultation.', author: 'Imam Ali', source: 'Nahj al-Balagha' },
  { text: 'When the mind matures, speech decreases.', author: 'Imam Ali', source: 'Nahj al-Balagha' },
  { text: 'Do not be the slave of another when God has created you free.', author: 'Imam Ali', source: 'Nahj al-Balagha, Letter 31' },
];

/** Hadiths of the Prophet Muhammad ﷺ as collected by Imam al-Bukhari. */
const BUKHARI: Quote[] = [
  { text: 'The most beloved deeds to Allah are those done consistently, even if they are small.', author: 'Sahih al-Bukhari', source: 'Hadith 6464' },
  { text: 'There are two blessings which many people waste: health and free time.', author: 'Sahih al-Bukhari', source: 'Hadith 6412' },
  { text: 'Actions are judged by intentions.', author: 'Sahih al-Bukhari', source: 'Hadith 1' },
  { text: 'The strong one is not the one who overcomes people, but the one who controls himself when angry.', author: 'Sahih al-Bukhari', source: 'Hadith 6114' },
  { text: 'Make things easy and do not make them difficult; give good news and do not drive people away.', author: 'Sahih al-Bukhari', source: 'Hadith 69' },
  { text: 'None of you truly believes until he loves for his brother what he loves for himself.', author: 'Sahih al-Bukhari', source: 'Hadith 13' },
];

/** Interleave authors so two days in a row never show the same author. */
function interleave(groups: Quote[][]): Quote[] {
  const out: Quote[] = [];
  const longest = Math.max(...groups.map((g) => g.length));
  for (let i = 0; i < longest; i++) for (const g of groups) if (g[i]) out.push(g[i]);
  return out;
}

export const QUOTES: Quote[] = interleave([ARISTOTLE, KAFKA, DOSTOEVSKY, RUMI, ALI, BUKHARI]);

/** Same quote for the whole day (in the user's timezone), a new one each day. */
export function quoteForDate(isoDate: string, offset = 0): Quote {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const day = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  const n = QUOTES.length;
  return QUOTES[(((day + offset) % n) + n) % n];
}
