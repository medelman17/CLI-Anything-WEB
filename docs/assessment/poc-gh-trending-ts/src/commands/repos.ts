/**
 * Trending repositories command.
 *
 * TypeScript port of cli_web/gh_trending/commands/repos.py.
 */

import { Command } from "commander";
import { GitHubClient } from "../client.js";
import { type TrendingRepo, repoToDict } from "../models.js";
import { withErrorHandling, buildLabel } from "../helpers.js";

function printReposTable(repos: TrendingRepo[]): void {
  if (repos.length === 0) {
    console.log("No trending repositories found.");
    return;
  }

  const colRank = 4;
  const colRepo = 40;
  const colLang = 14;
  const colStars = 8;
  const colToday = 12;

  const header =
    "#".padEnd(colRank) + " " +
    "Repository".padEnd(colRepo) + " " +
    "Language".padEnd(colLang) + " " +
    "Stars".padStart(colStars) + " " +
    "Today".padStart(colToday);

  console.log(header);
  console.log("-".repeat(header.length));

  for (const repo of repos) {
    const lang = (repo.language ?? "").slice(0, colLang);
    const repoName = repo.fullName.slice(0, colRepo);
    console.log(
      String(repo.rank).padEnd(colRank) + " " +
      repoName.padEnd(colRepo) + " " +
      lang.padEnd(colLang) + " " +
      repo.stars.toLocaleString("en-US").padStart(colStars) + " " +
      repo.starsToday.toLocaleString("en-US").padStart(colToday),
    );
  }
}

export function makeReposCommand(): Command {
  const repos = new Command("repos").description("Trending GitHub repositories.");

  repos
    .command("list")
    .description("List trending GitHub repositories.")
    .option("-l, --language <lang>", "Filter by programming language (e.g. python, javascript)")
    .option(
      "-s, --since <range>",
      "Time range for trending (daily, weekly, monthly)",
      "daily",
    )
    .option(
      "-L, --spoken-language <code>",
      "Filter by spoken language (ISO 639-1 code)",
    )
    .option("--json", "Output as JSON")
    .action(async (opts) => {
      const jsonMode = opts.json ?? false;
      await withErrorHandling(jsonMode, async () => {
        const client = new GitHubClient();
        const repoList = await client.getTrendingRepos({
          language: opts.language,
          since: opts.since,
          spokenLanguageCode: opts.spokenLanguage,
        });

        if (jsonMode) {
          console.log(JSON.stringify(repoList.map(repoToDict), null, 2));
        } else {
          console.log(`\n${buildLabel("Trending Repos", opts.language, opts.since)}\n`);
          printReposTable(repoList);
          console.log(`\n${repoList.length} repositories\n`);
        }
      });
    });

  return repos;
}
