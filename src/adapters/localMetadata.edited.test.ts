import { beforeEach, describe, expect, it } from 'vitest';
import { makeTrack, resetStore } from '../test/fixtures';
import { useCodaStore } from '../store/useCodaStore';
import { rereadLocalMetadata } from './localMetadata';
import { saveLocalFile } from './localFileStore';
import { mapAudioMetadata } from './localTags';

const tags = mapAudioMetadata(
  {
    common: { title: 'Tag-Titel', artist: 'Tag-Künstler', album: 'Tag-Album', albumArtist: 'Tag-AA', year: 2021 },
    format: { duration: 200 },
  },
  'datei.mp3',
);

describe('Tags neu einlesen respektiert Nutzeränderungen', () => {
  beforeEach(async () => {
    resetStore([makeTrack('t1', { isrc: '', title: 'Mein Titel', artist: 'Alt', album: '', editedFields: ['title', 'album'] })]);
    await saveLocalFile('t1', new Blob(['audio']));
  });

  it('überschreibt bearbeitete Felder nicht, ergänzt aber die übrigen', async () => {
    const summary = await rereadLocalMetadata({ readTags: async () => tags });
    expect(summary.updated).toBe(1);
    expect(useCodaStore.getState().tracks[0]).toMatchObject({
      title: 'Mein Titel',
      album: '',
      artist: 'Tag-Künstler',
      albumArtist: 'Tag-AA',
      year: 2021,
    });
  });
});
