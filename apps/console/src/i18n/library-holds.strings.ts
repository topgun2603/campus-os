/** Renewals and holds on the library screen (S4-WEB-146). Its own file, so these words sit together. */
import type { TamilOf } from './fallback.js';

export interface LibraryHoldStrings {
  renew: string;
  renewing: string;
  renewed: (title: string, dueOn: string) => string;
  renewals: (n: number) => string;
  placeHold: string;
  holdLead: (title: string) => string;
  confirmHold: string;
  placing: string;
  held: (name: string, position: number) => string;
  waiting: (n: number) => string;
  heading: string;
  lead: string;
  filters: { active: string; ready: string; closed: string };
  noHolds: string;
  states: { waiting: string; ready: string; fulfilled: string; cancelled: string };
  position: (n: number) => string;
  collectBy: (day: string) => string;
  expired: (day: string) => string;
  copy: (accessionNo: string) => string;
  lend: string;
  lending: string;
  lent: (title: string, name: string) => string;
  cancel: string;
  cancelLead: (name: string, title: string) => string;
  cancelReason: string;
  expiredReason: string;
  cancelConfirm: string;
  cancelling: string;
  cancelled: (name: string) => string;
  keep: string;
  stat: string;
}

export const libraryHoldsEn: LibraryHoldStrings = {
  renew: 'Renew',
  renewing: 'Renewing…',
  renewed: (title, dueOn) => `“${title}” was renewed, now due ${dueOn}.`,
  renewals: (n) => (n === 1 ? 'Renewed once' : `Renewed ${n} times`),
  placeHold: 'Place hold',
  holdLead: (title) => `Every copy of “${title}” is out. The borrower is next in line when one comes back.`,
  confirmHold: 'Place hold',
  placing: 'Placing…',
  held: (name, position) => `${name} is number ${position} in the queue.`,
  waiting: (n) => `${n} waiting`,
  heading: 'Holds',
  lead: 'A copy that comes back is set aside for the first in line.',
  filters: { active: 'Active', ready: 'Ready to collect', closed: 'Closed' },
  noHolds: 'No holds here.',
  states: { waiting: 'Waiting', ready: 'Ready', fulfilled: 'Collected', cancelled: 'Cancelled' },
  position: (n) => `Number ${n} in the queue`,
  collectBy: (day) => `Collect by ${day}`,
  expired: (day) => `Not collected by ${day}`,
  copy: (accessionNo) => `Copy ${accessionNo}`,
  lend: 'Lend',
  lending: 'Lending…',
  lent: (title, name) => `“${title}” was lent to ${name}.`,
  cancel: 'Cancel hold',
  cancelLead: (name, title) => `${name} leaves the queue for “${title}”. A copy set aside for them goes to the next in line.`,
  cancelReason: 'Why',
  expiredReason: 'Not collected in time',
  cancelConfirm: 'Cancel hold',
  cancelling: 'Cancelling…',
  cancelled: (name) => `${name}’s hold was cancelled.`,
  keep: 'Keep it',
  stat: 'Holds ready',
};

