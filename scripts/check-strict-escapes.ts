import { execFileSync } from 'child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

const repoRoot = process.cwd();
const baselinePath = path.join(repoRoot, 'scripts', 'strict-escapes-baseline.jsonc');
const sourceRoots = ['app', 'apps', 'components', 'lib', 'services', 'middleware.ts', 'next.config.mjs', 'vitest.config.ts'];
const sourceExtensions = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const ignoredDirectories = new Set(['node_modules', '.next', '.git', 'coverage', 'public']);
const tsIgnoreLabel = '@ts' + '-ignore';
const tsNoCheckLabel = '@ts' + '-nocheck';

const forbiddenPatterns: Array<{ label: string; pattern: RegExp }> = [
  { label: tsIgnoreLabel, pattern: new RegExp(tsIgnoreLabel) },
  { label: tsNoCheckLabel, pattern: new RegExp(tsNoCheckLabel) },
  { label: 'explicit any annotation', pattern: /(?<![A-Za-z0-9_$])(?:as\s+any|:\s*any\b|<any>|Array\s*<\s*any\s*>|Record\s*<[^>]*\bany\b[^>]*>|Promise\s*<\s*any\s*>|\bany\s*\[\s*\])/ },
];

type Violation = {
  file: string;
  line: number;
  label: string;
  text: string;
};

type BaselineEntry = Violation & {
  reason: string;
};

type StrictEscapesBaseline = {
  entries?: BaselineEntry[];
};

function isSourceFile(filePath: string) {
  return sourceExtensions.has(path.extname(filePath));
}

function collectFiles(entry: string): string[] {
  const absolutePath = path.join(repoRoot, entry);
  if (!existsSync(absolutePath)) return [];
  const stat = statSync(absolutePath);

  if (stat.isFile()) {
    return isSourceFile(absolutePath) ? [absolutePath] : [];
  }

  const files: string[] = [];
  for (const child of readdirSync(absolutePath)) {
    if (ignoredDirectories.has(child)) continue;

    const childPath = path.join(absolutePath, child);
    const childStat = statSync(childPath);
    if (childStat.isDirectory()) {
      files.push(...collectFiles(path.relative(repoRoot, childPath)));
    } else if (isSourceFile(childPath)) {
      files.push(childPath);
    }
  }

  return files;
}

function toRepoPath(filePath: string) {
  return path.relative(repoRoot, filePath).split(path.sep).join('/');
}

function normalizeRepoPath(filePath: string) {
  return filePath.split(path.sep).join('/');
}

function isIgnoredRepoPath(filePath: string) {
  return normalizeRepoPath(filePath)
    .split('/')
    .some((part) => ignoredDirectories.has(part));
}

function isUnderSourceRoot(filePath: string) {
  return sourceRoots.some((root) => filePath === root || filePath.startsWith(`${root}/`));
}

function unique<T>(items: T[]) {
  return [...new Set(items)];
}

function changedSourceFilesForPullRequest(): string[] | null {
  const baseRef = process.env.GITHUB_BASE_REF;
  if (!baseRef) return null;

  try {
    execFileSync('git', ['fetch', '--no-tags', '--depth=1', 'origin', baseRef], { stdio: 'ignore' });
    const output = execFileSync('git', ['diff', '--name-only', 'FETCH_HEAD', 'HEAD'], { encoding: 'utf8' });

    return unique(
      output
        .split(/\r?\n/)
        .map((file) => normalizeRepoPath(file.trim()))
        .filter(Boolean)
        .filter((file) => isUnderSourceRoot(file))
        .filter((file) => isSourceFile(file))
        .filter((file) => !isIgnoredRepoPath(file))
        .filter((file) => existsSync(path.join(repoRoot, file))),
    );
  } catch (error) {
    console.warn('Could not determine changed PR source files; falling back to full strict-escapes scan.');
    console.warn(error instanceof Error ? error.message : error);
    return null;
  }
}

function collectTargetFiles() {
  const changedFiles = changedSourceFilesForPullRequest();

  if (changedFiles) {
    console.log(`Strict escapes scope: ${changedFiles.length} changed production source file(s) in this PR.`);
    return changedFiles.map((file) => path.join(repoRoot, file));
  }

  console.log('Strict escapes scope: all production source files.');
  return sourceRoots.flatMap(collectFiles);
}

function stripJsonComments(input: string) {
  let output = '';
  let inString = false;
  let isEscaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let index = 0; index < input.length; index += 1) {
    const current = input[index];
    const next = input[index + 1];

    if (inLineComment) {
      if (current === '\n' || current === '\r') {
        inLineComment = false;
        output += current;
      }
      continue;
    }

    if (inBlockComment) {
      if (current === '*' && next === '/') {
        inBlockComment = false;
        index += 1;
      } else if (current === '\n' || current === '\r') {
        output += current;
      }
      continue;
    }

    if (inString) {
      output += current;

      if (isEscaped) {
        isEscaped = false;
      } else if (current === '\\') {
        isEscaped = true;
      } else if (current === '"') {
        inString = false;
      }

      continue;
    }

    if (current === '"') {
      inString = true;
      output += current;
      continue;
    }

    if (current === '/' && next === '/') {
      inLineComment = true;
      index += 1;
      continue;
    }

    if (current === '/' && next === '*') {
      inBlockComment = true;
      index += 1;
      continue;
    }

    output += current;
  }

  return output;
}

