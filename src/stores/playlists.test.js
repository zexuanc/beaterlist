import store from "store";
import { Playlist, playlistStore } from "./playlists";
import { beatSaverSongCache } from "./beatSaver";
import * as api from "../controllers/api";

jest.mock("jsoncrush", () => ({
  JSONCrush: (str) => str,
  JSONUncrush: (str) => str,
}));

jest.mock("../controllers/api", () => ({
  getBeatSaverMapList: jest.fn(async () => ({ docs: [] })),
  searchBeatSaverMapList: jest.fn(async () => ({ docs: [] })),
  getMapById: jest.fn(),
  getMapByHash: jest.fn(),
}));

const makeMockBeatSaverMap = (id, hash, name, uploaderName = "Mapper") => ({
  id,
  name,
  description: "Test map",
  uploader: { name: uploaderName },
  metadata: {
    songName: name,
    songAuthorName: "Artist",
    levelAuthorName: uploaderName,
    duration: 120,
  },
  stats: { downloads: 10, plays: 20, upvotes: 5, downvotes: 0, score: 0.9 },
  uploaded: "2021-07-01T00:00:00Z",
  versions: [
    {
      hash,
      key: id,
      diffs: [],
      coverURL: `https://example.com/${hash}.jpg`,
      previewURL: `https://example.com/${hash}.mp3`,
    },
  ],
});

