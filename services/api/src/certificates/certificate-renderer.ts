import { Injectable, Logger, NotImplementedException } from '@nestjs/common';

/**
 * Turning a certificate into a document, and why Chromium is not in this
 * image.
 *
 * The item asks for a Playwright PDF render service. Playwright with a
 * browser is roughly 400MB on top of a 449MB image, which would put one
 * image past the 500MB ECR allowance that S1-INF-08 was careful about and
 * two images past a gigabyte. It also puts a browser process in the same
 * container as the API, competing for the 512MB the Fargate task has, and a
 * Chromium that runs out of memory takes the request handler down with it.
 *
 * So the renderer is an interface with two implementations and one seam:
 *
 *   HtmlRenderer      always present, returns the document as HTML
 *   PlaywrightRenderer loaded only if `playwright` resolves at runtime
 *
 * The HTML is the real document either way - the same markup a browser
 * would print - so a school that wants paper today can print from the
 * browser it already has, and `?format=pdf` answers 501 with a sentence
 * saying why rather than pretending.
 *
 * The separate render container, with browsers baked in and a pool, is
 * genuinely a different deployable and is filed rather than smuggled in
 * here: it needs its own image, its own task definition and its own memory
 * budget, none of which belong in an API pull request.
 */

export interface RenderedDocument {
  contentType: string;
  body: Buffer;
  /** What a browser should call it when it saves it. */
  filename: string;
}

export interface CertificatePaper {
  number: string;
  typeName: string;
  schoolName: string;
  branchName: string;
  studentName: string;
  admissionNo: string;
  issuedOn: string;
  particulars: Record<string, unknown>;
  cancelled: boolean;
}

@Injectable()
export class CertificateRenderer {
  private readonly logger = new Logger(CertificateRenderer.name);

  /**
   * Cached, because resolving a missing module throws and it stays missing.
   *
   * `undefined` means not looked for yet and `null` means looked for and
   * absent - two different states, which is why this is not a boolean.
   */
  private playwright?: Playwright | null;

  html(paper: CertificatePaper): RenderedDocument {
    return {
      contentType: 'text/html; charset=utf-8',
      body: Buffer.from(template(paper), 'utf8'),
      filename: `${safeName(paper.number)}.html`,
    };
  }

  /**
   * A PDF, when a browser is available to make one.
   *
   * The import is dynamic and its absence is an ordinary outcome rather
   * than a crash: this image does not ship Chromium, and the endpoint says
   * so with a 501 rather than a stack trace.
   */
  async pdf(paper: CertificatePaper): Promise<RenderedDocument> {
    return this.htmlToPdf(
      template(paper),
      `${safeName(paper.number)}.pdf`,
      'This deployment renders certificates as HTML. PDF needs the render service, ' +
        'which runs Chromium in its own container - see S2-API-04 in the backlog.',
    );
  }

