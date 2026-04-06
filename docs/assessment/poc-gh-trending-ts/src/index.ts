#!/usr/bin/env node

/**
 * cli-web-gh-trending -- CLI entry point for GitHub Trending.
 *
 * TypeScript port of cli_web/gh_trending/gh_trending_cli.py.
 * Uses Commander.js instead of Click for CLI parsing.
 *
 * Note: The Python version has a built-in REPL mode (invoke_without_command).
 * This TS port focuses on subcommand mode. A REPL could be added with
 * readline or @inquirer/prompts if needed.
 */

import { Command } from "commander";
import { makeReposCommand } from "./commands/repos.js";
import { makeDevelopersCommand } from "./commands/developers.js";

const program = new Command();

program
  .name("cli-web-gh-trending")
  .description("GitHub Trending repositories and developers")
  .version("0.1.0");

program.addCommand(makeReposCommand());
program.addCommand(makeDevelopersCommand());

program.parseAsync(process.argv).catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
