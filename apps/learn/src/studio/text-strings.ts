/** What the studio's text-lesson editor says (S4-PUB-14). English, as the studio is. */
const en = {
  back: 'Back to the course',
  kicker: 'Text lesson',
  assignmentKicker: 'Assignment - the brief',
  takes: 'Learners hand in',
  takesWords: 'Words',
  takesFiles: 'Files',
  suggestedDays: 'Suggested time',
  noSuggestion: 'None',
  days: (n: number) => (n === 1 ? '1 day' : n + ' days'),
  write: 'Write',
  preview: 'Preview',
  placeholder:
    '# A heading\n\nWrite the lesson here. **Bold**, *italic*, lists, tables and links all work.\n\nA formula sits between dollar signs: $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$',
  previewEmpty: 'What you write shows here, exactly as learners will read it.',
  save: 'Save',
  saving: 'Saving',
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  savedAt: (time: string) => `Saved at ${time}`,
  draftKept: 'Your draft is kept on this device until it is saved.',
  emptyHint: 'Write something before saving.',
  tooLong: 'This lesson is over 100,000 characters. Split it into two lessons.',
  saveFailed: 'It did not save. Your writing is kept on this device - try again.',
  saveOffline: 'You are offline. Your writing is kept on this device and saves when you try again online.',
  removedTitle: 'Some of what you wrote was not kept',
  removed: (r: { html: number; images: number; links: number }) =>
    [
      r.html ? `${r.html} HTML ${r.html === 1 ? 'tag' : 'tags'}` : '',
      r.images ? `${r.images} ${r.images === 1 ? 'picture' : 'pictures'} from elsewhere on the web - upload pictures instead` : '',
      r.links ? `${r.links} ${r.links === 1 ? 'link' : 'links'} that ${r.links === 1 ? 'was' : 'were'} not a web address` : '',
    ]
      .filter(Boolean)
      .join(', ') + '.',
  restoreTitle: 'You have writing that was not saved',
  restoreBody: 'From the last time you edited this lesson on this device.',
  restore: 'Use my draft',
  discard: 'Discard it',
  words: (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'word' : 'words'}`,
  readTime: (min: number) => `${min} min read`,
  tools: 'Formatting',
  tool: {
    h2: 'Heading',
    h3: 'Subheading',
    bold: 'Bold',
    italic: 'Italic',
    ul: 'Bulleted list',
    ol: 'Numbered list',
    quote: 'Quote',
    link: 'Link',
    table: 'Table',
    formula: 'Formula',
    code: 'Code',
    image: 'Picture',
  } as Record<string, string>,
  uploadingImage: 'Uploading the picture',
  imageProblem: {
    type: 'A picture is a PNG, JPEG, WebP or GIF.',
    size: 'That picture is over 5 MB. Make it smaller and try again.',
    required: 'Choose a picture.',
  } as Record<string, string>,
  imageFailed: 'The picture did not upload. Try again.',
  shortcut: 'Ctrl + S saves',
  notText: 'This lesson is not a text lesson.',
};

export type TextStrings = typeof en;

export function textStrings(): TextStrings {
  return en;
}