export const libraryHoldsHi: LibraryHoldStrings = {
  renew: 'अवधि बढ़ाएँ',
  renewing: 'बढ़ाई जा रही है…',
  renewed: (title, dueOn) => `“${title}” की अवधि बढ़ी, अब ${dueOn} तक लौटानी है।`,
  renewals: (n) => (n === 1 ? 'एक बार बढ़ाई गई' : `${n} बार बढ़ाई गई`),
  placeHold: 'आरक्षित करें',
  holdLead: (title) => `“${title}” की हर प्रति बाहर है। एक लौटते ही यह उधारकर्ता अगला होगा।`,
  confirmHold: 'आरक्षित करें',
  placing: 'आरक्षित हो रही है…',
  held: (name, position) => `${name} कतार में ${position} नंबर पर हैं।`,
  waiting: (n) => `${n} प्रतीक्षा में`,
  heading: 'आरक्षण',
  lead: 'लौटी प्रति कतार में पहले व्यक्ति के लिए अलग रखी जाती है।',
  filters: { active: 'सक्रिय', ready: 'लेने के लिए तैयार', closed: 'बंद' },
  noHolds: 'यहाँ कोई आरक्षण नहीं।',
  states: { waiting: 'प्रतीक्षा में', ready: 'तैयार', fulfilled: 'ले ली गई', cancelled: 'रद्द' },
  position: (n) => `कतार में ${n} नंबर`,
  collectBy: (day) => `${day} तक ले जाएँ`,
  expired: (day) => `${day} तक नहीं ली गई`,
  copy: (accessionNo) => `प्रति ${accessionNo}`,
  lend: 'उधार दें',
  lending: 'दी जा रही है…',
  lent: (title, name) => `“${title}” ${name} को दी गई।`,
  cancel: 'आरक्षण रद्द करें',
  cancelLead: (name, title) => `${name} “${title}” की कतार से हटेंगे। उनके लिए अलग रखी प्रति अगले व्यक्ति को जाएगी।`,
  cancelReason: 'कारण',
  expiredReason: 'समय पर नहीं ली गई',
  cancelConfirm: 'आरक्षण रद्द करें',
  cancelling: 'रद्द हो रहा है…',
  cancelled: (name) => `${name} का आरक्षण रद्द हुआ।`,
  keep: 'रहने दें',
  stat: 'तैयार आरक्षण',
};

export const libraryHoldsTa: TamilOf<LibraryHoldStrings> = {
  renew: 'புதுப்பி',
  renewing: 'புதுப்பிக்கப்படுகிறது…',
  renewed: (title, dueOn) => `“${title}” புதுப்பிக்கப்பட்டது, இப்போது ${dueOn} அன்று திருப்ப வேண்டும்.`,
  renewals: (n) => (n === 1 ? 'ஒருமுறை புதுப்பிக்கப்பட்டது' : `${n} முறை புதுப்பிக்கப்பட்டது`),
  placeHold: 'முன்பதிவு செய்',
  holdLead: (title) => `“${title}” இன் எல்லாப் பிரதிகளும் வெளியே உள்ளன. ஒன்று திரும்பியதும் இவர் அடுத்தவர்.`,
  confirmHold: 'முன்பதிவு செய்',
  placing: 'முன்பதிவு ஆகிறது…',
  held: (name, position) => `${name} வரிசையில் ${position} ஆம் இடத்தில் உள்ளார்.`,
  waiting: (n) => `${n} பேர் காத்திருக்கின்றனர்`,
  heading: 'முன்பதிவுகள்',
  lead: 'திரும்பும் பிரதி வரிசையில் முதலில் உள்ளவருக்காக ஒதுக்கப்படும்.',
  filters: { active: 'செயலில்', ready: 'எடுக்கத் தயார்', closed: 'முடிந்தவை' },
  noHolds: 'இங்கே முன்பதிவுகள் இல்லை.',
  states: { waiting: 'காத்திருப்பு', ready: 'தயார்', fulfilled: 'எடுக்கப்பட்டது', cancelled: 'ரத்து' },
  position: (n) => `வரிசையில் ${n} ஆம் இடம்`,
  collectBy: (day) => `${day} க்குள் எடுக்கவும்`,
  expired: (day) => `${day} க்குள் எடுக்கப்படவில்லை`,
  copy: (accessionNo) => `பிரதி ${accessionNo}`,
  lend: 'இரவல் கொடு',
  lending: 'கொடுக்கப்படுகிறது…',
  lent: (title, name) => `“${title}” ${name} அவர்களுக்குக் கொடுக்கப்பட்டது.`,
  cancel: 'முன்பதிவை ரத்து செய்',
  cancelLead: (name, title) =>
    `${name} “${title}” வரிசையிலிருந்து விலகுவார். அவருக்காக ஒதுக்கிய பிரதி அடுத்தவருக்குச் செல்லும்.`,
  cancelReason: 'காரணம்',
  expiredReason: 'உரிய நேரத்தில் எடுக்கப்படவில்லை',
  cancelConfirm: 'முன்பதிவை ரத்து செய்',
  cancelling: 'ரத்து செய்யப்படுகிறது…',
  cancelled: (name) => `${name} அவர்களின் முன்பதிவு ரத்து செய்யப்பட்டது.`,
  keep: 'வைத்திரு',
  stat: 'தயார் முன்பதிவுகள்',
};
