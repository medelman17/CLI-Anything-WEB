/**
 * Data models for GitHub Trending CLI.
 *
 * Uses plain interfaces + factory functions instead of Python dataclasses.
 * Every model has a toDict() that returns a plain object for --json output.
 */

export interface TrendingRepo {
  rank: number;
  owner: string;
  name: string;
  fullName: string;
  description: string;
  language: string | null;
  stars: number;
  forks: number;
  starsToday: number;
  url: string;
  contributors: string[];
}

export interface TrendingDeveloper {
  rank: number;
  login: string;
  name: string | null;
  avatarUrl: string;
  profileUrl: string;
  popularRepo: string | null;
  popularRepoDesc: string | null;
}

/**
 * Parse numeric strings like "4,859" or "1,394 stars today" into integers.
 */
export function parseCount(text: string): number {
  if (!text) return 0;
  const match = text.trim().match(/[\d,]+/);
  if (!match) return 0;
  return parseInt(match[0].replace(/,/g, ""), 10) || 0;
}

/**
 * Serialize a TrendingRepo for JSON output, using snake_case keys
 * to match the Python CLI's output format.
 */
export function repoToDict(repo: TrendingRepo): Record<string, unknown> {
  return {
    rank: repo.rank,
    owner: repo.owner,
    name: repo.name,
    full_name: repo.fullName,
    description: repo.description,
    language: repo.language,
    stars: repo.stars,
    forks: repo.forks,
    stars_today: repo.starsToday,
    url: repo.url,
    contributors: repo.contributors,
  };
}

/**
 * Serialize a TrendingDeveloper for JSON output with snake_case keys.
 */
export function developerToDict(dev: TrendingDeveloper): Record<string, unknown> {
  return {
    rank: dev.rank,
    login: dev.login,
    name: dev.name,
    avatar_url: dev.avatarUrl,
    profile_url: dev.profileUrl,
    popular_repo: dev.popularRepo,
    popular_repo_desc: dev.popularRepoDesc,
  };
}
