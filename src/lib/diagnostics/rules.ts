import type {
  DiagnosticCriterionReference,
  DiagnosticEvidenceKind,
  SourceDiagnosticRuleId,
} from './contract';

export interface SourceDiagnosticRuleDefinition {
  version: number;
  evidenceKind: DiagnosticEvidenceKind;
  evidenceSummary: string;
  criteria: DiagnosticCriterionReference[];
  uncertainty: string;
  repairMode: 'none' | 'proposal-only';
}

const WCAG_LANGUAGE: DiagnosticCriterionReference = {
  id: 'WCAG 2.2 SC 3.1.1',
  title: 'Language of Page',
};
const WCAG_NON_TEXT: DiagnosticCriterionReference = {
  id: 'WCAG 2.2 SC 1.1.1',
  title: 'Non-text Content',
};
const WCAG_INFO_RELATIONSHIPS: DiagnosticCriterionReference = {
  id: 'WCAG 2.2 SC 1.3.1',
  title: 'Info and Relationships',
};
const WCAG_HEADINGS: DiagnosticCriterionReference = {
  id: 'WCAG 2.2 SC 2.4.6',
  title: 'Headings and Labels',
};
const WCAG_LINK_PURPOSE: DiagnosticCriterionReference = {
  id: 'WCAG 2.2 SC 2.4.4',
  title: 'Link Purpose (In Context)',
};
const WCAG_READING_LEVEL: DiagnosticCriterionReference = {
  id: 'WCAG 2.2 SC 3.1.5',
  title: 'Reading Level',
  note: 'Optional editorial heuristic beyond the WCAG 2.2 AA target.',
};

/** Stable rule ids, versions and criterion references for the portable source report. */
export const SOURCE_DIAGNOSTIC_RULES: Record<SourceDiagnosticRuleId, SourceDiagnosticRuleDefinition> = {
  'front-matter': {
    version: 1,
    evidenceKind: 'front-matter',
    evidenceSummary: 'YAML front-matter parsing reported a syntax error.',
    criteria: [],
    uncertainty: 'Detected YAML syntax condition; other metadata checks may be skipped until it is valid.',
    repairMode: 'none',
  },
  'document-language': {
    version: 1,
    evidenceKind: 'front-matter',
    evidenceSummary: 'Front-matter lang value was checked as a single BCP 47 tag.',
    criteria: [WCAG_LANGUAGE],
    uncertainty: 'Detected value or tag validity; this does not verify that the written content matches the language.',
    repairMode: 'none',
  },
  'image-alt': {
    version: 1,
    evidenceKind: 'marp-token',
    evidenceSummary: 'A Marp image token has no usable alt text and is not explicitly marked decorative.',
    criteria: [WCAG_NON_TEXT],
    uncertainty: 'Missing alt text is detected; the best alternative wording requires human judgment.',
    repairMode: 'proposal-only',
  },
  'image-alt-quality': {
    version: 1,
    evidenceKind: 'marp-token',
    evidenceSummary: 'A Marp image token alt value matched a generic-type or filename pattern.',
    criteria: [WCAG_NON_TEXT],
    uncertainty: 'Pattern-based heuristic; alt text can be appropriate in context and the list is not exhaustive.',
    repairMode: 'none',
  },
  'heading-level': {
    version: 1,
    evidenceKind: 'marp-token',
    evidenceSummary: 'Marp heading tokens contain a first-heading or skipped-level sequence.',
    criteria: [WCAG_INFO_RELATIONSHIPS, WCAG_HEADINGS],
    uncertainty: 'Heading order depends on author intent on slides; this is a heuristic, not an absolute WCAG failure.',
    repairMode: 'proposal-only',
  },
  'link-text': {
    version: 1,
    evidenceKind: 'marp-token',
    evidenceSummary: 'A Marp link token has no label or its text matches the generic-link list.',
    criteria: [WCAG_LINK_PURPOSE],
    uncertainty: 'Surrounding context can make link text clear; the generic phrase list is heuristic.',
    repairMode: 'proposal-only',
  },
  'diagram-description': {
    version: 1,
    evidenceKind: 'marp-token',
    evidenceSummary: 'A Mermaid fence lacks accTitle or accDescr.',
    criteria: [WCAG_NON_TEXT],
    uncertainty: 'Presence of accTitle and accDescr is detected, not the quality or usefulness of the description.',
    repairMode: 'none',
  },
  'notes-only': {
    version: 1,
    evidenceKind: 'marp-token',
    evidenceSummary: 'A slide has support notes and no visible slide content.',
    criteria: [],
    uncertainty: 'A blank slide may be intentional and speaker notes are presenter support; human judgment is required.',
    repairMode: 'none',
  },
  'plain-language': {
    version: 1,
    evidenceKind: 'source-text',
    evidenceSummary: 'Inline token text matched the local plain-language phrase list.',
    criteria: [WCAG_READING_LEVEL],
    uncertainty: 'Style heuristic; wording may be intentional and the local phrase list is not exhaustive.',
    repairMode: 'proposal-only',
  },
};
