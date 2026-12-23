import { describe, expect, it } from 'vitest';
import {
  MIN_MATCH_SCORE,
  buildArtistLookupUrl,
  buildArtistSearchUrl,
  buildSummaryUrl,
  buildWikidataUrl,
  commonsFilePageUrl,
  commonsImageUrl,
  comparableArtistName,
  extractWikidataId,
  parseWikidataEntity,
  parseWikipediaSummary,
  pickArtistMatch,
  wikiLanguageOrder,
} from './artistLookup';

describe('URLs', () => {
  it('baut die MusicBrainz-Suche mit Phrase, Format und Limit', () => {
    const url = buildArtistSearchUrl('Black Eyed Peas');
    expect(url.startsWith('https://musicbrainz.org/ws/2/artist/?query=')).toBe(true);
    expect(decodeURIComponent(url)).toContain('query=artist:"Black Eyed Peas"&fmt=json&limit=5');
  });

  it('maskiert Anführungszeichen und Backslashes im Namen', () => {
    expect(decodeURIComponent(buildArtistSearchUrl('Say "Hi" \\ Co'))).toContain('artist:"Say \\"Hi\\" \\\\ Co"');
  });

  it('baut Lookup-, Wikidata-, Wikipedia- und Commons-URLs', () => {
    expect(buildArtistLookupUrl('d5be5333-4171-427e-8e12-732087c6b78e')).toBe(
      'https://musicbrainz.org/ws/2/artist/d5be5333-4171-427e-8e12-732087c6b78e?inc=url-rels&fmt=json',
    );
    expect(buildWikidataUrl('Q11036')).toBe('https://www.wikidata.org/wiki/Special:EntityData/Q11036.json');
    expect(buildSummaryUrl('de', 'Black Eyed Peas')).toBe(
      'https://de.wikipedia.org/api/rest_v1/page/summary/Black_Eyed_Peas',
    );
    expect(buildSummaryUrl('en', 'AC/DC')).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/AC%2FDC');
    expect(commonsImageUrl('Black Eyed Peas 2011.jpg')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Black%20Eyed%20Peas%202011.jpg?width=400',
    );
    expect(commonsFilePageUrl('Black Eyed Peas 2011.jpg')).toBe(
      'https://commons.wikimedia.org/wiki/File:Black_Eyed_Peas_2011.jpg',
    );
  });

  it('die Sprache der App kommt zuerst, dann Englisch', () => {
    expect(wikiLanguageOrder('de')).toEqual(['de', 'en']);
    expect(wikiLanguageOrder('en')).toEqual(['en']);
  });
});

describe('Treffer-Auswahl (Score-Schwelle)', () => {
  const candidates = [
    { id: 'a', name: 'Nirvana', score: 100 },
    { id: 'b', name: 'Nirvana', score: 95 },
    { id: 'c', name: 'Nirvana Sound', score: 92 },
  ];

  it('die Schwelle liegt bei 90', () => {
    expect(MIN_MATCH_SCORE).toBe(90);
  });

  it('wählt den exakten Namen mit dem höchsten Score', () => {
    expect(pickArtistMatch('Nirvana', candidates)).toEqual({ mbid: 'a', name: 'Nirvana', score: 100 });
    expect(pickArtistMatch('Nirvana', [...candidates].reverse())?.mbid).toBe('a');
  });

  it('Score genau an der Schwelle zählt, darunter nicht', () => {
    expect(pickArtistMatch('X', [{ id: '1', name: 'X', score: 90 }])?.mbid).toBe('1');
    expect(pickArtistMatch('X', [{ id: '1', name: 'X', score: 89 }])).toBeNull();
    expect(pickArtistMatch('X', [{ id: '1', name: 'X', score: '95' }])?.score).toBe(95);
  });

  it('verlangt den exakten Namen: ein ähnlicher Treffer mit hohem Score reicht nicht', () => {
    expect(pickArtistMatch('Nirvana', [{ id: 'c', name: 'Nirvana Sound', score: 99 }])).toBeNull();
  });

  it('ignoriert Groß-/Kleinschreibung, Akzente und ein führendes „The“', () => {
    expect(pickArtistMatch('beyonce', [{ id: 'b', name: 'Beyoncé', score: 100 }])?.mbid).toBe('b');
    expect(pickArtistMatch('Black Eyed Peas', [{ id: 'p', name: 'The Black Eyed Peas', score: 100 }])?.mbid).toBe('p');
    expect(comparableArtistName('The Who')).toBe('who');
  });

  it('bei Gleichstand gewinnt der erste (MusicBrainz sortiert nach Relevanz)', () => {
    const tie = [
      { id: 'first', name: 'Nirvana', score: 100 },
      { id: 'second', name: 'Nirvana', score: 100 },
    ];
    expect(pickArtistMatch('Nirvana', tie)?.mbid).toBe('first');
  });

  it('liefert null bei leerem Namen, fehlenden Kandidaten oder unvollständigen Einträgen', () => {
    expect(pickArtistMatch('', candidates)).toBeNull();
    expect(pickArtistMatch('X', undefined)).toBeNull();
    expect(pickArtistMatch('X', [{ name: 'X', score: 100 }, { id: 'n', score: 100 }, { id: 'm', name: 'X' }])).toBeNull();
  });
});

