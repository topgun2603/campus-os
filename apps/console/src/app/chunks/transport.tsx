import { TransportScreen } from '../../transport/TransportScreen.js';
import { apiTransportSource } from '../../transport/transport.source.js';
import { TransportLiveScreen } from '../../transport/TransportLiveScreen.js';
import { apiLiveSource } from '../../transport/live.source.js';
import { api, baseUrl, ensureSession } from '../../auth/session.js';

/** The Transport plug-in module (ADR-0029). */
const transport = apiTransportSource(api);

/*
 * Live tracking (S4-WEB-02): the stream is read by hand (the browser's
 * EventSource cannot send the token), so the source takes the base URL and the
 * session's token.
 */
const live = apiLiveSource(api, baseUrl(), async () => (await ensureSession())?.accessToken ?? null);

export const TransportPage = () => <TransportScreen source={transport} />;
export const TransportLivePage = () => <TransportLiveScreen source={live} />;
