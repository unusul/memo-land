import { useCallback, useEffect, useState } from 'react';
import { groupTypeOf, newActivity } from '@attivita/core';
import { waitingIn } from '../groups/listGroup.js';
import type { Activity, LocalDate } from '@attivita/core';
import { instantNow, newId } from '../dates.js';
import { ActivityDetail } from '../activity/ActivityDetail.js';
import { AgendaView, KIND_COLOR } from '../agenda/AgendaView.js';
import type { OpenTarget } from '../agenda/AgendaView.js';
import { CaptureSheet } from '../capture/CaptureSheet.js';
import { sharedText } from '../capture/shared.js';
import { activityOnDay } from '../agenda/MonthView.js';
import { UpdateBand, UpdatedBand } from './appUpdate.js';
import { UnreachedBand } from './UnreachedBand.js';
import { setAgendaMode, useAgendaMode } from '../agenda/agendaMode.js';
import { ViewStrip } from '../agenda/ViewStrip.js';
import { useWideScreen } from './wideScreen.js';
import { GroupPage } from '../groups/GroupPage.js';
import { MAX_PINS, MENU_GROUPS, orderSharedGroups, setNamesViewer, useBarPrefs } from '../groups/barPrefs.js';
import { GroupIcon } from '../groups/GroupIcon.js';
import { GroupsView } from '../groups/GroupsView.js';
import { noteGroupOpened } from '../groups/order.js';
import { MeView } from '../me/MeView.js';
import { SettingsView } from '../settings/SettingsView.js';
import { HelpView } from '../help/HelpView.js';
import { flushOutbox } from '../offline/outbox.js';
import type { OutboxEntry } from '../offline/outbox.js';
import { useSession } from '../session/SessionContext.js';
import { useWs } from '../workspace/useWorkspace.js';
import { useBackLayer } from './back.js';
import { useSectionSwipe } from './sectionSwipe.js';
import { startPrefsSync } from '../settings/prefsSync.js';
import { ToastHost } from './toast.js';
import { Icon } from './icons.js';
import { TodayTitle } from './TodayTitle.js';
import { useLinkedWaits } from '../workspace/linkedWaits.js';
import { useClosesItself } from '../workspace/closesItself.js';
import { usePresence } from '../workspace/presence.js';
import { refreshTelegram } from '../telegram/state.js';
import { onNotificationTap, openedFrom } from './notificationTap.js';

export type Tab = 'agenda' | 'groups' | 'me' | 'settings' | 'help';

/** The «Nuova bozza» shortcut's and Condividi's parameters taken out of the address, the rest kept. */
export function dropLaunchParams(): void {
  const url = new URL(window.location.href);
  const had = ['capture', 'title', 'text', 'url'].filter(k => url.searchParams.has(k));
  if (had.length === 0) return;
  for (const k of had) url.searchParams.delete(k);
  window.history.replaceState(window.history.state, '', url);
}

