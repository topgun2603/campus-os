import { EventsScreen } from '../../events/EventsScreen.js';
import { apiEventsSource } from '../../events/events.source.js';
import { api } from '../../auth/session.js';

/** The Events plug-in module (ADR-0029). */
const events = apiEventsSource(api);

export const EventsPage = () => <EventsScreen source={events} />;
