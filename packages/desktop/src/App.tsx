import React, { useEffect } from 'react';
import { useHashRoute } from './lib/router.js';
import { useSession, refreshSession } from './lib/session.js';
import { wsClient } from './lib/ws.js';
import { Shell } from './components/Shell.js';
import { ToastHost, Spinner } from './components/ui.js';
import { LoginView } from './views/Login.js';
import { SetupView } from './views/Setup.js';
import { HomeView } from './views/Home.js';
import { ServicesView } from './views/Services.js';
import { BibleView } from './views/Bible.js';
import { SongsView } from './views/Songs.js';
import { MediaView } from './views/Media.js';
import { CamerasView } from './views/Cameras.js';
import { ControlView } from './views/Control.js';
import { BroadcastView } from './views/Broadcast.js';
import { RecordingsView } from './views/Recordings.js';
import { SettingsView } from './views/Settings.js';
import { OutputPage } from './output/OutputPage.js';
import { OverlayPage } from './output/OverlayPage.js';
import { CameraReceiverPage } from './output/CameraReceiverPage.js';

/** Pages sans shell (fenêtres de sortie, incrustations OBS, réception caméra) et pages de régie. */
export function App() {
  const { parts } = useHashRoute(); const session = useSession();
  const bare = parts[0] === 'output' || parts[0] === 'overlay' || parts[0] === 'camfeed';
  useEffect(() => { void refreshSession(); wsClient.connect(bare ? parts[0] === 'camfeed' ? 'operator' : 'output' : 'operator'); }, [bare]); // eslint-disable-line react-hooks/exhaustive-deps
  if (parts[0] === 'output') return <OutputPage displayId={decodeURIComponent(parts[1] ?? '')} />;
  if (parts[0] === 'overlay') return <OverlayPage kind={parts[1] ?? 'lyrics'} />;
  if (parts[0] === 'camfeed') return <CameraReceiverPage sourceId={decodeURIComponent(parts[1] ?? '')} />;
  if (session.loading) return <div className="center"><Spinner /></div>;
  if (session.system?.needsSetup) return <><SetupView /><ToastHost /></>;
  if (!session.user) return <><LoginView /><ToastHost /></>;
  const view = (() => {
    switch (parts[0]) {
      case undefined: return <HomeView />;
      case 'services': return <ServicesView id={parts[1]} />;
      case 'bible': return <BibleView />;
      case 'songs': return <SongsView id={parts[1]} />;
      case 'media': return <MediaView />;
      case 'cameras': return <CamerasView />;
      case 'control': return <ControlView />;
      case 'broadcast': return <BroadcastView />;
      case 'recordings': return <RecordingsView />;
      case 'settings': return <SettingsView tab={parts[1]} />;
      default: return <HomeView />;
    }
  })();
  return <><Shell>{view}</Shell><ToastHost /></>;
}
