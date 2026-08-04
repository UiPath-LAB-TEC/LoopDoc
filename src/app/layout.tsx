import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LoopDoc Validation - HITL Document Review',
  description: 'Human-in-the-loop interface for intelligent document processing',
  icons: { icon: './favicon.svg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full overflow-hidden">{children}</body>
    </html>
  );
}
