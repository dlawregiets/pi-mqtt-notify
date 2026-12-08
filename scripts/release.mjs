#!/usr/bin/env node
/**
 * Release tooling.
 *
 *   make release      prepare a release commit on main (bumps package.json,
 *                     updates CHANGELOG.md). Never tags, never pushes.
 *   make release-dry  print the next version, the changelog diff and the
 *                     commit it would make. Changes nothing.
 *   make changelog    backfill a section for every v* tag that has none.
 *
 * The version lives in package.json only. The tag and the build are made by
 * .github/workflows/release.yml from the release commit.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const CHANGELOG = "CHANGELOG.md";
const UNRELEASED = "## [Unreleased]";
const CATEGORIES = ["Added", "Fixed", "Changed"];

const TEMPLATE = `# Changelog

All notable changes to this project are documented in this file. Sections
marked "backfilled from commit subjects" were generated from the commit
subjects, not written by hand.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

${UNRELEASED}
`;

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const fail = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};

const compareVersions = (a, b) => {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
};

const readVersion = () => {
  if (!existsSync("package.json")) {
    fail("no package.json found; the version lives in package.json");
  }
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    fail('package.json has no "major.minor.patch" version');
  }
  return version;
};

/** Every v* tag, oldest first, with the date of the commit it points at. */
const tags = () =>
  git("tag", "--list", "v[0-9]*")
    .split("\n")
    .filter(Boolean)
    .map((tag) => ({
      tag,
      version: tag.slice(1),
      date: git("log", "-1", "--format=%cs", tag),
    }))
    .sort((a, b) => compareVersions(a.version, b.version));

/** Commits in a git range, newest first, with subject and body. */
const commits = (range) =>
  git("log", range, "--format=%s%x1f%b%x1e")
    .split("\x1e")
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw) => {
      const [subject = "", body = ""] = raw.split("\x1f");
      return { subject: subject.trim(), body };
    });

const bump = (version, list) => {
  const [major, minor, patch] = version.split(".").map(Number);
  const breaking = list.some(
    (c) => /^[a-z]+(\([^)]*\))?!:/.test(c.subject) || /^BREAKING[ -]CHANGE:/m.test(c.body),
  );
  if (breaking) return `${major + 1}.0.0`;
  if (list.some((c) => /^feat(\([^)]*\))?:/.test(c.subject))) return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
};

const category = (subject) => {
  if (/^feat(\([^)]*\))?!?:/.test(subject)) return "Added";
  if (/^fix(\([^)]*\))?!?:/.test(subject)) return "Fixed";
  if (/^(docs|test|chore|release)(\([^)]*\))?!?:/.test(subject)) return null;
  return "Changed";
};

const sectionBody = (list) => {
  const groups = new Map();
  for (const { subject } of list) {
    const name = category(subject);
    if (name) groups.set(name, [...(groups.get(name) ?? []), subject]);
  }
  return CATEGORIES.filter((name) => groups.has(name))
    .map((name) => `### ${name}\n\n${groups.get(name).map((s) => `- ${s}`).join("\n")}`)
    .join("\n\n");
};

/** Section content for a version, from its commits. Empty releases say so. */
const fromCommits = (list) => {
  const body = sectionBody(list);
  return body
    ? `_Backfilled from commit subjects._\n\n${body}`
    : "- No user-visible changes.";
};

const readChangelog = () =>
  existsSync(CHANGELOG) ? readFileSync(CHANGELOG, "utf8") : TEMPLATE;

const versionOf = (block) => block.slice(4, block.indexOf("]"));

