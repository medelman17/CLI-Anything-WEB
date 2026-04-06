/**
 * Trending developers command.
 *
 * TypeScript port of cli_web/gh_trending/commands/developers.py.
 */

import { Command } from "commander";
import { GitHubClient } from "../client.js";
import { type TrendingDeveloper, developerToDict } from "../models.js";
import { withErrorHandling, buildLabel } from "../helpers.js";

function printDevelopersTable(developers: TrendingDeveloper[]): void {
  if (developers.length === 0) {
    console.log("No trending developers found.");
    return;
  }

  const colRank = 4;
  const colLogin = 20;
  const colName = 25;
  const colRepo = 40;

  const header =
    "#".padEnd(colRank) + " " +
    "Login".padEnd(colLogin) + " " +
    "Name".padEnd(colName) + " " +
    "Popular Repo".padEnd(colRepo);

  console.log(header);
  console.log("-".repeat(header.length));

  for (const dev of developers) {
    const name = (dev.name ?? "").slice(0, colName);
    const login = dev.login.slice(0, colLogin);
    const repo = (dev.popularRepo ?? "").slice(0, colRepo);
    console.log(
      String(dev.rank).padEnd(colRank) + " " +
      login.padEnd(colLogin) + " " +
      name.padEnd(colName) + " " +
      repo.padEnd(colRepo),
    );
  }
}

export function makeDevelopersCommand(): Command {
  const developers = new Command("developers").description(
    "Trending GitHub developers.",
  );

  developers
    .command("list")
    .description("List trending GitHub developers.")
    .option("-l, --language <lang>", "Filter by programming language")
    .option(
      "-s, --since <range>",
      "Time range for trending (daily, weekly, monthly)",
      "daily",
    )
    .option("--json", "Output as JSON")
    .action(async (opts) => {
      const jsonMode = opts.json ?? false;
      await withErrorHandling(jsonMode, async () => {
        const client = new GitHubClient();
        const devList = await client.getTrendingDevelopers({
          language: opts.language,
          since: opts.since,
        });

        if (jsonMode) {
          console.log(JSON.stringify(devList.map(developerToDict), null, 2));
        } else {
          console.log(`\n${buildLabel("Trending Developers", opts.language, opts.since)}\n`);
          printDevelopersTable(devList);
          console.log(`\n${devList.length} developers\n`);
        }
      });
    });

  return developers;
}
