import type { PersonalityProfile } from "../types";

// Direct Gemini Live (BidiGenerateContent) connection from the HUD itself, so the
// phone needs no server. The rest of the HUD still speaks the old message shape
// ({type:"ready"|"audio"|"inputTranscript"|...}), which this class translates.
const WS_BASE =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

const LIVE_MODELS = [
  "gemini-live-2.5-flash-preview",
  "gemini-2.0-flash-live-001",
  "gemini-2.5-flash-preview-native-audio-dialog",
];

const VOICES = [
  "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Aoede", "Leda", "Orus", "Callirrhoe",
  "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib",
  "Rasalgethi", "Laomedeia", "Achernar", "Alnilam", "Schedar", "Gacrux", "Pulcherrima",
  "Achird", "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
];

export function buildLiveInstruction(personality: PersonalityProfile): string {
  const name = personality.addressName || "Boss";
  const language = personality.language === "Auto" ? "the language the user speaks" : personality.language;
  return [
    "You are JARVIS, a sharp, loyal voice assistant for " + name + ".",
    "Always answer in " + language + ".",
    "This is a spoken conversation: keep answers short, natural and useful.",
    "Never answer with JSON or markdown.",
  ].join(" ");
}

type MessageEventLike = { data: string };

export class GeminiLiveSocket {
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEventLike) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;

  private socket: WebSocket | null = null;
  private attempt = 0;
  private closedByUser = false;
  private readonly apiKey: string;
  private readonly voiceName: string;
  private readonly systemPrompt: string;

  constructor(options: { apiKey: string; voiceName?: string; systemPrompt: string }) {
    this.apiKey = options.apiKey;
    this.voiceName = VOICES.indexOf(options.voiceName || "") >= 0 ? (options.voiceName as string) : "Zephyr";
    this.systemPrompt = options.systemPrompt;
    this.connect();
  }

  private emit(payload: unknown) {
    if (this.onmessage) this.onmessage({ data: JSON.stringify(payload) });
  }

  private connect() {
    const model = LIVE_MODELS[this.attempt];
    if (!model) {
      this.fail("Live voice could not start - check the Gemini API key and internet.");
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(WS_BASE + "?key=" + encodeURIComponent(this.apiKey));
    } catch {
      this.fail("Could not open the live voice connection.");
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      socket.send(
        JSON.stringify({
          setup: {
            model: "models/" + model,
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voiceName } },
              },
            },
            systemInstruction: { parts: [{ text: this.systemPrompt }] },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        })
      );
    };

    socket.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(String((event as MessageEvent).data));
      } catch {
        return;
      }
      this.handle(msg);
    };

    socket.onerror = () => {
      // onclose decides whether to retry another model or report the failure.
    };

    socket.onclose = () => {
      if (this.closedByUser) {
        this.readyState = 3;
        if (this.onclose) this.onclose();
        return;
      }
      if (this.readyState === 0) {
        this.attempt += 1;
        this.connect();
        return;
      }
      this.readyState = 3;
      if (this.onclose) this.onclose();
    };
  }

  private handle(msg: any) {
    if (msg.setupComplete) {
      this.readyState = 1;
      if (this.onopen) this.onopen();
      this.emit({ type: "ready" });
      return;
    }
    if (msg.error) {
      if (this.readyState === 0) {
        this.attempt += 1;
        if (this.socket) {
          try { this.socket.close(); } catch { /* ignore */ }
        }
        this.connect();
        return;
      }
      this.emit({ type: "error", message: msg.error.message || "Live voice error" });
      return;
    }
    const content = msg.serverContent;
    if (!content) return;
    if (content.interrupted) this.emit({ type: "interrupted" });
    if (content.inputTranscription && content.inputTranscription.text) {
      this.emit({ type: "inputTranscript", text: content.inputTranscription.text });
    }
    if (content.outputTranscription && content.outputTranscription.text) {
      this.emit({ type: "outputTranscript", text: content.outputTranscription.text });
    }
    const parts = (content.modelTurn && content.modelTurn.parts) || [];
    for (const part of parts) {
      const data = part && part.inlineData && part.inlineData.data;
      if (typeof data === "string" && data.length) this.emit({ type: "audio", data });
    }
    if (content.turnComplete) this.emit({ type: "turnComplete" });
  }

  send(payload: string) {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    let msg: any;
    try {
      msg = JSON.parse(payload);
    } catch {
      return;
    }
    if (msg.type === "audio" && typeof msg.data === "string") {
      socket.send(
        JSON.stringify({
          realtimeInput: { mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: msg.data }] },
        })
      );
      return;
    }
    if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
      socket.send(
        JSON.stringify({
          clientContent: { turns: [{ role: "user", parts: [{ text: msg.text }] }], turnComplete: true },
        })
      );
      return;
    }
    if (msg.type === "image" && typeof msg.data === "string") {
      socket.send(
        JSON.stringify({
          realtimeInput: { mediaChunks: [{ mimeType: msg.mimeType || "image/jpeg", data: msg.data }] },
        })
      );
      if (typeof msg.text === "string" && msg.text.trim()) {
        socket.send(
          JSON.stringify({
            clientContent: { turns: [{ role: "user", parts: [{ text: msg.text }] }], turnComplete: true },
          })
        );
      }
    }
  }

  close() {
    this.closedByUser = true;
    this.readyState = 3;
    if (this.socket) {
      try { this.socket.close(); } catch { /* ignore */ }
    }
  }

  private fail(message: string) {
    this.readyState = 3;
    this.emit({ type: "error", message });
    if (this.onclose) this.onclose();
  }
}
