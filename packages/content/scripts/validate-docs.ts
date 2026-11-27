/**
 * Lints study documents the way the app reads and renders them (frontmatter schema, KaTeX,
 * table-of-contents anchors, question references, images). Exits with status 1 on any error.
 * Usage: npm run validate:docs -- <file|dir>... [--quiet]   (default: ./archive)
 */
import path from 'node:path';
import { collectDocuments, type Finding, type LintReport, lintStudyDocuments } from '../src/node';

const cwd = process.env.INIT_CWD ?? process.cwd();

function label(report: LintReport): string {
  const rel = path.relative(cwd, report.path) || '.';
  if (report.scope === 'subject') return `${rel}/ (matéria)`;
  if (report.scope === 'images') return `${rel}/ (imagens)`;
  return rel;
}

function bySeverityThenLine(a: Finding, b: Finding): number {
  if (a.severity !== b.severity) return a.severity === 'erro' ? -1 : 1;
  return (a.line ?? 0) - (b.line ?? 0);
}

function print(report: LintReport, quiet: boolean): void {
  if (report.findings.length === 0) {
    if (!quiet) console.log(`✓ ${label(report)}`);
    return;
  }
  const hasErrors = report.findings.some((f) => f.severity === 'erro');
  console.log(`\n${hasErrors ? '✗' : '⚠'} ${label(report)}`);
  for (const f of [...report.findings].sort(bySeverityThenLine)) {
    console.log(`  ${f.severity.toUpperCase()}${f.line ? ` L${f.line}` : ''}: ${f.message}`);
  }
}

const args = process.argv.slice(2);
const quiet = args.includes('--quiet');
const targets = args.filter((arg) => !arg.startsWith('--'));

try {
  const files = collectDocuments((targets.length > 0 ? targets : ['archive']).map((t) => path.resolve(cwd, t)));
  const reports = lintStudyDocuments(files);
  for (const report of reports) print(report, quiet);
  const findings = reports.flatMap((r) => r.findings);
  const errors = findings.filter((f) => f.severity === 'erro').length;
  console.log(`\n${files.length} documento(s) | ${errors} erro(s) | ${findings.length - errors} aviso(s)`);
  process.exitCode = errors > 0 ? 1 : 0;
} catch (err) {
  console.error(`Erro: ${(err as Error).message}`);
  process.exitCode = 2;
}