export function Shell() {
  const { primary: engine, outbox, account, demo, signOut, prefs, personalGroupId, telegram } = useSession();
  // The bar, the groups' icons and the theme follow the account across devices.
  useEffect(() => (prefs ? startPrefsSync(account, prefs) : undefined), [prefs, account]);
  // The names the person gave to people, used by every label.
  setNamesViewer(account);
  const ws = useWs();
  useBarPrefs();
  // Where the person stands with Telegram, for the bell and Impostazioni; the server computes and sends the alerts
  // itself since 2026-11-19 (before, the app handed it the alerts of the next days).
  useEffect(() => { if (telegram) void refreshTelegram(telegram); }, [telegram]);
  // What waits for an activity now done comes back by itself.
  useLinkedWaits();
  // What «Si chiude da sola» closes at the end of its time, when the app is opened after it.
  useClosesItself();
  // The person's last access to each group, for its page in Noi (2026-11-30).
  usePresence();
  // An invite link to a Google group opens the Groups tab, where the wizard waits.
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(window.location.search).has('firebase') ? 'groups' : 'agenda'));
  // A tap on a notification (2026-11-19) opens its activity: in the address when the app starts from it, by a message
  // of the service worker when the app was already open.
  const [open, setOpen] = useState<OpenTarget | null>(() => openedFrom(window.location.search));
  useEffect(() => onNotificationTap(setOpen), []);
  // The group whose page is shown, opened from the menu or the Gruppi page.
  const [groupId, setGroupId] = useState<string | null>(null);
  // One line after Chiudi saved a form left open, e.g. "Ripeti salvato".
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 4000); return () => clearTimeout(t); }, [flash]);
  // The new activity being written on a group's page, not stored until it has a title.
  const [creating, setCreating] = useState<Activity | null>(null);
  // A text or a link shared from another app (Condividi, Android): the capture opens with it in the field.
  const [shared] = useState(() => sharedText(new URLSearchParams(window.location.search)));
  const [capturing, setCapturing] = useState(() => new URLSearchParams(window.location.search).has('capture') || shared !== undefined);
  // Read once, then out of the address (user's bug, 2026-12-01): left there, every reload of the app (an update, the
  // phone bringing it back) opened the new draft's sheet again, with the shared text in it.
  useEffect(() => { dropLaunchParams(); }, []);

  // What is still in the outbox: drafts waiting for the network, and drafts the server refused.
  const [queue, setQueue] = useState<OutboxEntry[]>([]);
  const refreshQueue = useCallback(() => { outbox.list(account).then(setQueue).catch(() => setQueue([])); }, [outbox, account]);
  useEffect(refreshQueue, [refreshQueue, ws.drafts]);

  // Queued drafts leave at startup and whenever the connection comes back.
  useEffect(() => {
    const flush = () => { flushOutbox(outbox, engine).then(r => { refreshQueue(); if (r.sent) void ws.reload(); }).catch(() => undefined); };
    flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, outbox]);

  // A number only where something waits for the person; none at zero. What waits in the agenda is in the header.
  const onServer = new Set(ws.drafts.map(d => d.id));
  const waitingDrafts = ws.drafts.filter(d => d.status === 'open').length + queue.filter(e => !e.error && !onServer.has(e.activity.id)).length;
  const refused = queue.filter(e => e.error).length;
  // Io holds the drafts to sort and the captures the server refused.
  const forMe = waitingDrafts + refused;
  const mode = useAgendaMode();
  // «Agenda | Calendario»: at the bottom under the thumb on a phone, under the header on a wide screen (user's choice, 2026-11-17).
  const wide = useWideScreen();
  const viewSwitch = tab === 'agenda' && !open && !creating;
  const go = (id: Tab) => { setTab(id); setGroupId(null); setOpen(null); setCreating(null); };
  // The phone's back: the open activity closes itself (ActivityDetail); then a group's page, then a section, then the app.
  // Back into the Agenda, as a swipe into it, shows the list: the Calendar is a step inside it (user's choice, 2026-11-17).
  const toAgenda = () => { setAgendaMode('list'); go('agenda'); };
  useBackLayer(tab !== 'agenda', toAgenda);
  useBackLayer(groupId !== null, () => setGroupId(null));
  // The help is opened from the settings: back goes there first.
  useBackLayer(tab === 'help', () => go('settings'));
  useBackLayer(capturing, () => setCapturing(false));
  const openGroup = (id: string) => { noteGroupOpened(account, id); setTab('groups'); setGroupId(id); setOpen(null); };
  const current = (id: Tab) => (tab === id && !groupId && !open ? 'page' : undefined);
  const menuGroups = orderSharedGroups(ws.groups, account).slice(0, MENU_GROUPS);
  // On a group's page the + opens a new activity of that group, in the detail; elsewhere it captures a draft.
  const here = tab === 'groups' && groupId && !open && !creating ? ws.groups.find(g => g.id === groupId) : undefined;
  // A list group's page has its own field to add items: no +.
  const onList = here !== undefined && (groupTypeOf(here) === 'list' || here.archived === true);
  const newIn = (id: string) => setCreating(newActivity({ id: newId(), accountId: ws.engineOf(id)?.account ?? account, title: '', groupId: id }, instantNow()));
  // On Io the + makes a new activity in Personale at once (user's request, 2026-11-20), as on a group's page; elsewhere
  // it captures a draft.
  const onMe = tab === 'me' && !open && !creating;
  const plus = () => (here ? newIn(here.id) : onMe ? newIn(personalGroupId) : setCapturing(true));
  // From a day of the month (user's choice, 2026-11-17): in Personale, which Dove changes, that day at 9:00.
  const newOn = (day: LocalDate) => setCreating(activityOnDay(day, personalGroupId, ws.engineOf(personalGroupId)?.account ?? account, instantNow()));
  // Swiping the page goes through the sections in the bar's order, the agenda first (from its header).
  const sections: Array<() => void> = [toAgenda, () => go('groups'), ...menuGroups.map(g => () => openGroup(g.id)), () => go('me')];
  const at = open || creating ? -1
    : tab === 'agenda' ? 0 : tab === 'groups' && !groupId ? 1 : tab === 'me' ? sections.length - 1
    : groupId ? (i => (i < 0 ? -1 : i + 2))(menuGroups.findIndex(g => g.id === groupId)) : -1;
  // From the Calendar a swipe to the right goes to the list first.
  const previous = at === 0 && mode === 'month' ? () => setAgendaMode('list') : at > 0 ? sections[at - 1]! : null;
  const swipe = useSectionSwipe(at >= 0, previous, at >= 0 && at < sections.length - 1 ? sections[at + 1]! : null);
  const entry = (id: 'groups' | 'me', label: string, count: number) => (
    <button key={id} aria-current={current(id)} aria-label={count ? `${label}, ${count} da vedere` : label} onClick={() => go(id)}>
      <span className="tab-icon"><Icon name={id} />{count > 0 && <span className="badge">{count}</span>}</span>{label}
    </button>
  );
  return (
    <ToastHost>
    <div className="app">
      <header className="top">
        <div className="wrap">
          <TodayTitle current={current('agenda') === 'page'} onClick={() => go('agenda')} />
          <button className="gear" aria-label="Impostazioni" aria-current={current('settings')} onClick={() => go('settings')}><Icon name="settings" /></button>
        </div>
      </header>
      {viewSwitch && wide && <ViewStrip />}
      <main className="content" {...swipe}>
        <UpdatedBand />
        <UpdateBand />
        <UnreachedBand />
        {demo && (
          <section className="demo-band" aria-label="Modalità demo">
            <span>Modalità demo: niente viene salvato</span>
            <button className="link" onClick={() => void signOut()}>Esci dalla demo</button>
          </section>
        )}
        {ws.error && <p className="error" role="alert">{ws.error} <button className="link" onClick={ws.clearError}>Chiudi</button></p>}
        {ws.notices.map(n => <p key={n} className="muted small" role="status">{n}</p>)}
        {flash && <p className="flash" role="status">{flash}</p>}
        {creating ? (
          <ActivityDetail key={creating.id} activityId={creating.id} fresh={creating} onClose={message => { setCreating(null); refreshQueue(); if (message) setFlash(message); }} />
        ) : open ? (
          <ActivityDetail key={`${open.activityId}|${open.occurrenceKey ?? ''}`} activityId={open.activityId} occurrenceKey={open.occurrenceKey} initialForm={open.form} onClose={message => { setOpen(null); if (message) setFlash(message); }} />
        ) : (
          <>
            {tab === 'agenda' && <AgendaView onOpen={setOpen} onAddOn={newOn} />}
            {tab === 'groups' && (groupId ? <GroupPage groupId={groupId} onOpen={setOpen} /> : <GroupsView onOpenGroup={openGroup} />)}
            {tab === 'me' && <MeView onOpen={setOpen} />}
            {tab === 'settings' && <SettingsView onHelp={() => go('help')} />}
            {tab === 'help' && <HelpView />}
          </>
        )}
      </main>
      {capturing && <CaptureSheet shared={shared} onSaved={() => { setCapturing(false); go('me'); refreshQueue(); }} onClose={() => setCapturing(false)} />}
      {!capturing && !creating && !onList && <button className="fab" aria-label={here ? `Nuova attività in ${here.name}` : onMe ? 'Nuova attività in Personale' : 'Nuova bozza'} onClick={plus}>+</button>}
      {viewSwitch && !wide && <ViewStrip />}
      <nav className="tabs" aria-label="Sezioni">
        {entry('groups', 'Noi', 0)}
        {/* Pinned groups first, then the most opened: three on phones, five on wide screens. */}
        {menuGroups.map((g, i) => {
          const { n, words } = waitingIn(g, ws.activities);
          return (
            <button key={g.id} className={`sub${i >= MAX_PINS ? ' wide-only' : ''}`} style={{ '--grp': KIND_COLOR[g.kind] } as React.CSSProperties}
              aria-current={groupId === g.id && !open ? 'page' : undefined} aria-label={n ? `${g.name}, ${words}` : g.name}
              onClick={() => openGroup(g.id)}>
              <span className="tab-icon grp-icon"><GroupIcon group={g} account={account} />{n > 0 && <span className="badge soft">{n}</span>}</span>
              <span className="name">{g.name}</span>{n > 0 && <span className="n">{n}</span>}
            </button>
          );
        })}
        {entry('me', 'Io', forMe)}
      </nav>
    </div>
    </ToastHost>
  );
}