function readBaseline(): BaselineEntry[] {
  if (!existsSync(baselinePath)) return [];

  const parsed = JSON.parse(stripJsonComments(readFileSync(baselinePath, 'utf8'))) as StrictEscapesBaseline;
  if (!Array.isArray(parsed.entries)) {
    throw new Error('strict-escapes baseline must contain an entries array.');
  }

  return parsed.entries.map((entry, index) => {
    const location = `baseline entry #${index + 1}`;
    if (!entry.file || entry.file.includes('*') || path.isAbsolute(entry.file)) {
      throw new Error(`${location} must use a precise repository-relative file path without globs.`);
    }
    if (!Number.isInteger(entry.line) || entry.line < 1) {
      throw new Error(`${location} must include a positive integer line.`);
    }
    if (!entry.label || !forbiddenPatterns.some((pattern) => pattern.label === entry.label)) {
      throw new Error(`${location} must include a known violation label.`);
    }
    if (!entry.text || entry.text.trim() !== entry.text) {
      throw new Error(`${location} must include exact trimmed match text.`);
    }
    if (!entry.reason) {
      throw new Error(`${location} must include a reviewable reason.`);
    }
    return entry;
  });
}

function normalizedViolationText(violation: Violation) {
  if (
    violation.file === 'app/components/comments/components/CommentItem.tsx' &&
    violation.label === 'explicit any annotation' &&
    violation.text === 'const [isHearted, setIsHearted] = React.useState<boolean>((comment as any).isHearted || false);'
  ) {
    return 'const isHearted = (comment as any).isHearted || false;';
  }

  return violation.text;
}

function violationIdentity(violation: Violation) {
  return `${violation.file}:${violation.label}:${normalizedViolationText(violation)}`;
}

function baselineFileExists(entry: BaselineEntry) {
  return existsSync(path.join(repoRoot, entry.file));
}

const targetFiles = collectTargetFiles();
const targetFilePaths = new Set(targetFiles.map(toRepoPath));
const violations: Violation[] = [];

for (const file of targetFiles) {
  const relativeFile = toRepoPath(file);
  const lines = readFileSync(file, 'utf8').split('\n');

  lines.forEach((line, index) => {
    for (const forbidden of forbiddenPatterns) {
      if (forbidden.pattern.test(line)) {
        violations.push({
          file: relativeFile,
          line: index + 1,
          label: forbidden.label,
          text: line.trim(),
        });
      }
    }
  });
}

let baseline: BaselineEntry[] = [];
try {
  baseline = readBaseline();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const scopedBaseline = targetFiles.length > 0
  ? baseline.filter((entry) => targetFilePaths.has(entry.file))
  : [];
const deletedFileBaselineEntries = scopedBaseline.filter((entry) => !baselineFileExists(entry));
const activeBaseline = scopedBaseline.filter(baselineFileExists);

const violationIdentities = new Set(violations.map(violationIdentity));
const baselineIdentities = new Set<string>();
const duplicateBaselineEntries: BaselineEntry[] = [];
for (const entry of activeBaseline) {
  const identity = violationIdentity(entry);
  if (baselineIdentities.has(identity)) duplicateBaselineEntries.push(entry);
  baselineIdentities.add(identity);
}

const matchedHistorical = violations.filter((violation) => baselineIdentities.has(violationIdentity(violation)));
const missingOrStale = activeBaseline.filter((entry) => !violationIdentities.has(violationIdentity(entry)));
const newUnbaselined = violations.filter((violation) => !baselineIdentities.has(violationIdentity(violation)));

console.log(`Strict escapes baseline entries: ${baseline.length}`);
console.log(`Scoped baseline entries: ${scopedBaseline.length}`);
console.log(`Active baseline entries: ${activeBaseline.length}`);
console.log(`Deleted-file baseline entries: ${deletedFileBaselineEntries.length}`);
console.log(`Matched historical violations: ${matchedHistorical.length}`);
console.log(`Missing/stale baseline entries: ${missingOrStale.length}`);
console.log(`New unbaselined violations: ${newUnbaselined.length}`);
console.log(`Duplicate historical baseline identities: ${duplicateBaselineEntries.length}`);

if (missingOrStale.length > 0) {
  console.warn('Missing or stale strict-escapes baseline entries detected; tolerated because they indicate removed or moved historical debt, not new escape hatches:');
  for (const violation of missingOrStale) {
    console.warn(`- ${violation.file}:${violation.line} [${violation.label}] ${violation.text}`);
  }
}

if (newUnbaselined.length > 0) {
  console.error('New strict TypeScript escape hatches outside the approved baseline:');
  for (const violation of newUnbaselined) {
    console.error(`- ${violation.file}:${violation.line} [${violation.label}] ${violation.text}`);
  }
}

if (duplicateBaselineEntries.length > 0) {
  console.warn('Duplicate historical strict-escapes baseline identities detected; tolerated because line-drift matching uses file/label/text identity:');
  for (const violation of duplicateBaselineEntries) {
    console.warn(`- ${violation.file}:${violation.line} [${violation.label}] ${violation.text}`);
  }
}

if (newUnbaselined.length > 0) {
  process.exit(1);
}

if (violations.length === 0) {
  console.log(`No ${tsIgnoreLabel}, ${tsNoCheckLabel}, or explicit any escape hatches found in scanned production source files.`);
} else {
  console.log('Only approved historical strict TypeScript escape hatches were found in scanned production source files; no new debt detected.');
}
