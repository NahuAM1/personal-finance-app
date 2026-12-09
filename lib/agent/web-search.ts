// --- Web search utility for the SmartPocket agent ---
// Uses Tavily API (https://tavily.com) — purpose-built for AI agents.
// Falls back to Wikipedia API (free, no key needed) for definitions/concepts.
// Returns empty array if all sources fail — agent continues without web context.
// The tool of the new agent uses searchWebOrFail: there a failed search is a failure. Tavily is
// paid with the app's key, so the agent's searches are capped per step (lib/agent/turn/chat-turn)
// and counted per person and day (web_search of lib/attempt-limits, lib/agent/chat/agent-deps).

import { z } from 'zod';
import { err, ok } from '@/lib/result';
import type { Result } from '@/lib/result';

export interface SearchResult {
  title: string;
  content: string;
  url: string;
}

/**
 * Search the web for a query and return structured results.
 * Falls back through: Tavily → Wikipedia → empty.
 */
export async function searchWeb(query: string): Promise<SearchResult[]> {
  // 1. Try Tavily (needs TAVILY_API_KEY)
  if (process.env.TAVILY_API_KEY) {
    try {
      const results = await searchTavily(query);
      if (results.length > 0) return results;
    } catch {
      // fall through to Wikipedia
    }
  }

  // 2. Try Wikipedia (free, no key needed) for definitions, concepts, explainers
  try {
    const results = await searchWikipedia(query);
    if (results.length > 0) return results;
  } catch {
    // fall through to empty
  }

  return [];
}

export interface SearchFailure {
  code: 'unavailable';
}

/**
 * The same sources, for the agent's tool: what a source found, nothing found when one
 * answered without results, or a failure when none answered. Every request stops when
 * `signal` aborts, and once it aborted no other source is asked.
 */
export async function searchWebOrFail(
  query: string,
  signal: AbortSignal,
): Promise<Result<SearchResult[], SearchFailure>> {
  const sources = process.env.TAVILY_API_KEY ? [searchTavily, searchWikipedia] : [searchWikipedia];
  let answered = false;
  for (const source of sources) {
    if (signal.aborted) break;
    try {
      const results = await source(query, signal);
      if (results.length > 0) return ok(results);
      answered = true;
    } catch {
      // The next source, if there is time.
    }
  }
  return answered ? ok([]) : err({ code: 'unavailable' });
}

// --- Tavily API ---

const tavilySchema = z.object({
  results: z
    .array(z.object({ title: z.string().catch(''), content: z.string().catch(''), url: z.string().catch('') }))
    .catch([]),
});

/** It throws when Tavily does not answer. */
async function searchTavily(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await fetch('https://api.tavily.com/search', {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query,
      search_depth: 'basic',
      max_results: 5,
      include_answer: false,
    }),
  });

  if (!response.ok) throw new Error(`Tavily answered ${response.status}`);

  return tavilySchema.parse(await response.json()).results;
}

// --- Wikipedia API (free fallback) ---

const wikipediaSchema = z.tuple([z.string(), z.array(z.string()), z.array(z.string()), z.array(z.string())]);

/** It throws when Wikipedia does not answer. */
async function searchWikipedia(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  // Wikipedia's opensearch API returns [query, [titles], [descriptions], [urls]]
  const response = await fetch(
    `https://es.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=5&namespace=0&format=json`,
    { headers: { 'User-Agent': 'PersonalWallet/1.0' }, signal },
  );

  if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);

  const [, titles, descriptions, urls] = wikipediaSchema.parse(await response.json());

  if (!titles || titles.length === 0) return [];

  return titles.map((title, i) => ({
    title,
    content: descriptions?.[i] ?? '',
    url: urls?.[i] ?? '',
  }));
}

// --- Formatter ---

/**
 * Format search results as an XML section for LLM prompt injection.
 */
export function buildSearchContext(results: SearchResult[]): string {
  if (results.length === 0) return '';

  let xml = '<web_search_results>\n';
  for (const r of results) {
    xml += '  <result>\n';
    xml += `    <title>${escapeXml(r.title)}</title>\n`;
    xml += `    <content>${escapeXml(r.content)}</content>\n`;
    xml += `    <url>${escapeXml(r.url)}</url>\n`;
    xml += '  </result>\n';
  }
  xml += '</web_search_results>';
  return xml;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
