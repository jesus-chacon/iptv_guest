import type { CastPlayback } from "../Definitions/Cast";

interface SenderTrack {
  trackContentId?: string;
  trackContentType?: string;
  subtype?: "SUBTITLES";
  name?: string;
  language?: string;
}

interface MediaInfo {
  contentId: string;
  contentUrl?: string;
  streamType?: "BUFFERED";
  metadata?: { title: string };
  tracks?: SenderTrack[];
}

interface LoadRequest {
  autoplay: boolean;
  activeTrackIds: number[];
}

interface SenderSession {
  loadMedia: (request: LoadRequest) => Promise<string | null | undefined>;
  getMediaSession: () => {
    media: MediaInfo;
    editTracksInfo: (request: object, success: () => void, failure: (error: unknown) => void) => void;
  } | null;
}

interface SenderConnection {
  session: SenderSession;
  request: number;
}

interface SenderContext {
  setOptions: (options: { receiverApplicationId: string; autoJoinPolicy: string }) => void;
  requestSession: () => Promise<void>;
  getCurrentSession: () => SenderSession | null;
  getCastState: () => string;
}

interface SenderMediaApi {
  DEFAULT_MEDIA_RECEIVER_APP_ID: string;
  MediaInfo: new (url: string, type: string) => MediaInfo;
  GenericMediaMetadata: new () => { title: string };
  Track: new (id: number, type: "TEXT") => SenderTrack;
  LoadRequest: new (media: MediaInfo) => LoadRequest;
  EditTracksInfoRequest: new (ids: number[]) => object;
}

type CastWindow = Window & {
  chrome?: { cast?: { media: SenderMediaApi; AutoJoinPolicy: { ORIGIN_SCOPED: string } } };
  cast?: { framework: { CastContext: { getInstance: () => SenderContext } } };
  __onGCastApiAvailable?: (available: boolean) => void;
};

const SDK_URL = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
const SDK_TIMEOUT_MS = 10_000;
const castWindow = window as CastWindow;
let sdk: Promise<ReturnType<typeof createSender>> | undefined;

const absoluteUrl = (path: string) => new URL(path, window.location.origin).href;
const subtitleIds = (id: number | null) => (id === null ? [] : [id + 1]);

const createSender = (context: SenderContext, media: SenderMediaApi) => {
  let latestRequest = 0;

  const connect = async (): Promise<SenderConnection> => {
    if (!context.getCurrentSession()) {
      if (context.getCastState() === "NO_DEVICES_AVAILABLE") throw new Error("no_devices");

      await context.requestSession();
    }

    const session = context.getCurrentSession();

    if (!session) throw new Error("no_session");

    return { session, request: ++latestRequest };
  };

  const load = async (
    connection: SenderConnection,
    playback: CastPlayback,
    title: string,
    subtitleId: number | null,
    trackLabel: (track: CastPlayback["subtitles"][number]) => string
  ) => {
    if (connection.request !== latestRequest) return false;
    if (context.getCurrentSession() !== connection.session) throw new Error("no_session");

    const url = absoluteUrl(playback.videoUrl);
    const info = new media.MediaInfo(url, "video/mp4");
    const metadata = new media.GenericMediaMetadata();

    metadata.title = title;
    info.contentUrl = url;
    info.streamType = "BUFFERED";
    info.metadata = metadata;
    info.tracks = playback.subtitles.map((track) => {
      const text = new media.Track(track.id + 1, "TEXT");

      text.trackContentId = absoluteUrl(track.url);
      text.trackContentType = "text/vtt";
      text.subtype = "SUBTITLES";
      text.name = trackLabel(track);
      try {
        text.language = new Intl.Locale(track.language?.replaceAll("_", "-") || "und").toString();
      } catch {
        text.language = "und";
      }

      return text;
    });

    const request = new media.LoadRequest(info);

    request.autoplay = true;
    request.activeTrackIds = subtitleIds(subtitleId);

    const error = await connection.session.loadMedia(request);

    if (error) throw new Error(error);

    return connection.request === latestRequest;
  };

  const changeSubtitle = (playback: CastPlayback, subtitleId: number | null) => {
    const current = context.getCurrentSession()?.getMediaSession();

    if (current?.media.contentId !== absoluteUrl(playback.videoUrl)) return;

    return new Promise<void>((resolve, reject) => {
      current.editTracksInfo(new media.EditTracksInfoRequest(subtitleIds(subtitleId)), resolve, reject);
    });
  };

  return { connect, load, changeSubtitle };
};

export const loadCastSender = () => {
  sdk ??= new Promise<ReturnType<typeof createSender>>((resolve, reject) => {
    if (!window.isSecureContext) {
      reject(new Error("insecure"));
      return;
    }

    const script = document.createElement("script");
    const stop = (error?: Error) => {
      window.clearTimeout(timer);
      delete castWindow.__onGCastApiAvailable;
      if (error) {
        script.remove();
        reject(error);
      }
    };
    const timer = window.setTimeout(() => stop(new Error("sdk_timeout")), SDK_TIMEOUT_MS);

    castWindow.__onGCastApiAvailable = (available) => {
      const sdk = castWindow.chrome?.cast;
      const context = castWindow.cast?.framework?.CastContext?.getInstance();

      if (!available || !sdk || !context) {
        stop(new Error("sdk_unavailable"));
        return;
      }

      try {
        context.setOptions({
          receiverApplicationId: sdk.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
          autoJoinPolicy: sdk.AutoJoinPolicy.ORIGIN_SCOPED,
        });
        stop();
        resolve(createSender(context, sdk.media));
      } catch (error) {
        stop(error instanceof Error ? error : new Error("sdk_unavailable"));
      }
    };
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => stop(new Error("sdk_unavailable"));
    document.head.append(script);
  }).catch((error: unknown) => {
    sdk = undefined;
    throw error;
  });

  return sdk;
};
