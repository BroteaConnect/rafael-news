// Everything `/mesa` prints, already resolved for one language. The page and
// its panels receive strings and geometry, never raw series: the same rule the
// content views follow (types.ts), for the same reason — no component should
// have to know how a number is formatted or which story belongs to which day.
import {
  HISTORY_SESSIONS, getArticles, getMarket, getMarketHistory, getTopics, localize,
} from '../content/store';
import type { Relevance } from '../content/types';
import { dayKey } from '../dates';
import { directionOf, formatDate, formatPct, formatQuote, formatTime, type Direction } from '../format';
import { fmtDate, fmtNumber, intlOf, localePath, type Locale } from '../i18n';
import {
  agitation, bandOf, chartGeometry, coverage, linePath, sessionStats, streamPaths, summarize,
  type Band, type ChartGeometry, type Pt,
} from './series';

export interface DeskInstrument {
  id: string;
  name: string;
  value: string;
  pct: string;
  dir: Direction;
  /** the last sessions as a path in a 0–100 box */
  spark: string;
  /** the text alternative of its row in the hall */
  up: number;
  down: number;
  peakMove: string;
  peakDay: string;
}

export interface DeskStory {
  href: string;
  title: string;
  topicName: string;
  relevance: Relevance;
  iso: string;
  when: string;
  /** which session of the window it was published in, or -1 */
  session: number;
}

export interface DeskSeries {
  /** short day labels, oldest first */
  days: string[];
  instruments: DeskInstrument[];
  index: number[];
  band: Band;
  up: number;
  down: number;
  avg: string;
  topName: string;
  topMove: string;
  chart: ChartGeometry & {
    low: string;
    high: string;
    tickLabels: string[];
    peak: Pt;
    peakLabel: string;
  };
  /** sessions on which the portal published: real, even when the series is not */
  marks: { x: number; href: string; day: string; count: number }[];
  /** what the browser needs to replay the window */
  payload: DeskPayload;
}

/** The series as the browser receives it. Short keys on purpose: this is the
 *  one part of the page that is pure payload, and it is counted by the gate. */
export interface DeskPayload {
  intl: string;
  days: string[];
  items: { n: string; d: number; c: number[]; m: number[] }[];
  idx: number[];
}

export interface DeskView {
  sample: boolean;
  updated: { iso: string; date: string; time: string } | null;
  series: DeskSeries | null;
  stories: DeskStory[];
  coverage: { name: string; share: string; d: string }[];
  coverageFrom: string;
  coverageTo: string;
  week: number;
  minutes: number;
}

/** `6 ago` / `6 Aug`. Noon UTC so no zone can roll the label to the day before. */
const shortDay = (locale: Locale, day: string) =>
  fmtDate(locale, `${day}T12:00:00Z`, { day: 'numeric', month: 'short', timeZone: 'UTC' });

const SPARK_SESSIONS = 20;

