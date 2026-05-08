'use client';

import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { publicAssetUrl } from '@/lib/uipath/publicAssets';

interface Props {
  url: string;
  page: number; // 0-based
  scale: number;
  onPageSize?: (size: { width: number; height: number }) => void;
}

let pdfLib: typeof import('pdfjs-dist') | null = null;

async function getPdfLib() {
  if (pdfLib) return pdfLib;
  pdfLib = await import('pdfjs-dist');
  pdfLib.GlobalWorkerOptions.workerSrc = publicAssetUrl('/pdf.worker.min.mjs');
  return pdfLib;
}

export default function PdfPageCanvas({ url, page, scale, onPageSize }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState(false);

  // Load the PDF document when url changes
  useEffect(() => {
    let cancelled = false;
    setError(false);
    setPdfDoc(null);

    getPdfLib()
      .then((lib) => lib.getDocument(url).promise)
      .then((doc) => { if (!cancelled) setPdfDoc(doc); })
      .catch(() => { if (!cancelled) setError(true); });

    return () => { cancelled = true; };
  }, [url]);

  // Render the requested page whenever pdfDoc, page, or scale changes
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null;

    const pageNum = page + 1; // pdfjs is 1-based
    pdfDoc.getPage(pageNum).then((pdfPage) => {
      if (cancelled || !canvasRef.current) return;

      const viewport = pdfPage.getViewport({ scale: 1 });
      onPageSize?.({ width: viewport.width, height: viewport.height });

      const renderScale = Math.max(0.1, scale);
      const scaled = pdfPage.getViewport({ scale: renderScale });
      const pixelRatio = window.devicePixelRatio || 1;

      const canvas = canvasRef.current;
      canvas.width = Math.floor(scaled.width * pixelRatio);
      canvas.height = Math.floor(scaled.height * pixelRatio);
      canvas.style.width = `${scaled.width}px`;
      canvas.style.height = `${scaled.height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      renderTask = pdfPage.render({ canvasContext: ctx, viewport: scaled });
      renderTask.promise.catch(() => {});
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfDoc, onPageSize, page, scale]);

  if (error) {
    return (
      <div className="flex w-full items-center justify-center py-16 text-sm text-[var(--workspace-text-muted)]">
        Failed to load PDF
      </div>
    );
  }

  if (!pdfDoc) {
    return (
      <div className="flex w-full items-center justify-center py-16 text-sm text-[var(--workspace-text-muted)]">
        Loading PDF…
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="block select-none rounded-[calc(var(--workspace-radius-md)-2px)] shadow-[var(--workspace-shadow)]"
    />
  );
}