describe('extractWikidataId', () => {
  it('zieht die Q-ID aus der Relation vom Typ wikidata', () => {
    expect(
      extractWikidataId({
        relations: [
          { type: 'official homepage', url: { resource: 'https://example.com' } },
          { type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Q11036' } },
        ],
      }),
    ).toBe('Q11036');
    expect(extractWikidataId({ relations: [{ type: 'wikidata', url: { resource: 'https://www.wikidata.org/entity/Q42' } }] })).toBe('Q42');
  });

  it('liefert null ohne passende Relation oder bei ungültigen Daten', () => {
    expect(extractWikidataId({ relations: [] })).toBeNull();
    expect(extractWikidataId({ relations: [{ type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Special:Foo' } }] })).toBeNull();
    expect(extractWikidataId({})).toBeNull();
    expect(extractWikidataId(null)).toBeNull();
    expect(extractWikidataId('x')).toBeNull();
  });
});

describe('Wikidata-Parsing (Sitelinks, P18)', () => {
  const entity = (extra: object = {}) => ({
    entities: {
      Q11036: {
        sitelinks: { dewiki: { title: 'Black Eyed Peas' }, enwiki: { title: 'Black Eyed Peas' }, frwiki: { title: 'x' } },
        claims: { P18: [{ rank: 'normal', mainsnak: { datavalue: { value: 'Black Eyed Peas 2011.jpg' } } }] },
        ...extra,
      },
    },
  });

  it('liest dewiki, enwiki und das Bild', () => {
    expect(parseWikidataEntity(entity(), 'Q11036')).toEqual({
      sitelinks: { de: 'Black Eyed Peas', en: 'Black Eyed Peas' },
      descriptions: {},
      imageFile: 'Black Eyed Peas 2011.jpg',
    });
  });

  it('liest die Kurzbeschreibung (description) in de und en, ohne leere oder fremde Sprachen', () => {
    const descriptions = {
      de: { language: 'de', value: ' US-amerikanische Band ' },
      en: { language: 'en', value: 'American group' },
      fr: { language: 'fr', value: 'groupe' },
    };
    expect(parseWikidataEntity(entity({ descriptions }), 'Q11036').descriptions).toEqual({
      de: 'US-amerikanische Band',
      en: 'American group',
    });
    expect(parseWikidataEntity(entity({ descriptions: { de: { value: '  ' }, en: { value: 3 } } }), 'Q11036').descriptions).toEqual({});
  });

  it('ohne Bild und nur mit englischem Artikel', () => {
    const json = { entities: { Q1: { sitelinks: { enwiki: { title: 'Foo' } } } } };
    expect(parseWikidataEntity(json, 'Q1')).toEqual({ sitelinks: { en: 'Foo' }, descriptions: {} });
  });

  it('bevorzugt P18 mit Rang „preferred“ und überspringt „deprecated“', () => {
    const claims = {
      P18: [
        { rank: 'deprecated', mainsnak: { datavalue: { value: 'alt.jpg' } } },
        { rank: 'normal', mainsnak: { datavalue: { value: 'normal.jpg' } } },
        { rank: 'preferred', mainsnak: { datavalue: { value: 'bevorzugt.jpg' } } },
      ],
    };
    expect(parseWikidataEntity(entity({ claims }), 'Q11036').imageFile).toBe('bevorzugt.jpg');
    const onlyDeprecated = { P18: [{ rank: 'deprecated', mainsnak: { datavalue: { value: 'alt.jpg' } } }] };
    expect(parseWikidataEntity(entity({ claims: onlyDeprecated }), 'Q11036').imageFile).toBeUndefined();
  });

  it('folgt einer Umleitung (Entität unter anderer ID) und verträgt kaputte Daten', () => {
    const redirected = { entities: { Q99: { sitelinks: { dewiki: { title: 'Neu' } } } } };
    expect(parseWikidataEntity(redirected, 'Q11036').sitelinks).toEqual({ de: 'Neu' });
    expect(parseWikidataEntity(null, 'Q1')).toEqual({ sitelinks: {}, descriptions: {} });
    expect(parseWikidataEntity({ entities: {} }, 'Q1')).toEqual({ sitelinks: {}, descriptions: {} });
    expect(parseWikidataEntity({ entities: { Q1: { sitelinks: { dewiki: { title: '  ' } }, claims: { P18: [{}] } } } }, 'Q1')).toEqual({
      sitelinks: {},
      descriptions: {},
    });
  });
});

describe('Wikipedia-Zusammenfassung', () => {
  it('liest Text, Titel und Link', () => {
    expect(
      parseWikipediaSummary(
        {
          type: 'standard',
          title: 'Black Eyed Peas',
          extract: ' Die Black Eyed Peas sind eine Band. ',
          content_urls: { desktop: { page: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas' } },
        },
        'de',
      ),
    ).toEqual({
      lang: 'de',
      title: 'Black Eyed Peas',
      extract: 'Die Black Eyed Peas sind eine Band.',
      pageUrl: 'https://de.wikipedia.org/wiki/Black_Eyed_Peas',
    });
  });

  it('baut den Link selbst, wenn die Antwort keinen enthält', () => {
    expect(parseWikipediaSummary({ title: 'AC/DC', extract: 'Band' }, 'en')?.pageUrl).toBe('https://en.wikipedia.org/wiki/AC%2FDC');
  });

  it('Begriffsklärung, leerer Text und ungültige Antworten ergeben null', () => {
    expect(parseWikipediaSummary({ type: 'disambiguation', extract: 'Foo steht für' }, 'de')).toBeNull();
    expect(parseWikipediaSummary({ extract: '  ' }, 'de')).toBeNull();
    expect(parseWikipediaSummary(null, 'de')).toBeNull();
    expect(parseWikipediaSummary({}, 'de')).toBeNull();
  });
});

describe('MusicBrainz-Notiz (disambiguation) im Treffer', () => {
  it('pickArtistMatch übernimmt die getrimmte Notiz, leere fehlen', () => {
    expect(
      pickArtistMatch('Nirvana', [{ id: 'a', name: 'Nirvana', score: 100, disambiguation: ' 90s US grunge band ' }]),
    ).toMatchObject({ mbid: 'a', disambiguation: '90s US grunge band' });
    const none = pickArtistMatch('Nirvana', [{ id: 'a', name: 'Nirvana', score: 100, disambiguation: '  ' }]);
    expect(none).not.toBeNull();
    expect(none && 'disambiguation' in none).toBe(false);
  });
});
