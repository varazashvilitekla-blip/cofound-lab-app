import { MAX_CV_CHARS } from '../../shared/profile-schema'

/**
 * Extracts text from a CV PDF in the browser with pdfjs. The file never leaves
 * the device; only the extracted text is sent to the assistant.
 */
export async function extractPdfText(file: File): Promise<string> {
  if (file.type && file.type !== 'application/pdf') throw new Error('not_pdf')
  if (file.size > 10 * 1024 * 1024) throw new Error('pdf_too_large')

  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default

  const buffer = await file.arrayBuffer()
  const document = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise

  let text = ''
  const pages = Math.min(document.numPages, 10)
  for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const line = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (line) text += `${line}\n`
    if (text.length >= MAX_CV_CHARS) break
  }

  await document.destroy()
  return text.trim().slice(0, MAX_CV_CHARS)
}
