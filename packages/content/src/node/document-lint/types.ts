export type Severity = 'erro' | 'aviso';
export type DocumentKind = 'chapter' | 'question';

export interface Finding {
  severity: Severity;
  message: string;
  /** 1-based line in the file, when the problem has a precise location. */
  line?: number;
}

export interface StudyDocument {
  absPath: string;
  kind: DocumentKind;
  /** Whole file, frontmatter included. */
  raw: string;
  frontmatter: Record<string, unknown>;
  body: string;
  /** File line where the body starts (1-based), so body offsets map to editor lines. */
  bodyFirstLine: number;
}

/** A subject folder (`<archive>/<materia>/`) with every document it contains. */
export interface Subject {
  dir: string;
  slug: string;
  documents: StudyDocument[];
}

/** Findings about one document, one subject (its `materia.json` and cross-document rules) or one image folder. */
export interface LintReport {
  scope: 'document' | 'subject' | 'images';
  /** Absolute path of the document, subject folder or image folder. */
  path: string;
  findings: Finding[];
}
