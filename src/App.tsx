import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Search, X } from 'lucide-react';
import { AUDIO_ACCEPT, importLocalFiles } from './adapters/localImport';
import { LocalImportDialog } from './components/LocalImportDialog';
import { pickAudioFiles } from './localSources/importFiles';
import type { ImportReport } from './localSources/importFiles';
import { AddMenu } from './components/AddMenu';
import type { AddAction } from './components/AddMenu';
import { AddToCodaModal } from './components/AddToCodaModal';
import { AppNavigationProvider } from './components/AppNavigation';
import type { AppNavigation } from './components/AppNavigation';
import { AlbumDetailHost, useAlbumDetail } from './components/AlbumDetail';
import type { LibraryMode } from './components/AlbumsView';
import { ArtistPage } from './components/ArtistPage';
import { ArtistsView } from './components/ArtistsView';
import { CreateFolderDialog, CreatePlaylistDialog } from './components/CreateDialogs';
import { BackToTopButton, HEADER_BUTTON, HEADER_SLOT, HistoryButtons } from './components/HeaderControls';
import { HomeView } from './components/HomeView';
import { GlobalSearch } from './components/GlobalSearch';
import type { SearchScope } from './components/GlobalSearch';
import { LibraryView } from './components/LibraryView';
import { MiniPlayer } from './components/MiniPlayer';
import { NoticeHost } from './components/NoticeHost';
import { SyncReviewDialog } from './components/SyncReviewDialog';
import { PlayerBar } from './components/PlayerBar';
import { PlaylistsView } from './components/PlaylistsView';
import { SettingsOverlay } from './components/SettingsOverlay';
import type { SettingsPane } from './components/SettingsOverlay';
import { QueueView } from './components/QueueView';
import { RecordDialog } from './components/RecordDialog';
import { RecordsView } from './components/RecordsView';
import { WishlistView } from './components/WishlistView';
import { Sidebar, useRecordsNavVisible } from './components/Sidebar';
import { useProfileStore } from './profile/useProfileStore';
import { ThemeToggle } from './components/ThemeToggle';
import { Tooltip } from './components/Tooltip';
import type { ViewId } from './components/Sidebar';
import { useAudioBridge } from './hooks/useAudioBridge';
import { useNavigationHistory } from './hooks/useNavigationHistory';
import { useLocalStartupCheck } from './localSources/useLocalStartupCheck';
import { useNativeMenu, usePlayPauseKey } from './platform/useNativeMenu';
import { useMiniMode } from './platform/useMiniMode';
import { useApplyAppIcon } from './theme/useAppIcon';
import { useApplyTheme } from './theme/useTheme';
import { useT } from './i18n/react';
import { isTauri } from './platform/isTauri';
import { useSpotifyStore } from './spotify/useSpotifyStore';
import { useTidalStore } from './tidal/useTidalStore';
import { visibleFolderId } from './utils/playlistFolders';
import { applyFilterForArtist } from './store/openTargetFilter';
import { useCodaStore } from './store/useCodaStore';
import type { NavLocation } from './store/navHistory';
import { useNavStore } from './store/useNavStore';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coda-accentText';
/** Ab dieser Scrollhöhe wird die Suche in der Kopfzeile zur Lupe verkleinert. */
const COMPACT_SCROLL_PX = 120;
/** Zurück zur großen Kopfzeile erst unterhalb dieser Position: sonst flackert sie an der Schwelle. */
const EXPAND_SCROLL_PX = 60;

/** Vorfilter der globalen Suche je Ansicht (siehe GlobalSearch). */
function searchScopeFor(
  view: ViewId,
  libraryMode: LibraryMode,
  selectedArtistKey: string | null,
): SearchScope {
  switch (view) {
    case 'library':
      return libraryMode;
    case 'playlists':
      return 'playlists';
    case 'artists':
      return selectedArtistKey ? 'tracks' : 'artists';
    case 'queue':
      return 'queue';
    case 'records':
      return 'records';
    default:
      return 'global';
  }
}

