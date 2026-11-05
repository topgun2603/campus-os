import { LibraryScreen } from '../../library/LibraryScreen.js';
import { apiLibrarySource } from '../../library/library.source.js';
import { api } from '../../auth/session.js';

/** The Library plug-in module (ADR-0029). Sources per page load: a fresh one per render re-runs a screen's load effect forever (S4-WEB-28). */
const library = apiLibrarySource(api);

export const LibraryPage = () => <LibraryScreen source={library} />;
