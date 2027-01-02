<script lang="ts">
  import Editor from '$components/Editor.svelte';
  import SupportPanel from '$components/SupportPanel.svelte';
  import { get, writable } from 'svelte/store';
  import type { Writable } from 'svelte/store';
  import type { Component } from 'svelte';
  import { onMount, tick } from 'svelte';
  import './styles.css';
  import { getSlideIndexForLine, getSlideJumpLine } from '$lib/deck';
  import type { DeckOutline } from '$lib/deck';
  import { buildAudienceUrl, buildPresenterUrl, createAudienceSession, saveAudienceSession } from '$lib/audience';
  import { exportFileName } from '$lib/export-names';
  import { contrastFindings, summarizeContrast } from '$lib/contrast';
  import type { ContrastReport } from '$lib/contrast';
  import { countReviewFindings, reviewRepairCandidate } from '$lib/review';
  import type { ReviewFinding, ReviewReport } from '$lib/review';
  import { loadIgnoredReviewIds, saveIgnoredReviewIds } from '$lib/review-preferences';
  import {
    DEFAULT_LAYOUT,
    EDITOR_WIDTH_MAX,
    EDITOR_WIDTH_MIN,
    loadLayoutPreferences,
    saveLayoutPreferences,
  } from '$lib/layout';
  import type { ThemePreference, WorkspacePane } from '$lib/layout';
  import type { ProjectAssetSetSummary } from '$lib/project-assets';
  import { loadPersistedLocalThemes, savePersistedLocalThemes } from '$lib/local-theme-storage';
  import {
    MAX_IMPORT_BYTES,
    MAX_JSON_IMPORT_BYTES,
    NEW_DECK_MARKDOWN,
    DeckImportError,
    decodeUtf8File,
    isJsonFile,
    parseDeckExportJson,
    readableImportError,
    stringifyDeckExport,
  } from '$lib/draft';
  import {
    DRAFT_CHANNEL_NAME,
    DRAFT_STORAGE_KEY,
    clearAllAppLocalData,
    clearDraftBackup,
    clearDraftJournal,
    clearLocalDraftCandidate,
    describeStorageError,
    getStorageBackend,
    listDraftJournals,
    loadDraft,
    loadDraftBackup,
    loadLocalDraftCandidate,
    overwriteDraft,
    saveDraftBackup,
    saveDraftIfRevision,
    saveDraftJournal,
  } from '$lib/draft-storage';
  import type { StorageBackend, StoredBackup, StoredDraft, StoredDraftJournal } from '$lib/draft-storage';
  import { DeckMetadataError, parseDeckMetadataFromSource, updateDeckMetadata } from '$lib/metadata';
  import type { DeckMetadata, DeckMetadataUpdate } from '$lib/metadata';
  import { DeckDesignError, diffDeckDesign, readDeckDesign, updateDeckDesign } from '$lib/design';
  import type { DeckDesignSelection, DeckPagination } from '$lib/design';
  import { classifyLayout } from '$lib/layout-check';
  import type { SlideLayoutMeasurement } from '$lib/layout-check';
  import { diffLines } from '$lib/line-diff';
  import type { LineDiffLine } from '$lib/line-diff';
  import type { LocalThemeRecord, MarpThemeSummary } from '$lib/marp';
  import type { PreparedProjectImport } from '$lib/project-archive-import';
  import type { PresentationAppearance } from '$lib/presentation-appearance';
  import type { LegacyMigrationResult, MigrationDiffLine, MigrationWarning, MigrationWarningKind } from '$lib/legacy-migration';

  interface CaretRequest {
    line: number;
    nonce: number;
    focus: boolean;
    selectionStart?: number;
    selectionEnd?: number;
  }

  interface HistorySnapshot {
    markdown: string;
    selectionStart: number;
    selectionEnd: number;
  }

  type SaveState =
    | 'loading'
    | 'idle'
    | 'dirty'
    | 'saving'
    | 'saved'
    | 'restored'
    | 'conflict'
    | 'unavailable'
    | 'error';

  type DestructiveKind = 'new' | 'reset' | 'clear-all' | 'delete-asset-set';
  type RecoveryReason = 'new-deck' | 'import' | 'reset' | 'migration';
  type MetadataErrorField = 'durationMinutes' | 'lang';

  interface MetadataFormState {
    title: string;
    subtitle: string;
    date: string;
    location: string;
    speakers: string;
    lang: string;
    durationMinutes: string;
    closingTitle: string;
    closingPrompt: string;
    contactEmail: string;
    contactUrl: string;
    presentationUrl: string;
    socialLinks: string;
  }

  const EMPTY_METADATA_FORM: MetadataFormState = {
    title: '',
    subtitle: '',
    date: '',
    location: '',
    speakers: '',
    lang: '',
    durationMinutes: '',
    closingTitle: '',
    closingPrompt: '',
    contactEmail: '',
    contactUrl: '',
    presentationUrl: '',
    socialLinks: '',
  };

  const LANGUAGE_SUGGESTIONS = ['en', 'en-CA', 'en-GB', 'fr', 'fr-CA', 'es', 'de', 'it', 'pt-BR', 'ja', 'zh', 'ar'];

  function toMetadataForm(metadata: DeckMetadata): MetadataFormState {
    return {
      ...EMPTY_METADATA_FORM,
      title: metadata.title ?? '',
      subtitle: metadata.subtitle ?? '',
      date: metadata.date ?? '',
      location: metadata.location ?? '',
      speakers: metadata.speakers ?? '',
      lang: metadata.lang ?? '',
      durationMinutes: metadata.durationMinutes === undefined ? '' : String(metadata.durationMinutes),
      closingTitle: metadata.closingTitle ?? '',
      closingPrompt: metadata.closingPrompt ?? '',
      contactEmail: metadata.contactEmail ?? '',
      contactUrl: metadata.contactUrl ?? '',
      presentationUrl: metadata.presentationUrl ?? '',
      socialLinks: metadata.socialLinks ?? '',
    };
  }

  interface PreviewProps {
    markdown: Writable<string>;
    theme: 'light' | 'dark';
    activeSlideIndex: number;
    presentRequest: number;
    supportOpen: boolean;
    onSlideChange: (index: number) => void;
    onDeckChange: (deck: DeckOutline, review: ReviewReport | null, reviewError: string) => void;
    onToggleSupport: () => void;
    canPresent?: boolean;
    presentationAppearance?: PresentationAppearance;
    layoutRequest: number;
    themeRevision: number;
    projectAssets?: ReadonlyMap<string, string>;
    projectAssetsRevision?: number;
    onLayoutReport: (requestId: number, measurements: SlideLayoutMeasurement[]) => void;
    onContrastReport: (report: ContrastReport) => void;
  }

  type ProjectStoredAsset = { path: string; mimeType: string; bytes: Uint8Array };

  interface ResizeSession {
    pointerId: number;
    startX: number;
    startWidth: number;
    availableWidth: number;
  }

  const AUTOSAVE_DELAY = 600;
  const TYPING_GROUP_MS = 700;
  const HISTORY_LIMIT = 50;
  const clientId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  const defaultMarkdown = `---
marp: true
theme: default
lang: en
title: Marp Live
paginate: true
---

<!-- _class: lead -->

# Marp Live

Write slides in Markdown and present them in your browser.

---

## Start with the source

- Write one slide at a time.
- Separate slides with three hyphens on their own line.
- Select Preview to check the rendered slide.

Read the [Marp documentation](https://marp.app/) for the full syntax.

<!-- notes:
Welcome the group, then ask what they want to present.
-->

---

## Make it readable

- Keep one idea per slide.
- Use link text that names its destination.
- Describe what each image contributes.

![A three-step path: Write, Review, Present](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAA4QAAADcCAMAAAAfpZ8OAAAAYFBMVEX////8/f73+fvx9fjs8fXo8fvp7vTi6fDW4erJ1+PF1OC8zdywxNaius6YssmQrMWKqMF/n7xwlLRpj7BiiqxZg6hPfKNCcpw7bZgyZpMpYI8jW4waVIYVUIQRToIPTIEPsOL/AAALSElEQVR42u2d63qiMBgGEUWhiscqKiD3f5dbAiEBg3WtByAzf9Z2szzr6zcxCYk6HgB8FIcIAJAQAAkBAAkBkBAAkBAACQEACQGQEACQEAAJAQAJAZAQAJAQAAkBAAkBkBAAkBAACQEACQGQEACQEAAJAQAJAZAQAJAQAAkBAAkBkBAAkBAACQEACQGQEACQEAAJAQAJAZAQAJAQAAkBAAkBkBAAkBAACQEACQGQEACQEAAJAQAJAZAQAJAQAAkBAAkBkBAAkBAACQEACQGQEACQEAAJAQAJAZAQAJAQAAkBAAkBkBAACR8k6x+dCp78BpjfWyXM+goVRH7dS8ixqYQ6UkbkN+j83iFh1ncoIfLrVkKOdTX04SoiPwvye7GEWUYVWe4g+T07IcfCGvpgFZGfJfm9UMIso4pwkPyenJBjZQ19qIrIz6L8XiRhllFFOEh+T08ICSki8uuPhFlGFeEg+T0/ISSkiMivNxJmGVWEg+T3goSQkCIiPySkiMgPCe2soTdXEflZmB8SUkTkh4QUEfkhIRJSROSHhBQR+SEhElJE5IeEQy+ijPzIDwk/WkT3XYn8LMwPCd9URHdeivwszA8J31NE916L/CzMDwnfUkR3X4z8LMwPCd9RRPdfjfwszA8J39uT/3Y98rMwPyR865zm1wuSn4X5IeE7V/d+vyL5WZgfEr7xPtcdlyQ/C/NDwvdtu7rnmuRnYX5I+Ma9j3dclPwszA8J37kB+ferkp+F+SHhW08B/HpZ8rMwPyR871Gc365Lfhbm1zEJA+eHQ/nDLP/BiYofUvfn8bjRfJk3OBePL5t9H87D/XLh//3PrZ2K0XgWLA//98/1APtxnvBP+a2qrNzJbL4+v0Wx3wuzYxKKlDbF43ORV/lTlD+et9fQ0Xe+e3Eo9fal/yBhwVc8bAn/lN+qntV49wYH7yjMjkm4z7NZFI93RVKleFtNyOsaSlcjpycS3q6iP0vo+OmwJfxLfqtmWC+38K7C7JiEcZ7MrHi8KLuri/opaquh7/xBTyS8WUV/l9BZD1zCP+R3JeH41SPSuwqzawszvqqKaRlUVP2Fm/7puT6viF539Yck3IqpRxp/i8gml84vO3wqv1WZ1k9Why9RXCskvCbM/9NiInuSvdWmeov8yoYnYfYsCcX8wzGNFwYtYfaIhGKgOBeDdyS8Zld1T/kkcDSVk8KDHGjl66fLdDkbTZdnOZraVMOLomM7r/yxO1vsLrZJWKwuy9e8HkOoLzxvyr5OH47Wm8+rChX9X6im7IdhSFgs9Tlps6aM9RMtg8nPiqof7tXvmq1CUavpbj51p4u9ivn3d9yuSXiq3vHySWAQyknhWr78IrB5OfkxS7hx5RrF0TYJ59pqQyMG0Y0ttVH/JK1J2GguFsLiqjOfVVNINx2IhOlIPvlaTRnqJw3VLDKQs8irVkLCo1/+dpH2V0IxE8y1u4zzSEQBHMvqGiVlYBM5WTRKqM2+x0fLJPTVW9VVDDM1XzxJIZWEzebn6j1VtCka+WrteigSxs2aMtRPaFh9NreajWul2FcJF6V2YrBwiGVqEzk6CqrnNc2MEu4fXq/vv4TFCCuuRo61GNZK0LWcOlYSXjf35SC06Nu/pZjbbEjDUfeqpq6TEDPt1SlNDkG1RmGosrC+8Oom/ZVwUw6oNsXIp+x7q65bCyw03qK4iH024Sk9zk13Fge8OpqctpPqxqohhpOa2/myS5MBGpqvy0FoXKS9lBP28wBWR8UboVgeDZo1ZUhiU02Pk59tNoekpcoKCWf7JC7uGx16uzBT9E9hMf78Kqpkqj+XIrB1HG8PRgkPVald/Oesfr20iJ5/n9A9tsWQV904lRlvdAkNzUWjU9Xn+3Ka3uf8KgnT8z5QS+96TRmSyP/V+FS7kCleIeE0roZz2/5KKPaI+sUf67IETtrcJdC3rxkkXJa1I395tmzHjLvP2mLYyds/eVWNznqAhuaXSVFI+V+Nign55D+3AnR/x8wsadaUIQmxRuWG+ySrb3JoxBuqkdd39bCfEor+epRE5awlGYlSCKoFuqC6kWiW8EsO9Mvx18GqvaPu4qRSbMaQuGX3PatqTgZoar4oZgJiQiAyP8pVsqHsHXXG0VVNGZKIy9WWkb86XNrj1e4BHfouYbFosJb3JgKx3OtW05lAf3szSOg3ct5Yc4oin/4ntWXSZgyLYjx6UPcxZICm5t9iNTXvBf29WFrYFFODIZyiKIfYUXZVU6Yk9q5audmkba1C9e4Y9V1CMQDdfMnOOs9tGqmyCeQd1hYJp3/YSdnD83DFwswlOS7ri3DGGA5Fj583HSe1AE3N43wQEuUvxzIWk8F51RP2NT/tKNPUX3yn+haH9EZwxfJLaW7c0iqsVqaLMUOfJUzEAN2Vz6K4x6w6mUANBIwSzhrxrIZ9Mlytjm4dR5PEGINY0wtFBYX1AI3N845wsxLB/vT8buxqE4F+5rcy32PRa6qlfs7buXw7XLS0GpKE6q3+qA7zqoFQoJ/tNUgYPDZm6utnpGj3CUN9+G2OIW89ibSpsgzQ2Dwffs4D0SBvty5vfvU4vxsSjrNbwYlKjDaBvA9rajUoCeVNz3J3x5fWAcndDTckDJ9+OKfTnxamSZiK3msUZe0xiEWEuTotVgVobJ6XkjsSC/DfZU8473d+NySc6NV3vnn0KzK3GpSEu7p16/oKS60Pqm/42FXPOrTmczP1HTNHV23faIkhaMyUZYDm5rNqV0R5x/7/t8t0K78bEk71Yw/1JE67ZTDXLhCZ8zJKuL/n6HAHJTzXX/CodqywRUIxc1zEpyhLxa6RxTHfZOSHu+Nl2J8gXdu2tlGCtcSwLcM8NQI0N1+q4+flHOHc7/zukPA6CXFnx1lESXoSm7bzIbkpL6OEqjB79mlr01qhpGP9gH2LhEe1lW1bvxMUD/u7FGoSXsQb3eio61aPoSgote2lCtDYfK/MC52HT991KL87JDQk0bixsWyJ1yihVpj9knAh99Jm6nhONRsxS3iZqA+k0TfSjvYD/1ahxqFe4VhwyVpjWNRHlWonkqm5WBQr5o/fj9/v6VB+90h4nUQa1G4uJuZWZgn1wuyVhPXFdn2Q1Sqh7JnyrvqyHlW3VvdD/369xlGmtXLMHIMYHrnxdYDG5vPqhYgfP7PfofzukvA6iSSsfuPM47ZWRgn1wuyVhMf6B2EdHX37WYuE2X7+c8x5Xvyj0zqYjvJDz0k29G+abUgothPLjy8yxXCZ1o4E6ifrDc236oXwH77106H87pLQlMRp/TV1Rz8n66P2VmYJa4XJJ3Dznevkxydw802zGfmRHxJ+dnWP/MgPCT97n5D8yA8JP7pjJiM/8kPCjnyMO/mRHxJSROSHhBQR+ZEfElJE5IeEFBH5kR8SUkTkN0QJPWoIC8nvJQkhIUVEfkhIEZEfEtpZRZ5HFZFfJxJCQoqI/PojoUcNYSH5vSAhJKSIyK9HEnrUEBaS3/MTcuysIs+jisivKwk5VlaR51FF5NeZhBwbq8jzqCLy605CjoVV5HlUEfl1KCHHviryPKqI/LqUkGNbGXmfh/wGnd//PyHHrjLyugH5DTa/R56Ow35a6oj8PpuQ4wHAR0FCACQEQEIAQEIAJAQAJARAQgBAQgAkBAAkBEBCAEBCACQEACQEQEIAQEIAJAQAJARAQgBAQgAkBAAkBEBCAEBCACQEACQEQEIAQEIAJAQAJARAQgBAQgAkBAAkBEBCAEBCACQEACQEQEIAQEIAJAQAJARAQgBAQgAkBAAkBEBCAEBCACQEACQEQEIAQEIAJAQAJARAQgBAQgAkBAAkBEBCAEBCACQEACQEQEIAQEKAz/MPwTMS5dV7hloAAAAASUVORK5CYII=)

---

<!-- _class: lead -->

## Review before you share

Check headings, links, images and contrast with **Review**. Preview every fix before accepting it.

---

## Your turn

- **Present fullscreen** starts the slide show here.
- **Open presenter view** shows notes, the next slide and a timer.
- **Open audience view** opens a clean, slide-only window.
- Use the **File** menu to export Markdown, JSON or HTML.

Replace this starter text with your first slide.
`;

  const markdown: Writable<string> = writable(defaultMarkdown);
  const initialLayout = loadLayoutPreferences();
  const compactMedia = typeof window !== 'undefined'
    ? window.matchMedia('(max-width: 48rem)')
    : null;

  let isCompact = $state(compactMedia?.matches ?? false);
  let editorPercent = $state(initialLayout.editorPercent);
  let outlineOpen = $state(initialLayout.outlineOpen);
  let mobilePane = $state<WorkspacePane>(initialLayout.mobilePane);
  let previousPane = $state<WorkspacePane>(
    initialLayout.mobilePane === 'support' ? 'editor' : initialLayout.mobilePane,
  );
  let themePreference = $state<ThemePreference>(initialLayout.themePreference);
  let spellcheck = $state(initialLayout.spellcheck);
  let systemTheme = $state<'light' | 'dark'>('light');
  const theme = $derived(themePreference === 'system' ? systemTheme : themePreference);

  let PreviewComponent = $state<Component<PreviewProps> | null>(null);
  let deck = $state<DeckOutline | null>(null);
  let reviewReport = $state<ReviewReport | null>(null);
  let contrastReport = $state<ContrastReport | null>(null);
  let reviewError = $state('');
  let ignoredReviewIds = $state<string[]>(loadIgnoredReviewIds());
  let repairDialog: HTMLDialogElement | undefined = $state();
  let repairLauncher: HTMLElement | null = null;
  let repairFinding = $state<ReviewFinding | null>(null);
  let repairValue = $state('');
  let repairAfter = $state<string | null>(null);
  let repairDiff = $state<LineDiffLine[]>([]);
  let repairChanged = $state(false);
  let repairInputError = $state('');
  let repairApplied = false;
  let activeSlideIndex = $state(0);
  let lastCaretLine = $state<number | null>(null);
  let caretRequest = $state<CaretRequest>({ line: 0, nonce: 0, focus: false });
  let presentRequest = $state(0);
  let canPresent = $state(false);
  let presentationAppearance = $state<PresentationAppearance>('original');
  let previewLoadFailed = $state(false);
  let exportError = $state('');
  let isExporting = $state(false);
  let saveState = $state<SaveState>('loading');
  let saveErrorMessage = $state('');
  let storageBackend = $state<StorageBackend | null>(null);
  let draftConflict = $state<{ revision: number | null; updatedAt: string | null } | null>(null);
  let recovery = $state<StoredBackup | null>(null);
  let recoveryNote = $state('');
  let journalRecovered = $state(false);
  let deckMessage = $state('');
  let draftReady = $state(false);
  let autosaveSuspended = $state(false);
  let helpDialog: HTMLDialogElement | undefined = $state();
  let advancedDetails: HTMLDetailsElement | undefined = $state();
  let fileDetails: HTMLDetailsElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();
  let confirmDialog: HTMLDialogElement | undefined = $state();
  let confirmKind = $state<DestructiveKind | null>(null);
  let confirmAssetSet = $state<ProjectAssetSetSummary | null>(null);
  let confirmError = $state('');
  let confirmBusy = $state(false);
  let confirmLauncher: HTMLElement | null = null;
  let helpLauncher: HTMLElement | null = null;
  let metadataDialog: HTMLDialogElement | undefined = $state();
  let metadataLauncher: HTMLElement | null = null;
  let metadataForm = $state<MetadataFormState>({ ...EMPTY_METADATA_FORM });
  let metadataSpellcheck = $state(true);
  let metadataError = $state('');
  let metadataErrorField = $state<MetadataErrorField | null>(null);
  let designDialog: HTMLDialogElement | undefined = $state();
  let designLauncher: HTMLElement | null = null;
  let designThemes = $state<MarpThemeSummary[]>([]);
  let designTheme = $state('default');
  let designSize = $state('');
  let designSizeOptions = $state<{ value: string; label: string }[]>([]);
  let designPagination = $state<DeckPagination>('inherit');
  let designInitial: DeckDesignSelection | null = null;
  let designPreviewMarkdown = $state<string | null>(null);
  let designDiff = $state<LineDiffLine[]>([]);
  let designChanged = $state(false);
  let designError = $state('');
  let themeRenderRevision = $state(0);
  let localThemes = $state<LocalThemeRecord[]>([]);
  let projectAssets = $state.raw<ReadonlyMap<string, string>>(new Map());
  let projectAssetsRevision = $state(0);
  let projectAssetSetId: string | null = null;
  let projectStoredAssets = $state.raw<ProjectStoredAsset[]>([]);
  let projectAssetsLoadPromise: Promise<void> = Promise.resolve();
  let localThemeStorageWarning = $state('');
  let localThemeLoadPromise: Promise<void> = Promise.resolve();
  let themeImportInput: HTMLInputElement | undefined = $state();
  let themeImportBusy = $state(false);
  let themeNotice = $state('');
  let themeImportError = $state('');
  let themeListError = $state('');
  let layoutDialog: HTMLDialogElement | undefined = $state();
  let layoutLauncher: HTMLElement | null = null;
  let layoutRequest = $state(0);
  let layoutMeasurements = $state<SlideLayoutMeasurement[]>([]);
  let layoutLoading = $state(false);
  let layoutError = $state('');
  let layoutFocusSlide: number | null = null;
  let layoutTimeout: ReturnType<typeof setTimeout> | undefined;
  const layoutWarnings = $derived(classifyLayout(layoutMeasurements));
  let legacyDialog: HTMLDialogElement | undefined = $state();
  let legacyInput: HTMLInputElement | undefined = $state();
  let legacyLauncher: HTMLElement | null = null;
  let legacyFileName = $state('');
  let legacyBefore = $state('');
  let legacyAfter = $state('');
  let legacyWarnings = $state<MigrationWarning[]>([]);
  let legacyStats = $state<LegacyMigrationResult['stats'] | null>(null);
  let legacyDiff = $state<MigrationDiffLine[]>([]);
  let legacyBusy = $state(false);
  let handoutDialog: HTMLDialogElement | undefined = $state();
  let handoutLauncher: HTMLElement | null = null;
  let handoutNotes = $state(false);
  let handoutResources = $state(false);
  let handoutScript = $state(false);
  let handoutLayout = $state<'one-up' | 'four-up'>('one-up');
  let handoutBusy = $state(false);
  let handoutError = $state('');
  let bundleAssetFiles = $state<File[]>([]);
  let bundleAssetsInput: HTMLInputElement | undefined = $state();
  let projectDialog: HTMLDialogElement | undefined = $state();
  let projectLauncher: HTMLElement | null = null;
  let projectAssetFiles = $state<File[]>([]);
  let projectAssetsInput: HTMLInputElement | undefined = $state();
  let projectConsent = $state(false);
  let projectBusy = $state(false);
  let projectError = $state('');
  let projectNotice = $state('');
  let projectImportDialog: HTMLDialogElement | undefined = $state();
  let assetManagerDialog: HTMLDialogElement | undefined = $state();
  let assetManagerLauncher: HTMLElement | null = null;
  let assetManagerSets = $state<ProjectAssetSetSummary[]>([]);
  let assetManagerBusy = $state(false);
  let assetManagerError = $state('');
  let assetManagerNotice = $state('');
  let projectImportInput: HTMLInputElement | undefined = $state();
  let projectFolderInput: HTMLInputElement | undefined = $state();
  let projectImportLauncher: HTMLElement | null = null;
  let projectImportCandidate: PreparedProjectImport | null = null;
  let projectImportSummary = $state<{
    fileName: string;
    deckPath: string;
    bytes: number;
    lineCount: number;
    themes: { path: string; name: string; bytes: number }[];
    assets: { path: string; bytes: number; mimeType: string }[];
    warnings: string[];
    sourcePreview: string;
  } | null>(null);
  let projectImportBusy = $state(false);
  let projectImportError = $state('');
  let editorPaneElement: HTMLElement | undefined = $state();
  let previewPaneElement: HTMLElement | undefined = $state();
  let resizeSession: ResizeSession | null = null;
  let resizing = $state(false);

  let draftRevision: number | null = null;
  let lastPersistedMarkdown: string | null = null;
  let pendingSaveMarkdown: string | null = null;
  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  let saveInFlight = false;
  let saveInFlightPromise: Promise<void> | null = null;
  let draftChannel: BroadcastChannel | null = null;
  let recoveredJournal: StoredDraftJournal | null = null;
  let draftRecheckInFlight = false;
  let allowUnload = false;
  let undoStack = $state<HistorySnapshot[]>([]);
  let redoStack = $state<HistorySnapshot[]>([]);
  let currentSnapshot: HistorySnapshot = {
    markdown: get(markdown),
    selectionStart: 0,
    selectionEnd: 0,
  };
  let lastTypingAt = 0;

  const slides = $derived(deck?.slides ?? []);
  const slideCount = $derived(slides.length);
  const deckTitle = $derived(deck?.title || 'Untitled deck');
  const supportOpen = $derived(isCompact ? mobilePane === 'support' : outlineOpen);
  const saveStatusText = $derived.by(() => {
    switch (saveState) {
      case 'loading': return 'Loading saved draft…';
      case 'idle': return 'Starter deck — edits save on this device';
      case 'dirty': return 'Unsaved changes — saving soon';
      case 'saving': return 'Saving on this device…';
      case 'saved': return 'Saved on this device';
      case 'restored': return 'Draft restored from this device';
      case 'conflict': return 'Changed in another tab — autosave paused';
      case 'unavailable': return 'Saving unavailable — export a copy';
      case 'error': return 'Could not save on this device';
    }
  });
  const canSaveNow = $derived(
    draftReady && !autosaveSuspended && !draftConflict
      && (saveState === 'dirty' || saveState === 'saving' || saveState === 'error'),
  );

  const paneDefinitions: { id: WorkspacePane; label: string }[] = [
    { id: 'editor', label: 'Edit' },
    { id: 'preview', label: 'Preview' },
    { id: 'support', label: 'Support' },
  ];

  onMount(() => {
    const darkMode = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = (): void => {
      systemTheme = darkMode.matches ? 'dark' : 'light';
    };
    updateSystemTheme();
    darkMode.addEventListener('change', updateSystemTheme);

    const updateCompact = (event: MediaQueryListEvent): void => {
      isCompact = event.matches;
    };
    compactMedia?.addEventListener('change', updateCompact);

    const closeMenusOutside = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      for (const details of [advancedDetails, fileDetails]) {
        if (details?.open && target && !details.contains(target)) details.open = false;
      }
    };
    const closeMenusWithEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      for (const details of [advancedDetails, fileDetails]) {
        if (details?.open) {
          details.open = false;
          details.querySelector('summary')?.focus();
          return;
        }
      }
    };
    document.addEventListener('pointerdown', closeMenusOutside);
    document.addEventListener('keydown', closeMenusWithEscape);

    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!hasUnsavedDraftWork()) return;
      saveDraftJournal(get(markdown), clientId);
      event.preventDefault();
      event.returnValue = '';
    };
    const handlePageHide = (): void => {
      if (hasUnsavedDraftWork()) saveDraftJournal(get(markdown), clientId);
    };
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') {
        if (hasUnsavedDraftWork()) saveDraftJournal(get(markdown), clientId);
      } else {
        void recheckSharedDraft();
      }
    };
    const handleWindowFocus = (): void => {
      void recheckSharedDraft();
    };
    const handleStorage = (event: StorageEvent): void => {
      if (event.key === DRAFT_STORAGE_KEY) void recheckSharedDraft();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    localThemeLoadPromise = loadPersistedLocalThemes().then(result => {
      if (result.storageUnavailable) {
        localThemeStorageWarning = 'Browser storage is unavailable. Local themes will last for this session only.';
      } else if (result.skipped > 0) {
        const label = result.skipped === 1 ? 'saved local theme' : 'saved local themes';
        localThemeStorageWarning = `${result.skipped} ${label} could not be loaded and ${result.skipped === 1 ? 'was' : 'were'} removed from this browser.`;
      }
      if (result.loaded > 0) themeRenderRevision += 1;
    }).catch(error => {
      console.warn('Could not load saved local themes:', error);
      localThemeStorageWarning = 'Saved local themes could not be loaded. Local themes will last for this session only.';
    });

    let hasStoredProjectAssets = false;
    try {
      hasStoredProjectAssets = Boolean(localStorage.getItem('marp-live:current-project-assets:v1'));
    } catch {
      // Storage may be unavailable; there is no stored asset pointer to load.
    }
    if (hasStoredProjectAssets) {
      projectAssetsLoadPromise = import('$lib/project-assets').then(module => module.loadCurrentProjectAssets()).then(result => {
        projectAssets = result.dataUrls;
        projectAssetSetId = result.id;
        projectStoredAssets = result.assets.map(asset => ({
          path: asset.path,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
        }));
        projectAssetsRevision += 1;
        if (result.warning && !deckMessage) deckMessage = result.warning;
      }).catch(error => {
        console.warn('Could not load saved project assets:', error);
        if (!deckMessage) deckMessage = 'Saved project assets could not be loaded. Relative images may not display.';
      });
    }

    void import('$components/Preview.svelte').then(module => {
      PreviewComponent = module.default;
    }).catch(error => {
      console.error('Preview failed to load:', error);
      previewLoadFailed = true;
    });

    if (typeof BroadcastChannel !== 'undefined') {
      draftChannel = new BroadcastChannel(DRAFT_CHANNEL_NAME);
      draftChannel.onmessage = handleDraftChannelMessage;
    }
    void initialiseDraft();

    return () => {
      darkMode.removeEventListener('change', updateSystemTheme);
      compactMedia?.removeEventListener('change', updateCompact);
      document.removeEventListener('pointerdown', closeMenusOutside);
      document.removeEventListener('keydown', closeMenusWithEscape);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (autosaveTimer) clearTimeout(autosaveTimer);
      draftChannel?.close();
    };
  });

  $effect(() => {
    document.documentElement.dataset.theme = theme;
  });

  $effect(() => {
    saveLayoutPreferences({ editorPercent, outlineOpen, mobilePane, themePreference, spellcheck });
  });

  $effect(() => {
    saveIgnoredReviewIds(ignoredReviewIds);
  });

  $effect(() => {
    document.documentElement.dataset.storageBackend = storageBackend ?? 'pending';
  });

  $effect(() => {
    const content = $markdown;
    if (!draftReady || autosaveSuspended || draftConflict) return;
    if (content === lastPersistedMarkdown) return;
    queueAutosave(content);
  });

  async function downloadHTML(): Promise<void> {
    if (fileDetails) fileDetails.open = false;
    const markdownContent = get(markdown);
    isExporting = true;
    exportError = '';
    try {
      const { renderAudienceMarp } = await import('$lib/marp');
      const html = await renderAudienceMarp(markdownContent, theme, projectAssets);
      downloadText(html, exportFileName(deckTitle, deck?.metadata.date ?? '', 'html'), 'text/html;charset=utf-8');
    } catch (error) {
      console.error('Export failed:', error);
      exportError = 'Unable to export slides.';
    } finally {
      isExporting = false;
    }
  }

  function requestPresent(): void {
    if (canPresent) presentRequest += 1;
  }

  function openPresentationWindow(route: 'audience' | 'presenter'): void {
    if (!draftReady) return;
    const snapshot = createAudienceSession(get(markdown), deckTitle, presentationAppearance, {
      assetSetId: projectAssetSetId ?? undefined,
    });
    if (!saveAudienceSession(snapshot)) {
      deckMessage = `The ${route} snapshot could not be saved on this device. Check browser storage, then try again.`;
      return;
    }
    const url = route === 'audience'
      ? buildAudienceUrl(document.baseURI, snapshot.id, activeSlideIndex, presentationAppearance)
      : buildPresenterUrl(document.baseURI, snapshot.id, activeSlideIndex, presentationAppearance);
    if (fileDetails) fileDetails.open = false;
    const opened = window.open(url, '_blank');
    if (!opened) {
      deckMessage = `The ${route} window was blocked. Allow pop-ups for this page and choose Open ${route} view again.`;
      return;
    }
    try { opened.opener = null; } catch { /* The new window already has its own browsing context. */ }
  }

  function openAudienceView(): void {
    openPresentationWindow('audience');
  }

  function openPresenterView(): void {
    openPresentationWindow('presenter');
  }

  function setEditorPercent(value: number): void {
    editorPercent = Math.min(EDITOR_WIDTH_MAX, Math.max(EDITOR_WIDTH_MIN, Math.round(value)));
  }

  function setMobilePane(pane: WorkspacePane): void {
    if (pane === mobilePane) return;
    if (mobilePane !== 'support') previousPane = mobilePane;
    mobilePane = pane;
  }

  function toggleSupport(): void {
    if (!isCompact) {
      outlineOpen = !outlineOpen;
      return;
    }
    if (mobilePane === 'support') {
      mobilePane = previousPane;
    } else {
      previousPane = mobilePane;
      mobilePane = 'support';
    }
  }

  async function openReview(): Promise<void> {
    if (isCompact) {
      if (mobilePane !== 'support') {
        previousPane = mobilePane;
        mobilePane = 'support';
      }
    } else {
      outlineOpen = true;
    }
    await tick();
    document.getElementById('review-heading')?.focus();
  }

  function handleTabKeydown(event: KeyboardEvent, index: number): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let nextIndex = index;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % paneDefinitions.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + paneDefinitions.length) % paneDefinitions.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = paneDefinitions.length - 1;

    setMobilePane(paneDefinitions[nextIndex].id);
    const tabs = Array.from(
      (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
    );
    tabs[nextIndex]?.focus();
  }

  function reportCaret(line: number): void {
    lastCaretLine = line;
    currentSnapshot = { ...currentSnapshot, markdown: get(markdown) };
    if (!deck) return;
    activeSlideIndex = getSlideIndexForLine(deck, line);
  }

  function handleDeckChange(nextDeck: DeckOutline, nextReview: ReviewReport | null, nextReviewError: string): void {
    deck = nextDeck;
    reviewReport = nextReview;
    contrastReport = null;
    reviewError = nextReviewError;
    let nextIndex = activeSlideIndex;
    if (lastCaretLine !== null) nextIndex = getSlideIndexForLine(nextDeck, lastCaretLine);
    activeSlideIndex = Math.max(0, Math.min(nextIndex, Math.max(0, nextDeck.slides.length - 1)));
  }

  function handleContrastReport(report: ContrastReport): void {
    contrastReport = report;
  }

  const combinedReviewReport = $derived.by<ReviewReport | null>(() => {
    if (!reviewReport) return null;
    return {
      findings: [
        ...reviewReport.findings,
        ...(contrastReport && deck ? contrastFindings(contrastReport, deck) : []),
      ],
    };
  });

  const contrastSummary = $derived(contrastReport ? summarizeContrast(contrastReport) : null);
  const enhancedContrastActive = $derived(presentationAppearance === 'light-enhanced' || presentationAppearance === 'dark-enhanced');
  const contrastWarning = $derived.by(() => {
    if (!contrastSummary) return null;
    if (contrastSummary.low > 0) {
      return {
        kind: 'low' as const,
        heading: 'Contrast warning: sampled text is below WCAG 2.2 AA',
        detail: `${contrastSummary.low} sampled text item${contrastSummary.low === 1 ? '' : 's'} on ${contrastSummary.lowSlides} slide${contrastSummary.lowSlides === 1 ? '' : 's'} measured below the 4.5:1 normal or 3:1 large-text threshold. This is a computed-style sample, not a whole-deck verdict.`,
      };
    }
    if (contrastSummary.uncertain > 0) {
      return {
        kind: 'uncertain' as const,
        heading: 'Contrast needs manual review',
        detail: `${contrastSummary.uncertain} text sample${contrastSummary.uncertain === 1 ? '' : 's'} on ${contrastSummary.uncertainSlides} slide${contrastSummary.uncertainSlides === 1 ? '' : 's'} could not be verified automatically because of gradients, images, transparency or custom styles. They are not a pass.`,
      };
    }
    return null;
  });

  const activeReviewFindings = $derived(
    (combinedReviewReport?.findings ?? []).filter(finding => !ignoredReviewIds.includes(finding.id)),
  );
  const activeReviewCounts = $derived(countReviewFindings(activeReviewFindings));
  const reviewEntrySummary = $derived.by(() => {
    if (reviewError) return 'Review unavailable';
    if (!combinedReviewReport) return 'Checking findings…';
    if (activeReviewCounts.total === 0) return 'No active findings';
    const { total, errors, warnings, heuristics } = activeReviewCounts;
    return `${total} active · ${errors} error${errors === 1 ? '' : 's'} · ${warnings} warning${warnings === 1 ? '' : 's'} · ${heuristics} heuristic${heuristics === 1 ? '' : 's'}`;
  });

  function selectReviewFinding(finding: ReviewFinding): void {
    goToSlide(finding.slideIndex ?? 0, true, finding.line);
  }

  function ignoreReviewFinding(id: string): void {
    if (!ignoredReviewIds.includes(id)) ignoredReviewIds = [...ignoredReviewIds, id];
  }

  function restoreReviewFinding(id: string): void {
    ignoredReviewIds = ignoredReviewIds.filter(item => item !== id);
  }

  function refreshRepairPreview(): void {
    const finding = repairFinding;
    const repair = finding?.repair;
    repairInputError = '';
    if (!repair) {
      repairAfter = null;
      repairChanged = false;
      repairDiff = [];
      return;
    }
    if (repair.editable && !repairValue.trim()) {
      repairInputError = repair.kind === 'image-alt'
        ? 'Enter text that describes what the image contributes.'
        : 'Enter text that names the destination or action.';
      repairAfter = null;
      repairChanged = false;
      repairDiff = [];
      return;
    }
    const before = get(markdown);
    const after = reviewRepairCandidate(before, repair, repairValue);
    if (after === null) {
      repairInputError = 'The proposed replacement is empty or out of range.';
      repairAfter = null;
      repairChanged = false;
      repairDiff = [];
      return;
    }
    repairAfter = after;
    repairChanged = after !== before;
    repairDiff = repairChanged ? diffLines(before, after).filter(line => line.kind !== 'same') : [];
  }

  function openReviewRepair(finding: ReviewFinding): void {
    if (!finding.repair) return;
    repairFinding = finding;
    repairValue = finding.repair.replacement;
    repairApplied = false;
    repairLauncher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    repairDialog?.showModal();
    queueMicrotask(() => repairDialog?.querySelector<HTMLElement>('#repair-heading')?.focus());
    refreshRepairPreview();
  }

  function handleRepairInput(event: Event): void {
    repairValue = (event.currentTarget as HTMLInputElement).value;
    refreshRepairPreview();
  }

  function applyReviewRepair(event: SubmitEvent): void {
    event.preventDefault();
    if (!repairFinding?.repair || !repairChanged || repairAfter === null) return;
    const repair = repairFinding.repair;
    const candidate = repairAfter;
    const replacement = reviewRepairCandidate(get(markdown), repair, repairValue);
    if (replacement === null) return;
    const insertedLength = candidate.length - get(markdown).length + (repair.end - repair.start);
    const caret = Math.max(0, Math.min(candidate.length, repair.start + insertedLength));
    pushUndoSnapshot(currentSnapshot);
    lastTypingAt = 0;
    applyHistorySnapshot({ markdown: candidate, selectionStart: caret, selectionEnd: caret }, true);
    repairApplied = true;
    repairDialog?.close();
  }

  function handleRepairClosed(): void {
    repairFinding = null;
    repairAfter = null;
    repairDiff = [];
    repairChanged = false;
    repairInputError = '';
    repairValue = '';
    if (repairApplied) {
      repairApplied = false;
      repairLauncher = null;
      return;
    }
    repairLauncher?.focus();
    repairLauncher = null;
  }

  function handleRepairBackdrop(event: MouseEvent): void {
    if (event.target === repairDialog) repairDialog?.close();
  }

  function goToSlide(index: number, focusEditor = false, line?: number): void {
    if (!deck || deck.slides.length === 0) return;
    const nextIndex = Math.max(0, Math.min(index, deck.slides.length - 1));
    const slide = deck.slides[nextIndex];
    const targetLine = line ?? getSlideJumpLine(slide);

    activeSlideIndex = nextIndex;
    lastCaretLine = targetLine;
    caretRequest = { line: targetLine, nonce: caretRequest.nonce + 1, focus: focusEditor };
    if (focusEditor && isCompact) setMobilePane('editor');
  }

  function selectOutlineSlide(index: number): void {
    goToSlide(index, true);
  }

  function selectOutlineHeading(slideIndex: number, line: number): void {
    goToSlide(slideIndex, true, line);
  }

  function changeSlide(index: number): void {
    goToSlide(index);
  }

  function openHelp(): void {
    helpLauncher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    helpDialog?.showModal();
  }

  function handleHelpClosed(): void {
    helpLauncher?.focus();
    helpLauncher = null;
  }

  function handleHelpBackdrop(event: MouseEvent): void {
    if (event.target === helpDialog) helpDialog?.close();
  }

  function openDeckSettings(): void {
    if (!draftReady) return;
    const active = document.activeElement;
    const parentDetails = active instanceof HTMLElement ? active.closest('details') : null;
    metadataLauncher = parentDetails?.querySelector<HTMLElement>('summary')
      ?? (active instanceof HTMLElement ? active : null);
    metadataForm = toMetadataForm(parseDeckMetadataFromSource(get(markdown)));
    metadataSpellcheck = spellcheck;
    metadataError = '';
    metadataErrorField = null;
    if (fileDetails) fileDetails.open = false;
    metadataDialog?.showModal();
    queueMicrotask(() => metadataDialog?.querySelector<HTMLInputElement>('#metadata-title')?.focus());
  }

  function handleMetadataClosed(): void {
    metadataError = '';
    metadataErrorField = null;
    metadataLauncher?.focus();
    metadataLauncher = null;
  }

  function handleMetadataBackdrop(event: MouseEvent): void {
    if (event.target === metadataDialog) metadataDialog?.close();
  }

  function focusMetadataErrorField(event: MouseEvent): void {
    event.preventDefault();
    if (!metadataErrorField) return;
    metadataDialog?.querySelector<HTMLElement>(`#metadata-${metadataErrorField}`)?.focus();
  }

  async function saveDeckSettings(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (metadataError) metadataError = '';
    if (metadataErrorField) metadataErrorField = null;
    const lang = metadataForm.lang.trim();
    if (lang) {
      try {
        Intl.getCanonicalLocales(lang);
      } catch {
        metadataError = 'Language must be a valid BCP 47 language tag, such as en-CA.';
        metadataErrorField = 'lang';
        await tick();
        metadataDialog?.querySelector<HTMLElement>('#metadata-lang')?.focus();
        return;
      }
    }

    const updates: DeckMetadataUpdate = {
      title: metadataForm.title,
      subtitle: metadataForm.subtitle,
      date: metadataForm.date,
      location: metadataForm.location,
      speakers: metadataForm.speakers,
      lang: metadataForm.lang,
      durationMinutes: String(metadataForm.durationMinutes ?? ''),
      closingTitle: metadataForm.closingTitle,
      closingPrompt: metadataForm.closingPrompt,
      contactEmail: metadataForm.contactEmail,
      contactUrl: metadataForm.contactUrl,
      presentationUrl: metadataForm.presentationUrl,
      socialLinks: metadataForm.socialLinks,
    };

    try {
      const content = get(markdown);
      const result = updateDeckMetadata(content, updates);
      if (result.changed) {
        const delta = result.markdown.length - content.length;
        const selectionStart = Math.max(0, Math.min(result.markdown.length, currentSnapshot.selectionStart + delta));
        const selectionEnd = Math.max(selectionStart, Math.min(result.markdown.length, currentSnapshot.selectionEnd + delta));
        pushUndoSnapshot(currentSnapshot);
        lastTypingAt = 0;
        applyHistorySnapshot({ markdown: result.markdown, selectionStart, selectionEnd });
      }
      spellcheck = metadataSpellcheck;
      metadataDialog?.close();
    } catch (error) {
      console.warn('Could not save deck settings:', error);
      metadataError = error instanceof DeckMetadataError ? error.message : 'The deck settings could not be saved.';
      metadataErrorField = metadataError.startsWith('Duration') ? 'durationMinutes' : null;
      await tick();
      if (metadataErrorField === 'durationMinutes') {
        metadataDialog?.querySelector<HTMLElement>('#metadata-durationMinutes')?.focus();
      }
    }
  }

  function buildDesignSizeOptions(themeName: string, includeSaved = false): { value: string; label: string }[] {
    const theme = designThemes.find(item => item.name === themeName);
    const options = (theme?.sizes ?? []).map(size => ({
      value: size.name,
      label: `${size.name} (${size.width} × ${size.height})`,
    }));
    if (includeSaved && designSize && !options.some(option => option.value === designSize)) {
      options.push({ value: designSize, label: `${designSize} (saved in source)` });
    }
    return options;
  }

  function applyDesignThemes(themes: MarpThemeSummary[], selectedTheme: string): void {
    designThemes = themes.some(theme => theme.name === selectedTheme)
      ? themes
      : [...themes, { name: selectedTheme, width: 0, height: 0, sizes: [] }];
    designSizeOptions = buildDesignSizeOptions(selectedTheme, true);
  }

  async function refreshLocalThemeCatalog(): Promise<void> {
    const { getMarpThemeCatalog, listLocalThemes } = await import('$lib/marp');
    const themes = await getMarpThemeCatalog();
    localThemes = listLocalThemes();
    applyDesignThemes(themes, designTheme);
  }

  async function handleLocalThemeChange(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (themeImportBusy) {
      input.value = '';
      return;
    }
    themeNotice = '';
    themeImportError = '';
    themeListError = '';
    if (!file.name.toLowerCase().endsWith('.css')) {
      themeImportError = 'Choose a Marp theme CSS file ending in .css.';
      input.value = '';
      return;
    }
    themeImportBusy = true;
    themeNotice = 'Registering theme…';
    try {
      const marp = await import('$lib/marp');
      if (file.size > marp.MAX_LOCAL_THEME_BYTES) {
        themeNotice = '';
        themeImportError = `The theme CSS is ${file.size} bytes; the limit is ${marp.MAX_LOCAL_THEME_BYTES} bytes.`;
        return;
      }
      try {
        const css = await file.text();
        const record = await marp.registerLocalTheme(css, { sourceName: file.name });
        await refreshLocalThemeCatalog();
        const persisted = savePersistedLocalThemes();
        if (persisted.saved) localThemeStorageWarning = '';
        else themeListError = `The theme is registered for this session, but it could not be saved: ${persisted.message} It will be lost when the page reloads.`;
        themeRenderRevision += 1;
        themeNotice = `Registered local theme “${record.name}”. Select it in the Theme list.`;
      } catch (error) {
        themeNotice = '';
        themeImportError = error instanceof marp.LocalThemeError
          ? error.message
          : 'The theme CSS could not be registered. Check that it is a self-contained Marp theme file.';
      }
    } catch (error) {
      console.warn('Could not load the local theme importer:', error);
      themeNotice = '';
      themeImportError = 'The local theme importer could not be loaded. Try again.';
    } finally {
      themeImportBusy = false;
      input.value = '';
    }
  }

  async function handleRemoveLocalTheme(name: string): Promise<void> {
    if (themeImportBusy) return;
    themeNotice = '';
    themeImportError = '';
    themeListError = '';
    themeImportBusy = true;
    let removed = false;
    try {
      const marp = await import('$lib/marp');
      try {
        if (!marp.removeLocalTheme(name)) {
          themeListError = `The local theme “${name}” is no longer registered.`;
          return;
        }
        removed = true;
        await refreshLocalThemeCatalog();
        const persisted = savePersistedLocalThemes();
        if (persisted.saved) localThemeStorageWarning = '';
        else themeListError = `The theme was removed for this session, but the saved theme list could not be updated: ${persisted.message} It may return when the page reloads.`;
        themeRenderRevision += 1;
        themeNotice = `Removed local theme “${name}”. A deck that still names it will use the fallback theme until it is registered again.`;
      } catch (error) {
        themeListError = error instanceof marp.LocalThemeError
          ? error.message
          : 'The local theme could not be removed.';
      }
    } catch (error) {
      console.warn('Could not load the local theme manager:', error);
      themeListError = 'The local theme manager could not be loaded. Try again.';
    } finally {
      themeImportBusy = false;
    }
    if (removed && designDialog?.open) {
      await tick();
      const nextRemove = designDialog.querySelector<HTMLButtonElement>('[data-local-theme-remove]');
      (nextRemove ?? themeImportInput)?.focus();
    }
  }

  function exportLocalTheme(theme: LocalThemeRecord): void {
    themeNotice = '';
    themeImportError = '';
    themeListError = '';
    const filename = exportFileName(theme.name, '', 'css');
    downloadText(theme.css, filename, 'text/css;charset=utf-8');
    themeNotice = `Downloaded “${theme.name}” as ${filename}.`;
  }

  function currentDesignSelection(): DeckDesignSelection {
    return { theme: designTheme, size: designSize, pagination: designPagination };
  }

  function refreshDesignPreview(): void {
    if (!designInitial) {
      designChanged = false;
      designPreviewMarkdown = null;
      designDiff = [];
      designError = '';
      return;
    }
    const change = diffDeckDesign(designInitial, currentDesignSelection());
    if (!change) {
      designChanged = false;
      designPreviewMarkdown = get(markdown);
      designDiff = [];
      designError = '';
      return;
    }
    try {
      const content = get(markdown);
      const result = updateDeckDesign(content, change);
      designChanged = result.changed;
      designPreviewMarkdown = result.markdown;
      designDiff = result.changed ? diffLines(content, result.markdown).filter(line => line.kind !== 'same') : [];
      designError = '';
    } catch (error) {
      console.warn('Could not preview deck design:', error);
      designChanged = false;
      designPreviewMarkdown = null;
      designDiff = [];
      designError = error instanceof DeckDesignError ? error.message : 'The deck design could not be previewed.';
    }
  }

  async function openDeckDesign(): Promise<void> {
    if (!draftReady) return;
    await localThemeLoadPromise;
    const active = document.activeElement;
    const parentDetails = active instanceof HTMLElement ? active.closest('details') : null;
    const launcher = parentDetails?.querySelector<HTMLElement>('summary')
      ?? (active instanceof HTMLElement ? active : null);
    if (fileDetails) fileDetails.open = false;
    let themes: MarpThemeSummary[];
    try {
      const { getMarpThemeCatalog } = await import('$lib/marp');
      themes = await getMarpThemeCatalog();
    } catch (error) {
      console.warn('Could not load the Marp theme catalogue:', error);
      deckMessage = 'The deck theme catalogue could not be loaded. The source is unchanged.';
      return;
    }
    let current: DeckDesignSelection;
    try {
      current = readDeckDesign(get(markdown));
    } catch (error) {
      console.warn('Could not read deck design:', error);
      deckMessage = error instanceof DeckDesignError ? error.message : 'The deck design could not be read. The source is unchanged.';
      return;
    }
    designLauncher = launcher;
    designInitial = current;
    designTheme = current.theme;
    designSize = current.size;
    designPagination = current.pagination;
    localThemes = (await import('$lib/marp')).listLocalThemes();
    applyDesignThemes(themes, current.theme);
    themeImportBusy = false;
    themeNotice = '';
    themeImportError = '';
    themeListError = '';
    designError = '';
    refreshDesignPreview();
    designDialog?.showModal();
    queueMicrotask(() => designDialog?.querySelector<HTMLSelectElement>('#design-theme')?.focus());
  }

  function handleDesignClosed(): void {
    designInitial = null;
    designPreviewMarkdown = null;
    designDiff = [];
    designChanged = false;
    designError = '';
    designSizeOptions = [];
    designThemes = [];
    localThemes = [];
    themeImportBusy = false;
    themeNotice = '';
    themeImportError = '';
    themeListError = '';
    localThemeStorageWarning = '';
    designLauncher?.focus();
    designLauncher = null;
  }

  function handleDesignBackdrop(event: MouseEvent): void {
    if (event.target === designDialog) designDialog?.close();
  }

  function handleDesignThemeChange(value: string): void {
    designTheme = value;
    designSizeOptions = buildDesignSizeOptions(value);
    if (!designSizeOptions.some(option => option.value === designSize)) designSize = '';
    refreshDesignPreview();
  }

  function handleDesignSizeChange(value: string): void {
    designSize = value;
    refreshDesignPreview();
  }

  function handleDesignPaginationChange(value: string): void {
    designPagination = value === 'on' || value === 'off' ? value : 'inherit';
    refreshDesignPreview();
  }

  function saveDeckDesign(event: SubmitEvent): void {
    event.preventDefault();
    if (!designChanged || designPreviewMarkdown === null) return;
    const content = get(markdown);
    const candidate = designPreviewMarkdown;
    if (candidate === content) {
      designDialog?.close();
      return;
    }
    const delta = candidate.length - content.length;
    const selectionStart = Math.max(0, Math.min(candidate.length, currentSnapshot.selectionStart + delta));
    const selectionEnd = Math.max(selectionStart, Math.min(candidate.length, currentSnapshot.selectionEnd + delta));
    pushUndoSnapshot(currentSnapshot);
    lastTypingAt = 0;
    applyHistorySnapshot({ markdown: candidate, selectionStart, selectionEnd });
    designDialog?.close();
  }

  function handleLayoutReport(requestId: number, measurements: SlideLayoutMeasurement[]): void {
    if (requestId !== layoutRequest) return;
    if (layoutTimeout) {
      clearTimeout(layoutTimeout);
      layoutTimeout = undefined;
    }
    layoutMeasurements = measurements;
    layoutLoading = false;
    layoutError = '';
  }

  function openSlideLayoutCheck(): void {
    if (!draftReady || !canPresent) return;
    const active = document.activeElement;
    const parentDetails = active instanceof HTMLElement ? active.closest('details') : null;
    layoutLauncher = parentDetails?.querySelector<HTMLElement>('summary')
      ?? (active instanceof HTMLElement ? active : null);
    layoutMeasurements = [];
    layoutLoading = true;
    layoutError = '';
    layoutRequest += 1;
    if (advancedDetails) advancedDetails.open = false;
    layoutDialog?.showModal();
    queueMicrotask(() => layoutDialog?.querySelector<HTMLElement>('#layout-heading')?.focus());
    if (layoutTimeout) clearTimeout(layoutTimeout);
    const requested = layoutRequest;
    layoutTimeout = setTimeout(() => {
      if (requested !== layoutRequest || !layoutLoading) return;
      layoutLoading = false;
      layoutError = 'The slide layout check did not finish. The preview may still be loading; try again.';
    }, 8000);
  }

  function handleLayoutClosed(): void {
    if (layoutTimeout) {
      clearTimeout(layoutTimeout);
      layoutTimeout = undefined;
    }
    layoutLoading = false;
    if (layoutFocusSlide !== null) {
      const slideIndex = layoutFocusSlide;
      layoutFocusSlide = null;
      goToSlide(slideIndex, true);
      return;
    }
    layoutLauncher?.focus();
    layoutLauncher = null;
  }

  function handleLayoutBackdrop(event: MouseEvent): void {
    if (event.target === layoutDialog) layoutDialog?.close();
  }

  function showLayoutWarning(slideIndex: number): void {
    layoutFocusSlide = slideIndex;
    layoutDialog?.close();
  }

  function openLegacyPicker(): void {
    if (!draftReady) return;
    const active = document.activeElement;
    const parentDetails = active instanceof HTMLElement ? active.closest('details') : null;
    legacyLauncher = parentDetails?.querySelector<HTMLElement>('summary')
      ?? (active instanceof HTMLElement ? active : null);
    if (fileDetails) fileDetails.open = false;
    legacyInput?.click();
  }

  async function handleLegacyFileChange(event: Event): Promise<void> {
    if (!draftReady) return;
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        throw new DeckImportError('too-large', 'That file is larger than the 1 MB import limit.');
      }
      const bytes = await file.arrayBuffer();
      const source = decodeUtf8File(bytes);
      const { migrateLegacyDeck, diffMigrationLines } = await import('$lib/legacy-migration');
      const result = migrateLegacyDeck(source);
      legacyFileName = file.name;
      legacyBefore = source;
      legacyAfter = result.markdown;
      legacyWarnings = result.warnings;
      legacyStats = result.stats;
      legacyDiff = diffMigrationLines(source, result.markdown);
      legacyBusy = false;
      legacyDialog?.showModal();
    } catch (error) {
      console.warn('Legacy deck preview failed:', error);
      deckMessage = error instanceof Error && error.name === 'LegacyMigrationError'
        ? error.message
        : readableImportError(error);
    }
  }

  function handleLegacyClosed(): void {
    legacyLauncher?.focus();
    legacyLauncher = null;
    legacyBusy = false;
  }

  function handleLegacyBackdrop(event: MouseEvent): void {
    if (event.target === legacyDialog) legacyDialog?.close();
  }

  function migrationKindLabel(kind: MigrationWarningKind): string {
    if (kind === 'converted') return 'Converted';
    if (kind === 'lossy') return 'Lossy';
    return 'Not carried over';
  }

  function downloadLegacyConversion(): void {
    const stem = legacyFileName.replace(/\.(?:md|markdown|mdown|txt)$/i, '') || 'converted-deck';
    downloadText(legacyAfter, `${stem}-marp.md`, 'text/markdown;charset=utf-8');
  }

  async function applyLegacyConversion(): Promise<void> {
    if (legacyBusy || legacyAfter === legacyBefore) return;
    const converted = legacyAfter;
    legacyBusy = true;
    legacyDialog?.close();
    try {
      await replaceDeck(converted, 'migration');
      deckMessage = '';
    } catch (error) {
      console.warn('Could not apply the legacy conversion:', error);
      deckMessage = describeStorageError(error);
    } finally {
      legacyBusy = false;
    }
  }

  function resetLayout(): void {
    editorPercent = DEFAULT_LAYOUT.editorPercent;
    outlineOpen = DEFAULT_LAYOUT.outlineOpen;
    mobilePane = DEFAULT_LAYOUT.mobilePane;
    themePreference = DEFAULT_LAYOUT.themePreference;
    spellcheck = DEFAULT_LAYOUT.spellcheck;
    previousPane = 'editor';
  }

  function startResize(event: PointerEvent): void {
    if (isCompact || event.button !== 0) return;
    const editorWidth = editorPaneElement?.getBoundingClientRect().width ?? 0;
    const previewWidth = previewPaneElement?.getBoundingClientRect().width ?? 0;
    const availableWidth = editorWidth + previewWidth;
    if (!availableWidth) return;

    resizeSession = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: editorWidth,
      availableWidth,
    };
    resizing = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    (event.currentTarget as HTMLElement).focus();
    event.preventDefault();
  }

  function moveResize(event: PointerEvent): void {
    if (!resizeSession || event.pointerId !== resizeSession.pointerId) return;
    const delta = event.clientX - resizeSession.startX;
    const percent = ((resizeSession.startWidth + delta) / resizeSession.availableWidth) * 100;
    setEditorPercent(percent);
  }

  function endResize(event: PointerEvent): void {
    if (!resizeSession || event.pointerId !== resizeSession.pointerId) return;
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
    resizeSession = null;
    resizing = false;
  }

  function handleResizeKeydown(event: KeyboardEvent): void {
    let next = editorPercent;
    const step = event.shiftKey ? 5 : 2;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next -= step;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next += step;
    else if (event.key === 'Home') next = EDITOR_WIDTH_MIN;
    else if (event.key === 'End') next = EDITOR_WIDTH_MAX;
    else return;
    event.preventDefault();
    setEditorPercent(next);
  }

  function pushUndoSnapshot(snapshot: HistorySnapshot): void {
    undoStack = [...undoStack.slice(-(HISTORY_LIMIT - 1)), { ...snapshot }];
    redoStack = [];
  }

  function handleBeforeEdit(kind: 'typing' | 'structural'): void {
    const now = Date.now();
    if (kind === 'typing' && now - lastTypingAt <= TYPING_GROUP_MS) {
      lastTypingAt = now;
      return;
    }
    pushUndoSnapshot(currentSnapshot);
    lastTypingAt = kind === 'typing' ? now : 0;
  }

  function handleSelectionChange(start: number, end: number): void {
    currentSnapshot = { ...currentSnapshot, selectionStart: start, selectionEnd: end };
  }

  function applyHistorySnapshot(snapshot: HistorySnapshot, focus = false): void {
    currentSnapshot = { ...snapshot };
    markdown.set(snapshot.markdown);
    const line = snapshot.markdown.slice(0, snapshot.selectionStart).split('\n').length - 1;
    lastCaretLine = line;
    activeSlideIndex = deck ? getSlideIndexForLine(deck, line) : 0;
    caretRequest = {
      line,
      nonce: caretRequest.nonce + 1,
      focus,
      selectionStart: snapshot.selectionStart,
      selectionEnd: snapshot.selectionEnd,
    };
  }

  function undo(): void {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    redoStack = [...redoStack.slice(-(HISTORY_LIMIT - 1)), { ...currentSnapshot }];
    undoStack = undoStack.slice(0, -1);
    lastTypingAt = 0;
    applyHistorySnapshot(previous);
  }

  function redo(): void {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    undoStack = [...undoStack.slice(-(HISTORY_LIMIT - 1)), { ...currentSnapshot }];
    redoStack = redoStack.slice(0, -1);
    lastTypingAt = 0;
    applyHistorySnapshot(next);
  }

  function resetHistory(markdownText: string): void {
    undoStack = [];
    redoStack = [];
    currentSnapshot = { markdown: markdownText, selectionStart: 0, selectionEnd: 0 };
    lastTypingAt = 0;
  }

  function hasUnsavedDraftWork(): boolean {
    if (!draftReady || allowUnload) return false;
    if (pendingSaveMarkdown !== null || saveInFlight) return true;
    return get(markdown) !== lastPersistedMarkdown;
  }

  function clearPersistedDraftJournal(): void {
    clearDraftJournal(clientId);
    if (recoveredJournal) {
      clearDraftJournal(recoveredJournal.clientId);
      recoveredJournal = null;
    }
    journalRecovered = false;
  }

  function queueAutosave(content: string): void {
    pendingSaveMarkdown = content;
    saveState = 'dirty';
    saveErrorMessage = '';
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      autosaveTimer = undefined;
      void flushAutosave();
    }, AUTOSAVE_DELAY);
  }

  function broadcastDraftSaved(revision: number, updatedAt: string): void {
    try {
      draftChannel?.postMessage({ type: 'draft-saved', revision, updatedAt, clientId });
    } catch (error) {
      console.warn('Could not notify other tabs about the saved draft:', error);
    }
  }

  async function flushAutosave(): Promise<void> {
    if (saveInFlight || autosaveSuspended || draftConflict || pendingSaveMarkdown === null) return;
    const content = pendingSaveMarkdown;
    pendingSaveMarkdown = null;
    saveInFlight = true;
    saveState = 'saving';
    saveErrorMessage = '';

    const task = (async (): Promise<void> => {
      try {
        const result = await saveDraftIfRevision(content, draftRevision, clientId);
        if (result.status === 'conflict') {
          pauseForDraftConflict(result.remote?.revision ?? null, result.remote?.updatedAt ?? null);
          return;
        }
        draftRevision = result.draft.revision;
        lastPersistedMarkdown = content;
        clearPersistedDraftJournal();
        if (pendingSaveMarkdown === null) saveState = 'saved';
        broadcastDraftSaved(result.draft.revision, result.draft.updatedAt);
      } catch (error) {
        console.warn('Draft autosave failed:', error);
        saveState = 'error';
        saveErrorMessage = `${describeStorageError(error)} Your text is still in this tab; export it if you need a copy before leaving.`;
      } finally {
        saveInFlight = false;
        saveInFlightPromise = null;
        if (pendingSaveMarkdown !== null && !draftConflict && !autosaveSuspended) {
          if (autosaveTimer) clearTimeout(autosaveTimer);
          autosaveTimer = setTimeout(() => {
            autosaveTimer = undefined;
            void flushAutosave();
          }, AUTOSAVE_DELAY);
        }
      }
    })();
    saveInFlightPromise = task;
    await task;
  }

  async function saveNow(): Promise<void> {
    if (!draftReady || autosaveSuspended || draftConflict) return;
    saveErrorMessage = '';
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = undefined;
    }
    if (saveInFlightPromise) await saveInFlightPromise;
    if (autosaveSuspended || draftConflict) return;
    const latest = get(markdown);
    if (lastPersistedMarkdown === latest) {
      pendingSaveMarkdown = null;
      if (autosaveTimer) {
        clearTimeout(autosaveTimer);
        autosaveTimer = undefined;
      }
      saveState = 'saved';
      return;
    }
    pendingSaveMarkdown = latest;
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = undefined;
    }
    await flushAutosave();
  }

  function retrySave(): void {
    void saveNow();
  }

  function pauseForDraftConflict(revision: number | null, updatedAt: string | null): void {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = undefined;
    }
    pendingSaveMarkdown = null;
    clearPersistedDraftJournal();
    draftConflict = { revision, updatedAt };
    saveState = 'conflict';
  }

  function handleDraftChannelMessage(event: MessageEvent): void {
    const data = event.data as {
      type?: string;
      revision?: number;
      updatedAt?: string;
      clientId?: string;
    } | null;
    if (!data || data.clientId === clientId) return;
    if (!draftReady) return;
    if (data.type === 'draft-cleared') {
      if (draftRevision === null && pendingSaveMarkdown === null && !saveInFlight
        && get(markdown) === lastPersistedMarkdown) return;
      pauseForDraftConflict(null, null);
      return;
    }
    if (data.type !== 'draft-saved' || data.revision === draftRevision) return;
    pauseForDraftConflict(
      typeof data.revision === 'number' ? data.revision : null,
      typeof data.updatedAt === 'string' ? data.updatedAt : null,
    );
  }

  async function recheckSharedDraft(): Promise<void> {
    if (!draftReady || autosaveSuspended || draftConflict || draftRecheckInFlight) return;
    draftRecheckInFlight = true;
    try {
      const latest = await loadDraft();
      if (latest) {
        if (latest.revision === draftRevision) return;
        if (latest.markdown === get(markdown) && pendingSaveMarkdown === null && !saveInFlight) {
          draftRevision = latest.revision;
          lastPersistedMarkdown = latest.markdown;
          saveState = 'saved';
          return;
        }
        pauseForDraftConflict(latest.revision, latest.updatedAt);
        return;
      }
      if (draftRevision !== null || pendingSaveMarkdown !== null || saveInFlight
        || get(markdown) !== lastPersistedMarkdown) {
        pauseForDraftConflict(null, null);
      }
    } catch (error) {
      console.warn('Could not recheck the shared draft:', error);
    } finally {
      draftRecheckInFlight = false;
    }
  }

  function draftTimestamp(value: string): number {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : 0;
  }

  async function initialiseDraft(): Promise<void> {
    try {
      const backend = await getStorageBackend();
      storageBackend = backend;
      if (backend === 'unavailable') {
        autosaveSuspended = true;
        saveState = 'unavailable';
        lastPersistedMarkdown = get(markdown);
        resetHistory(get(markdown));
        return;
      }

      try {
        let stored: StoredDraft | null = await loadDraft();
        let localFallback: StoredDraft | null = null;
        if (backend === 'indexeddb') {
          try {
            localFallback = loadLocalDraftCandidate();
          } catch (error) {
            console.warn('Could not read the localStorage fallback draft:', error);
            deckMessage = 'A fallback draft could not be read; it was left in place.';
          }
        }
        let journals: StoredDraftJournal[] = [];
        try {
          journals = listDraftJournals();
        } catch (error) {
          console.warn('Could not read the unload-recovery journal:', error);
        }

        type Candidate = {
          kind: 'primary' | 'fallback' | 'journal';
          markdown: string;
          time: number;
          journal?: StoredDraftJournal;
        };
        const candidates: Candidate[] = [];
        if (stored) candidates.push({ kind: 'primary', markdown: stored.markdown, time: draftTimestamp(stored.updatedAt) });
        if (localFallback) candidates.push({ kind: 'fallback', markdown: localFallback.markdown, time: draftTimestamp(localFallback.updatedAt) });
        for (const journal of journals) {
          candidates.push({ kind: 'journal', markdown: journal.markdown, time: draftTimestamp(journal.savedAt), journal });
        }
        candidates.sort((left, right) => right.time - left.time || (left.kind === 'journal' ? -1 : right.kind === 'journal' ? 1 : 0));
        const winner = candidates[0];

        if (winner?.kind === 'journal' && winner.journal) {
          recoveredJournal = winner.journal;
          journalRecovered = true;
          draftRevision = stored?.revision ?? null;
          lastPersistedMarkdown = stored?.markdown ?? null;
          resetHistory(winner.markdown);
          applyHistorySnapshot({ markdown: winner.markdown, selectionStart: 0, selectionEnd: 0 });
          saveState = 'dirty';
        } else if (winner?.kind === 'fallback' && localFallback) {
          const saved = await overwriteDraft(localFallback.markdown, localFallback.clientId);
          stored = saved;
          draftRevision = saved.revision;
          lastPersistedMarkdown = saved.markdown;
          resetHistory(saved.markdown);
          applyHistorySnapshot({ markdown: saved.markdown, selectionStart: 0, selectionEnd: 0 });
          saveState = 'restored';
          broadcastDraftSaved(saved.revision, saved.updatedAt);
        } else if (stored) {
          draftRevision = stored.revision;
          lastPersistedMarkdown = stored.markdown;
          resetHistory(stored.markdown);
          applyHistorySnapshot({ markdown: stored.markdown, selectionStart: 0, selectionEnd: 0 });
          saveState = 'restored';
        } else {
          lastPersistedMarkdown = get(markdown);
          resetHistory(get(markdown));
          saveState = 'idle';
        }

        if (localFallback) {
          try {
            clearLocalDraftCandidate();
          } catch (error) {
            console.warn('Could not remove the superseded fallback draft:', error);
          }
        }
        for (const journal of journals) {
          if (winner?.kind === 'journal' && journal === winner.journal) continue;
          clearDraftJournal(journal.clientId);
        }

        try {
          const backup = await loadDraftBackup();
          if (backup) recovery = backup;
        } catch (error) {
          console.warn('Could not read the previous draft copy:', error);
          deckMessage = 'The previous draft copy could not be read.';
        }
      } catch (error) {
        console.warn('Could not load the saved draft:', error);
        autosaveSuspended = true;
        saveState = 'error';
        saveErrorMessage = `${describeStorageError(error)} The editor still works in this tab; export your text before clearing browser data.`;
        lastPersistedMarkdown = get(markdown);
        resetHistory(get(markdown));
      }
    } catch (error) {
      console.warn('Could not determine storage availability:', error);
      autosaveSuspended = true;
      saveState = 'unavailable';
      lastPersistedMarkdown = get(markdown);
      resetHistory(get(markdown));
    } finally {
      draftReady = true;
    }
  }

  async function settlePendingSave(): Promise<void> {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      autosaveTimer = undefined;
    }
    pendingSaveMarkdown = null;
    if (saveInFlightPromise) await saveInFlightPromise;
  }

  async function rememberRecovery(reason: RecoveryReason): Promise<void> {
    const backup: StoredBackup = {
      schemaVersion: 1,
      markdown: get(markdown),
      savedAt: new Date().toISOString(),
      reason,
    };
    recovery = backup;
    recoveryNote = '';
    try {
      await saveDraftBackup(backup);
    } catch (error) {
      console.warn('Could not persist the previous draft:', error);
      recoveryNote = `${describeStorageError(error)} This undo copy is only kept until this tab closes.`;
    }
  }

  function recoveryReasonText(reason: string): string {
    if (reason === 'new-deck') return 'before the new deck was created';
    if (reason === 'import') return 'before the file was imported';
    if (reason === 'reset') return 'before the starter deck was restored';
    if (reason === 'migration') return 'before the legacy deck was converted';
    return 'from an earlier action';
  }

  async function restoreRecovery(): Promise<void> {
    if (!recovery || !draftReady) return;
    const restored = recovery.markdown;
    const previousState = saveState;
    await settlePendingSave();
    if (draftConflict) {
      draftRevision = draftConflict.revision;
      draftConflict = null;
    }
    saveErrorMessage = '';
    saveState = 'saving';
    try {
      const result = await saveDraftIfRevision(restored, draftRevision, clientId);
      if (result.status === 'conflict') {
        pauseForDraftConflict(result.remote?.revision ?? null, result.remote?.updatedAt ?? null);
        return;
      }
      draftRevision = result.draft.revision;
      lastPersistedMarkdown = restored;
      broadcastDraftSaved(result.draft.revision, result.draft.updatedAt);
      pushUndoSnapshot(currentSnapshot);
      lastTypingAt = 0;
      applyHistorySnapshot({ markdown: restored, selectionStart: 0, selectionEnd: 0 });
      clearPersistedDraftJournal();
      saveState = 'saved';
      try {
        await clearDraftBackup();
        recovery = null;
        recoveryNote = '';
      } catch (error) {
        console.warn('Could not clear the previous draft copy after restoring:', error);
        recoveryNote = `${describeStorageError(error)} The restored draft is saved, but the previous copy could not be removed yet.`;
      }
    } catch (error) {
      console.warn('Could not persist the recovered draft:', error);
      saveState = previousState;
      deckMessage = `${describeStorageError(error)} The previous draft copy is still available; choose Restore previous deck to try again.`;
    }
  }

  async function dismissRecovery(): Promise<void> {
    try {
      await clearDraftBackup();
      recovery = null;
      recoveryNote = '';
    } catch (error) {
      console.warn('Could not clear the previous draft copy:', error);
      recoveryNote = `${describeStorageError(error)} The previous draft copy is still available; try dismissing it again.`;
    }
  }

  async function replaceDeck(
    nextMarkdown: string,
    reason: RecoveryReason,
    options: { preserveProjectAssets?: boolean } = {},
  ): Promise<void> {
    await settlePendingSave();
    if (draftConflict) {
      draftRevision = draftConflict.revision;
      draftConflict = null;
    }
    await rememberRecovery(reason);
    pushUndoSnapshot(currentSnapshot);
    lastTypingAt = 0;
    saveErrorMessage = '';
    deckMessage = '';
    applyHistorySnapshot({ markdown: nextMarkdown, selectionStart: 0, selectionEnd: 0 });
    saveState = 'saving';
    if (!options.preserveProjectAssets) {
      try {
        const { clearCurrentProjectAssets, pruneUnreferencedProjectAssetSets } = await import('$lib/project-assets');
        clearCurrentProjectAssets();
        await pruneUnreferencedProjectAssetSets();
      } catch (error) {
        console.warn('Could not clear the current project asset association:', error);
      }
      projectAssetSetId = null;
      projectStoredAssets = [];
      if (projectAssets.size > 0) {
        projectAssets = new Map();
        projectAssetsRevision += 1;
      }
    }
  }

  async function loadLatestDraft(): Promise<void> {
    try {
      const latest = await loadDraft();
      if (!latest) {
        draftRevision = null;
        lastPersistedMarkdown = null;
        saveState = 'conflict';
        return;
      }
      if (autosaveTimer) {
        clearTimeout(autosaveTimer);
        autosaveTimer = undefined;
      }
      pendingSaveMarkdown = null;
      pushUndoSnapshot(currentSnapshot);
      lastTypingAt = 0;
      draftConflict = null;
      draftRevision = latest.revision;
      lastPersistedMarkdown = latest.markdown;
      saveErrorMessage = '';
      applyHistorySnapshot({ markdown: latest.markdown, selectionStart: 0, selectionEnd: 0 });
      saveState = 'saved';
    } catch (error) {
      console.warn('Could not load the latest draft:', error);
      saveState = 'error';
      saveErrorMessage = describeStorageError(error);
    }
  }

  async function keepThisCopy(): Promise<void> {
    try {
      const saved = await overwriteDraft(get(markdown), clientId);
      if (autosaveTimer) {
        clearTimeout(autosaveTimer);
        autosaveTimer = undefined;
      }
      pendingSaveMarkdown = null;
      draftRevision = saved.revision;
      lastPersistedMarkdown = saved.markdown;
      draftConflict = null;
      saveErrorMessage = '';
      saveState = 'saved';
      clearPersistedDraftJournal();
      broadcastDraftSaved(saved.revision, saved.updatedAt);
    } catch (error) {
      console.warn('Could not keep this tab\'s copy:', error);
      saveState = 'error';
      saveErrorMessage = describeStorageError(error);
    }
  }

  function openFilePicker(): void {
    if (!draftReady) return;
    if (fileDetails) fileDetails.open = false;
    fileInput?.click();
  }

  async function handleFileChange(event: Event): Promise<void> {
    if (!draftReady) return;
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) await importDeckFile(file);
  }

  async function importDeckFile(file: File): Promise<void> {
    if (!draftReady) return;
    deckMessage = '';
    try {
      const json = isJsonFile(file);
      const limit = json ? MAX_JSON_IMPORT_BYTES : MAX_IMPORT_BYTES;
      if (file.size > limit) {
        throw new DeckImportError(
          'too-large',
          json
            ? `That JSON file is larger than the ${Math.round(MAX_JSON_IMPORT_BYTES / 1_000_000)} MB JSON import limit.`
            : 'That file is larger than the 1 MB import limit.',
        );
      }
      const bytes = await file.arrayBuffer();
      if (json) {
        const text = decodeUtf8File(bytes, MAX_JSON_IMPORT_BYTES);
        const parsed = parseDeckExportJson(text);
        await replaceDeck(parsed.markdown, 'import');
      } else {
        await replaceDeck(decodeUtf8File(bytes), 'import');
      }
    } catch (error) {
      console.warn('Deck import failed:', error);
      deckMessage = readableImportError(error);
    }
  }

  function openConfirmation(kind: DestructiveKind): void {
    if (!draftReady) return;
    const active = document.activeElement;
    const parentDetails = active instanceof HTMLElement ? active.closest('details') : null;
    confirmLauncher = parentDetails?.querySelector<HTMLElement>('summary')
      ?? (active instanceof HTMLElement ? active : null);
    confirmKind = kind;
    confirmError = '';
    if (fileDetails) fileDetails.open = false;
    if (advancedDetails) advancedDetails.open = false;
    confirmDialog?.showModal();
  }

  function handleConfirmClosed(): void {
    confirmKind = null;
    confirmAssetSet = null;
    confirmError = '';
    confirmLauncher?.focus();
    confirmLauncher = null;
  }

  function handleConfirmBackdrop(event: MouseEvent): void {
    if (event.target === confirmDialog) confirmDialog?.close();
  }

  function formatAssetSetDate(timestamp: number): string {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return 'unknown time';
    try {
      return new Date(timestamp).toLocaleString();
    } catch {
      return 'unknown time';
    }
  }

  function formatProjectAssetBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 bytes';
    if (bytes < 1024) return `${Math.round(bytes)} bytes`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function describeAssetSet(set: ProjectAssetSetSummary): string {
    const assets = `${set.assetCount} ${set.assetCount === 1 ? 'asset' : 'assets'} (${formatProjectAssetBytes(set.totalBytes)})`;
    const retention = [
      set.isCurrent ? 'Current project' : 'Not current',
      set.sessionReferences > 0
        ? `used by ${set.sessionReferences} saved ${set.sessionReferences === 1 ? 'session' : 'sessions'}`
        : 'no saved session references',
    ].join(', ');
    return `${assets} — ${retention}.`;
  }

  function describeAssetSetPaths(set: ProjectAssetSetSummary): string {
    const shown = set.assetPaths.slice(0, 4).join(', ');
    return set.assetPaths.length > 4 ? `${shown}, and ${set.assetPaths.length - 4} more` : shown;
  }

  function describeAssetSetDeletion(set: ProjectAssetSetSummary): string {
    const parts = [`This removes the stored project asset set created ${formatAssetSetDate(set.createdAt)} (${describeAssetSet(set)}) from this browser.`];
    if (set.isCurrent) {
      parts.push('It is the current project set; the editor will stop loading its project images and theme assets after deletion.');
    }
    if (set.sessionReferences > 0) {
      parts.push(`It is referenced by ${set.sessionReferences} saved ${set.sessionReferences === 1 ? 'session' : 'sessions'}; those references will be cleared and those sessions will open without those project assets.`);
    } else {
      parts.push('It is not referenced by a saved audience or presenter session.');
    }
    parts.push('The Markdown source and registered theme CSS are not changed. Export the authoring project first if you need a portable copy.');
    return parts.join(' ');
  }

  function openProjectAssetManager(): void {
    if (!draftReady) return;
    assetManagerLauncher = advancedDetails?.querySelector<HTMLElement>('summary') ?? null;
    if (fileDetails) fileDetails.open = false;
    if (advancedDetails) advancedDetails.open = false;
    assetManagerError = '';
    assetManagerNotice = '';
    assetManagerSets = [];
    assetManagerDialog?.showModal();
    queueMicrotask(() => assetManagerDialog?.querySelector<HTMLElement>('#asset-manager-heading')?.focus());
    void refreshProjectAssetManager();
  }

  async function refreshProjectAssetManager(): Promise<void> {
    assetManagerBusy = true;
    assetManagerError = '';
    try {
      const { listProjectAssetSets } = await import('$lib/project-assets');
      assetManagerSets = await listProjectAssetSets();
    } catch (error) {
      console.warn('Could not read stored project assets:', error);
      assetManagerSets = [];
      assetManagerError = error instanceof Error
        ? error.message
        : 'Stored project assets could not be read from this browser.';
    } finally {
      assetManagerBusy = false;
    }
  }

  function handleProjectAssetManagerClosed(): void {
    assetManagerError = '';
    assetManagerNotice = '';
    assetManagerBusy = false;
    assetManagerSets = [];
    assetManagerLauncher?.focus();
    assetManagerLauncher = null;
  }

  function handleProjectAssetManagerBackdrop(event: MouseEvent): void {
    if (event.target === assetManagerDialog) assetManagerDialog?.close();
  }

  function confirmDeleteProjectAssetSet(set: ProjectAssetSetSummary): void {
    confirmAssetSet = set;
    openConfirmation('delete-asset-set');
  }

  async function clearAllLocalDataAndReload(): Promise<void> {
    const wasSuspended = autosaveSuspended;
    autosaveSuspended = true;
    try {
      await settlePendingSave();
      await clearAllAppLocalData();
      const { clearAllProjectAssets } = await import('$lib/project-assets');
      await clearAllProjectAssets();
      try {
        draftChannel?.postMessage({ type: 'draft-cleared', clientId });
      } catch (error) {
        console.warn('Could not notify other tabs about the data clear:', error);
      }
      await new Promise(resolve => setTimeout(resolve, 0));
      window.location.reload();
    } catch (error) {
      autosaveSuspended = wasSuspended;
      throw error;
    }
  }

  function discardClearedTabCopy(): void {
    if (!draftConflict || draftConflict.revision !== null) return;
    allowUnload = true;
    window.location.reload();
  }

  async function confirmDestructive(): Promise<void> {
    if (!confirmKind || confirmBusy) return;
    confirmBusy = true;
    confirmError = '';
    try {
      if (confirmKind === 'delete-asset-set') {
        const target = confirmAssetSet;
        if (!target) throw new Error('No project asset set was selected.');
        const { deleteProjectAssetSet, loadCurrentProjectAssets } = await import('$lib/project-assets');
        const result = await deleteProjectAssetSet(target.id);
        const current = await loadCurrentProjectAssets();
        projectAssets = current.dataUrls;
        projectAssetSetId = current.id;
        projectStoredAssets = current.assets.map(asset => ({
          path: asset.path,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
        }));
        projectAssetsRevision += 1;
        if (current.warning) deckMessage = current.warning;

        let message = `Deleted the stored asset set with ${target.assetCount} ${target.assetCount === 1 ? 'asset' : 'assets'}.`;
        if (result.clearedCurrent) message += ' The current project asset association was cleared.';
        if (result.removedSessionReferences > 0) {
          message += ` Removed ${result.removedSessionReferences} saved ${result.removedSessionReferences === 1 ? 'session reference' : 'session references'}.`;
        }
        if (result.warning) message += ` ${result.warning}`;
        assetManagerNotice = message;
        confirmAssetSet = null;
        confirmLauncher = null;
        confirmDialog?.close();
        await refreshProjectAssetManager();
        assetManagerDialog?.querySelector<HTMLElement>('#asset-manager-heading')?.focus();
        return;
      }
      if (confirmKind === 'new') await replaceDeck(NEW_DECK_MARKDOWN, 'new-deck');
      else if (confirmKind === 'reset') await replaceDeck(defaultMarkdown, 'reset');
      else if (confirmKind === 'clear-all') await clearAllLocalDataAndReload();
      confirmDialog?.close();
    } catch (error) {
      console.warn('Deck action failed:', error);
      confirmError = describeStorageError(error);
    } finally {
      confirmBusy = false;
    }
  }


  function openHandoutDialog(): void {
    if (!draftReady) return;
    handoutLauncher = fileDetails?.querySelector<HTMLElement>('summary') ?? null;
    handoutNotes = false;
    handoutResources = false;
    handoutScript = false;
    handoutLayout = 'one-up';
    handoutError = '';
    bundleAssetFiles = [];
    if (bundleAssetsInput) bundleAssetsInput.value = '';
    if (fileDetails) fileDetails.open = false;
    handoutDialog?.showModal();
    queueMicrotask(() => handoutDialog?.querySelector<HTMLElement>('#handout-heading')?.focus());
  }

  function handleHandoutClosed(): void {
    handoutError = '';
    handoutLauncher?.focus();
    handoutLauncher = null;
  }

  function handleHandoutBackdrop(event: MouseEvent): void {
    if (event.target === handoutDialog) handoutDialog?.close();
  }

  function handoutSelection(): { notes: boolean; resources: boolean; script: boolean; layout: 'one-up' | 'four-up' } {
    return { notes: handoutNotes, resources: handoutResources, script: handoutScript, layout: handoutLayout };
  }

  function reportHandoutError(error: unknown, message: string): void {
    console.error(message, error);
    handoutError = message;
  }

  function openHandoutPreview(): void {
    if (handoutBusy) return;
    handoutError = '';
    const preview = window.open('', '_blank');
    if (!preview) {
      handoutError = 'The handout preview window was blocked. Allow pop-ups for this page and try again.';
      return;
    }
    handoutBusy = true;
    preview.document.title = 'Preparing handout…';
    preview.document.body.textContent = 'Preparing handout…';
    void (async () => {
      try {
        const { buildHandoutDocument } = await import('$lib/export-handout');
        const html = await buildHandoutDocument(get(markdown), handoutSelection(), projectAssets);
        preview.document.open();
        preview.document.write(html);
        preview.document.close();
        try { preview.opener = null; } catch { /* The new document has its own window. */ }
      } catch (error) {
        try { preview.close(); } catch { /* Nothing else to close. */ }
        reportHandoutError(error, 'The handout preview could not be created. Check the deck preview, then try again.');
      } finally {
        handoutBusy = false;
      }
    })();
  }

  async function downloadHandoutHTML(): Promise<void> {
    if (handoutBusy) return;
    handoutBusy = true;
    handoutError = '';
    try {
      const { buildHandoutDocument } = await import('$lib/export-handout');
      const html = await buildHandoutDocument(get(markdown), handoutSelection(), projectAssets);
      downloadText(html, exportFileName(deckTitle, deck?.metadata.date ?? '', 'html', 'handout'), 'text/html;charset=utf-8');
    } catch (error) {
      reportHandoutError(error, 'The handout could not be saved. Check the deck preview, then try again.');
    } finally {
      handoutBusy = false;
    }
  }

  async function downloadSpeakerNotes(): Promise<void> {
    if (handoutBusy) return;
    handoutBusy = true;
    handoutError = '';
    try {
      const { buildSpeakerNotesDocument } = await import('$lib/export-handout');
      const text = await buildSpeakerNotesDocument(get(markdown), handoutSelection());
      downloadText(text, exportFileName(deckTitle, deck?.metadata.date ?? '', 'md', 'speaker-notes'), 'text/markdown;charset=utf-8');
    } catch (error) {
      reportHandoutError(error, 'The speaker notes could not be exported. Check the deck preview, then try again.');
    } finally {
      handoutBusy = false;
    }
  }

  function handleBundleAssetsChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    bundleAssetFiles = Array.from(input.files ?? []);
  }

  async function openProjectDialog(): Promise<void> {
    if (!draftReady) return;
    projectLauncher = fileDetails?.querySelector<HTMLElement>('summary') ?? null;
    projectError = '';
    projectNotice = '';
    projectConsent = false;
    projectAssetFiles = [];
    if (projectAssetsInput) projectAssetsInput.value = '';
    if (fileDetails) fileDetails.open = false;
    await Promise.all([localThemeLoadPromise, projectAssetsLoadPromise]);
    try {
      const marp = await import('$lib/marp');
      localThemes = marp.listLocalThemes();
    } catch (error) {
      console.warn('Could not load local themes for the authoring project:', error);
      localThemes = [];
      projectError = 'Local themes could not be read. The project can still be saved with the exact Markdown and selected assets, but no local theme CSS will be included.';
    }
    projectDialog?.showModal();
    queueMicrotask(() => projectDialog?.querySelector<HTMLElement>('#project-heading')?.focus());
  }

  function handleProjectClosed(): void {
    projectError = '';
    projectNotice = '';
    projectConsent = false;
    projectAssetFiles = [];
    projectBusy = false;
    if (projectAssetsInput) projectAssetsInput.value = '';
    projectLauncher?.focus();
    projectLauncher = null;
  }

  function handleProjectBackdrop(event: MouseEvent): void {
    if (event.target === projectDialog) projectDialog?.close();
  }

  function handleProjectAssetsChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    projectAssetFiles = Array.from(input.files ?? []);
    projectNotice = '';
    projectError = '';
  }

  async function downloadProject(): Promise<void> {
    if (projectBusy || !projectConsent) return;
    projectBusy = true;
    projectError = '';
    projectNotice = '';
    try {
      const { buildAuthoringProject, PROJECT_LIMITS } = await import('$lib/project-archive');
      let totalBytes = 0;
      for (const file of projectAssetFiles) {
        if (file.size > PROJECT_LIMITS.maxFileBytes) {
          throw new Error(`“${file.name}” is larger than the ${PROJECT_LIMITS.maxFileBytes}-byte per-asset limit.`);
        }
        totalBytes += file.size;
        if (totalBytes > PROJECT_LIMITS.maxTotalBytes) {
          throw new Error(`The selected assets exceed the ${PROJECT_LIMITS.maxTotalBytes}-byte total asset limit.`);
        }
      }
      const selectedAssets = await Promise.all(projectAssetFiles.map(async file => ({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })));
      const selectedNames = new Set(projectAssetFiles.map(file => file.name.toLowerCase()));
      const storedAssets = projectStoredAssets
        .filter(asset => !selectedNames.has((asset.path.split('/').pop() ?? asset.path).toLowerCase()))
        .map(asset => ({ name: asset.path, path: asset.path, bytes: asset.bytes }));
      const assets = [...storedAssets, ...selectedAssets];
      let themeName = 'default';
      try {
        themeName = readDeckDesign(get(markdown)).theme;
      } catch {
        // The exact source is still exportable; only local theme discovery is skipped.
      }
      const result = await buildAuthoringProject({
        markdown: get(markdown),
        title: deckTitle,
        date: deck?.metadata.date ?? '',
        themeName,
        themes: localThemes,
        assets,
      });
      downloadBytes(result.bytes, result.filename, 'application/zip');
      const assetCount = result.manifest.assets.length;
      const themeCount = result.manifest.themePaths.length;
      let notice = `Downloaded “${result.filename}” with ${assetCount} local ${assetCount === 1 ? 'asset' : 'assets'} and ${themeCount} theme ${themeCount === 1 ? 'file' : 'files'}.`;
      if (result.manifest.themeWarning) notice += ` ${result.manifest.themeWarning}`;
      if (result.manifest.unbundledReferences.length > 0) {
        notice += ` Not included: ${result.manifest.unbundledReferences.join(', ')}.`;
      }
      projectNotice = notice;
    } catch (error) {
      console.error('The authoring project could not be saved:', error);
      projectError = error instanceof Error
        ? error.message
        : 'The authoring project could not be saved. Check the selected assets and try again.';
    } finally {
      projectBusy = false;
    }
  }

  function openProjectImportPicker(): void {
    if (!draftReady) return;
    projectImportLauncher = fileDetails?.querySelector<HTMLElement>('summary') ?? null;
    if (fileDetails) fileDetails.open = false;
    projectImportInput?.click();
  }

  function openProjectFolderPicker(): void {
    if (!draftReady) return;
    projectImportLauncher = fileDetails?.querySelector<HTMLElement>('summary') ?? null;
    if (fileDetails) fileDetails.open = false;
    projectFolderInput?.click();
  }

  async function showProjectImportPreview(candidate: PreparedProjectImport): Promise<void> {
    await localThemeLoadPromise;
    let existingThemes: LocalThemeRecord[] = [];
    try {
      const marp = await import('$lib/marp');
      existingThemes = marp.listLocalThemes();
      localThemes = existingThemes;
    } catch (error) {
      console.warn('Could not read local themes before project import:', error);
    }
    const warnings = [...candidate.warnings];
    for (const theme of candidate.themes) {
      if (!theme.name) {
        warnings.push(`Theme file “${theme.path}” has no @theme name; registration may fail.`);
        continue;
      }
      const existing = existingThemes.find(item => item.name === theme.name);
      if (existing?.css === theme.css && (existing.sourcePath ?? null) === theme.path) {
        warnings.push(`Theme “${theme.name}” is already registered with identical CSS and will be reused.`);
      } else if (existing) {
        warnings.push(`Theme “${theme.name}” is already registered ${existing.css === theme.css ? 'from a different project path' : 'with different CSS'}; remove the existing theme before applying.`);
      }
    }
    projectImportCandidate = candidate;
    projectImportSummary = {
      fileName: candidate.fileName,
      deckPath: candidate.deckPath,
      bytes: candidate.bytes,
      lineCount: candidate.markdown.split(/\r\n|\r|\n/).length,
      themes: candidate.themes.map(theme => ({ path: theme.path, name: theme.name, bytes: theme.bytes })),
      assets: candidate.assets.map(asset => ({ path: asset.path, bytes: asset.bytes.length, mimeType: asset.mimeType })),
      warnings,
      sourcePreview: candidate.markdown.length > 1400
        ? `${candidate.markdown.slice(0, 1400)}\n…`
        : candidate.markdown,
    };
    projectImportBusy = false;
    projectImportError = '';
    projectImportDialog?.showModal();
    queueMicrotask(() => projectImportDialog?.querySelector<HTMLElement>('#project-import-heading')?.focus());
  }

  function reportProjectImportPreviewError(error: unknown): void {
    console.warn('Project archive preview failed:', error);
    projectImportCandidate = null;
    projectImportSummary = null;
    deckMessage = error instanceof Error
      ? error.message
      : 'The authoring project could not be read. The current source is unchanged.';
  }

  async function handleProjectImportFileChange(event: Event): Promise<void> {
    if (!draftReady) return;
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    deckMessage = '';
    try {
      const { inspectAuthoringProject, PROJECT_IMPORT_LIMITS } = await import('$lib/project-archive-import');
      if (file.size > PROJECT_IMPORT_LIMITS.maxArchiveBytes) {
        throw new Error(`The ZIP is larger than the ${PROJECT_IMPORT_LIMITS.maxArchiveBytes}-byte project archive limit.`);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const candidate = await inspectAuthoringProject(bytes, file.name);
      await showProjectImportPreview(candidate);
    } catch (error) {
      reportProjectImportPreviewError(error);
    }
  }

  async function handleProjectFolderFileChange(event: Event): Promise<void> {
    if (!draftReady) return;
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length === 0) return;
    deckMessage = '';
    try {
      const { inspectAuthoringProjectFolder } = await import('$lib/project-archive-import');
      const candidate = await inspectAuthoringProjectFolder(files);
      await showProjectImportPreview(candidate);
    } catch (error) {
      reportProjectImportPreviewError(error);
    }
  }

  function handleProjectImportClosed(): void {
    projectImportCandidate = null;
    projectImportSummary = null;
    projectImportBusy = false;
    projectImportError = '';
    projectImportLauncher?.focus();
    projectImportLauncher = null;
  }

  function handleProjectImportBackdrop(event: MouseEvent): void {
    if (event.target === projectImportDialog) projectImportDialog?.close();
  }

  async function applyProjectImport(): Promise<void> {
    const candidate = projectImportCandidate;
    if (!candidate || projectImportBusy) return;
    projectImportBusy = true;
    projectImportError = '';
    let marp: typeof import('$lib/marp') | null = null;
    const addedThemes: string[] = [];
    try {
      marp = await import('$lib/marp');
      const pending = [...candidate.themes];
      while (pending.length > 0) {
        let progressed = false;
        for (let index = 0; index < pending.length;) {
          const theme = pending[index];
          try {
            const record = await marp.registerLocalTheme(theme.css, { sourceName: theme.path, sourcePath: theme.path });
            addedThemes.push(record.name);
            pending.splice(index, 1);
            progressed = true;
          } catch (error) {
            if (error instanceof marp.LocalThemeError && error.code === 'duplicate-name') {
              const existing = marp.listLocalThemes().find(item => item.name === theme.name);
              if (existing?.css === theme.css && (existing.sourcePath ?? null) === theme.path) {
                pending.splice(index, 1);
                progressed = true;
                continue;
              }
            }
            if (error instanceof marp.LocalThemeError && error.code === 'unknown-import') {
              index += 1;
              continue;
            }
            throw error;
          }
        }
        if (!progressed) {
          await marp.registerLocalTheme(pending[0].css, { sourceName: pending[0].path, sourcePath: pending[0].path });
          break;
        }
      }

      const fileName = candidate.fileName;
      const themeCount = candidate.themes.length;
      const assetCount = candidate.assets.length;
      const hasWarnings = candidate.warnings.length > 0;
      if (assetCount > 0) {
        projectStoredAssets = candidate.assets.map(asset => ({
          path: asset.path,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
        }));
      }

      await replaceDeck(candidate.markdown, 'import', { preserveProjectAssets: assetCount > 0 });
      let storageWarning = '';
      if (addedThemes.length > 0) {
        const persisted = savePersistedLocalThemes();
        if (!persisted.saved) {
          storageWarning = ` Local themes are available for this session but could not be saved: ${persisted.message}`;
        }
        themeRenderRevision += 1;
      }
      if (assetCount > 0) {
        try {
          const { saveProjectAssetSet } = await import('$lib/project-assets');
          const saved = await saveProjectAssetSet(candidate.assets.map(asset => ({
            path: asset.path,
            mimeType: asset.mimeType,
            bytes: asset.bytes,
          })));
          projectAssets = saved.dataUrls;
          projectAssetSetId = saved.id;
          projectAssetsRevision += 1;
          if (!saved.persisted) {
            storageWarning += ` ${saved.warning ?? 'Project assets are available for this session only.'}`;
          }
        } catch (error) {
          console.warn('Could not store imported project assets:', error);
          projectAssets = new Map();
          projectAssetSetId = null;
          projectAssetsRevision += 1;
          storageWarning += ' Project assets could not be stored; relative images may not display.';
        }
      }
      localThemes = marp.listLocalThemes();
      projectImportDialog?.close();
      const details: string[] = [];
      if (themeCount > 0) details.push(`${themeCount} theme ${themeCount === 1 ? 'file' : 'files'} registered`);
      details.push('exact Markdown applied');
      if (assetCount > 0) details.push(`${assetCount} local ${assetCount === 1 ? 'asset' : 'assets'} stored in this browser`);
      deckMessage = `Imported “${fileName}”: ${details.join(', ')}.${storageWarning}${hasWarnings ? ' Review the import warnings before continuing.' : ''}`;
    } catch (error) {
      if (marp) {
        for (const name of addedThemes.reverse()) {
          try {
            marp.removeLocalTheme(name);
          } catch (rollbackError) {
            console.warn('Could not roll back an imported local theme:', rollbackError);
          }
        }
      }
      projectImportError = error instanceof Error
        ? error.message
        : 'The project could not be imported. The current source and themes are unchanged.';
    } finally {
      projectImportBusy = false;
    }
  }

  async function downloadBundle(): Promise<void> {
    if (handoutBusy) return;
    handoutBusy = true;
    handoutError = '';
    try {
      const { buildExportBundle } = await import('$lib/export-bundle');
      const assets = await Promise.all(bundleAssetFiles.map(async file => ({
        name: file.name,
        mimeType: file.type || undefined,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })));
      const result = await buildExportBundle(get(markdown), handoutSelection(), assets, projectAssets);
      downloadBytes(result.bytes, exportFileName(deckTitle, deck?.metadata.date ?? '', 'zip', 'bundle'), 'application/zip');
    } catch (error) {
      reportHandoutError(error, 'The offline bundle could not be saved. Check the deck preview and selected assets, then try again.');
    } finally {
      handoutBusy = false;
    }
  }

  function downloadBytes(content: Uint8Array, filename: string, type: string): void {
    const buffer = content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
    const blob = new Blob([buffer], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function downloadText(content: string, filename: string, type: string): void {
    downloadBytes(new TextEncoder().encode(content), filename, type);
  }

  function exportMarkdown(): void {
    exportError = '';
    downloadText(get(markdown), exportFileName(deckTitle, deck?.metadata.date ?? '', 'md'), 'text/markdown;charset=utf-8');
    if (fileDetails) fileDetails.open = false;
  }

  function exportJson(): void {
    exportError = '';
    downloadText(stringifyDeckExport(get(markdown), deckTitle), exportFileName(deckTitle, deck?.metadata.date ?? '', 'json'), 'application/json;charset=utf-8');
    if (fileDetails) fileDetails.open = false;
  }
</script>

<a class="skip-link" href="#markdown-editor">Skip to Markdown source</a>

<div class="app-shell" data-theme={theme} data-storage-backend={storageBackend ?? 'pending'} aria-busy={draftReady ? undefined : 'true'}>
  <input
    bind:this={fileInput}
    type="file"
    accept=".md,.markdown,.mdown,.txt,.json,text/markdown,application/json,text/plain"
    onchange={handleFileChange}
    hidden
  />
  <input
    bind:this={legacyInput}
    type="file"
    accept=".md,.markdown,.mdown,.txt,text/markdown,text/plain"
    onchange={handleLegacyFileChange}
    hidden
  />
  <input
    bind:this={projectImportInput}
    type="file"
    accept=".zip,application/zip"
    onchange={handleProjectImportFileChange}
    hidden
  />
  <input
    bind:this={projectFolderInput}
    type="file"
    webkitdirectory
    multiple
    onchange={handleProjectFolderFileChange}
    hidden
  />
  <header class="app-header">
    <div class="app-brand">
      <p class="app-eyebrow">Authoring workspace</p>
      <h1>Marp Live</h1>
    </div>

    <div class="deck-summary">
      <p class="deck-title" title={deckTitle}>{deckTitle}</p>
      <div class="deck-status-line">
        <p class="deck-status">
          {#if deck}{slideCount} {slideCount === 1 ? 'slide' : 'slides'} · {/if}
          <span
            id="save-status"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-save-state={saveState}
            title="Stored in this browser on this device. Export to keep a copy elsewhere."
          >{saveStatusText}</span>
        </p>
        <button
          type="button"
          class="button button--small save-now"
          onclick={() => void saveNow()}
          disabled={!canSaveNow}
        >Save now</button>
      </div>
    </div>

    <div class="header-actions">
      <details class="advanced file-menu" bind:this={fileDetails}>
        <summary>File</summary>
        <div class="advanced-panel file-panel">
          <p class="menu-note">Drafts stay in this browser on this device. Export to keep another copy.</p>
          <button type="button" class="menu-item" onclick={() => openConfirmation('new')} disabled={!draftReady}>New deck…</button>
          <button type="button" class="menu-item" onclick={openFilePicker} disabled={!draftReady}>Open Markdown or JSON…</button>
          <button type="button" class="menu-item" onclick={openProjectImportPicker} disabled={!draftReady}>Open authoring project (.zip)…</button>
          <button type="button" class="menu-item" onclick={openProjectFolderPicker} disabled={!draftReady}>Open authoring project folder…</button>
          <button type="button" class="menu-item" onclick={openLegacyPicker} disabled={!draftReady}>Convert legacy deck…</button>
          <button type="button" class="menu-item" onclick={openDeckSettings} disabled={!draftReady}>Deck settings…</button>
          <button type="button" class="menu-item" onclick={() => void openDeckDesign()} disabled={!draftReady}>Deck design…</button>
          <hr class="menu-divider" />
          <p class="menu-note">Markdown and JSON are exact source copies and can include speaker notes. Audience HTML excludes speaker-only comments.</p>
          <button type="button" class="menu-item" onclick={exportMarkdown} disabled={!draftReady}>Export Markdown (.md)</button>
          <button type="button" class="menu-item" onclick={exportJson} disabled={!draftReady}>Export JSON (.json)</button>
          <button type="button" class="menu-item" onclick={downloadHTML} disabled={isExporting || !draftReady}>
            {isExporting ? 'Exporting audience HTML…' : 'Export audience HTML (.html)'}
          </button>
          <button type="button" class="menu-item" onclick={openHandoutDialog} disabled={!draftReady}>Handout and notes…</button>
          <hr class="menu-divider" />
          <p class="menu-note">An authoring project keeps exact Markdown and private notes for editing in VS Code or Marp CLI. Use the public bundle for sharing.</p>
          <button type="button" class="menu-item" onclick={() => void openProjectDialog()} disabled={!draftReady}>Save authoring project…</button>
        </div>
      </details>

      <div class="field-inline">
        <label for="editor-theme">Editor theme</label>
        <select id="editor-theme" bind:value={themePreference}>
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </div>

      <div class="presentation-actions" role="group" aria-label="Presentation actions">
        <button type="button" class="button button--primary" onclick={requestPresent} disabled={!canPresent} aria-describedby={contrastWarning ? 'contrast-warning' : undefined}>
          Present fullscreen
        </button>
        <button type="button" class="button" onclick={openPresenterView} disabled={!draftReady}>Open presenter view</button>
        <button type="button" class="button" onclick={openAudienceView} disabled={!draftReady}>Open audience view</button>
      </div>

      <button
        type="button"
        class="button review-entry"
        onclick={() => void openReview()}
        aria-controls="support-pane"
        aria-expanded={supportOpen}
      >
        <span class="review-entry-label">Review</span>
        <span class="review-entry-summary">{reviewEntrySummary}</span>
      </button>
      <button type="button" class="button" onclick={openHelp} aria-haspopup="dialog">Help</button>

      <details class="advanced" bind:this={advancedDetails}>
        <summary>Advanced</summary>
        <div class="advanced-panel">
          <div class="advanced-field">
            <label for="editor-width">Editor width</label>
            <output for="editor-width">{editorPercent}%</output>
            <input
              id="editor-width"
              type="range"
              min={EDITOR_WIDTH_MIN}
              max={EDITOR_WIDTH_MAX}
              step="1"
              aria-valuetext={`${editorPercent}% editor width`}
              bind:value={editorPercent}
            />
          </div>
          <p id="editor-width-help">
            Drag the divider or use its arrow keys to resize. Layout preferences stay on this device.
          </p>
          <button type="button" class="button" onclick={openSlideLayoutCheck} disabled={!draftReady || !canPresent}>Check slide layout…</button>
          <button type="button" class="button" onclick={resetLayout}>Reset layout</button>
          <hr class="menu-divider" />
          <button type="button" class="button" onclick={openProjectAssetManager} disabled={!draftReady}>Manage project assets…</button>
          <button type="button" class="button" onclick={() => openConfirmation('reset')} disabled={!draftReady}>Reset to starter deck…</button>
          <button type="button" class="button" onclick={() => openConfirmation('clear-all')} disabled={!draftReady}>Clear all local data…</button>
        </div>
      </details>
    </div>
  </header>

  {#if contrastWarning}
    <aside class="draft-banner contrast-banner" role="note" aria-label="Contrast check">
      <p id="contrast-warning">
        <strong>{contrastWarning.heading}.</strong>
        {contrastWarning.detail}
        {#if enhancedContrastActive}
          Enhanced contrast is currently selected in the presentation preview. Confirm the result visually and re-check any media or advanced backgrounds.
        {:else}
          In presentation mode, choose Light — enhanced contrast (AAA target) or Dark — enhanced contrast (AAA target) to raise the palette target without changing the source.
        {/if}
      </p>
      <div class="draft-banner__actions">
        <button type="button" class="button" onclick={() => void openReview()}>Open Review findings</button>
      </div>
    </aside>
  {/if}

  {#if journalRecovered}
    <div class="draft-banner draft-banner--recovery draft-banner--journal" role="status">
      <p>
        <strong>Recovered unsaved text from this tab.</strong>
        It was kept after the page closed before autosave completed.
      </p>
      <div class="draft-banner__actions">
        <button type="button" class="button" onclick={() => (journalRecovered = false)}>Dismiss recovered text notice</button>
      </div>
    </div>
  {/if}

  {#if draftConflict}
    <div class="draft-banner draft-banner--conflict" role="alert">
      {#if draftConflict.revision === null}
        <p>
          <strong>This draft was cleared in another tab.</strong>
          Autosave is paused so the cleared draft is not recreated without your choice. Keep
          this tab's copy explicitly if you want it as a new draft.
        </p>
      {:else}
        <p>
          <strong>This draft changed in another tab.</strong>
          Autosave is paused so neither copy is overwritten. Load the latest draft or keep this
          tab's copy.
        </p>
      {/if}
      <div class="draft-banner__actions">
        {#if draftConflict.revision !== null}
          <button type="button" class="button" onclick={loadLatestDraft}>Load latest draft</button>
        {/if}
        <button type="button" class="button" onclick={keepThisCopy}>Keep this tab's copy</button>
        <button type="button" class="button" onclick={exportMarkdown}>Export this tab's Markdown</button>
        {#if draftConflict.revision === null}
          <button type="button" class="button" onclick={discardClearedTabCopy}>Discard this tab's copy</button>
        {/if}
      </div>
    </div>
  {/if}

  {#if saveState === 'error' || saveState === 'unavailable'}
    <div class="draft-banner draft-banner--error" role="alert">
      <p>{saveErrorMessage || 'Could not save this draft on this device.'}</p>
      <div class="draft-banner__actions">
        {#if saveState === 'error' && !autosaveSuspended}
          <button type="button" class="button" onclick={retrySave}>Retry save</button>
        {/if}
        <button type="button" class="button" onclick={exportMarkdown}>Export Markdown</button>
      </div>
    </div>
  {/if}

  {#if recovery}
    <div class="draft-banner draft-banner--recovery" role="status">
      <p>
        A previous draft is available from this device, saved {recoveryReasonText(recovery.reason)}.
        {recoveryNote}
      </p>
      <div class="draft-banner__actions">
        <button type="button" class="button" onclick={restoreRecovery}>Restore previous deck</button>
        <button type="button" class="button" onclick={dismissRecovery}>Dismiss previous draft</button>
      </div>
    </div>
  {/if}

  {#if deckMessage}
    <div class="draft-banner draft-banner--error" role="alert">
      <p>{deckMessage}</p>
      <div class="draft-banner__actions">
        <button type="button" class="button" onclick={() => (deckMessage = '')}>Dismiss</button>
      </div>
    </div>
  {/if}

  {#if isCompact}
    <div class="pane-tabs" role="tablist" aria-label="Workspace panes">
      {#each paneDefinitions as pane, index (pane.id)}
        <button
          type="button"
          role="tab"
          id={`tab-${pane.id}`}
          class="pane-tab"
          aria-controls={`${pane.id}-pane`}
          aria-selected={mobilePane === pane.id}
          tabindex={mobilePane === pane.id ? 0 : -1}
          onclick={() => setMobilePane(pane.id)}
          onkeydown={(event) => handleTabKeydown(event, index)}
        >
          {pane.label}
        </button>
      {/each}
    </div>
  {/if}

  {#if exportError}
    <p class="global-error" role="alert">{exportError}</p>
  {/if}

  <main
    class={`workspace${resizing ? ' is-resizing' : ''}`}
    style={`--editor-fr: ${editorPercent}fr; --preview-fr: ${100 - editorPercent}fr`}
    data-support-open={outlineOpen && !isCompact}
  >
    <section
      id="editor-pane"
      class="workspace-pane workspace-pane--editor"
      bind:this={editorPaneElement}
      role={isCompact ? 'tabpanel' : undefined}
      aria-labelledby={isCompact ? 'tab-editor' : 'source-heading'}
      hidden={isCompact && mobilePane !== 'editor'}
    >
      <Editor
        {markdown}
        {caretRequest}
        onCaretLine={reportCaret}
        onSelectionChange={handleSelectionChange}
        onBeforeEdit={handleBeforeEdit}
        onUndo={undo}
        onRedo={redo}
        canUndo={draftReady && undoStack.length > 0}
        canRedo={draftReady && redoStack.length > 0}
        metadata={deck?.metadata ?? {}}
        {deckTitle}
        {spellcheck}
        lang={deck?.metadata.lang ?? ''}
        disabled={!draftReady}
      />
    </section>

    <!-- A focusable separator follows the WAI-ARIA window splitter pattern. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="workspace-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize editor and preview"
      aria-valuemin={EDITOR_WIDTH_MIN}
      aria-valuemax={EDITOR_WIDTH_MAX}
      aria-valuenow={editorPercent}
      aria-valuetext={`Editor ${editorPercent}% and preview ${100 - editorPercent}%`}
      title="Drag, or use the arrow keys, to resize"
      tabindex="0"
      hidden={isCompact}
      onpointerdown={startResize}
      onpointermove={moveResize}
      onpointerup={endResize}
      onpointercancel={endResize}
      onkeydown={handleResizeKeydown}
      ondblclick={() => setEditorPercent(DEFAULT_LAYOUT.editorPercent)}
    ></div>

    <section
      id="preview-pane"
      class="workspace-pane workspace-pane--preview"
      bind:this={previewPaneElement}
      role={isCompact ? 'tabpanel' : undefined}
      aria-labelledby={isCompact ? 'tab-preview' : 'preview-heading'}
      hidden={isCompact && mobilePane !== 'preview'}
    >
      {#if PreviewComponent}
        <PreviewComponent
          bind:canPresent
          bind:presentationAppearance
          {layoutRequest}
          themeRevision={themeRenderRevision}
          {projectAssets}
          {projectAssetsRevision}
          onLayoutReport={handleLayoutReport}
          onContrastReport={handleContrastReport}
          {markdown}
          {theme}
          {activeSlideIndex}
          {presentRequest}
          {supportOpen}
          onSlideChange={changeSlide}
          onDeckChange={handleDeckChange}
          onToggleSupport={toggleSupport}
        />
      {:else}
        <div class="preview-placeholder">
          <h2 id="preview-heading">Preview</h2>
          <p role="status">{previewLoadFailed ? 'Unable to load preview.' : 'Loading preview…'}</p>
        </div>
      {/if}
    </section>

    <aside
      id="support-pane"
      class="workspace-pane workspace-pane--support"
      role={isCompact ? 'tabpanel' : undefined}
      aria-labelledby={isCompact ? 'tab-support' : 'support-heading'}
      hidden={isCompact ? mobilePane !== 'support' : !outlineOpen}
    >
      <SupportPanel
        {deck}
        {activeSlideIndex}
        reviewReport={combinedReviewReport}
        {reviewError}
        {ignoredReviewIds}
        onSelectSlide={selectOutlineSlide}
        onSelectHeading={selectOutlineHeading}
        onSelectReviewFinding={selectReviewFinding}
        onIgnoreReviewFinding={ignoreReviewFinding}
        onRestoreReviewFinding={restoreReviewFinding}
        onPreviewReviewFix={openReviewRepair}
      />
    </aside>
  </main>

  <dialog
    bind:this={helpDialog}
    class="help-dialog"
    aria-labelledby="help-heading"
    onclose={handleHelpClosed}
    onclick={handleHelpBackdrop}
  >
    <form method="dialog" class="help-form">
      <header class="help-header">
        <h2 id="help-heading">Using this workspace</h2>
        <button type="submit" class="button">Close</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="help-body" tabindex="0">
        <p>
          Write Marp Markdown in the editor. The preview follows your caret and shows one slide
          at a time; use Previous and Next to move through the deck.
        </p>
        <p>
          The header <strong>Review</strong> summary reports active findings without opening a pane.
          Choose it to open the support pane at <strong>Review findings</strong>, above the outline and
          presenter support. Findings come from Marp tokens, say whether they are detected patterns or
          heuristics, and link to source. They never change source automatically; only an accepted
          <strong>Preview fix</strong> applies. Ignored findings are stored only in this browser. The review
          is a limited aid, not an accessibility guarantee; use <strong>Advanced → Check slide layout…</strong>
          separately for rendered geometry. <strong>Show outline</strong> opens the same support pane.
        </p>
        <p>
          The header <strong>Presentation actions</strong> group puts <strong>Present fullscreen</strong>,
          <strong>Open presenter view</strong> and <strong>Open audience view</strong> together.
          <strong>Open audience view</strong> opens a clean snapshot of the slides in a new window,
          without the editor or presenter notes. That window has its own slide controls, contents dialog,
          appearance selector, deep links and fullscreen fallback. This editor's slide position is included;
          later source edits do not change the snapshot until you open it again.
        </p>
        <p>
          <strong>Open presenter view</strong> opens a presenter workspace for the same kind of snapshot,
          with current and next native previews, notes, outline, timer and layout controls. Use its
          <strong>Open audience window</strong> button to start a synchronized same-browser audience window.
          Slide and appearance navigation is shared both ways and validated per session; the timer is presenter-only.
          Enable auto-start to begin timing on the move from slide 1 to slide 2. Panel layout, width, minimize and
          slide-control lock are local preferences. Source edits still require a fresh snapshot.
        </p>
        <h3>Keyboard</h3>
        <ul>
          <li><kbd>Tab</kbd> moves between controls; <kbd>Shift</kbd> + <kbd>Tab</kbd> moves back.</li>
          <li>
            With focus on the divider between editor and preview, use <kbd>←</kbd> and
            <kbd>→</kbd> to resize. Hold <kbd>Shift</kbd> for larger steps;
            <kbd>Home</kbd> and <kbd>End</kbd> reach the limits.
          </li>
          <li>
            <kbd>Escape</kbd> exits fullscreen presentation and returns focus to Present
            fullscreen. <kbd>Escape</kbd> also closes this help.
          </li>
          <li>
            In presentation mode, use the <strong>Presentation appearance</strong> selector for
            Original, Light, Dark, or a Light/Dark enhanced-contrast level (AAA target). It changes this tab's show only: your
            Markdown and exports are unchanged, and a page reload returns to Original.
          </li>
          <li>
            On narrow screens, use the Edit, Preview and Support tabs; arrow keys move between
            the tabs.
          </li>
        </ul>
        <h3>Markdown and preview</h3>
        <p>
          Separate slides with a line containing three hyphens (<code>---</code>) outside front
          matter and fenced code. Marp front matter, themes, directives, math, Mermaid fences
          and images work as Marp documents. Speaker notes, resources and script use labelled
          HTML comments; unlabelled comments remain speaker notes. Marp directive comments are
          not support text.
        </p>
        <pre class="help-example"><code>&lt;!-- notes: ... --&gt;
&lt;!-- resources: ... --&gt;
&lt;!-- script: ... --&gt;</code></pre>
        <p>
          The editor spellcheck language comes from the optional <code>lang</code> front matter
          field. Change it, and the spellcheck switch, in <strong>File → Deck settings…</strong>.
        </p>
        <h3>Source tools and metadata</h3>
        <p>
          The Format, Insert and Templates menus insert valid Marp Markdown at the caret. They
          include heading, bold, italic, list, link, image with alt text, code, math, Mermaid,
          speaker notes, resources, script, a two-column Markdown table, and explicit title and
          closing slides. Undo and redo cover these inserted blocks. Mermaid templates include
          an accessible title and description.
        </p>
        <p>
          Optional Deck settings are saved as YAML front matter: title, subtitle, date, location,
          speakers, language, timing, closing heading and prompt, contact and presentation links.
          Unknown front matter and Marp directives are kept. The Templates menu uses these values
          to insert ordinary slides; nothing is generated invisibly.
        </p>
        <p>
          <strong>File → Convert legacy deck…</strong> previews an opt-in conversion from the
          old Markdown Slides Editor. Review the warning list and line diff before applying;
          the original file is untouched. Legacy <code>::</code> layouts, <code>Note:</code> and
          reveal markers are never active in normal editing.
        </p>
        <h3>Saving and files</h3>
        <p>
          Edits autosave as a draft in this browser on this device, and the draft restores
          when you reload. The File menu opens Markdown or JSON files, creates a new deck and
          exports Markdown, JSON or HTML. Imported text becomes the saved draft in this
          browser; export a copy if you need one elsewhere.
        </p>
        <ul>
          <li>
            Undo and redo cover the last 50 editing steps in this tab. Use the toolbar buttons
            or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> + <kbd>Z</kbd>, and
            <kbd>Shift</kbd> + <kbd>Ctrl</kbd>/<kbd>Cmd</kbd> + <kbd>Z</kbd> to redo.
          </li>
          <li>
            New deck, import and reset keep a recovery copy of the previous draft on this
            device. Restore or dismiss it from the banner above the workspace.
          </li>
          <li>
            If another tab saves a newer draft, autosave pauses until you choose Load latest
            draft or Keep this tab's copy. Neither copy is silently overwritten.
          </li>
        </ul>
      </div>
    </form>
  </dialog>

  <dialog
    bind:this={assetManagerDialog}
    class="help-dialog settings-dialog"
    aria-labelledby="asset-manager-heading"
    aria-describedby="asset-manager-description"
    onclose={handleProjectAssetManagerClosed}
    onclick={handleProjectAssetManagerBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="asset-manager-heading" tabindex="-1">Project asset storage</h2>
        <button type="button" class="button" onclick={() => assetManagerDialog?.close()}>Close</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="asset-manager-description">
          Stored project asset sets stay in this browser. The current set and sets referenced by saved
          audience or presenter sessions are kept automatically; unreferenced sets are pruned when a
          project is saved or its current association is cleared. Deleting a set removes its stored
          media and clears saved session references to it. The Markdown source and local theme CSS are unchanged.
        </p>
        <div class="asset-manager-toolbar">
          <button type="button" class="button" onclick={() => void refreshProjectAssetManager()} disabled={assetManagerBusy}>Refresh list</button>
        </div>
        {#if assetManagerError}
          <p class="global-error" role="alert">{assetManagerError}</p>
        {/if}
        <p class="settings-hint" role="status" aria-live="polite">
          {assetManagerBusy ? 'Loading stored project asset sets…' : assetManagerNotice}
        </p>
        {#if !assetManagerBusy && !assetManagerError && assetManagerSets.length === 0}
          <p>No stored project asset sets.</p>
        {/if}
        {#if assetManagerSets.length > 0}
          <ul class="asset-set-list">
            {#each assetManagerSets as set (set.id)}
              <li class="asset-set-item">
                <div>
                  <h3>Project asset set created {formatAssetSetDate(set.createdAt)}</h3>
                  <p class="settings-hint">{describeAssetSet(set)}</p>
                  {#if set.assetPaths.length > 0}
                    <p class="settings-hint">Files: {describeAssetSetPaths(set)}</p>
                  {/if}
                </div>
                <div class="asset-set-actions">
                  <button
                    type="button"
                    class="button button--danger"
                    aria-label={`Delete project asset set created ${formatAssetSetDate(set.createdAt)}: ${describeAssetSet(set)}`}
                    onclick={() => confirmDeleteProjectAssetSet(set)}
                    disabled={assetManagerBusy}
                  >
                    Delete…
                  </button>
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </div>
  </dialog>

  <dialog
    bind:this={confirmDialog}
    class="help-dialog confirm-dialog"
    aria-labelledby="confirm-heading"
    aria-describedby="confirm-description"
    onclose={handleConfirmClosed}
    onclick={handleConfirmBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="confirm-heading">
          {confirmKind === 'new'
            ? 'Create a new deck?'
            : confirmKind === 'reset'
              ? 'Reset to the starter deck?'
              : confirmKind === 'delete-asset-set'
                ? 'Delete project asset set?'
                : 'Clear all local data?'}
        </h2>
        <button type="button" class="button" onclick={() => confirmDialog?.close()}>Cancel</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="help-body" tabindex="0">
        <p id="confirm-description">
          {#if confirmKind === 'new'}
            The current deck will be replaced by a new, minimal deck. A recovery copy of the
            previous draft is kept on this device until dismissed or another action replaces
            it. Export first if you need a permanent copy.
          {:else if confirmKind === 'reset'}
            The current deck will be replaced by the original starter deck. A recovery copy of
            the previous draft is kept on this device until dismissed or another action
            replaces it. Export first if you need a permanent copy.
          {:else if confirmKind === 'delete-asset-set'}
            {confirmAssetSet
              ? describeAssetSetDeletion(confirmAssetSet)
              : 'This removes the selected stored project asset set from this browser.'}
          {:else}
            This removes the saved draft, its recovery copy and layout preferences from this
            browser only. Unrelated origin data is left alone. Export the current deck first
            if you want to keep it.
          {/if}
        </p>
        {#if confirmError}
          <p class="confirm-error" role="alert">{confirmError}</p>
        {/if}
        <div class="confirm-actions">
          {#if confirmKind !== 'delete-asset-set'}
            <button type="button" class="button" onclick={exportMarkdown}>Export Markdown first</button>
          {/if}
          <button
            type="button"
            class="button button--danger"
            onclick={confirmDestructive}
            disabled={confirmBusy}
          >
            {confirmBusy
              ? 'Working…'
              : confirmKind === 'new'
                ? 'Create new deck'
                : confirmKind === 'reset'
                  ? 'Reset deck'
                  : confirmKind === 'delete-asset-set'
                    ? 'Delete asset set'
                    : 'Clear all local data'}
          </button>
        </div>
      </div>
    </div>
  </dialog>

  <dialog
    bind:this={metadataDialog}
    class="help-dialog settings-dialog"
    aria-labelledby="metadata-heading"
    aria-describedby="metadata-description"
    onclose={handleMetadataClosed}
    onclick={handleMetadataBackdrop}
  >
    <form class="help-form" onsubmit={saveDeckSettings}>
      <header class="help-header">
        <h2 id="metadata-heading">Deck settings</h2>
        <button type="button" class="button" onclick={() => metadataDialog?.close()}>Cancel</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="metadata-description">
          Optional metadata stored in YAML front matter. Unknown fields and Marp directives are
          kept. The Templates menu uses these values for explicit title and closing slides.
        </p>
        {#if metadataError}
          <div class="metadata-error" role="alert">
            <p id="metadata-error">{metadataError}</p>
            {#if metadataErrorField}
              <a href={`#metadata-${metadataErrorField}`} onclick={focusMetadataErrorField}>Review this field</a>
            {/if}
          </div>
        {/if}

        <fieldset class="settings-group">
          <legend>Deck details</legend>
          <div class="settings-field">
            <label for="metadata-title">Deck title</label>
            <input id="metadata-title" type="text" bind:value={metadataForm.title} />
            <p class="settings-hint">Used for the workspace title and title-slide template.</p>
          </div>
          <div class="settings-field">
            <label for="metadata-subtitle">Subtitle</label>
            <input id="metadata-subtitle" type="text" bind:value={metadataForm.subtitle} />
          </div>
          <div class="settings-field">
            <label for="metadata-date">Display date</label>
            <input id="metadata-date" type="text" bind:value={metadataForm.date} />
            <p class="settings-hint">Free text, for example 22 March 2026.</p>
          </div>
          <div class="settings-field">
            <label for="metadata-location">Location</label>
            <input id="metadata-location" type="text" bind:value={metadataForm.location} />
          </div>
          <div class="settings-field">
            <label for="metadata-speakers">Speakers</label>
            <input id="metadata-speakers" type="text" bind:value={metadataForm.speakers} aria-describedby="metadata-speakers-hint" />
            <p class="settings-hint" id="metadata-speakers-hint">Separate names with semicolons.</p>
          </div>
        </fieldset>

        <fieldset class="settings-group">
          <legend>Language and timing</legend>
          <div class="settings-field">
            <label for="metadata-lang">Language (BCP 47)</label>
            <input
              id="metadata-lang"
              type="text"
              list="metadata-language-suggestions"
              bind:value={metadataForm.lang}
              aria-describedby={metadataErrorField === 'lang' ? 'metadata-lang-hint metadata-error' : 'metadata-lang-hint'}
              aria-invalid={metadataErrorField === 'lang' ? 'true' : undefined}
            />
            <p class="settings-hint" id="metadata-lang-hint">
              Sets the editor's spell-check language, for example en-CA. Leave empty for the browser default.
            </p>
          </div>
          <datalist id="metadata-language-suggestions">
            {#each LANGUAGE_SUGGESTIONS as code (code)}
              <option value={code}></option>
            {/each}
          </datalist>
          <div class="settings-checkbox">
            <input id="metadata-spellcheck" type="checkbox" bind:checked={metadataSpellcheck} aria-describedby="metadata-spellcheck-hint" />
            <label for="metadata-spellcheck">Check spelling in the editor</label>
            <p class="settings-hint" id="metadata-spellcheck-hint">
              Uses the browser dictionary for the language above. Stored with layout preferences, not in the deck.
            </p>
          </div>
          <div class="settings-field">
            <label for="metadata-durationMinutes">Presentation length (minutes)</label>
            <input
              id="metadata-durationMinutes"
              type="number"
              min="1"
              step="1"
              inputmode="numeric"
              bind:value={metadataForm.durationMinutes}
              aria-describedby={metadataErrorField === 'durationMinutes' ? 'metadata-duration-hint metadata-error' : 'metadata-duration-hint'}
              aria-invalid={metadataErrorField === 'durationMinutes' ? 'true' : undefined}
            />
            <p class="settings-hint" id="metadata-duration-hint">Optional; used by presenter tools and saved as durationMinutes.</p>
          </div>
        </fieldset>

        <fieldset class="settings-group">
          <legend>Closing slide</legend>
          <div class="settings-field">
            <label for="metadata-closingTitle">Closing heading</label>
            <input id="metadata-closingTitle" type="text" bind:value={metadataForm.closingTitle} />
            <p class="settings-hint">Defaults to “Questions?” when a closing slide is inserted.</p>
          </div>
          <div class="settings-field">
            <label for="metadata-closingPrompt">Closing message</label>
            <textarea id="metadata-closingPrompt" rows="2" bind:value={metadataForm.closingPrompt}></textarea>
          </div>
          <div class="settings-field">
            <label for="metadata-contactEmail">Contact email</label>
            <input id="metadata-contactEmail" type="email" autocomplete="email" bind:value={metadataForm.contactEmail} />
          </div>
          <div class="settings-field">
            <label for="metadata-contactUrl">Contact URL</label>
            <input id="metadata-contactUrl" type="url" autocomplete="url" bind:value={metadataForm.contactUrl} />
          </div>
          <div class="settings-field">
            <label for="metadata-presentationUrl">Presentation URL</label>
            <input id="metadata-presentationUrl" type="url" autocomplete="url" bind:value={metadataForm.presentationUrl} />
          </div>
          <div class="settings-field">
            <label for="metadata-socialLinks">Social links or handles</label>
            <input id="metadata-socialLinks" type="text" bind:value={metadataForm.socialLinks} />
            <p class="settings-hint">Free text; separate several with semicolons.</p>
          </div>
        </fieldset>

        <div class="confirm-actions">
          <button type="button" class="button" onclick={() => metadataDialog?.close()}>Cancel</button>
          <button type="submit" class="button button--primary">Save deck settings</button>
        </div>
      </div>
    </form>
  </dialog>

  <dialog
    bind:this={layoutDialog}
    class="help-dialog settings-dialog layout-dialog"
    aria-labelledby="layout-heading"
    aria-describedby="layout-description"
    aria-busy={layoutLoading ? 'true' : undefined}
    onclose={handleLayoutClosed}
    onclick={handleLayoutBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="layout-heading" tabindex="-1">Slide layout check</h2>
        <button type="button" class="button" onclick={() => layoutDialog?.close()}>Close</button>
      </header>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="layout-description">
          A heuristic check of the rendered Marp slide geometry. It measures actual scroll and
          content-box bounds and never changes, shrinks or clips your source.
        </p>
        {#if layoutLoading}
          <p role="status">Measuring rendered slide geometry…</p>
        {:else if layoutError}
          <div class="metadata-error" role="alert"><p>{layoutError}</p></div>
        {:else}
          <p role="status">
            {#if layoutWarnings.length === 0}
              No geometry warnings found in {layoutMeasurements.length} measured slides.
            {:else}
              {layoutWarnings.length} geometry warning{layoutWarnings.length === 1 ? '' : 's'} across
              {new Set(layoutWarnings.map(warning => warning.slideIndex)).size} slide{new Set(layoutWarnings.map(warning => warning.slideIndex)).size === 1 ? '' : 's'}.
            {/if}
          </p>
          {#if layoutWarnings.length > 0}
            <ul class="layout-warnings">
              {#each layoutWarnings as warning (warning.slideIndex + warning.kind)}
                <li>
                  <h3>
                    Slide {warning.slideIndex + 1}: {deck?.slides[warning.slideIndex]?.title || 'Untitled slide'}
                    — {warning.kind === 'overflow' ? 'Overflow' : 'Near edge / dense'}
                  </h3>
                  <p>{warning.detail}</p>
                  <button type="button" class="button" onclick={() => showLayoutWarning(warning.slideIndex)}>
                    Show slide {warning.slideIndex + 1}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
        <p class="settings-hint">
          This is a layout heuristic, not a correctness check: it cannot judge overlap, reading
          order, contrast, diagrams or projection. Review flagged slides in the preview and in
          presentation mode; do not rely on it as a conformance result.
        </p>
        <div class="confirm-actions">
          <button type="button" class="button" onclick={() => layoutDialog?.close()}>Close</button>
        </div>
      </div>
    </div>
  </dialog>

  <dialog
    bind:this={repairDialog}
    class="help-dialog settings-dialog repair-dialog"
    aria-labelledby="repair-heading"
    aria-describedby="repair-description"
    onclose={handleRepairClosed}
    onclick={handleRepairBackdrop}
  >
    <form class="help-form" onsubmit={applyReviewRepair}>
      <header class="help-header">
        <h2 id="repair-heading" tabindex="-1">Preview suggested fix</h2>
        <button type="button" class="button" onclick={() => repairDialog?.close()}>Cancel</button>
      </header>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        {#if repairFinding?.repair}
          <p id="repair-description">{repairFinding.repair.description}</p>
          <p class="repair-context">
            <strong>{repairFinding.repair.label}</strong> — {repairFinding.title}
          </p>
          <p class="settings-hint">{repairFinding.why}</p>
          {#if repairFinding.repair.editable}
            <div class="settings-field">
              <label for="repair-value">{repairFinding.repair.inputLabel ?? 'Replacement text'}</label>
              <input
                id="repair-value"
                type="text"
                autocomplete="off"
                value={repairValue}
                oninput={handleRepairInput}
                placeholder={repairFinding.repair.inputPlaceholder ?? ''}
                aria-invalid={repairInputError ? 'true' : undefined}
                aria-describedby={`repair-value-help${repairInputError ? ' repair-input-error' : ''}`}
              />
              <p class="settings-hint" id="repair-value-help">{repairFinding.repair.inputHelp}</p>
            </div>
          {/if}
          {#if repairInputError}
            <div class="metadata-error" id="repair-input-error" role="alert"><p>{repairInputError}</p></div>
          {/if}
          <section class="repair-preview" aria-labelledby="repair-preview-heading">
            <h3 id="repair-preview-heading">Source change preview</h3>
            {#if repairChanged}
              <p class="settings-hint">Only changed Markdown lines are shown. Surrounding source is unchanged.</p>
              <div class="migration-diff design-diff" role="group" aria-label="Before and after Markdown for the proposed fix">
                <pre>{#each repairDiff as line, lineIndex (lineIndex)}<span class="migration-diff-line migration-diff-line--{line.kind}">{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}{line.text}</span>{/each}</pre>
              </div>
            {:else}
              <p class="settings-hint">No source change yet. {repairFinding.repair.editable ? 'Enter a replacement to preview the exact edit.' : ''}</p>
            {/if}
          </section>
          <p class="settings-hint">
            Nothing is applied until you choose <strong>Apply fix</strong>. It becomes one undoable edit;
            Cancel or Escape leaves the source unchanged. A heuristic repair still needs your judgment.
          </p>
        {/if}
        <div class="confirm-actions">
          <button type="button" class="button" onclick={() => repairDialog?.close()}>Cancel</button>
          <button type="submit" class="button button--primary" disabled={!repairChanged}>Apply fix</button>
        </div>
      </div>
    </form>
  </dialog>

  <dialog
    bind:this={designDialog}
    class="help-dialog settings-dialog design-dialog"
    aria-labelledby="design-heading"
    aria-describedby="design-description"
    onclose={handleDesignClosed}
    onclick={handleDesignBackdrop}
  >
    <form class="help-form" onsubmit={saveDeckDesign}>
      <header class="help-header">
        <h2 id="design-heading">Deck design</h2>
        <button type="button" class="button" onclick={() => designDialog?.close()}>Cancel</button>
      </header>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="design-description">
          Choose Marp front matter for the theme, slide size and slide numbers. Nothing changes
          until you apply the previewed source edit; Apply is one undoable edit and preserves
          unknown YAML, comments and deck content.
        </p>
        {#if designError}
          <div class="metadata-error" role="alert"><p>{designError}</p></div>
        {/if}
        <fieldset class="settings-group">
          <legend>Marp design directives</legend>
          <div class="settings-field">
            <label for="design-theme">Theme</label>
            <select id="design-theme" bind:value={designTheme} onchange={(event) => handleDesignThemeChange((event.currentTarget as HTMLSelectElement).value)}>
              {#each designThemes as theme (theme.name)}
                <option value={theme.name}>{theme.name}{theme.origin === 'local' ? ' (local)' : ''}</option>
              {/each}
            </select>
            <p class="settings-hint">Theme names come from the Marp renderer. Local themes are marked; unknown author-specified names are shown so they are not lost.</p>
          </div>
          <div class="settings-field">
            <label for="design-size">Slide size</label>
            <select id="design-size" bind:value={designSize} onchange={(event) => handleDesignSizeChange((event.currentTarget as HTMLSelectElement).value)}>
              <option value="">Theme default</option>
              {#each designSizeOptions as size (size.value)}
                <option value={size.value}>{size.label}</option>
              {/each}
            </select>
            <p class="settings-hint">Sizes are the presets declared by the selected Marp theme. The fixed slide aspect ratio is preserved.</p>
          </div>
          <div class="settings-field">
            <label for="design-paginate">Slide numbers</label>
            <select id="design-paginate" bind:value={designPagination} onchange={(event) => handleDesignPaginationChange((event.currentTarget as HTMLSelectElement).value)}>
              <option value="inherit">Theme default</option>
              <option value="on">Show slide numbers</option>
              <option value="off">Hide slide numbers</option>
            </select>
            <p class="settings-hint">Writes the Marp <code>paginate</code> directive only when you choose an explicit value.</p>
          </div>
        </fieldset>
        <fieldset class="settings-group local-theme-manager" aria-busy={themeImportBusy}>
          <legend>Local themes</legend>
          <p class="settings-hint" id="local-theme-hint">
            Register a self-contained Marp theme CSS file. Saved themes are revalidated when the
            page reloads; if browser storage is unavailable or full, a theme lasts for this session
            only. Remote resources, local asset files and unsafe CSS are rejected.
          </p>
          {#if localThemeStorageWarning}
            <div class="metadata-error" role="note"><p>{localThemeStorageWarning}</p></div>
          {/if}
          <div class="settings-field">
            <label for="local-theme-file">Import theme CSS (.css)</label>
            <input
              id="local-theme-file"
              type="file"
              accept=".css,text/css"
              bind:this={themeImportInput}
              onchange={handleLocalThemeChange}
              aria-invalid={themeImportError ? 'true' : undefined}
              aria-describedby={themeImportError
                ? 'local-theme-hint local-theme-file-hint local-theme-import-error'
                : 'local-theme-hint local-theme-file-hint'}
            />
            <p class="settings-hint" id="local-theme-file-hint">
              The CSS must declare <code>@theme name</code>. Standard <code>@import "default"</code>
              or another registered local theme is supported. Files over 128 KiB are rejected.
            </p>
          </div>
          <p class="settings-hint" id="local-theme-status" role="status">{themeNotice}</p>
          {#if themeImportError}
            <div id="local-theme-import-error" class="metadata-error" role="alert">
              <p>{themeImportError}</p>
            </div>
          {/if}
          {#if themeListError}
            <div class="metadata-error" role="alert"><p>{themeListError}</p></div>
          {/if}
          {#if localThemes.length > 0}
            <ul class="local-theme-list" aria-label="Registered local themes">
              {#each localThemes as localTheme (localTheme.name)}
                <li class="local-theme-item">
                  <h3>{localTheme.name}</h3>
                  <p class="settings-hint">
                    {localTheme.width > 0 && localTheme.height > 0
                      ? `${localTheme.width} × ${localTheme.height}px`
                      : 'Dimensions come from CSS'}
                    {#if localTheme.sizes.length}
                      · Sizes: {localTheme.sizes.map(size => size.name).join(', ')}
                    {/if}
                  </p>
                  <p class="settings-hint">
                    Author: {localTheme.author ?? 'not declared'}. License: {localTheme.license ?? 'not declared'}.
                    {#if localTheme.imports.length} Imports: {localTheme.imports.join(', ')}.{/if}
                  </p>
                  {#if localTheme.warnings.length > 0}
                    <ul class="local-theme-warnings" aria-label={`Provenance warnings for ${localTheme.name}`}>
                      {#each localTheme.warnings as warning (warning)}
                        <li>{warning}</li>
                      {/each}
                    </ul>
                  {/if}
                  <div class="local-theme-actions">
                    <button
                      type="button"
                      class="button button--small"
                      aria-label={`Save CSS for local theme ${localTheme.name}`}
                      onclick={() => exportLocalTheme(localTheme)}
                      disabled={themeImportBusy}
                    >
                      Save CSS
                    </button>
                    <button
                      type="button"
                      class="button button--small"
                      data-local-theme-remove
                      aria-label={`Remove local theme ${localTheme.name}`}
                      onclick={() => void handleRemoveLocalTheme(localTheme.name)}
                      disabled={themeImportBusy}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="settings-hint">No local themes are registered in this session.</p>
          {/if}
        </fieldset>
        <section class="design-preview" aria-labelledby="design-preview-heading">
          <h3 id="design-preview-heading">Source change preview</h3>
          {#if designChanged}
            <p class="settings-hint">Changed front-matter lines only; the deck body stays unchanged.</p>
            <div class="migration-diff design-diff" role="group" aria-label="Line diff between the current source and proposed design">
              <pre>{#each designDiff as line, lineIndex (lineIndex)}<span class="migration-diff-line migration-diff-line--{line.kind}">{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}{line.text}</span>{/each}</pre>
            </div>
          {:else}
            <p class="settings-hint">No front-matter change yet. Choose a different option to preview the exact source change.</p>
          {/if}
        </section>
        <p class="settings-hint">
          Custom <code>style</code> CSS and unknown directives are kept. Themes and CSS render inside
          the sandbox; only use CSS you trust. Inline global directives later in the source can
          override front matter.
        </p>
        <div class="confirm-actions">
          <button type="button" class="button" onclick={() => designDialog?.close()}>Cancel</button>
          <button type="submit" class="button button--primary" disabled={!designChanged}>Apply design</button>
        </div>
      </div>
    </form>
  </dialog>

  <dialog
    bind:this={legacyDialog}
    class="help-dialog migration-dialog"
    aria-labelledby="legacy-heading"
    aria-describedby="legacy-description"
    onclose={handleLegacyClosed}
    onclick={handleLegacyBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="legacy-heading">Review legacy deck conversion</h2>
        <button type="button" class="button" onclick={() => legacyDialog?.close()}>Close</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="legacy-description">
          Preview only. Nothing in the editor changes until you choose Apply converted deck.
          The original file is untouched; applying replaces the current draft and keeps a
          recovery copy of the previous draft.
        </p>
        <p class="migration-summary">
          <strong>{legacyFileName}</strong>
          {#if legacyStats}
            <span>
              · {legacyStats.directives} legacy blocks · {legacyStats.supportSections} support
              sections · {legacyStats.revealMarkers} reveal markers · {legacyStats.generatedSlides}
              generated slides
            </span>
          {/if}
        </p>

        {#if legacyAfter === legacyBefore}
          <p class="migration-unchanged">No legacy syntax was detected. This is already a Marp-native deck, so the source is unchanged.</p>
        {/if}

        {#if legacyWarnings.length > 0}
          <h3>Warnings and changes</h3>
          <ul class="migration-warnings">
            {#each legacyWarnings as warning, warningIndex (warningIndex)}
              <li data-kind={warning.kind}>
                <span class="migration-kind">{migrationKindLabel(warning.kind)}</span>
                {warning.message}
                {#if warning.count && warning.count > 1}<span class="migration-count">({warning.count} occurrences)</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}

        <h3>Line diff</h3>
        <p class="settings-hint">
          A line starting with + is added and a line starting with − is removed. Unchanged lines
          begin with two spaces.
        </p>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="migration-diff"
          role="group"
          aria-label="Line diff between the original legacy deck and the converted Marp Markdown"
          tabindex="0"
        >
          <pre>{#each legacyDiff as line, lineIndex (lineIndex)}<span class="migration-diff-line migration-diff-line--{line.kind}">{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}{line.text}</span>{/each}</pre>
        </div>

        <div class="confirm-actions">
          {#if legacyAfter !== legacyBefore}
            <button type="button" class="button" onclick={downloadLegacyConversion}>Export converted Markdown</button>
            <button type="button" class="button button--primary" onclick={applyLegacyConversion} disabled={legacyBusy}>
              {legacyBusy ? 'Applying…' : 'Apply converted deck'}
            </button>
          {/if}
        </div>
      </div>
    </div>
  </dialog>

  <dialog
    bind:this={handoutDialog}
    class="help-dialog settings-dialog handout-dialog"
    aria-labelledby="handout-heading"
    aria-describedby="handout-description"
    onclose={handleHandoutClosed}
    onclick={handleHandoutBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="handout-heading" tabindex="-1">Handout and speaker notes</h2>
        <button type="button" class="button" onclick={() => handoutDialog?.close()}>Close</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="handout-description">
          Build a text-oriented handout from the current snapshot. Slide content is always included.
          Nothing from the speaker material is included unless you select it below.
        </p>
        <fieldset class="settings-group">
          <legend>Optional speaker material</legend>
          <div class="settings-checkbox">
            <input id="handout-notes" type="checkbox" bind:checked={handoutNotes} />
            <label for="handout-notes">Include speaker notes</label>
          </div>
          <div class="settings-checkbox">
            <input id="handout-resources" type="checkbox" bind:checked={handoutResources} />
            <label for="handout-resources">Include references and resources</label>
          </div>
          <div class="settings-checkbox">
            <input id="handout-script" type="checkbox" bind:checked={handoutScript} />
            <label for="handout-script">Include presentation script</label>
          </div>
        </fieldset>
        <p class="settings-hint">
          The handout preview has a Print or save as PDF button. The text handout is not a collection
          of slide screenshots; check complex diagrams and external links in the printed context.
        </p>
        <fieldset class="settings-group">
          <legend>Offline ZIP bundle</legend>
          <p class="settings-hint" id="handout-bundle-hint">
            The bundle contains the public source Markdown, audience HTML, public handout and a manifest.
            With a speaker option selected above it adds speaker-only files under speaker/ and labels them in the manifest.
            Choose local assets below to explicitly include them under assets/; remote URLs are reported, never fetched.
          </p>
          <div class="settings-field">
            <label for="handout-bundle-assets">Local assets to include (optional)</label>
            <input id="handout-bundle-assets" type="file" multiple accept="image/*,video/*,audio/*,font/*,text/css" aria-describedby="handout-bundle-hint" onchange={handleBundleAssetsChange} bind:this={bundleAssetsInput} />
            {#if bundleAssetFiles.length > 0}
              <p class="settings-hint">Selected: {bundleAssetFiles.map(file => file.name).join(', ')}</p>
            {/if}
          </div>
          <button type="button" class="button" onclick={() => void downloadBundle()} disabled={handoutBusy}>
            {handoutBusy ? 'Working…' : 'Save offline bundle (.zip)'}
          </button>
        </fieldset>

        <fieldset class="settings-group">
          <legend>Print layout</legend>
          <div class="settings-checkbox">
            <input id="handout-layout-one-up" type="radio" name="handout-layout" value="one-up" bind:group={handoutLayout} />
            <label for="handout-layout-one-up">One slide per page</label>
          </div>
          <div class="settings-checkbox">
            <input id="handout-layout-four-up" type="radio" name="handout-layout" value="four-up" bind:group={handoutLayout} />
            <label for="handout-layout-four-up">Four slides per page (2 × 2)</label>
          </div>
        </fieldset>
        {#if handoutError}
          <p class="global-error" role="alert">{handoutError}</p>
        {/if}
        <div class="confirm-actions">
          <button type="button" class="button button--primary" onclick={openHandoutPreview} disabled={handoutBusy}>
            {handoutBusy ? 'Working…' : 'Open handout preview'}
          </button>
          <button type="button" class="button" onclick={() => void downloadHandoutHTML()} disabled={handoutBusy}>Save handout HTML</button>
          <button type="button" class="button" onclick={() => void downloadSpeakerNotes()} disabled={handoutBusy}>Export speaker notes (.md)</button>
        </div>
      </div>
    </div>
  </dialog>

  <dialog
    bind:this={projectDialog}
    class="help-dialog settings-dialog project-dialog"
    aria-labelledby="project-heading"
    aria-describedby="project-description project-privacy"
    onclose={handleProjectClosed}
    onclick={handleProjectBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="project-heading" tabindex="-1">Authoring project archive</h2>
        <button type="button" class="button" onclick={() => projectDialog?.close()}>Close</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="project-description">
          Save an editable project folder as a ZIP for Marp for VS Code, Marp CLI or another editor.
          This is distinct from the public audience bundle.
        </p>
        <p id="project-privacy" class="settings-hint project-privacy">
          This archive contains the exact Markdown source, including speaker notes, resources, scripts and private or unlabelled comments.
          For public sharing, use <strong>Handout and notes… → Offline ZIP bundle</strong> without speaker material selected.
        </p>
        <fieldset class="settings-group">
          <legend>Exact source and local themes</legend>
          <p class="settings-hint">
            <code>deck.md</code> is copied byte-for-byte and is not rebased or rewritten. If the deck uses a local theme registered in this browser,
            that theme and its local imports are written under <code>themes/</code>; built-in themes are not copied.
          </p>
        </fieldset>
        <fieldset class="settings-group">
          <legend>Local assets</legend>
          <p class="settings-hint" id="project-assets-hint">
            Select image, font, audio or video assets used by the deck. A selected basename is placed at its referenced relative path when that path is
            unambiguous; unreferenced files go under <code>assets/</code>. Markdown is never rewritten. Limits: 100 files, 5 MB per file, 20 MB total.
          </p>
          {#if projectStoredAssets.length > 0}
            <p class="settings-hint" id="project-stored-assets">
              {projectStoredAssets.length} stored project {projectStoredAssets.length === 1 ? 'asset' : 'assets'} from the current browser project
              will be included automatically.
            </p>
          {/if}
          <div class="settings-field">
            <label for="project-assets">Local assets to include (optional)</label>
            <input
              id="project-assets"
              type="file"
              multiple
              accept="image/*,video/*,audio/*,font/*"
              aria-describedby={projectStoredAssets.length > 0 ? 'project-assets-hint project-stored-assets' : 'project-assets-hint'}
              onchange={handleProjectAssetsChange}
              bind:this={projectAssetsInput}
            />
            {#if projectAssetFiles.length > 0}
              <p class="settings-hint">Selected: {projectAssetFiles.map(file => file.name).join(', ')}</p>
            {/if}
          </div>
        </fieldset>
        <div class="settings-checkbox">
          <input
            id="project-consent"
            type="checkbox"
            bind:checked={projectConsent}
            aria-describedby="project-privacy"
          />
          <label for="project-consent">I understand this authoring project includes exact private source and notes.</label>
        </div>
        {#if projectError}
          <p class="global-error" role="alert">{projectError}</p>
        {/if}
        <p class="settings-hint" role="status" aria-live="polite">{projectNotice}</p>
        <div class="confirm-actions">
          <button
            type="button"
            class="button button--primary"
            onclick={() => void downloadProject()}
            disabled={projectBusy || !projectConsent}
          >
            {projectBusy ? 'Preparing authoring project…' : 'Save authoring project (.zip)'}
          </button>
        </div>
      </div>
    </div>
  </dialog>

  <dialog
    bind:this={projectImportDialog}
    class="help-dialog migration-dialog"
    aria-labelledby="project-import-heading"
    aria-describedby="project-import-description"
    onclose={handleProjectImportClosed}
    onclick={handleProjectImportBackdrop}
  >
    <div class="help-form">
      <header class="help-header">
        <h2 id="project-import-heading" tabindex="-1">Review authoring project import</h2>
        <button type="button" class="button" onclick={() => projectImportDialog?.close()}>Close</button>
      </header>
      <!-- A scrollable dialog body is a keyboard-reachable scroll region. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="help-body" tabindex="0">
        <p id="project-import-description">
          Preview only. Nothing changes until you choose Apply imported project. Applying replaces the current draft,
          keeps a recovery copy and registers any local themes from the archive. The archive on disk is untouched.
        </p>
        {#if projectImportSummary}
          <p class="migration-summary">
            <strong>{projectImportSummary.fileName}</strong>
            · <code>{projectImportSummary.deckPath}</code>
            · {projectImportSummary.lineCount} lines · {projectImportSummary.bytes} bytes
          </p>
          <p class="migration-unchanged">
            Exact Markdown will be applied unchanged. Local themes are registered and archive assets are stored in this browser
            for the current project; the Markdown source is not rewritten.
          </p>

          <h3>Local themes</h3>
          {#if projectImportSummary.themes.length === 0}
            <p class="settings-hint">No local theme CSS in the archive. Built-in Marp themes remain available.</p>
          {:else}
            <ul class="migration-warnings">
              {#each projectImportSummary.themes as theme (theme.path)}
                <li><code>{theme.path}</code>{theme.name ? ` — ${theme.name}` : ' — no @theme name found'} ({theme.bytes} bytes)</li>
              {/each}
            </ul>
          {/if}

          <h3>Archive assets</h3>
          {#if projectImportSummary.assets.length === 0}
            <p class="settings-hint">No project assets in the archive.</p>
          {:else}
            <ul class="migration-warnings">
              {#each projectImportSummary.assets as asset (asset.path)}
                <li><code>{asset.path}</code> — {asset.mimeType}, {asset.bytes} bytes</li>
              {/each}
            </ul>
          {/if}

          {#if projectImportSummary.warnings.length > 0}
            <h3>Warnings</h3>
            <ul class="migration-warnings">
              {#each projectImportSummary.warnings as warning, warningIndex (warningIndex)}
                <li>{warning}</li>
              {/each}
            </ul>
          {/if}

          <h3>Source preview</h3>
          <p class="settings-hint">The first part of the archived Markdown. It may contain private speaker notes.</p>
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <div class="migration-diff" role="group" aria-label="Preview of archived Markdown source" tabindex="0">
            <pre>{projectImportSummary.sourcePreview}</pre>
          </div>
        {/if}
        {#if projectImportError}
          <p class="global-error" role="alert">{projectImportError}</p>
        {/if}
        <div class="confirm-actions">
          <button
            type="button"
            class="button button--primary"
            onclick={() => void applyProjectImport()}
            disabled={projectImportBusy || !projectImportSummary}
          >
            {projectImportBusy ? 'Importing project…' : 'Apply imported project'}
          </button>
        </div>
      </div>
    </div>
  </dialog>
</div>

<style lang="css">
  .skip-link {
    position: absolute;
    inset-inline-start: 0.5rem;
    top: -5rem;
    z-index: 100;
    padding: 0.6rem 0.85rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface);
    color: var(--text);
    font-weight: 600;
  }

  .skip-link:focus {
    top: 0.5rem;
  }

  .app-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    min-height: 0;
    overflow: hidden;
    background-color: var(--app-background);
    color: var(--text);
  }

  .app-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
    padding: 0.65rem 1rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--surface);
    flex-shrink: 0;
  }

  .app-brand {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .app-eyebrow {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .app-brand h1 {
    margin: 0;
    font-size: 1.35rem;
    line-height: 1.15;
  }

  .deck-summary {
    flex: 1 1 11rem;
    min-width: 0;
    padding-inline-start: 0.9rem;
    border-inline-start: 1px solid var(--border);
  }

  .deck-title {
    margin: 0;
    font-weight: 600;
    line-height: 1.35;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .deck-status-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.6rem;
  }

  .deck-status {
    margin: 0.1rem 0 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .deck-status-line .deck-status {
    flex: 1 1 auto;
  }

  .save-now {
    flex: 0 0 auto;
  }

  .header-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
    margin-inline-start: auto;
  }

  .presentation-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .review-entry {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: start;
    max-width: min(24rem, 100%);
    padding-block: 0.3rem;
    line-height: 1.2;
    white-space: normal;
  }

  .review-entry-label {
    font-weight: 700;
  }

  .review-entry-summary {
    color: var(--text-muted);
    font-size: 0.72rem;
    font-weight: 500;
  }

  .field-inline {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .field-inline label {
    color: var(--text-muted);
    font-size: 0.82rem;
    white-space: nowrap;
  }

  select {
    min-height: 2.75rem;
    max-width: 100%;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
  }

  .advanced {
    position: relative;
  }

  .advanced > summary {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 2.75rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface);
    color: var(--text);
    font-size: 0.9rem;
    cursor: pointer;
    list-style: none;
  }

  .advanced > summary::-webkit-details-marker {
    display: none;
  }

  .advanced > summary::after {
    content: '▾';
    font-size: 0.75rem;
  }

  .advanced[open] > summary::after {
    content: '▴';
  }

  .advanced > summary:hover {
    background-color: var(--surface-hover);
  }

  .advanced-panel {
    position: absolute;
    inset-inline-end: 0;
    top: calc(100% + 0.35rem);
    z-index: 20;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    width: min(20rem, calc(100vw - 2rem));
    padding: 0.85rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.45rem;
    background-color: var(--surface);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  }

  .advanced-field {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.15rem 0.5rem;
    align-items: center;
  }

  .advanced-field label {
    font-weight: 600;
  }

  .advanced-field output {
    font-variant-numeric: tabular-nums;
  }

  .advanced-field input[type='range'] {
    grid-column: 1 / -1;
    width: 100%;
    min-height: 2.75rem;
    accent-color: var(--accent);
  }

  .advanced-panel p {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .pane-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--surface-subtle);
    flex-shrink: 0;
  }

  .pane-tab {
    flex: 1 1 5rem;
    min-height: 2.75rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid transparent;
    border-radius: 0.35rem;
    background-color: transparent;
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .pane-tab:hover {
    background-color: var(--surface-hover);
  }

  .pane-tab[aria-selected='true'] {
    border-color: var(--accent);
    background-color: var(--accent-soft);
  }

  .global-error {
    margin: 0;
    padding: 0.55rem 1rem;
    border-bottom: 1px solid currentColor;
    background-color: var(--danger-soft);
    color: var(--danger-text);
  }

  .workspace {
    display: grid;
    grid-template-columns: minmax(0, var(--editor-fr)) 0.9rem minmax(0, var(--preview-fr));
    flex: 1;
    min-width: 0;
    min-height: 0;
    background-color: var(--app-background);
  }

  .workspace[data-support-open='true'] {
    grid-template-columns:
      minmax(0, var(--editor-fr))
      0.9rem
      minmax(0, var(--preview-fr))
      minmax(15rem, 20rem);
  }

  .workspace.is-resizing {
    cursor: col-resize;
    user-select: none;
  }

  .workspace-pane {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .workspace-pane--editor,
  .workspace-pane--preview {
    background-color: var(--surface);
  }

  .workspace-pane--support {
    display: flex;
    flex-direction: column;
    border-inline-start: 1px solid var(--border);
    background-color: var(--surface-subtle);
  }

  .workspace-resizer {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    border: 0;
    background-color: var(--app-background);
    cursor: col-resize;
    touch-action: none;
  }

  .workspace-resizer::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline: -1rem;
  }

  .workspace-resizer::after {
    content: '';
    width: 3px;
    height: 3rem;
    border-radius: 999px;
    background-color: var(--border-strong);
  }

  .workspace-resizer:hover,
  .workspace.is-resizing .workspace-resizer {
    background-color: var(--surface-hover);
  }

  .workspace-resizer:hover::after,
  .workspace.is-resizing .workspace-resizer::after {
    background-color: var(--accent);
  }

  .preview-placeholder {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 1rem;
  }

  .preview-placeholder h2 {
    margin: 0;
    font-size: 1.05rem;
  }

  .preview-placeholder p {
    margin: 0;
    color: var(--text-muted);
  }

  .help-dialog {
    width: min(42rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 0.6rem;
    background-color: var(--surface);
    color: var(--text);
  }

  .help-dialog::backdrop {
    background-color: rgba(8, 16, 25, 0.58);
  }

  .help-form {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 2rem);
    margin: 0;
  }

  .help-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.9rem 1rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--surface-subtle);
  }

  .help-header h2 {
    margin: 0;
    font-size: 1.15rem;
  }

  .help-body {
    overflow: auto;
    padding: 0.5rem 1rem 1rem;
    line-height: 1.55;
  }

  .help-body h3 {
    margin: 1rem 0 0.35rem;
    font-size: 1rem;
  }

  .help-example {
    margin: 0.5rem 0 0;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 0.3rem;
    background-color: var(--surface-subtle);
    font-size: 0.82rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .help-body p,
  .help-body ul {
    margin: 0.35rem 0 0;
  }

  .help-body ul {
    padding-inline-start: 1.25rem;
  }

  kbd {
    padding: 0.05rem 0.3rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.2rem;
    background-color: var(--surface-subtle);
    font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
    font-size: 0.85em;
  }

  .draft-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 1rem;
    padding: 0.6rem 1rem;
    border-bottom: 1px solid var(--border);
    background-color: var(--accent-soft);
    color: var(--text);
    flex-shrink: 0;
  }

  .draft-banner p {
    flex: 1 1 22rem;
    margin: 0;
    line-height: 1.45;
  }

  .draft-banner--error {
    border-bottom-color: var(--danger-text);
    background-color: var(--danger-soft);
    color: var(--danger-text);
  }

  .draft-banner__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .advanced-panel {
    max-height: calc(100dvh - 6rem);
    overflow-y: auto;
  }

  .advanced-panel .button {
    width: 100%;
  }

  .menu-note {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .menu-item {
    display: block;
    width: 100%;
    min-height: 2.75rem;
    padding: 0.45rem 0.6rem;
    border: 1px solid transparent;
    border-radius: 0.35rem;
    background-color: transparent;
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    text-align: start;
    cursor: pointer;
  }

  .menu-item:hover:not(:disabled) {
    background-color: var(--surface-hover);
  }

  .menu-item:disabled {
    color: var(--text-muted);
    cursor: not-allowed;
  }

  .menu-divider {
    width: 100%;
    margin: 0.2rem 0;
    border: 0;
    border-top: 1px solid var(--border);
  }

  .settings-dialog {
    width: min(44rem, calc(100vw - 2rem));
  }

  .settings-group {
    min-width: 0;
    margin: 0.85rem 0 0;
    padding: 0.65rem 0.85rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 0.45rem;
  }

  .settings-group legend {
    padding: 0 0.35rem;
    font-weight: 700;
  }

  .settings-field {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-top: 0.7rem;
  }

  .settings-field label,
  .settings-checkbox label {
    font-weight: 600;
  }

  .settings-field input,
  .settings-field select,
  .settings-field textarea {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.4rem 0.55rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.3rem;
    background-color: var(--surface);
    color: var(--text);
    font: inherit;
  }

  .settings-field textarea {
    min-height: 4.5rem;
    resize: vertical;
  }

  .help-body .settings-hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .help-body .project-privacy {
    margin-top: 0.75rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface-subtle);
    color: var(--text);
    font-size: 0.85rem;
  }

  .settings-checkbox {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: start;
    gap: 0.1rem 0.5rem;
    margin-top: 0.8rem;
  }

  .settings-checkbox input {
    width: 1.15rem;
    height: 1.15rem;
    margin-top: 0.2rem;
    accent-color: var(--accent);
  }

  .settings-checkbox .settings-hint {
    grid-column: 2;
  }

  .metadata-error {
    margin-top: 0.65rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--danger-text);
    border-radius: 0.35rem;
    background-color: var(--danger-soft);
    color: var(--danger-text);
  }

  .help-body .metadata-error p {
    margin: 0;
  }

  .metadata-error a {
    color: inherit;
    font-weight: 600;
  }

  .design-dialog,
  .layout-dialog,
  .repair-dialog {
    width: min(54rem, calc(100vw - 2rem));
  }

  .layout-warnings {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    margin: 0.65rem 0 0;
    padding: 0;
    list-style: none;
  }

  .layout-warnings li {
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 0.35rem;
    background-color: var(--surface-subtle);
  }

  .layout-warnings h3 {
    margin: 0;
    font-size: 0.95rem;
  }

  .layout-warnings p {
    margin: 0.3rem 0 0;
  }

  .layout-warnings .button {
    margin-top: 0.45rem;
  }

  .design-preview {
    margin-top: 0.9rem;
  }

  .local-theme-list,
  .asset-set-list {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin: 0.65rem 0 0;
    padding: 0;
    list-style: none;
  }

  .local-theme-item,
  .asset-set-item {
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 0.35rem;
    background-color: var(--surface-subtle);
  }

  .local-theme-item h3,
  .asset-set-item h3 {
    margin: 0;
    font-size: 0.95rem;
    overflow-wrap: anywhere;
  }

  .local-theme-item .settings-hint,
  .asset-set-item .settings-hint {
    margin-top: 0.25rem;
  }

  .local-theme-item .button,
  .asset-set-item .button {
    margin-top: 0;
  }

  .asset-manager-toolbar {
    margin-top: 0.6rem;
  }

  .asset-set-actions {
    margin-top: 0.5rem;
  }

  .local-theme-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.45rem;
  }

  .local-theme-warnings {
    margin: 0.4rem 0 0;
    padding-left: 1.2rem;
    color: var(--text-muted);
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .local-theme-manager .metadata-error {
    margin-top: 0.55rem;
  }

  .repair-context {
    margin: 0.55rem 0 0.25rem;
  }

  .repair-preview {
    margin-top: 0.8rem;
  }

  .repair-preview h3 {
    margin: 0 0 0.35rem;
    font-size: 0.95rem;
  }

  .design-preview h3 {
    margin: 0 0 0.35rem;
    font-size: 0.95rem;
  }

  .migration-dialog {
    width: min(60rem, calc(100vw - 2rem));
  }

  .migration-summary {
    color: var(--text-muted);
    font-size: 0.85rem;
  }

  .migration-unchanged {
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 0.35rem;
    background-color: var(--surface-subtle);
  }

  .migration-warnings {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin: 0.5rem 0 0;
    padding: 0 !important;
    list-style: none;
  }

  .migration-warnings li {
    padding: 0.45rem 0.6rem;
    border-inline-start: 4px solid var(--border-strong);
    border-radius: 0.25rem;
    background-color: var(--surface-subtle);
  }

  .migration-warnings li[data-kind='lossy'] {
    border-inline-start-color: var(--accent);
  }

  .migration-warnings li[data-kind='unsupported'] {
    border-inline-start-color: var(--danger-text);
  }

  .migration-kind {
    display: inline-block;
    margin-inline-end: 0.4rem;
    font-weight: 700;
  }

  .migration-count {
    margin-inline-start: 0.25rem;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .migration-diff {
    max-height: 20rem;
    overflow: auto;
    border: 1px solid var(--border-strong);
    border-radius: 0.35rem;
    background-color: var(--surface-subtle);
  }

  .migration-diff pre {
    min-width: max-content;
    margin: 0;
    padding: 0.45rem 0.6rem;
    font-size: 0.8rem;
    line-height: 1.5;
    white-space: pre;
  }

  .migration-diff-line {
    display: block;
  }

  .migration-diff-line--added {
    background-color: var(--accent-soft);
  }

  .migration-diff-line--removed {
    background-color: var(--danger-soft);
    color: var(--danger-text);
  }

  .confirm-dialog {
    width: min(34rem, calc(100vw - 2rem));
  }

  .confirm-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .confirm-error {
    color: var(--danger-text);
    font-weight: 600;
  }

  @media (max-width: 48rem) {
    .app-header {
      gap: 0.45rem 0.75rem;
      padding: 0.6rem 0.75rem;
    }

    .app-eyebrow {
      display: none;
    }

    .app-brand h1 {
      font-size: 1.15rem;
    }

    .deck-summary {
      flex-basis: 100%;
      order: 3;
      padding-inline-start: 0;
      border-inline-start: 0;
    }

    .header-actions {
      flex: 1 1 100%;
      justify-content: flex-start;
      margin-inline-start: 0;
    }

    .advanced-panel {
      position: static;
      width: 100%;
      margin-top: 0.35rem;
      box-shadow: none;
    }

    .workspace {
      display: flex;
      flex-direction: column;
    }

    .workspace[data-support-open='true'] {
      display: flex;
    }

    .workspace-pane {
      flex: 1;
      min-height: 0;
    }

    .workspace-resizer {
      display: none;
    }

    .workspace-pane--support {
      border-inline-start: 0;
    }
  }

  @media (forced-colors: active) {
    .advanced-panel,
    .help-dialog {
      border-color: CanvasText;
    }

    .app-header,
    .pane-tabs,
    .workspace-pane--support {
      border-color: CanvasText;
    }

    .workspace-resizer::after {
      background-color: CanvasText;
    }
  }
</style>