export default function App() {
  const t = useT();
  // Startansicht aus den Einstellungen (Standard: Home).
  const [activeView, setActiveView] = useState<ViewId>(() => useProfileStore.getState().startView);
  const [libraryMode, setLibraryMode] = useState<LibraryMode>('albums');
  const [selectedArtistKey, setSelectedArtistKey] = useState<string | null>(null);
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isCreatePlaylistOpen, setIsCreatePlaylistOpen] = useState(false);
  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [isRecordOpen, setIsRecordOpen] = useState(false);
  // Einstellungen als Überlagerung: `null` = geschlossen, sonst die gewählte Seite.
  const [settingsPane, setSettingsPane] = useState<SettingsPane | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  // Dateien aus dem Dateidialog (nur App), die noch zu verbinden, kopieren oder verschieben sind.
  const [importPaths, setImportPaths] = useState<string[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mini = useMiniMode((s) => s.mini);
  const albumDetail = useAlbumDetail();
  const artistRequest = useNavStore((s) => s.artistRequest);
  const recordRequest = useNavStore((s) => s.recordRequest);
  const recordsVisible = useRecordsNavVisible();
  // Eintrag der Plattensammlung, der nach einem Sprung vom Album aus hervorgehoben wird.
  const [highlightRecordId, setHighlightRecordId] = useState<string | null>(null);
  const [handledRecordSeq, setHandledRecordSeq] = useState(0);
  const albumKey = useNavStore((s) => s.album?.key ?? null);
  // Zuletzt verarbeitete Künstleranfrage: bis dahin zeichnet der Verlauf nichts auf (siehe useNavigationHistory).
  const [handledArtistSeq, setHandledArtistSeq] = useState(0);
  // Kopfzeile: beim Scrollen wird die Suche zur Lupe verkleinert und "Nach oben" erscheint (beide haben feste Plätze).
  const [compactHeader, setCompactHeader] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const hasSearchQuery = useCodaStore((s) => s.searchQuery !== '');

  // Bleibt auch im Mini-Modus aktiv: die Wiedergabe läuft im selben Store weiter.
  useAudioBridge();
  useLocalStartupCheck();
  useApplyTheme();
  useApplyAppIcon();

  const handleFilesChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ''; // gleiche Datei später erneut wählbar
    if (files.length === 0) {
      return;
    }
    setImportStatus(t('app.import.running', { count: files.length }));
    const { added, failed } = await importLocalFiles(files);
    const parts = [t('app.import.added', { count: added })];
    if (failed.length > 0) {
      parts.push(t('app.import.failed', { names: failed.join(', ') }));
    }
    setImportStatus(parts.join(' · '));
    if (added > 0) {
      setActiveView('library');
    }
  };

  /** Lokale Dateien: in der App der Dateidialog mit Wahl (verbinden/kopieren/verschieben), im Browser der Dateieingang. */
  const startLocalImport = async () => {
    if (!isTauri()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const picked = await pickAudioFiles(t('import.pick.title'));
      if (picked && picked.length > 0) {
        setImportPaths(picked);
      }
    } catch {
      setImportStatus(t('import.pick.error'));
    }
  };

  const handleImportDone = (report: ImportReport) => {
    setImportPaths(null);
    const parts = report.noLibrary
      ? [t('import.choice.noLibrary')]
      : [t('import.report.added', { count: report.added })];
    if (!report.noLibrary && report.updated > 0) {
      parts.push(t('import.report.known', { count: report.updated }));
    }
    if (report.failed.length > 0) {
      parts.push(t('app.import.failed', { names: report.failed.join(', ') }));
    }
    setImportStatus(parts.join(' · '));
    if (report.added > 0) {
      setActiveView('library');
    }
  };

  // Rückkehr von der Spotify-Anmeldung (?code=…): Token einlösen und das Profil (Quellen & Sync) zeigen.
  useEffect(() => {
    void useSpotifyStore
      .getState()
      .completeLogin()
      .then((handled) => {
        if (handled) {
          setSettingsPane('source-spotify');
        }
      });
    // Rückkehr von Tidal (eigener Pfad /tidal-callback im Web; in der App läuft sie über den Loopback-Listener).
    void useTidalStore
      .getState()
      .completeLogin()
      .then((handled) => {
        if (handled) {
          setSettingsPane('source-tidal');
        }
      });
  }, []);


  // Native Menüleiste und Leertaste: dieselben Aktionen wie in der Playerleiste, nur aus dem Store.
  const togglePlayFromKey = () => {
    const state = useCodaStore.getState();
    if (state.currentTrack) {
      state.togglePlay();
    }
  };
  usePlayPauseKey(togglePlayFromKey);
  useNativeMenu((id) => {
    const state = useCodaStore.getState();
    switch (id) {
      case 'play-pause':
        togglePlayFromKey();
        break;
      case 'next':
        state.next();
        break;
      case 'previous':
        state.previous();
        break;
      case 'import-local':
        void startLocalImport();
        break;
      case 'focus-search':
        document.getElementById('global-search')?.focus();
        break;
    }
  });

  useEffect(() => {
    const update = () => {
      const y = window.scrollY;
      setCompactHeader((compact) => (compact ? y > EXPAND_SCROLL_PX : y > COMPACT_SCROLL_PX));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  // Oben angekommen (oder Suche leer und zu): die Suche wieder als Feld zeigen.
  useEffect(() => {
    if (!compactHeader) {
      setSearchOpen(false);
    }
  }, [compactHeader]);

  // Geöffnet per Lupe: das Feld gleich fokussieren.
  useEffect(() => {
    if (compactHeader && searchOpen) {
      document.getElementById('global-search')?.focus();
    }
  }, [compactHeader, searchOpen]);

  // Künstlerseite von überall aus (Store, siehe ArtistLink): Ansicht „Künstler“ mit dem gewählten Künstler.
  useEffect(() => {
    if (artistRequest) {
      applyFilterForArtist(artistRequest.key);
      setSelectedArtistKey(artistRequest.key);
      setActiveView('artists');
      setHandledArtistSeq(artistRequest.seq);
    }
  }, [artistRequest]);

  // Plattensammlung von überall aus (Store, Hinweis "Auf Platte" im Album): Ansicht mit dem Eintrag hervorgehoben.
  useEffect(() => {
    if (recordRequest) {
      setHighlightRecordId(recordRequest.id === '' ? null : recordRequest.id);
      setActiveView('records');
      setHandledRecordSeq(recordRequest.seq);
    }
  }, [recordRequest]);

  // Die Hervorhebung gilt nur für diesen Sprung; wer die Ansicht verlässt, nimmt sie nicht mit.
  useEffect(() => {
    if (activeView !== 'records') {
      setHighlightRecordId(null);
    }
  }, [activeView]);

  // Verschwindet der Menüpunkt (ausgeschaltet, letzter Eintrag gelöscht), während die Ansicht offen ist: zurück zur Kollektion.
  useEffect(() => {
    if (activeView === 'records' && !recordsVisible) {
      setActiveView('library');
    }
  }, [activeView, recordsVisible]);

  const handleNavigate = (view: ViewId) => {
    // Ein Klick auf "Playlists" bzw. "Künstler" führt immer zurück zur Übersicht der obersten Ebene.
    if (view === 'playlists') {
      setOpenFolderId(null);
    }
    if (view === 'artists') {
      setSelectedArtistKey(null);
    }
    setActiveView(view);
  };

  // Jede Öffnung eines Künstlers (Home, Suche, Titelmenü, Kacheln, Listen) läuft über diese Funktion; sie prüft
  // zentral, ob der Quellenfilter im Ziel Treffer hat (sonst "Alle"). Alben und Playlists öffnen als Dialog über
  // dem Store (`useNavStore`); der Dialog-Host (`AlbumDetailHost`) macht dort denselben Filtercheck.
  const openPlaylistDialog = useNavStore((s) => s.openPlaylist);
  const handleOpenPlaylist = useCallback(
    (id: string, trigger?: HTMLElement | null) => openPlaylistDialog(id, trigger ?? null),
    [openPlaylistDialog],
  );
  // Eine neue Playlist zeigt die Playlists-Ansicht (im Ordner der Playlist) und öffnet darüber dieselbe Detailansicht;
  // nach dem Schließen steht sie so an ihrem Platz.
  const handlePlaylistCreated = (id: string) => {
    const { playlists, folders } = useCodaStore.getState();
    const playlist = playlists.find((p) => p.id === id);
    setOpenFolderId(playlist ? visibleFolderId(playlist, folders) : null);
    setActiveView('playlists');
    openPlaylistDialog(id, null);
  };

  const handleOpenArtist = useCallback((key: string) => {
    applyFilterForArtist(key);
    setSelectedArtistKey(key);
    setActiveView('artists');
  }, []);

  const handleAdd = (action: AddAction) => {
    switch (action) {
      case 'track':
        setIsAddOpen(true);
        break;
      case 'playlist':
        setIsCreatePlaylistOpen(true);
        break;
      case 'folder':
        setIsCreateFolderOpen(true);
        break;
      case 'local':
        void startLocalImport();
        break;
      case 'record':
        // Das bestehende Platten-Formular (wie "Platte hinzufügen" in der Plattensammlung), an Ort und Stelle.
        setIsRecordOpen(true);
        break;
      case 'connector':
        setSettingsPane('source-add');
        break;
    }
  };

  // Sprünge für Titelmenüs in allen Listen (Zum Album, Zum Künstler): dieselben Wege wie ArtistLink (Store).
  const openAlbum = useNavStore((s) => s.openAlbum);
  const openArtistFromList = useNavStore((s) => s.openArtist);
  const navigation = useMemo<AppNavigation>(
    () => ({ openAlbum, openArtist: openArtistFromList }),
    [openAlbum, openArtistFromList],
  );

  // Verlauf (Zurück/Vor): Hauptbereich, Ordner, Künstler und Album bzw. Platte bzw. Playlist (Dialog).
  const location = useMemo<NavLocation>(
    () => ({ view: activeView, folderId: openFolderId, artistKey: selectedArtistKey, albumKey }),
    [activeView, openFolderId, selectedArtistKey, albumKey],
  );
  const restoreLocation = useCallback((target: NavLocation) => {
    if (target.artistKey) {
      applyFilterForArtist(target.artistKey);
    }
    setActiveView(target.view);
    setOpenFolderId(target.folderId);
    setSelectedArtistKey(target.artistKey);
    const nav = useNavStore.getState();
    if (target.albumKey) {
      nav.openAlbum(target.albumKey, null);
    } else if (nav.album) {
      nav.closeAlbum();
    }
  }, []);
  const artistPending = artistRequest !== null && artistRequest.seq !== handledArtistSeq;
  const recordPending = recordRequest !== null && recordRequest.seq !== handledRecordSeq;
  const history = useNavigationHistory(location, restoreLocation, artistPending || recordPending);

  const showSearch = !compactHeader || searchOpen || hasSearchQuery;
  const searchScope = searchScopeFor(activeView, libraryMode, selectedArtistKey);
  // Andere Ansicht oder anderer Unterbereich leert die Suche; der Wechsel Alle/Titel/Alben behält sie.
  const searchResetKey = useMemo(
    () => `${activeView}|${selectedArtistKey ?? ''}`,
    [activeView, selectedArtistKey],
  );

  // Mini-Modus (nur in der App): Seitenleiste, Listen und Dialoge sind nicht eingehängt.
  if (mini) {
    return <MiniPlayer />;
  }

  return (
    <AppNavigationProvider value={navigation}>
      <div className="coda-root flex min-h-screen flex-col bg-coda-base text-coda-text md:flex-row">
        {isTauri() ? (
          <div data-tauri-drag-region="" aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-7" />
        ) : null}
        <Sidebar
          activeView={activeView}
          onNavigate={handleNavigate}
          onOpenSettings={() => setSettingsPane((current) => current ?? 'profile')}
          settingsOpen={settingsPane !== null}
        />

        <main tabIndex={-1} className="min-w-0 flex-1 bg-coda-base px-4 pb-32 outline-none md:px-8 md:pb-28 lg:px-12">
          {/* Kopfzeile (bleibt beim Scrollen stehen): links Zurück/Vor, in der Mitte die globale Suche, rechts feste Plätze für "Nach oben", Lupe, Erscheinungsbild und das +-Menü (dort auch "Lokale Dateien hinzufügen"). */}
          <header
            data-testid="app-header"
            data-tauri-drag-region=""
            className={`sticky top-0 z-30 -mx-4 flex flex-wrap items-center gap-x-3 gap-y-3 bg-coda-base/80 px-4 pt-8 backdrop-blur-md transition-[padding] duration-coda md:flex-nowrap md:px-8 lg:-mx-12 lg:px-12 ${
              compactHeader ? 'pb-3' : 'pb-5'
            } md:-mx-8`}
          >
            <h1 className="sr-only">Coda Music</h1>
            <HistoryButtons
              canGoBack={history.canGoBack}
              canGoForward={history.canGoForward}
              onBack={history.goBack}
              onForward={history.goForward}
            />
            {showSearch ? (
              <div
                className="order-last w-full min-w-0 md:order-none md:mx-auto md:w-auto md:max-w-xl md:flex-1"
                onBlur={(event) => {
                  // Verlässt der Fokus die Suche und ist sie leer, klappt sie in der Kompaktansicht wieder zur Lupe ein.
                  if (compactHeader && !event.currentTarget.contains(event.relatedTarget as Node | null) && !useCodaStore.getState().searchQuery) {
                    setSearchOpen(false);
                  }
                }}
              >
                <GlobalSearch
                  scope={searchScope}
                  resetKey={searchResetKey}
                  onOpenAlbum={(key) => albumDetail.open(key, null)}
                  onOpenArtist={handleOpenArtist}
                  onOpenPlaylist={handleOpenPlaylist}
                />
              </div>
            ) : null}
            {/* Einziger Datei-Dialog der App: das +-Menü ("Lokale Dateien hinzufügen") und das Profil lösen ihn aus. */}
            <input
              ref={fileInputRef}
              type="file"
              accept={AUDIO_ACCEPT}
              multiple
              className="hidden"
              aria-label={t('app.fileInput')}
              onChange={handleFilesChosen}
            />
            {/* Immer ganz rechts, in fester Reihenfolge: Die Plätze für "Nach oben" und Lupe bleiben auch leer reserviert, damit Erscheinungsbild und + nie verrutschen. */}
            <div data-testid="header-actions" className="ml-auto flex shrink-0 items-center gap-2">
              <BackToTopButton visible={compactHeader} />
              <span data-slot="search-toggle" className={HEADER_SLOT}>
                {showSearch ? null : (
                  <Tooltip label={t('search.open')} placement="bottom" align="end">
                    <button
                      type="button"
                      onClick={() => setSearchOpen(true)}
                      aria-label={t('search.open')}
                      className={`bg-coda-surface ${HEADER_BUTTON}`}
                    >
                      <Search className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </Tooltip>
                )}
              </span>
              <ThemeToggle />
              <AddMenu onSelect={handleAdd} />
            </div>
          </header>

          {importStatus ? (
            <p
              role="status"
              className="mb-4 flex items-start justify-between gap-3 rounded-card border border-coda-borderSoft bg-coda-surface px-4 py-2.5 text-sm text-coda-text"
            >
              <span className="min-w-0 break-words">{importStatus}</span>
              <Tooltip label={t('common.closeMessage')} align="end" placement="bottom" className="inline-flex shrink-0">
                <button
                  type="button"
                  onClick={() => setImportStatus(null)}
                  aria-label={t('common.closeMessage')}
                  className={`shrink-0 rounded text-coda-textMuted hover:text-coda-text ${FOCUS_RING}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            </p>
          ) : null}

          {activeView === 'discover' ? (
            <HomeView
              onOpenPlaylist={handleOpenPlaylist}
              onShowPlaylists={() => handleNavigate('playlists')}
              onShowAlbums={() => {
                setLibraryMode('albums');
                handleNavigate('library');
              }}
            />
          ) : null}
          {activeView === 'library' ? <LibraryView mode={libraryMode} onModeChange={setLibraryMode} /> : null}
          {activeView === 'artists' ? (
            selectedArtistKey ? (
              <ArtistPage artistKey={selectedArtistKey} onBack={() => setSelectedArtistKey(null)} />
            ) : (
              <ArtistsView onOpenArtist={handleOpenArtist} />
            )
          ) : null}
          {activeView === 'playlists' ? (
            <PlaylistsView
              onOpenPlaylist={handleOpenPlaylist}
              openFolderId={openFolderId}
              onOpenFolder={setOpenFolderId}
            />
          ) : null}
          {activeView === 'records' ? <RecordsView highlightId={highlightRecordId} /> : null}
          {activeView === 'wishlist' ? <WishlistView /> : null}
          {activeView === 'queue' ? <QueueView onOpenPlaylist={handleOpenPlaylist} /> : null}
        </main>

        <PlayerBar onOpenQueue={() => handleNavigate('queue')} />
        <NoticeHost />
        <SyncReviewDialog />
        <AddToCodaModal open={isAddOpen} onClose={() => setIsAddOpen(false)} />
        {settingsPane ? (
          <SettingsOverlay pane={settingsPane} onPaneChange={setSettingsPane} onClose={() => setSettingsPane(null)} />
        ) : null}
        <CreatePlaylistDialog
          open={isCreatePlaylistOpen}
          onClose={() => setIsCreatePlaylistOpen(false)}
          onCreated={handlePlaylistCreated}
        />
        <CreateFolderDialog
          open={isCreateFolderOpen}
          onClose={() => setIsCreateFolderOpen(false)}
          onCreated={() => handleNavigate('playlists')}
        />
        {isRecordOpen ? <RecordDialog onClose={() => setIsRecordOpen(false)} /> : null}
        {importPaths ? (
          <LocalImportDialog paths={importPaths} onClose={() => setImportPaths(null)} onDone={handleImportDone} />
        ) : null}
        <AlbumDetailHost />
      </div>
    </AppNavigationProvider>
  );
}
