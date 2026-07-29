import type { RawOcrPage } from '@/lib/rawOcrText';

/** Props for the inert raw OCR text page presentation. */
interface RawOcrTextPageProps {
  /** OCR page content for the currently selected document page. */
  page: RawOcrPage;
}

/** Renders a raw OCR page as selectable, read-only text without interpreting its contents. */
export default function RawOcrTextPage({ page }: RawOcrTextPageProps) {
  if (page.text === null) {
    return (
      <div className="review-scroll h-full overflow-auto bg-[var(--workspace-canvas-bg)] p-[var(--workspace-panel-px)]">
        <p
          role="status"
          className="review-tone-warning inline-block rounded-[var(--workspace-radius-sm)] border px-2 py-1 text-xs"
        >
          OCR text is unavailable for page {page.page + 1}.
        </p>
      </div>
    );
  }

  return (
    <div className="review-scroll h-full overflow-auto bg-[var(--workspace-canvas-bg)] p-[var(--workspace-panel-px)]">
      <pre className="m-0 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-[var(--workspace-text)]">
        {page.text}
      </pre>
    </div>
  );
}