describe("Playlist customData and JSON property preservation (Issue #2)", () => {
  beforeEach(() => {
    store.clearAll();
    beatSaverSongCache.songCache = {};
    playlistStore.playlists = [];
    jest.clearAllMocks();

    const mapsById = {
      abc1: makeMockBeatSaverMap("abc1", "hash1", "Anime Opening 1", "Pixel"),
      def2: makeMockBeatSaverMap("def2", "HASH2_UPPER", "Anime Ending 2", "Boom"),
      ghi3: makeMockBeatSaverMap("ghi3", "hash3", "Added Song 3", "Char"),
    };

    api.getMapById.mockImplementation(async (id) => {
      return mapsById[id] || { error: "Not Found" };
    });
    api.getMapByHash.mockImplementation(async (hash) => {
      const found = Object.values(mapsById).find((m) =>
        m.versions.some((v) => v.hash.toLowerCase() === hash.toLowerCase())
      );
      return found || { error: "Not Found" };
    });
  });

  test("preserves playlist header and song customData/properties on import and export", async () => {
    const inputBplist = {
      playlistTitle: "Pixel's Anime Collection",
      playlistAuthor: "Pixelboom",
      playlistDescription: "Anime maps with cinema configs",
      image: "base64,abc123",
      customData: {
        syncURL: "https://bsaber.com/PlaylistAPI/anime.bplist",
        AllowDuplicates: false,
      },
      extraHeaderFlag: "keep-me",
      songs: [
        {
          key: "abc1",
          hash: "hash1",
          songName: "Anime Opening 1",
          levelid: "custom_level_hash1",
          difficulties: [{ characteristic: "Standard", name: "ExpertPlus" }],
          customData: {
            cinema: {
              videoUrl: "https://example.com/video1",
              title: "OP 1",
              offset: 250,
            },
          },
          customSongField: 42,
        },
        {
          hash: "hash2_upper",
          songName: "Anime Ending 2",
          difficulties: [{ characteristic: "Standard", name: "Hard" }],
          customData: {
            cinema: {
              videoUrl: "https://example.com/video2",
              loop: true,
            },
          },
        },
      ],
    };

    await playlistStore.addPlaylistFromBplistData(inputBplist);
    const playlist = playlistStore.playlists[0];
    const exported = JSON.parse(JSON.stringify(playlist.asBplistJson()));

    expect(exported.playlistTitle).toBe("Pixel's Anime Collection");
    expect(exported.playlistAuthor).toBe("Pixelboom");
    expect(exported.playlistDescription).toBe("Anime maps with cinema configs");
    expect(exported.image).toBe("base64,abc123");
    expect(exported.customData).toEqual(inputBplist.customData);
    expect(exported.extraHeaderFlag).toBe("keep-me");

    expect(exported.songs).toHaveLength(2);
    expect(exported.songs[0].key).toBe("abc1");
    expect(exported.songs[0].songName).toBe("Anime Opening 1");
    expect(exported.songs[0].levelid).toBe("custom_level_hash1");
    expect(exported.songs[0].difficulties).toEqual(
      inputBplist.songs[0].difficulties
    );
    expect(exported.songs[0].customData).toEqual(
      inputBplist.songs[0].customData
    );
    expect(exported.songs[0].customSongField).toBe(42);

    expect(exported.songs[1].key).toBe("def2");
    expect(exported.songs[1].hash).toBe("hash2_upper");
    expect(exported.songs[1].difficulties).toEqual(
      inputBplist.songs[1].difficulties
    );
    expect(exported.songs[1].customData).toEqual(
      inputBplist.songs[1].customData
    );
  });

  test("preserves customData when editing header, rearranging songs, adding songs, and moving across playlists", async () => {
    const inputBplist = {
      playlistTitle: "Original Title",
      playlistAuthor: "Original Author",
      playlistDescription: "Keep description",
      image: "img1",
      customData: { syncURL: "https://example.com/sync" },
      songs: [
        {
          key: "abc1",
          hash: "hash1",
          customData: { cinema: { videoID: "v1" } },
        },
        {
          key: "def2",
          hash: "HASH2_UPPER",
          customData: { cinema: { videoID: "v2" } },
        },
      ],
    };

    await playlistStore.addPlaylistFromBplistData(inputBplist);
    const playlist = playlistStore.playlists[0];
    const otherPlaylist = playlistStore.createNewPlaylist();

    // Edit playlist metadata
    playlist.title = "Edited Title";
    playlist.author = "Edited Author";

    // Rearrange songs within playlist (move second song to first)
    const secondSong = playlist.songs[1];
    playlist.removeSong(secondSong);
    playlist.insertSongAtIdx(secondSong, 0);

    // Add a new song by key
    await playlist.addSongByKey("ghi3");

    const exported = JSON.parse(JSON.stringify(playlist.asBplistJson()));
    expect(exported.playlistTitle).toBe("Edited Title");
    expect(exported.playlistAuthor).toBe("Edited Author");
    expect(exported.playlistDescription).toBe("Keep description");
    expect(exported.customData).toEqual({ syncURL: "https://example.com/sync" });

    expect(exported.songs.map((s) => s.key)).toEqual(["def2", "abc1", "ghi3"]);
    expect(exported.songs[0].customData).toEqual({ cinema: { videoID: "v2" } });
    expect(exported.songs[1].customData).toEqual({ cinema: { videoID: "v1" } });
    expect(exported.songs[2].customData).toBeUndefined();

    // Move song across playlists
    const movedSong = playlist.songs[0];
    playlist.removeSong(movedSong);
    otherPlaylist.insertSongAtIdx(movedSong, 0);

    const otherExported = JSON.parse(
      JSON.stringify(otherPlaylist.asBplistJson())
    );
    expect(otherExported.songs).toHaveLength(1);
    expect(otherExported.songs[0].customData).toEqual({
      cinema: { videoID: "v2" },
    });
  });

  test("persists customData across localStorage serialization and Playlist reconstruction", async () => {
    const inputBplist = {
      playlistTitle: "Persisted Playlist",
      playlistAuthor: "Tester",
      customData: { syncURL: "https://example.com/p.bplist" },
      songs: [
        {
          key: "abc1",
          hash: "hash1",
          customData: { cinema: { videoID: "persisted" } },
          difficulties: [{ characteristic: "Standard", name: "Expert" }],
        },
      ],
    };

    await playlistStore.addPlaylistFromBplistData(inputBplist);
    const savedId = playlistStore.playlists[0].id;

    // Simulate reload from localStorage
    const savedJson = store.get(savedId);
    const reloaded = new Playlist(savedJson, playlistStore);
    // Allow async BeatSaver cache lookup inside Song constructor to settle
    await new Promise((res) => setTimeout(res, 10));

    const exported = JSON.parse(JSON.stringify(reloaded.asBplistJson()));
    expect(exported.customData).toEqual({
      syncURL: "https://example.com/p.bplist",
    });
    expect(exported.songs[0].customData).toEqual({
      cinema: { videoID: "persisted" },
    });
    expect(exported.songs[0].difficulties).toEqual([
      { characteristic: "Standard", name: "Expert" },
    ]);
  });

  test("preserves original song order with mixed cached, uncached, and hash-only songs", async () => {
    // Pre-populate cache with ghi3 so cached + uncached + hash-only are mixed
    beatSaverSongCache.manualAddSongData(
      makeMockBeatSaverMap("ghi3", "hash3", "Cached Song 3")
    );

    const inputBplist = {
      playlistTitle: "Mixed Order",
      playlistAuthor: "Tester",
      songs: [
        {
          hash: "hash2_upper",
          customData: { cinema: { order: 1 } },
        },
        {
          key: "abc1",
          customData: { cinema: { order: 2 } },
        },
        {
          key: "ghi3",
          customData: {},
        },
      ],
    };

    await playlistStore.addPlaylistFromBplistData(inputBplist);
    const exported = JSON.parse(
      JSON.stringify(playlistStore.playlists[0].asBplistJson())
    );

    expect(exported.songs.map((s) => s.key)).toEqual(["def2", "abc1", "ghi3"]);
    expect(exported.songs[0].customData).toEqual({ cinema: { order: 1 } });
    expect(exported.songs[1].customData).toEqual({ cinema: { order: 2 } });
    expect(exported.songs[2].customData).toEqual({});
  });

  test("keeps newly created playlists without imported customData clean", async () => {
    const playlist = playlistStore.createNewPlaylist();
    await playlist.addSongByKey("abc1");

    const asJson = playlist.asJson();
    expect(asJson.bplistData).toBeUndefined();
    expect(asJson.songs[0]).toEqual({ id: "abc1" });

    const exported = JSON.parse(JSON.stringify(playlist.asBplistJson()));
    expect(exported).toEqual({
      image: null,
      playlistTitle: "New Playlist",
      playlistAuthor: "Beaterlist",
      songs: [
        {
          key: "abc1",
          hash: "hash1",
          name: "Anime Opening 1",
          uploader: "Pixel",
        },
      ],
    });
  });
});