/** Split the changelog into the part above [Unreleased], the [Unreleased] body and the version blocks. */
const split = (text) => {
  const at = text.indexOf(UNRELEASED);
  if (at === -1) fail(`${CHANGELOG} has no "${UNRELEASED}" heading`);
  const rest = text.slice(at + UNRELEASED.length);
  const next = rest.search(/^## \[/m);
  const tail = next === -1 ? "" : rest.slice(next);
  return {
    head: text.slice(0, at),
    unreleased: (next === -1 ? rest : rest.slice(0, next)).trim(),
    sections: tail
      .split(/^(?=## \[)/m)
      .map((block) => block.trim())
      .filter(Boolean),
  };
};

const render = ({ head, unreleased, sections }) =>
  `${head}${UNRELEASED}${unreleased ? `\n\n${unreleased}` : ""}\n` +
  sections.map((section) => `\n${section}\n`).join("");

/** Add a section for every tag that has none. Existing sections are kept as they are. */
const backfill = (text) => {
  const doc = split(text);
  const known = new Set(doc.sections.map(versionOf));
  const all = tags();
  const added = all.filter((tag) => !known.has(tag.version));
  if (!added.length) return { text, added: [] };
  const sections = [
    ...doc.sections,
    ...added.map((tag) => {
      const previous = all[all.indexOf(tag) - 1];
      const body = fromCommits(commits(previous ? `${previous.tag}..${tag.tag}` : tag.tag));
      return `## [${tag.version}] - ${tag.date}\n\n${body}`;
    }),
  ].sort((a, b) => compareVersions(versionOf(b), versionOf(a)));
  return { text: render({ ...doc, sections }), added };
};

const diff = (before, after) => {
  const dir = mkdtempSync(join(tmpdir(), "release-"));
  const proposed = join(dir, "proposed");
  const original = join(dir, "original");
  writeFileSync(proposed, after);
  if (before !== null) writeFileSync(original, before);
  const result = spawnSync(
    "diff",
    [
      "-u",
      "--label",
      `a/${CHANGELOG}`,
      "--label",
      `b/${CHANGELOG}`,
      before === null ? "/dev/null" : original,
      proposed,
    ],
    { encoding: "utf8" },
  );
  rmSync(dir, { recursive: true, force: true });
  return result.stdout || `${CHANGELOG} is unchanged`;
};

const changelog = () => {
  const before = readChangelog();
  const { text, added } = backfill(before);
  if (!added.length) {
    console.log(`changelog: ${CHANGELOG} has a section for every tag`);
    return;
  }
  writeFileSync(CHANGELOG, text);
  console.log(`changelog: added ${added.map((tag) => `[${tag.version}]`).join(", ")} from commit subjects`);
};

const release = async (dryRun) => {
  const branch = git("branch", "--show-current");
  if (branch !== "main") fail(`run this on main, not on ${branch || "a detached HEAD"}`);
  if (git("status", "--porcelain")) fail("the working tree has uncommitted changes");

  const version = readVersion();
  const all = tags();
  const last = all.at(-1);
  if (last) {
    const order = compareVersions(version, last.version);
    if (order > 0) {
      fail(
        `package.json is ${version} but the last tag is ${last.tag}.\n` +
          "A release commit probably landed and its Release workflow failed or never ran.\n" +
          "Re-run that workflow. Do not edit the version by hand and do not tag by hand.",
      );
    }
    if (order < 0) {
      fail(`package.json is ${version} but the last tag is ${last.tag}; the version never goes backwards`);
    }
  }

  const list = commits(last ? `${last.tag}..HEAD` : "HEAD");
  if (!list.length) fail(`nothing to release: no commits since ${last ? last.tag : "the first commit"}`);

  const next = bump(version, list);
  const major = next.split(".")[0] !== version.split(".")[0];

  if (major && !dryRun) {
    if (!process.stdin.isTTY) fail("standard input is not a terminal; run make release from a terminal");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`This is a major bump: ${version} -> ${next}. Continue? [y/N] `);
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) fail("aborted, nothing was changed");
  }

  const before = existsSync(CHANGELOG) ? readFileSync(CHANGELOG, "utf8") : null;
  const doc = split(backfill(before ?? TEMPLATE).text);
  const today = new Date().toISOString().slice(0, 10);
  // Written entries win; a release nobody wrote about is built from its commits.
  const content = doc.unreleased || fromCommits(list);
  const after = render({
    ...doc,
    unreleased: "",
    sections: [`## [${next}] - ${today}\n\n${content}`, ...doc.sections],
  });

  if (dryRun) {
    console.log(`next version: ${next}`);
    console.log(`commit: release: v${next}\n`);
    console.log(diff(before, after));
    return;
  }

  execFileSync("npm", ["version", next, "--no-git-tag-version"], { stdio: "inherit" });
  writeFileSync(CHANGELOG, after);
  const files = ["package.json", CHANGELOG].filter((file) => existsSync(file));
  if (existsSync("package-lock.json")) files.push("package-lock.json");
  git("add", ...files);
  git("commit", "-m", `release: v${next}`);
  console.log(`release: committed "release: v${next}". Push it with git push; the Release workflow tags it.`);
};

const [command, ...flags] = process.argv.slice(2);
if (command === "changelog") {
  changelog();
} else if (command === "release") {
  await release(flags.includes("--dry-run"));
} else {
  fail("usage: node scripts/release.mjs release [--dry-run] | changelog");
}
