/** One section of the privacy statement after the first, as its file in design/copy/privacy/ writes it. */
export interface Section {
  readonly heading: string;
  /** The section's id on the page, for the ones a page links to. */
  readonly id?: string;
  /** The paragraphs of the file's code block. */
  readonly paragraphs: readonly string[];
  /** Paragraphs after those on a test log's site only (design/copy/test-site.md, 隱私權說明). */
  readonly testLogParagraphs?: readonly string[];
  /** The words of the section that are links, and where they go. */
  readonly links?: Readonly<Record<string, string>>;
  /** The first sentence of each point is in bold, from the section's first point on. */
  readonly boldPoints?: boolean;
  /** This paragraph is in bold, and the first sentence of each point after it. */
  readonly boldFrom?: string;
}