export async function buildDesk(locale: Locale): Promise<DeskView> {
  const [market, history, stories, topics] = await Promise.all([
    getMarket(), getMarketHistory(), getArticles(locale), getTopics(locale),
  ]);
  const newest = stories[0];

  let series: DeskSeries | null = null;
  if (history && history.items.length > 0) {
    const last = history.days.length - 1;
    const quotes = new Map(market.quotes.map((quote) => [quote.id, quote]));
    const names = history.items.map((item) => {
      const quote = quotes.get(item.id);
      return quote ? localize(quote.name, locale) : item.id;
    });
    const decimals = history.items.map((item) => quotes.get(item.id)?.decimals ?? 2);

    const index = agitation(history.items);
    const stats = sessionStats(history.items, last);
    const lead = history.items[0]!;
    const geometry = chartGeometry(lead.closes);
    const peak = summarize(lead).peak;

    // One mark per session with stories, pointing at that day in the archive:
    // the day headings of /noticias already carry `id="dia-<day>"`.
    const perDay = new Map<string, number>();
    for (const story of stories) {
      const day = dayKey(story.publishedAt);
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    const marks = history.days.flatMap((day, i) => {
      const count = perDay.get(day);
      return count
        ? [{ x: geometry.pts[i]![0], href: `${localePath(locale, '/noticias')}#dia-${day}`, day: shortDay(locale, day), count }]
        : [];
    });

    series = {
      days: history.days.map((day) => shortDay(locale, day)),
      instruments: history.items.map((item, i) => {
        const summary = summarize(item);
        const tail = item.closes.slice(-SPARK_SESSIONS);
        const move = item.moves[last] ?? 0;
        return {
          id: item.id,
          name: names[i]!,
          value: formatQuote(locale, item.closes[last] ?? 0, decimals[i]!),
          pct: formatPct(locale, move),
          dir: directionOf(move),
          spark: linePath(chartGeometry(tail).pts),
          up: summary.up,
          down: summary.down,
          peakMove: formatPct(locale, summary.peakMove),
          peakDay: shortDay(locale, history.days[summary.peak]!),
        };
      }),
      index,
      band: bandOf(index[last] ?? 0),
      up: stats.up,
      down: stats.down,
      avg: fmtNumber(locale, stats.avg / 100, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      topName: names[stats.top]!,
      topMove: formatPct(locale, stats.topMove),
      chart: {
        ...geometry,
        low: formatQuote(locale, geometry.lo, decimals[0]!),
        high: formatQuote(locale, geometry.hi, decimals[0]!),
        tickLabels: geometry.ticks.map((tick) => formatQuote(locale, tick.value, decimals[0]!)),
        peak: geometry.pts[peak]!,
        peakLabel: `${formatPct(locale, lead.moves[peak] ?? 0)} · ${shortDay(locale, history.days[peak]!)}`,
      },
      marks,
      payload: {
        intl: intlOf(locale),
        days: history.days.map((day) => shortDay(locale, day)),
        items: history.items.map((item, i) => ({ n: names[i]!, d: decimals[i]!, c: item.closes, m: item.moves })),
        idx: index,
      },
    };
  }

  const sessionOf = (iso: string) => (history ? history.days.indexOf(dayKey(iso)) : -1);
  const stream = coverage(
    stories.map((story) => ({ day: dayKey(story.publishedAt), topic: story.topicId })),
    topics.map((topic) => topic.id),
    HISTORY_SESSIONS,
  );
  const bands = streamPaths(stream.shares);

  // The week is counted back from the newest story, not from the clock: the
  // page is cached against the content version, so anything that depended on
  // "now" would go stale without the ETag ever changing.
  const since = newest ? new Date(newest.publishedAt).getTime() - 7 * 86400_000 : 0;
  const recent = stories.filter((story) => new Date(story.publishedAt).getTime() > since);

  return {
    sample: market.sample,
    updated: newest
      ? { iso: newest.publishedAt, date: formatDate(locale, newest.publishedAt), time: formatTime(locale, newest.publishedAt) }
      : null,
    series,
    stories: stories.slice(0, 4).map((story) => ({
      href: localePath(locale, `/noticia/${story.slug}`),
      title: story.title,
      topicName: story.topicName,
      relevance: story.relevance,
      iso: story.publishedAt,
      when: `${shortDay(locale, dayKey(story.publishedAt))} · ${formatTime(locale, story.publishedAt)}`,
      session: sessionOf(story.publishedAt),
    })),
    coverage: topics.map((topic, i) => ({
      name: topic.name,
      share: fmtNumber(locale, bands[i]?.share ?? 0, { style: 'percent', maximumFractionDigits: 0 }),
      d: bands[i]?.d ?? '',
    })),
    coverageFrom: stream.days[0] ? shortDay(locale, stream.days[0]) : '',
    coverageTo: stream.days.length ? shortDay(locale, stream.days[stream.days.length - 1]!) : '',
    week: recent.length,
    minutes: recent.reduce((total, story) => total + story.readingMinutes, 0),
  };
}