  /**
   * Any finished HTML document as a PDF, by the same seam (S2-PAY-09).
   *
   * Public so that the invoice a school hands a parent rides the same optional
   * Chromium as a certificate rather than growing a second copy of the loader,
   * the launch flags and the finally that closes the browser.
   */
  async htmlToPdf(html: string, filename: string, missing: string): Promise<RenderedDocument> {
    const playwright = await this.load();
    if (!playwright) throw new NotImplementedException(missing);

    const browser = await playwright.chromium.launch({ args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      const body = await page.pdf({ format: 'A4', printBackground: true });
      return { contentType: 'application/pdf', body, filename };
    } finally {
      // Always, including when pdf() throws. A leaked Chromium in a 512MB
      // task is the whole task, a few requests later.
      await browser.close();
    }
  }

  private async load(): Promise<Playwright | null> {
    if (this.playwright !== undefined) return this.playwright;

    try {
      // Built from a variable so the bundler and `pnpm deploy --prod` do
      // not treat this as a hard dependency to be installed.
      const name = 'playwright';
      this.playwright = (await import(/* webpackIgnore: true */ name)) as Playwright;
      this.logger.log('Playwright is present; certificates can render as PDF.');
    } catch {
      this.playwright = null;
      this.logger.log('No Playwright in this image; certificates render as HTML.');
    }
    return this.playwright;
  }
}

/**
 * Only what this file calls.
 *
 * Declared here rather than imported from @types/playwright, because the
 * package is deliberately absent from this image and a type import of
 * something that is not installed is a typecheck that fails on a clean
 * checkout.
 */
interface Playwright {
  chromium: {
    launch: (options?: { args?: string[] }) => Promise<Browser>;
  };
}

interface Browser {
  newPage: () => Promise<Page>;
  close: () => Promise<void>;
}

interface Page {
  setContent: (html: string, options?: { waitUntil?: string }) => Promise<void>;
  pdf: (options?: { format?: string; printBackground?: boolean }) => Promise<Buffer>;
}

/** A filename a browser will accept and a filesystem will keep. */
function safeName(number: string): string {
  return number.replace(/[^A-Za-z0-9._-]+/g, '-');
}

/**
 * The document itself.
 *
 * Inline styles and no external anything: it is printed by a browser that
 * may have no network, and a certificate that renders without its
 * stylesheet is a certificate that goes out looking wrong.
 */
function template(paper: CertificatePaper): string {
  const rows = Object.entries(paper.particulars)
    .map(
      ([key, value]) =>
        `<tr><th>${escape(humanise(key))}</th><td>${escape(stringify(value))}</td></tr>`,
    )
    .join('');

  /*
   * A cancelled certificate still renders, and says so across the page.
   *
   * It has to: somebody is holding the paper and needs to be able to match
   * it to a record. Refusing to render it would leave them with a document
   * and no way to check it.
   */
  const watermark = paper.cancelled
    ? '<div class="void">CANCELLED</div>'
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(paper.number)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #14181f; margin: 0; }
  .sheet { position: relative; padding: 8mm; border: 2px solid #14181f; }
  h1 { font-size: 20pt; margin: 0 0 2mm; text-align: center; letter-spacing: .04em; }
  .branch { text-align: center; font-size: 10pt; color: #4a5160; margin-bottom: 8mm; }
  h2 { font-size: 14pt; text-align: center; text-transform: uppercase;
       letter-spacing: .12em; margin: 0 0 8mm; }
  table { width: 100%; border-collapse: collapse; font-size: 11pt; }
  th { text-align: left; width: 40%; padding: 2mm 0; color: #4a5160; font-weight: normal; }
  td { padding: 2mm 0; }
  .foot { display: flex; justify-content: space-between; margin-top: 16mm; font-size: 10pt; }
  .number { font-family: 'Courier New', monospace; }
  .void { position: absolute; inset: 0; display: flex; align-items: center;
          justify-content: center; font-size: 48pt; color: rgba(192,55,44,.28);
          transform: rotate(-24deg); letter-spacing: .1em; pointer-events: none; }
</style>
</head>
<body>
  <div class="sheet">
    ${watermark}
    <h1>${escape(paper.schoolName)}</h1>
    <div class="branch">${escape(paper.branchName)}</div>
    <h2>${escape(paper.typeName)}</h2>
    <table>
      <tr><th>Name of student</th><td>${escape(paper.studentName)}</td></tr>
      <tr><th>Admission number</th><td>${escape(paper.admissionNo)}</td></tr>
      ${rows}
    </table>
    <div class="foot">
      <span>Issued on ${escape(paper.issuedOn)}</span>
      <span class="number">${escape(paper.number)}</span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * A jsonb value as text a person reads.
 *
 * particulars is whatever a school put there, so a value can be a nested
 * object - and String() on one of those is "[object Object]" printed on a
 * certificate. JSON is not pretty but it is honest, and the school can see
 * what it stored.
 */
function stringify(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** "dateOfLeaving" -> "Date of leaving". */
function humanise(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/**
 * Escaped, because particulars is jsonb a school fills in.
 *
 * A child's name with an ampersand in it is ordinary; a particulars value
 * containing a script tag is what happens when somebody pastes from a web
 * page. Neither should reach the document as markup.
 */
function escape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export const __test = { template, escape, humanise, safeName };
