/**
 * HTTP client for GitHub Trending -- scrapes SSR HTML pages.
 *
 * TypeScript port of cli_web/gh_trending/core/client.py.
 * Uses undici (Node built-in fetch) for HTTP and cheerio for HTML parsing,
 * replacing httpx + BeautifulSoup from the Python version.
 */

import { fetch, type Response } from "undici";
import * as cheerio from "cheerio";
import {
  NetworkError,
  NotFoundError,
  ParseError,
  RateLimitError,
  ServerError,
} from "./exceptions.js";
import { type TrendingRepo, type TrendingDeveloper, parseCount } from "./models.js";

const BASE_URL = "https://github.com";
const TRENDING_URL = `${BASE_URL}/trending`;

const DEFAULT_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/122.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

export interface ClientOptions {
  cookies?: Record<string, string>;
  timeout?: number;
}

export class GitHubClient {
  private headers: Record<string, string>;
  private timeout: number;

  constructor(options: ClientOptions = {}) {
    const cookies = options.cookies ?? {};
    this.timeout = options.timeout ?? 30_000;

    const cookieHeader = Object.entries(cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    this.headers = { ...DEFAULT_HEADERS };
    if (cookieHeader) {
      this.headers["Cookie"] = cookieHeader;
    }
  }

  /**
   * Fetch a URL and return the HTML body.
   */
  private async get(url: string, params?: Record<string, string>): Promise<string> {
    const urlObj = new URL(url);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v) urlObj.searchParams.set(k, v);
      }
    }

    let response: Response;
    try {
      response = await fetch(urlObj.toString(), {
        headers: this.headers,
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeout),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("timeout") || message.includes("abort")) {
        throw new NetworkError(`Request timed out: ${url}`);
      }
      throw new NetworkError(`Network error: ${message}`);
    }

    if (response.status === 404) {
      throw new NotFoundError("GitHub trending page");
    }
    if (response.status === 429) {
      const retryAfter = parseInt(response.headers.get("retry-after") ?? "60", 10);
      throw new RateLimitError(retryAfter);
    }
    if (response.status >= 500) {
      throw new ServerError(response.status);
    }
    if (response.status !== 200) {
      throw new NetworkError(`Unexpected status ${response.status}: ${url}`);
    }

    return response.text();
  }

  // ------------------------------------------------------------------ repos

  /**
   * Fetch trending repositories.
   */
  async getTrendingRepos(options: {
    language?: string;
    since?: string;
    spokenLanguageCode?: string;
  } = {}): Promise<TrendingRepo[]> {
    const params: Record<string, string> = {};
    if (options.language) params.language = options.language;
    if (options.since && options.since !== "daily") params.since = options.since;
    if (options.spokenLanguageCode) params.spoken_language_code = options.spokenLanguageCode;

    const html = await this.get(TRENDING_URL, params);
    return this.parseRepos(html);
  }

  private parseRepos(html: string): TrendingRepo[] {
    const $ = cheerio.load(html);
    const articles = $("article.Box-row");

    if (articles.length === 0) {
      if ($(".blankslate").length > 0) {
        return [];
      }
      throw new ParseError(
        "Could not find trending repos on page. " +
        "GitHub may have changed its HTML structure.",
      );
    }

    const repos: TrendingRepo[] = [];
    articles.each((i, el) => {
      const repo = this.parseRepoArticle($, $(el), i + 1);
      if (repo) repos.push(repo);
    });
    return repos;
  }

  private parseRepoArticle(
    $: cheerio.CheerioAPI,
    article: cheerio.Cheerio<cheerio.Element>,
    rank: number,
  ): TrendingRepo | null {
    try {
      // Repo path like /owner/name
      const h2Link = article.find("h2 a").first();
      if (h2Link.length === 0) return null;

      const href = (h2Link.attr("href") ?? "").trim().replace(/^\//, "");
      const parts = href.split("/");
      if (parts.length < 2) return null;

      const owner = parts[0];
      const name = parts[1];
      const fullName = `${owner}/${name}`;

      // Description
      const descEl = article.find("p").first();
      const description = descEl.text().trim();

      // Programming language
      const langEl = article.find('[itemprop="programmingLanguage"]').first();
      const language = langEl.length > 0 ? langEl.text().trim() : null;

      // Stars
      const starsEl = article.find('a[href*="/stargazers"]').first();
      const stars = starsEl.length > 0 ? parseCount(starsEl.text()) : 0;

      // Forks
      const forksEl = article.find('a[href*="/forks"]').first();
      const forks = forksEl.length > 0 ? parseCount(forksEl.text()) : 0;

      // Stars today
      const todayEl = article.find(".float-sm-right").first();
      const starsToday = todayEl.length > 0 ? parseCount(todayEl.text()) : 0;

      // Contributors
      const contributors: string[] = [];
      article.find(".Link--muted img[alt]").each((_, img) => {
        const alt = $(img).attr("alt") ?? "";
        contributors.push(alt.replace(/^@/, ""));
      });

      return {
        rank,
        owner,
        name,
        fullName,
        description,
        language,
        stars,
        forks,
        starsToday,
        url: `${BASE_URL}/${fullName}`,
        contributors,
      };
    } catch (err) {
      throw new ParseError(`Failed to parse repo article: ${err}`);
    }
  }

  // --------------------------------------------------------------- developers

  /**
   * Fetch trending developers.
   */
  async getTrendingDevelopers(options: {
    language?: string;
    since?: string;
  } = {}): Promise<TrendingDeveloper[]> {
    const params: Record<string, string> = {};
    if (options.language) params.language = options.language;
    if (options.since && options.since !== "daily") params.since = options.since;

    const html = await this.get(`${TRENDING_URL}/developers`, params);
    return this.parseDevelopers(html);
  }

  private parseDevelopers(html: string): TrendingDeveloper[] {
    const $ = cheerio.load(html);
    const articles = $("article.Box-row");

    if (articles.length === 0) {
      if ($(".blankslate").length > 0) {
        return [];
      }
      throw new ParseError(
        "Could not find trending developers on page. " +
        "GitHub may have changed its HTML structure.",
      );
    }

    const developers: TrendingDeveloper[] = [];
    articles.each((i, el) => {
      const dev = this.parseDeveloperArticle($, $(el), i + 1);
      if (dev) developers.push(dev);
    });
    return developers;
  }

  private parseDeveloperArticle(
    $: cheerio.CheerioAPI,
    article: cheerio.Cheerio<cheerio.Element>,
    rank: number,
  ): TrendingDeveloper | null {
    try {
      // Avatar
      const avatarEl = article.find("img.rounded, img.avatar-user").first();
      const avatarUrl = avatarEl.attr("src") ?? "";

      // Profile link
      const h1Link = article.find("h1 a").first();
      if (h1Link.length === 0) return null;
      let login = (h1Link.attr("href") ?? "").trim().replace(/^\//, "");
      const nameText = h1Link.text().trim();

      // Username from p.f4 link
      const usernameEl = article.find("p.f4 a").first();
      if (usernameEl.length > 0) {
        login = usernameEl.text().trim();
      }

      // Popular repo
      let popularRepo: string | null = null;
      let popularRepoDesc: string | null = null;
      const nestedArticle = article.find("article").first();
      if (nestedArticle.length > 0) {
        const repoLink = nestedArticle.find("a[href]").first();
        if (repoLink.length > 0) {
          const repoPath = (repoLink.attr("href") ?? "").trim().replace(/^\//, "");
          popularRepo = repoPath.includes("/") ? repoPath : null;
        }
        const descEl = nestedArticle.find("p").first();
        popularRepoDesc = descEl.length > 0 ? descEl.text().trim() : null;
      }

      return {
        rank,
        login,
        name: nameText !== login ? nameText : null,
        avatarUrl,
        profileUrl: `${BASE_URL}/${login}`,
        popularRepo,
        popularRepoDesc,
      };
    } catch (err) {
      throw new ParseError(`Failed to parse developer article: ${err}`);
    }
  }
}
